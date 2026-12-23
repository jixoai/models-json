#!/usr/bin/env node
// Build deterministic Agent catalog artifacts from committed fixtures:
//   dist/agents.json       — OpenSpec supported agents + logo coverage + FrontierHarness metadata
//   dist/agents.lite.json  — 10-20 frontier agents for quick consumption

import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './lib/json-schema-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENTS_DIR = path.join(ROOT, 'fixtures', 'agents');
const DIST = path.join(ROOT, 'dist');
const REGISTRY_PATH = path.join(ROOT, 'site-v2', 'icons', 'registry.json');
const SCHEMA_PATH = path.join(ROOT, 'schema', 'agents.schema.json');
const FRONTIER_LOGOS_DIR = path.join(AGENTS_DIR, 'logos');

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

const FRONTIER_AGENT_IDS = [
  'claude',
  'codex',
  'gemini',
  'opencode',
  'github-copilot',
  'cursor',
  'cline',
  'antigravity',
  'grok',
  'zcode',
  'kimi',
  'minimax-code',
  'dsh',
  'pi',
  'oh-my-pi',
  'hermes',
];

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function fileStem(file) {
  return path.basename(String(file), path.extname(String(file))).replace(/^gh-/, '');
}

async function latestDated(prefix) {
  const names = (await readdir(AGENTS_DIR))
    .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
    .map((name) => ({ name, date: name.slice(prefix.length, -'.json'.length) }))
    .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  if (names.length === 0) throw new Error('agent fixture not found: ' + prefix);
  return path.join(AGENTS_DIR, names[0].name);
}

function frontierMatches(tool, harnesses) {
  const slugs = new Set([
    slug(tool.id),
    slug(tool.name),
    ...(AGENT_ALIASES[tool.id] || []).map(slug),
  ]);
  return harnesses.filter((harness) => {
    if (!harness.logo) return false;
    const keys = [harness.id, harness.label, harness.ecosystem, fileStem(harness.logo)]
      .filter((value) => typeof value === 'string' && value.length > 0)
      .map(slug);
    return keys.some((key) =>
      slugs.has(key) ||
      [...slugs].some((value) => key.startsWith(value + '-') || value.startsWith(key + '-')),
    );
  });
}

function logoFor(tool, harnesses, registryByName) {
  const iconNames = (tool.iconNames || []).filter((name) => registryByName.has(name));
  if (iconNames.length > 0) {
    const entry = registryByName.get(iconNames[0]);
    return {
      available: true,
      source: 'lobehub',
      iconName: iconNames[0],
      iconKind: entry.kind,
      iconLicense: entry.license,
      frontierHarnessId: null,
      frontierLogoFile: null,
      frontierLogoUrl: null,
    };
  }
  const matches = frontierMatches(tool, harnesses);
  if (matches.length > 0) {
    const match = matches[0];
    const file = path.basename(match.logo);
    return {
      available: true,
      source: 'frontierharness',
      iconName: null,
      iconKind: 'agent-raster',
      iconLicense: 'FrontierHarness Eval benchmark asset; nominative use for identifying the harness.',
      frontierHarnessId: match.id,
      frontierLogoFile: file,
      frontierLogoUrl: 'https://models.jixoai.com/agents/logos/' + file,
    };
  }
  return {
    available: false,
    source: null,
    iconName: null,
    iconKind: null,
    iconLicense: null,
    frontierHarnessId: matches[0]?.id ?? null,
    frontierLogoFile: null,
    frontierLogoUrl: null,
  };
}

function compactHarness(harness) {
  if (!harness) return null;
  return {
    id: harness.id,
    label: harness.label,
    version: harness.version ?? null,
    logo: harness.logo ?? null,
    ecosystem: harness.ecosystem ?? null,
    metrics: harness.metrics ?? null,
  };
}

