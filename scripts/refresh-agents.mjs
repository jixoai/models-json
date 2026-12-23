#!/usr/bin/env node
// Refresh the committed Agent fixtures:
//   - OpenSpec supported tools (docs + config source)
//   - FrontierHarness harness metadata and logos (when available)
//   - LobeHub agent icon sources? No: icons are vendored in site-v2/icons/src.
//
// The deterministic agent catalog builder reads these dated fixtures; this is
// the network boundary for the daily workflow. OpenSpec list changes are
// detected against the previous fixture and can be surfaced as a release note
// and an automatic issue.

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENTS_DIR = path.join(ROOT, 'fixtures', 'agents');
const ICON_SRC_DIR = path.join(ROOT, 'site-v2', 'icons', 'src');
const SITE_AGENT_LOGOS_DIR = path.join(ROOT, 'site-v2', 'public', 'agents', 'logos');

const OPENSPEC_REPO = 'Fission-AI/OpenSpec';
const OPENSPEC_BRANCH = 'main';
const OPENSPEC_DOCS_URL = `https://raw.githubusercontent.com/${OPENSPEC_REPO}/${OPENSPEC_BRANCH}/docs/supported-tools.md`;
const OPENSPEC_CONFIG_URL = `https://raw.githubusercontent.com/${OPENSPEC_REPO}/${OPENSPEC_BRANCH}/src/core/config.ts`;
const FRONTIER_SUMMARY_URL = 'https://frontierharness.org/api/summary';
const FRONTIER_EVAL_URL = 'https://frontierharness.org/leaderboard/eval-data.json';
const FRONTIER_LOGO_BASE = 'https://frontierharness.org/';
const AGENT_LOGOS_DIR = path.join(AGENTS_DIR, 'logos');


function isoDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function fetchBufferWith(fetchImpl, url, { attempts = 3, timeoutMs = 45000 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { 'user-agent': 'jixoai-models-json-agent-refresh/1' },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status + ' from ' + url);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastError;
}

async function latestFixture(prefix) {
  let names = [];
  try {
    names = await readdir(AGENTS_DIR);
  } catch {
    return null;
  }
  const matching = names
    .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
    .map((name) => ({ name, date: name.slice(prefix.length, -'.json'.length) }))
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return matching.length > 0 ? path.join(AGENTS_DIR, matching[0].name) : null;
}

async function readJsonOrNull(filePath) {
  if (!filePath) return null;
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function removeOlderFixtures(prefix, keepName) {
  let names = [];
  try {
    names = await readdir(AGENTS_DIR);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === keepName) continue;
    if (!name.startsWith(prefix) || !name.endsWith('.json')) continue;
    const date = name.slice(prefix.length, -'.json'.length);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) await unlink(path.join(AGENTS_DIR, name));
  }
}

function parseDocsTools(markdown) {
  const rows = [];
  for (const line of String(markdown).split('\n')) {
    const match = /^\|\s*(.+?)\s*\(`([^`]+)`\)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*$/.exec(line);
    if (!match) continue;
    let name = match[1].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`/g, '').trim();
    const id = match[2].trim();
    if (!id || id === 'Tool' || id.startsWith('-')) continue;
    rows.push({
      id,
      name,
      skillsPath: match[3].replace(/\\\*/g, '*').trim(),
      commandsPath: match[4].replace(/\\\*/g, '*').trim(),
    });
  }
  return rows;
}

