#!/usr/bin/env node
// Generate markdown release notes from built artifacts: counts, source
// revisions (upstream urls + sha256 + bytes), and asset sizes/digests.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256File } from './checksums.mjs';

const KINDS = ['llm', 'realtime', 'image', 'audio', 'embedding', 'systemone', 'video'];

function kindCounts(models) {
  const counts = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
  for (const model of models) {
    if (Object.prototype.hasOwnProperty.call(counts, model.kind)) counts[model.kind] += 1;
  }
  return counts;
}

function pricingStats(models) {
  let baselineMissing = 0;
  let tiered = 0;
  for (const model of models) {
    if (!model.pricing || model.pricing.baseline === null) baselineMissing += 1;
    if (model.pricing && Array.isArray(model.pricing.tiers) && model.pricing.tiers.length > 0) tiered += 1;
  }
  return { baselineMissing, tiered };
}

function escapeCell(value) {
  return String(value).replaceAll('|', '\\|').replaceAll('\r', ' ').replaceAll('\n', ' ');
}

export function buildReleaseNotes({ catalog, lite, agents = null, agentsLite = null, tag, assets = [] }) {
  if (!catalog || !Array.isArray(catalog.models)) throw new Error('catalog is required');
  if (!lite || !Array.isArray(lite.models)) throw new Error('lite catalog is required');
  if (typeof tag !== 'string' || tag === '') throw new Error('tag is required');
  const fullKinds = kindCounts(catalog.models);
  const liteKinds = kindCounts(lite.models);
  const fullPricing = pricingStats(catalog.models);
  const litePricing = pricingStats(lite.models);
  const lines = [];
  lines.push('# models-json ' + tag);
  lines.push('');
  lines.push('Daily-built public catalog snapshot. Schema version: **' + catalog.schemaVersion + '**.');
  lines.push('');
  lines.push('## Counts');
  lines.push('');
  lines.push('| Artifact | Providers | Models | Baseline missing | Tiered |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  lines.push(
    '| Full (`models.json`) | ' + catalog.providers.length + ' | ' + catalog.models.length + ' | ' +
    fullPricing.baselineMissing + ' | ' + fullPricing.tiered + ' |',
  );
  lines.push(
    '| Lite (`models.lite.json`) | ' + lite.providers.length + ' | ' + lite.models.length + ' | ' +
    litePricing.baselineMissing + ' | ' + litePricing.tiered + ' |',
  );
  lines.push('');
  lines.push('- Full kinds: ' + JSON.stringify(fullKinds));
  lines.push('- Lite kinds: ' + JSON.stringify(liteKinds));
  if (lite.selection.policy === 'top-per-provider') {
    lines.push(
      '- Lite selection: policy `' + lite.selection.policy + '`, asOf `' + lite.asOf +
      '`, top ' + lite.selection.topPerProvider + ' per provider (' +
      lite.selection.counts.excludedNoDate + ' undated rows excluded, ' +
      lite.selection.counts.excludedFuture + ' future-dated rows excluded, ' +
      lite.selection.counts.excludedBeyondTop + ' beyond top excluded), ' +
      lite.selection.mainstreamProviders.length + ' curated registry providers',
    );
  } else {
    lines.push(
      '- Lite selection: policy `' + lite.selection.policy + '`, asOf `' + lite.asOf + '`, cutoff `' +
      lite.selection.cutoffDate + '`, window ' + lite.selection.windowMonths + ' months, ' +
      lite.selection.mainstreamProviders.length + ' mainstream providers',
    );
  }
  lines.push('- CSV: `models.csv` ' + catalog.models.length + ' rows, `models.lite.csv` ' + lite.models.length + ' rows');
  if (agents) {
    const coverage = agents.counts?.coverage || (agents.counts?.withLogo + '/' + agents.counts?.total);
    lines.push('- Agents: `agents.json` ' + agents.counts.total + ' OpenSpec agents, logo coverage **' + coverage + '**, ' + agents.counts.missingLogo + ' missing');
    const added = agents.changesSincePrevious?.added || [];
    const removed = agents.changesSincePrevious?.removed || [];
    if (added.length > 0 || removed.length > 0) {
      lines.push('- OpenSpec agent list changes: added ' + (added.length ? added.join(', ') : 'none') + '; removed ' + (removed.length ? removed.join(', ') : 'none'));
    }
    if (agents.logoCoverage?.missing?.length > 0) {
      lines.push('- Missing agent logos: ' + agents.logoCoverage.missing.map((entry) => entry.id).join(', '));
    }
  }
  if (agentsLite) {
    lines.push('- Agents lite: `agents.lite.json` ' + agentsLite.counts.total + ' frontier agents, logo coverage ' + agentsLite.counts.coverage);
  }
  lines.push('');
  lines.push('## Source revisions');
  lines.push('');
  lines.push('| Source | Status | SHA-256 | Bytes | URL |');
  lines.push('| --- | --- | --- | ---: | --- |');
  for (const source of catalog.sources) {
    lines.push(
      '| ' + escapeCell(source.id) + ' | ' + escapeCell(source.status) + ' | ' +
      (source.sha256 ? '`' + escapeCell(source.sha256) + '`' : '-') + ' | ' +
      (typeof source.bytes === 'number' ? source.bytes : '-') + ' | ' + escapeCell(source.url) + ' |',
    );
  }
  if (assets.length > 0) {
    lines.push('');
    lines.push('## Assets');
    lines.push('');
    lines.push('| Asset | Bytes | SHA-256 |');
    lines.push('| --- | ---: | --- |');
    for (const asset of assets) {
      lines.push(
        '| ' + escapeCell(asset.name) + ' | ' + asset.bytes + ' | `' + escapeCell(asset.sha256) + '` |',
      );
    }
  }
  lines.push('');
  lines.push('Assets include the full and lite JSON/CSV artifacts, agent catalogs (`agents.json`, `agents.lite.json`), schemas, transparent icon packs (`models-json-icons-svg.zip`, `models-json-icons-webp.zip`), and `SHA256SUMS.txt`.');
  lines.push('');
  return lines.join('\n');
}