export async function buildAgentsCatalog({ root = ROOT } = {}) {
  const openSpecPath = await latestDated('openspec-tools-');
  const frontierPath = await latestDated('frontierharness-');
  const [openSpecRaw, frontierRaw, registryRaw, schemaRaw] = await Promise.all([
    readFile(openSpecPath),
    readFile(frontierPath),
    readFile(REGISTRY_PATH),
    readFile(SCHEMA_PATH),
  ]);
  const openSpec = JSON.parse(openSpecRaw.toString('utf8'));
  const frontier = JSON.parse(frontierRaw.toString('utf8'));
  const registry = JSON.parse(registryRaw.toString('utf8'));
  const schema = JSON.parse(schemaRaw.toString('utf8'));
  const registryByName = new Map(registry.icons.map((icon) => [icon.iconName, icon]));
  const harnesses = frontier.harnesses || [];
  const harnessById = new Map(harnesses.map((harness) => [harness.id, harness]));
  const harnessByAlias = new Map();
  for (const [toolId, aliases] of Object.entries(AGENT_ALIASES)) {
    for (const alias of aliases) {
      if (!harnessByAlias.has(alias)) harnessByAlias.set(alias, []);
      harnessByAlias.get(alias).push(toolId);
    }
  }
  const logoDirFiles = new Set(await readdir(FRONTIER_LOGOS_DIR).catch(() => []));

  const agents = openSpec.tools.map((tool) => {
    const logo = logoFor(tool, harnesses, registryByName);
    if (logo.frontierLogoFile && !logoDirFiles.has(logo.frontierLogoFile)) {
      logo.available = false;
      logo.source = null;
      logo.frontierLogoUrl = null;
    }
    const directMatches = frontierMatches(tool, harnesses);
    const harness = directMatches[0] || null;
    return {
      id: tool.id,
      name: tool.name,
      displayName: tool.displayName || tool.name,
      skillsDir: tool.skillsDir,
      legacySkillsDirs: tool.legacySkillsDirs || [],
      detectionPaths: tool.detectionPaths || [],
      requiresIdeRestart: tool.requiresIdeRestart === true,
      skillsPath: tool.skillsPath,
      commandsPath: tool.commandsPath,
      logo,
      frontierHarness: compactHarness(harness),
      sources: ['openspec'],
    };
  }).sort((a, b) => compareStrings(a.id, b.id));

  const withLogo = agents.filter((agent) => agent.logo.available);
  const missingLogo = agents.filter((agent) => !agent.logo.available);
  const frontierMatched = agents.filter((agent) => agent.frontierHarness !== null);

  const artifact = {
    $schema: 'https://raw.githubusercontent.com/jixoai/models-json/main/schema/agents.schema.json',
    schemaVersion: '1',
    asOf: openSpec.retrievedAt,
    source: {
      openSpec: {
        repository: openSpec.repository,
        documentationUrl: openSpec.sourceUrl,
        configUrl: openSpec.configSourceUrl,
        license: openSpec.license,
        docsSha256: openSpec.docsSha256,
        configSha256: openSpec.configSha256,
        retrievedAt: openSpec.retrievedAt,
        tools: agents.length,
      },
      frontierHarness: {
        sourceUrl: frontier.sourceUrl,
        summaryUrl: frontier.summaryUrl,
        evalUrl: frontier.evalUrl,
        repository: frontier.repository,
        license: 'Benchmark assets; see upstream repository and site terms.',
        retrievedAt: frontier.retrievedAt,
        harnesses: harnesses.length,
        logos: Object.keys(frontier.logos || {}).length,
        error: frontier.error ?? null,
      },
    },
    retires: openSpec.retired || [],
    counts: {
      total: agents.length,
      withLogo: withLogo.length,
      missingLogo: missingLogo.length,
      frontierHarnessMatched: frontierMatched.length,
      coverage: withLogo.length + '/' + agents.length,
      missingLogoCoverage: missingLogo.length,
    },
    agents,
    logoCoverage: {
      covered: withLogo.length,
      total: agents.length,
      ratio: agents.length > 0 ? withLogo.length / agents.length : 0,
      missing: missingLogo.map((agent) => ({ id: agent.id, name: agent.name })),
    },
    changesSincePrevious: openSpec.changesSincePrevious || { added: [], removed: [] },
  };

  const errors = validate(schema, artifact);
  if (errors.length > 0) {
    throw new Error('agents catalog validation failed:\n' + errors.map((e) => '  ' + e.path + ': ' + e.message).join('\n'));
  }

  const liteAgents = [];
  const seen = new Set();
  for (const id of FRONTIER_AGENT_IDS) {
    const agent = agents.find((entry) => entry.id === id);
    if (!agent || seen.has(agent.id)) continue;
    liteAgents.push(agent);
    seen.add(agent.id);
  }
  const frontierOrdered = [...agents]
    .filter((agent) => agent.frontierHarness?.metrics?.passRate != null)
    .sort((a, b) => {
      const diff = b.frontierHarness.metrics.passRate - a.frontierHarness.metrics.passRate;
      return diff !== 0 ? diff : compareStrings(a.id, b.id);
    });
  for (const agent of frontierOrdered) {
    if (liteAgents.length >= 20) break;
    if (seen.has(agent.id)) continue;
    liteAgents.push(agent);
    seen.add(agent.id);
  }
  liteAgents.length = Math.min(liteAgents.length, 20);

  const liteArtifact = {
    $schema: 'https://raw.githubusercontent.com/jixoai/models-json/main/schema/agents.schema.json',
    schemaVersion: '1',
    asOf: openSpec.retrievedAt,
    kind: 'lite',
    selection: {
      policy: 'frontier-curated-plus-ranked',
      max: 20,
      count: liteAgents.length,
      source: 'dist/agents.json',
    },
    counts: {
      total: liteAgents.length,
      withLogo: liteAgents.filter((agent) => agent.logo.available).length,
      missingLogo: liteAgents.filter((agent) => !agent.logo.available).length,
      coverage: liteAgents.filter((agent) => agent.logo.available).length + '/' + liteAgents.length,
    },
    agents: liteAgents,
  };
  const liteErrors = validate(schema, liteArtifact);
  if (liteErrors.length > 0) {
    throw new Error('agents lite catalog validation failed:\n' + liteErrors.map((e) => '  ' + e.path + ': ' + e.message).join('\n'));
  }

  return {
    artifact,
    liteArtifact,
    text: JSON.stringify(artifact, null, 2) + '\n',
    liteText: JSON.stringify(liteArtifact, null, 2) + '\n',
    openSpecPath,
    frontierPath,
  };
}

export async function writeAgentsCatalog({ root = ROOT } = {}) {
  const result = await buildAgentsCatalog({ root });
  await writeFile(path.join(root, 'dist', 'agents.json'), result.text, 'utf8');
  await writeFile(path.join(root, 'dist', 'agents.lite.json'), result.liteText, 'utf8');
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checked = process.argv.includes('--check');
  buildAgentsCatalog().then(async (result) => {
    if (checked) {
      const existing = await readFile(path.join(ROOT, 'dist', 'agents.json'), 'utf8');
      const existingLite = await readFile(path.join(ROOT, 'dist', 'agents.lite.json'), 'utf8');
      if (existing !== result.text || existingLite !== result.liteText) throw new Error('dist/agents*.json is stale');
      console.log('agents check ok: ' + result.artifact.counts.total + ' agents, logo coverage ' + result.artifact.counts.coverage);
    } else {
      await writeAgentsCatalog();
      console.log('wrote dist/agents.json (' + result.artifact.counts.total + ' agents, logo coverage ' + result.artifact.counts.coverage + ') and dist/agents.lite.json (' + result.liteArtifact.counts.total + ' agents)');
    }
  }).catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
  });
}