function unescapeTsString(value) {
  return String(value).replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

export function parseOpenSpecTools(configSource, docsMarkdown) {
  const blockStart = configSource.indexOf('const existingTools');
  const blockEnd = configSource.indexOf('// Keep public OpenSpec IDs');
  if (blockStart < 0 || blockEnd <= blockStart) throw new Error('OpenSpec existingTools block was not found');
  const block = configSource.slice(blockStart, blockEnd);
  const entryRe = /\{\s*name:\s*'([^']*)',\s*value:\s*'([^']*)',\s*available:\s*true,\s*successLabel:\s*'([^']*)'([^}]*)\}/g;
  const entries = [];
  let match;
  while ((match = entryRe.exec(block))) {
    const rest = match[4];
    const skillsDir = /skillsDir:\s*'([^']+)'/.exec(rest)?.[1] ?? null;
    const legacy = [...rest.matchAll(/legacySkillsDirs:\s*\[([^\]]+)\]/g)].flatMap((item) =>
      [...item[1].matchAll(/'([^']+)'/g)].map((inner) => inner[1]),
    );
    const detectionPaths = [...rest.matchAll(/detectionPaths:\s*\[([^\]]+)\]/g)].flatMap((item) =>
      [...item[1].matchAll(/'([^']+)'/g)].map((inner) => inner[1]),
    );
    const requiresIdeRestart = /requiresIdeRestart:\s*true/.test(rest);
    entries.push({
      id: match[2],
      name: unescapeTsString(match[1]),
      successLabel: unescapeTsString(match[3]),
      skillsDir,
      legacySkillsDirs: legacy,
      detectionPaths,
      requiresIdeRestart,
    });
  }
  const retiredStart = configSource.indexOf('export const RETIRED_TOOLS');
  const retiredBlock = retiredStart >= 0 ? configSource.slice(retiredStart, configSource.indexOf('export function findRetiredTool', retiredStart)) : '';
  const retired = [];
  const retiredRe = /\{[\s\S]*?id:\s*'([^']+)',[\s\S]*?name:\s*'([^']+)',[\s\S]*?folder:\s*'([^']+)',[\s\S]*?reason:\s*"([^"]*)",[\s\S]*?successor:\s*'([^']+)',[\s\S]*?successorName:\s*'([^']+)'[\s\S]*?\}/g;
  let retiredMatch;
  while ((retiredMatch = retiredRe.exec(retiredBlock))) {
    retired.push({
      id: retiredMatch[1],
      name: retiredMatch[2],
      folder: retiredMatch[3],
      reason: retiredMatch[4],
      successor: retiredMatch[5],
      successorName: retiredMatch[6],
    });
  }
  const docs = parseDocsTools(docsMarkdown);
  const docsById = new Map(docs.map((row) => [row.id, row]));
  const tools = entries
    .filter((entry) => entry.id !== 'agents')
    .map((entry) => {
      const row = docsById.get(entry.id);
      return {
        id: entry.id,
        name: entry.name,
        displayName: entry.successLabel || entry.name,
        skillsDir: entry.skillsDir,
        legacySkillsDirs: entry.legacySkillsDirs,
        detectionPaths: entry.detectionPaths.length > 0 ? entry.detectionPaths : [entry.skillsDir].filter(Boolean),
        requiresIdeRestart: entry.requiresIdeRestart,
        skillsPath: row?.skillsPath ?? (entry.skillsDir ? entry.skillsDir + '/skills/openspec-*/SKILL.md' : null),
        commandsPath: row?.commandsPath ?? null,
      };
    });
  const universal = docs.find((row) => row.id === 'agents') || null;
  return { tools, retired, universal, docsCount: docs.length };
}

function logoSlug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const AGENT_ALIASES = {
  'github-copilot': ['copilot', 'githubcopilot', 'gh-github'],
  'oh-my-pi': ['pi', 'ohmpi'],
  'minimax-code': ['minimax'],
  kimi: ['kimi'],
  zcode: ['zai', 'zhipu'],
  grok: ['grok'],
  codex: ['codex'],
  claude: ['claudecode', 'claude'],
  opencode: ['opencode'],
  antigravity: ['antigravity'],
  devin: ['devin', 'windsurf'],
  cline: ['cline'],
  qwen: ['qwen'],
  hermes: ['hermesagent'],
  amp: ['amp'],
  junie: ['junie'],
  kilocode: ['kilocode'],
  kiro: ['kiro'],
  qoder: ['qoder'],
  roocode: ['roocode'],
  trae: ['trae'],
  codebuddy: ['codebuddy'],
  cursor: ['cursor'],
  dsh: ['deepseek'],
  gemini: ['geminicli', 'gemini'],
  vibe: ['mistral'],
  'command-code': ['commandcode'],
  pi: ['pi'],
  rovodev: ['rovodev'],
};

function frontierLogoMatches(id, name, harnessBySlug) {
  const slugs = new Set([logoSlug(id), ...(AGENT_ALIASES[id] || []).map(logoSlug)]);
  if (slugLike(name)) slugs.add(logoSlug(name));
  const matches = [];
  for (const harness of harnessBySlug.values()) {
    if (!harness.logo) continue;
    const haystack = [harness.id, harness.label, harvestFileSlug(harness.logo), harness.ecosystem]
      .filter(Boolean)
      .map(logoSlug);
    if (haystack.some((value) => slugs.has(value))) matches.push(harness);
  }
  return matches;
}

function slugLike(value) {
  return typeof value === 'string' && value.length > 0;
}