export async function collectReleaseAssets(directory) {
  const names = (await readdir(directory)).filter((name) => name !== 'SHA256SUMS.txt').sort();
  const assets = [];
  for (const name of names) {
    const filePath = path.join(directory, name);
    const bytes = await readFile(filePath);
    assets.push({
      name,
      bytes: bytes.length,
      sha256: await sha256File(filePath),
    });
  }
  return assets;
}

function parseArgs(argv) {
  const defaults = {
    catalog: path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'dist', 'models.json'),
    lite: path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'dist', 'models.lite.json'),
    agents: path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'dist', 'agents.json'),
    agentsLite: path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'dist', 'agents.lite.json'),
    tag: null,
    releaseDir: null,
    out: null,
    help: false,
  };
  const args = { ...defaults };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--catalog' || arg === '--lite' || arg === '--agents' || arg === '--agents-lite' || arg === '--tag' || arg === '--release-dir' || arg === '--out') {
      index += 1;
      if (!argv[index]) throw new Error(arg + ' requires a value');
      const key = {
        '--catalog': 'catalog',
        '--lite': 'lite',
        '--agents': 'agents',
        '--agents-lite': 'agentsLite',
        '--tag': 'tag',
        '--release-dir': 'releaseDir',
        '--out': 'out',
      }[arg];
      args[key] = arg === '--tag' ? argv[index] : path.resolve(argv[index]);
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'Usage: node scripts/release-notes.mjs --tag <tag> [--catalog <path>] [--lite <path>] ' +
      '[--agents <path>] [--agents-lite <path>] [--release-dir <dir>] [--out <path>]',
    );
    return;
  }
  if (!args.tag) throw new Error('--tag is required');
  const catalog = JSON.parse(await readFile(args.catalog, 'utf8'));
  const lite = JSON.parse(await readFile(args.lite, 'utf8'));
  const agents = args.agents ? JSON.parse(await readFile(args.agents, 'utf8').catch(() => 'null')) : null;
  const agentsLite = args.agentsLite ? JSON.parse(await readFile(args.agentsLite, 'utf8').catch(() => 'null')) : null;
  const assets = args.releaseDir ? await collectReleaseAssets(args.releaseDir) : [];
  const notes = buildReleaseNotes({ catalog, lite, agents, agentsLite, tag: args.tag, assets });
  if (args.out) await writeFile(args.out, notes, 'utf8');
  else process.stdout.write(notes);
}

const invokedDirectly = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('release-notes failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