function harvestFileSlug(file) {
  return path.basename(String(file), path.extname(String(file))).replace(/^gh-/, '');
}

function frontierHarnessesFrom(summary, evalData) {
  const harnesses = new Map();
  for (const harness of summary?.study?.harnesses || []) {
    if (harness.baseline) continue;
    if (!harness.id) continue;
    harnesses.set(harness.id, {
      id: harness.id,
      label: harness.label || harness.id,
      logo: harness.logo || null,
      ecosystem: harness.ecosystem || null,
      baseline: harness.baseline === true,
      version: harness.version || null,
    });
  }
  const evaluation = new Map((evalData?.harnesses || []).map((h) => [h.name, h]));
  for (const [id, harness] of harnesses) {
    const record = evaluation.get(id);
    if (!record) continue;
    harness.metrics = {
      generatedAt: evalData.generated_at || null,
      passRate: typeof record.pass_rate === 'number' ? record.pass_rate : null,
      costPerSuccess: typeof record.cost_per_success_normalized === 'number' ? record.cost_per_success_normalized : null,
      medianCostPerSuccess: typeof record.median_cost_per_success_normalized === 'number' ? record.median_cost_per_success_normalized : null,
      effectiveCostPerPass: typeof record.effective_cost_per_pass === 'number' ? record.effective_cost_per_pass : null,
      medianDurationSeconds: typeof record.median_duration_seconds === 'number' ? record.median_duration_seconds : null,
      cacheHitRateTypical: typeof record.cache_hit_rate_typical === 'number' ? record.cache_hit_rate_typical : null,
      meanTurns: typeof record.mean_turns === 'number' ? record.mean_turns : null,
      successful: typeof record.successful === 'number' ? record.successful : null,
      completed: typeof record.completed === 'number' ? record.completed : null,
    };
  }
  return [...harnesses.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

async function downloadFrontierLogos(harnesses, fetchImpl, retrievedAt, directory) {
  const logoFiles = new Map();
  const logoDirectory = directory;
  const seen = new Set();
  await mkdir(directory, { recursive: true });
  for (const harness of harnesses) {
    if (!harness.logo || logoFiles.has(harness.logo) || seen.has(harness.logo)) continue;
    seen.add(harness.logo);
    const url = FRONTIER_LOGO_BASE + harness.logo.replace(/^\/+/, '');
    const buffer = await fetchBufferWith(fetchImpl, url);
    const name = path.basename(harness.logo);
    const file = path.join(logoDirectory, name);
    await writeFile(file, buffer);
    logoFiles.set(harness.logo, {
      source: url,
      file: name,
      sha256: sha256(buffer),
      bytes: buffer.length,
      retrievedAt,
    });
  }
  return logoFiles;
}

function compareLists(previous, next) {
  if (!previous) return { added: [], removed: [] };
  const prevIds = (previous.tools || []).map((tool) => tool.id);
  const nextIds = (next?.tools || []).map((tool) => tool.id);
  return {
    added: nextIds.filter((id) => !prevIds.includes(id)),
    removed: prevIds.filter((id) => !nextIds.includes(id)),
  };
}

export async function refreshAgents({ asOf = isoDate(), fetchImpl = globalThis.fetch } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error('--as-of must be a YYYY-MM-DD date');
  await mkdir(AGENTS_DIR, { recursive: true });
  const previousOpenSpec = await readJsonOrNull(await latestFixture('openspec-tools-'));
  const previousFrontier = await readJsonOrNull(await latestFixture('frontierharness-'));

  const [docsBuffer, configBuffer] = await Promise.all([
    fetchBufferWith(fetchImpl, OPENSPEC_DOCS_URL),
    fetchBufferWith(fetchImpl, OPENSPEC_CONFIG_URL),
  ]);
  const parsed = parseOpenSpecTools(configBuffer.toString('utf8'), docsBuffer.toString('utf8'));
  const iconNames = new Set((await readdir(ICON_SRC_DIR)).filter((n) => n.endsWith('.svg')).map((n) => n.slice(0, -4)));
  const toolList = parsed.tools.map((tool) => ({
    ...tool,
    iconNames: [...new Set((AGENT_ALIASES[tool.id] || [tool.id]).filter((name) => iconNames.has(name)))],
  }));
  const change = compareLists(previousOpenSpec, { tools: toolList });
  const openSpecFixture = {
    source: 'OpenSpec supported tools',
    sourceUrl: OPENSPEC_DOCS_URL,
    configSourceUrl: OPENSPEC_CONFIG_URL,
    repository: `https://github.com/${OPENSPEC_REPO}`,
    license: 'MIT',
    retrievedAt: asOf,
    docsSha256: sha256(docsBuffer),
    docsBytes: docsBuffer.length,
    configSha256: sha256(configBuffer),
    configBytes: configBuffer.length,
    tools: toolList,
    retired: parsed.retired,
    universal: parsed.universal,
    docsCount: parsed.docsCount,
    changesSincePrevious: change,
  };

  let frontier = {
    source: 'FrontierHarness Eval',
    sourceUrl: 'https://frontierharness.org/',
    summaryUrl: FRONTIER_SUMMARY_URL,
    evalUrl: FRONTIER_EVAL_URL,
    repository: 'https://github.com/frontier-harness-eval/eval',
    retrievedAt: asOf,
    harnesses: [],
    logos: {},
  };
  try {
    const summaryBuffer = await fetchBufferWith(fetchImpl, FRONTIER_SUMMARY_URL);
    const evalBuffer = await fetchBufferWith(fetchImpl, FRONTIER_EVAL_URL);
    const summary = JSON.parse(summaryBuffer.toString('utf8'));
    const evalData = JSON.parse(evalBuffer.toString('utf8'));
    const harnesses = frontierHarnessesFrom(summary, evalData);
    const logos = await downloadFrontierLogos(harnesses, fetchImpl, asOf, AGENT_LOGOS_DIR);
    frontier = {
      ...frontier,
      summarySha256: sha256(summaryBuffer),
      summaryBytes: summaryBuffer.length,
      evalSha256: sha256(evalBuffer),
      evalBytes: evalBuffer.length,
      harnesses,
      logos: Object.fromEntries(logos),
    };
  } catch (error) {
    frontier = {
      ...frontier,
      error: error instanceof Error ? error.message : String(error),
      harnesses: previousFrontier?.harnesses || [],
      logos: previousFrontier?.logos || {},
      summarySha256: previousFrontier?.summarySha256 || null,
      summaryBytes: previousFrontier?.summaryBytes || 0,
      evalSha256: previousFrontier?.evalSha256 || null,
      evalBytes: previousFrontier?.evalBytes || 0,
    };
  }

  await rm(SITE_AGENT_LOGOS_DIR, { recursive: true, force: true });
  await mkdir(SITE_AGENT_LOGOS_DIR, { recursive: true });
  await writeFile(path.join(SITE_AGENT_LOGOS_DIR, 'NOTICE.txt'), 'Agent logos are trademarks of their owners, used nominatively. LobeHub marks are MIT (see /icons/NOTICE); FrontierHarness harness logos are downloaded from https://frontierharness.org/ and remain subject to upstream terms. Takedown requests replace the logo without component changes.\n', 'utf8');
  for (const [logo, entry] of Object.entries(frontier.logos || {})) {
    await writeFile(path.join(SITE_AGENT_LOGOS_DIR, entry.file), await readFile(path.join(AGENT_LOGOS_DIR, entry.file)));
  }
  const openSpecName = 'openspec-tools-' + asOf + '.json';
  await writeFile(path.join(AGENTS_DIR, openSpecName), JSON.stringify(openSpecFixture, null, 2) + '\n', 'utf8');
  await removeOlderFixtures('openspec-tools-', openSpecName);
  const frontierName = 'frontierharness-' + asOf + '.json';
  await writeFile(path.join(AGENTS_DIR, frontierName), JSON.stringify(frontier, null, 2) + '\n', 'utf8');
  await removeOlderFixtures('frontierharness-', frontierName);

  process.stdout.write(JSON.stringify({
    retrievedAt: asOf,
    openspec: {
      tools: toolList.length,
      retired: parsed.retired.length,
      added: change.added,
      removed: change.removed,
      fixture: 'fixtures/agents/' + openSpecName,
    },
    frontierharness: {
      harnesses: frontier.harnesses.length,
      logos: Object.keys(frontier.logos || {}).length,
      error: frontier.error || null,
      fixture: 'fixtures/agents/' + frontierName,
    },
  }, null, 2) + '\n');
  return { openSpecFixture, frontier, added: change.added, removed: change.removed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let asOf = isoDate();
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--as-of' && args[index + 1]) asOf = args[index + 1];
    else if (args[index].startsWith('--as-of=')) asOf = args[index].slice('--as-of='.length);
  }
  refreshAgents({ asOf }).catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
  });
}
