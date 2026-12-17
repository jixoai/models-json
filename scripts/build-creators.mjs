#!/usr/bin/env node
// Build the additive creator-only DeepSeek artifact from committed fixtures.
//
// The official DeepSeek pricing page is the only price source. models.dev
// supplies identity (canonical_model_id), parameters and the official provider
// anchor; its cost fields are intentionally absent from the fixture and are
// never read. The output is a pure function of the fixture bytes and this code:
// no network, no wall-clock timestamps.
//
// The existing dist/models.json and dist/models.lite.json pipelines are not
// touched.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './lib/json-schema-lite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(ROOT, 'dist', 'creators', 'deepseek.json');
const SCHEMA_PATH = path.join(ROOT, 'schema', 'creator', 'v1', 'deepseek.schema.json');
const OFFICIAL_FACTS_FIXTURE = path.join(
  ROOT,
  'fixtures',
  'creators',
  'deepseek',
  'deepseek-pricing-facts-2026-12-17.json',
);
const MODELS_DEV_FIXTURE = path.join(
  ROOT,
  'fixtures',
  'creators',
  'deepseek',
  'models-dev-deepseek-2026-12-17.json',
);
const CATALOG_SCAN_FIXTURE = path.join(
  ROOT,
  'fixtures',
  'creators',
  'deepseek',
  'catalog-scan-2026-12-17.json',
);

const SCHEMA_URL =
  'https://raw.githubusercontent.com/jixoai/models-json/main/schema/creator/v1/deepseek.schema.json';
const OFFICIAL_URL = 'https://api-docs.deepseek.com/quick_start/pricing';
const MODELS_DEV_URL = 'https://models.dev/api.json?type=all';
const RETRIEVED_AT = '2026-12-17';
const EXPECTED_MODEL_IDS = ['deepseek-flash', 'deepseek-v4-pro'];
const EXPECTED_CANONICAL_IDS = {
  'deepseek-flash': 'deepseek/deepseek-v4.1-flash-1214',
  'deepseek-v4-pro': 'deepseek/deepseek-v4-pro-0813',
};
const EXPECTED_ALIASES = {
  'deepseek-flash': ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'],
  'deepseek-v4-pro': [],
};
const EXPECTED_CONTEXT_WINDOW = 1048576;
const EXPECTED_MAX_OUTPUT = 393216;
const EXPECTED_OFFICIAL_PAGE_SHA256 =
  '010e213044832f0eda419b594529e3e6562dc0751e433dee488c6f658c069ae2';
const EXPECTED_OFFICIAL_PAGE_BYTES = 29608;
const EXPECTED_VERSIONS = {
  'deepseek-flash': 'DeepSeek-V4.1-Flash-1214',
  'deepseek-v4-pro': 'DeepSeek-V4-Pro-0813',
};
const EXPECTED_PEAK_WINDOW = {
  timezone: 'UTC',
  days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
  ranges: [
    { start: '01:00', end: '04:00' },
    { start: '06:00', end: '10:00' },
  ],
  excludes: 'Chinese public holidays',
};

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(label + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

function assertDeepEqual(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(label + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

/**
 * Validate the minimal official-pricing facts fixture. The fixture records
 * values and the source reference only; no page markup or full page text is
 * stored or redistributed.
 */
export function validateOfficialFacts(facts) {
  if (!facts || typeof facts !== 'object') throw new Error('official facts fixture is missing');
  assertEqual(facts.sourceUrl, OFFICIAL_URL, 'official sourceUrl');
  assertEqual(facts.retrievedAt, RETRIEVED_AT, 'official retrievedAt');
  if (!/^[a-f0-9]{64}$/.test(facts.officialPageSha256)) {
    throw new Error('official facts fixture is missing the page sha256');
  }
  if (!Number.isInteger(facts.officialPageBytes) || facts.officialPageBytes <= 0) {
    throw new Error('official facts fixture is missing the page byte count');
  }
  assertEqual(facts.officialPageSha256, EXPECTED_OFFICIAL_PAGE_SHA256, 'official page sha256');
  assertEqual(facts.officialPageBytes, EXPECTED_OFFICIAL_PAGE_BYTES, 'official page bytes');
  assertEqual(facts.currency, 'USD', 'currency');
  assertEqual(facts.contextWindow, EXPECTED_CONTEXT_WINDOW, 'contextWindow');
  assertEqual(facts.maxOutput, EXPECTED_MAX_OUTPUT, 'maxOutput');
  if (typeof facts.currencyAssumption !== 'string' || facts.currencyAssumption.length === 0) {
    throw new Error('official facts fixture is missing currencyAssumption');
  }
  const contextM = Number(String(facts.officialLabels?.context).match(/^(\d+)M$/)?.[1]);
  if (!Number.isFinite(contextM) || contextM * 1024 * 1024 !== facts.contextWindow) {
    throw new Error('official context label does not match the fact value');
  }
  const outputK = Number(String(facts.officialLabels?.maxOutput).match(/(\d+)K/)?.[1]);
  if (!Number.isFinite(outputK) || outputK * 1024 !== facts.maxOutput) {
    throw new Error('official max-output label does not match the fact value');
  }

  const policy = facts.peakPolicy;
  if (!policy || typeof policy !== 'object') {
    throw new Error('official facts fixture is missing the peak window');
  }
  assertEqual(policy.timezone, EXPECTED_PEAK_WINDOW.timezone, 'peak timezone');
  assertDeepEqual(policy.days, EXPECTED_PEAK_WINDOW.days, 'peak days');
  assertDeepEqual(policy.ranges, EXPECTED_PEAK_WINDOW.ranges, 'peak ranges');
  assertEqual(policy.excludes, EXPECTED_PEAK_WINDOW.excludes, 'peak holiday exclusion');

  const modelIds = (facts.models || []).map((model) => model.id).sort();
  assertDeepEqual(modelIds, EXPECTED_MODEL_IDS.slice().sort(), 'official model ids');
  for (const model of facts.models) {
    assertEqual(model.version, EXPECTED_VERSIONS[model.id], 'official version ' + model.id);
    if (typeof model.vision !== 'boolean') {
      throw new Error('official vision flag missing for ' + model.id);
    }
    assertEqual(model.jsonOutput, true, 'official Json Output ' + model.id);
    assertEqual(model.toolCalls, true, 'official Tool Calls ' + model.id);
    for (const category of ['cacheHit', 'input', 'output']) {
      const line = model.prices?.[category];
      if (!line) throw new Error('official prices missing for ' + model.id + ' ' + category);
      for (const tier of ['offPeak', 'peak']) {
        if (!Number.isFinite(line[tier]) || line[tier] < 0) {
          throw new Error(
            'official price is not a non-negative number for ' + model.id + ' ' + category + ' ' + tier,
          );
        }
      }
      if (Math.abs(line.peak - line.offPeak * 2) > 1e-9) {
        throw new Error('official peak price is not 2x off-peak for ' + model.id + ' ' + category);
      }
    }
  }
  return facts;
}

function groupModelsDevModels(modelsDev) {
  if (!modelsDev || !modelsDev.provider || modelsDev.provider.id !== 'deepseek') {
    throw new Error('models.dev fixture must contain the deepseek provider');
  }
  const groups = new Map();
  for (const [id, model] of Object.entries(modelsDev.models || {})) {
    const canonicalId = model.canonical_model_id;
    if (typeof canonicalId !== 'string' || !canonicalId.startsWith('deepseek/')) {
      throw new Error('models.dev model ' + id + ' has no deepseek canonical_model_id');
    }
    if (!groups.has(canonicalId)) groups.set(canonicalId, []);
    groups.get(canonicalId).push({ ...model, id });
  }
  return groups;
}

function buildModel(canonicalId, rows, officialModel, provenance) {
  const activeRows = rows.filter((model) => model.status !== 'deprecated');
  if (activeRows.length !== 1) {
    throw new Error('canonical group ' + canonicalId + ' must have exactly one active row');
  }
  const active = activeRows[0];
  const aliases = rows
    .filter((model) => model.status === 'deprecated')
    .map((model) => model.id)
    .sort();
  assertEqual(active.id, officialModel.id, 'active model id');
  assertEqual(active.canonical_model_id, canonicalId, 'canonical id');
  assertEqual(active.limit.context, officialModel.contextWindow, 'contextWindow');
  assertEqual(active.limit.output, officialModel.maxOutput, 'maxOutput');
  assertEqual(active.limit.context, EXPECTED_CONTEXT_WINDOW, 'expected contextWindow');
  assertEqual(active.limit.output, EXPECTED_MAX_OUTPUT, 'expected maxOutput');

  const hasImage = (active.modalities?.input || []).includes('image');
  assertEqual(officialModel.vision, hasImage, 'official vision flag vs models.dev image modality');
  assertEqual(officialModel.jsonOutput, active.structured_output === true, 'official Json Output');
  assertEqual(officialModel.toolCalls, active.tool_call === true, 'official Tool Calls');

  const baseline = {
    input: officialModel.prices.input.offPeak,
    output: officialModel.prices.output.offPeak,
    cacheRead: officialModel.prices.cacheHit.offPeak,
    cacheWrite: null,
  };
  const peak = {
    input: officialModel.prices.input.peak,
    output: officialModel.prices.output.peak,
    cacheRead: officialModel.prices.cacheHit.peak,
    cacheWrite: null,
  };

  const capabilities = {
    modalities: {
      input: active.modalities.input.slice(),
      output: active.modalities.output.slice(),
    },
    contextWindow: active.limit.context,
    maxOutput: active.limit.output,
    vision: officialModel.vision,
    reasoning: active.reasoning === true,
    toolCall: active.tool_call === true,
    structuredOutput: active.structured_output === true,
    attachment: active.attachment === true,
    temperature: active.temperature === true,
    openWeights: active.open_weights === true,
    ...(active.knowledge ? { knowledgeCutoff: active.knowledge } : {}),
    releaseDate: active.release_date,
    lastUpdated: active.last_updated,
    source: 'deepseek-official+models.dev',
    sourceUrl: OFFICIAL_URL,
    retrievedAt: RETRIEVED_AT,
    sha256: provenance.official.sha256,
  };

  const pricing = {
    currency: 'USD',
    unit: 'per_1m_tokens',
    baseline,
    timeTiers: [
      {
        id: 'off-peak',
        default: true,
        multiplier: 1,
        prices: baseline,
      },
      {
        id: 'peak',
        default: false,
        multiplier: 2,
        prices: peak,
        window: provenance.peakPolicy,
      },
    ],
    source: 'deepseek-official',
    sourceUrl: OFFICIAL_URL,
    retrievedAt: RETRIEVED_AT,
    sha256: provenance.official.sha256,
  };

  return {
    id: active.id,
    canonicalId,
    displayName: active.name,
    version: officialModel.version,
    aliases,
    family: active.family,
    kind: 'llm',
    subcategories: ['chat', 'reasoning', ...(officialModel.vision ? ['vision'] : [])],
    status: 'active',
    capabilities,
    pricing,
    identitySource: provenance.modelsDev,
  };
}

/**
 * Build the artifact object from fixture text and the digests of the exact
 * fixture bytes. Pure and deterministic.
 */
export function buildDeepSeekArtifact({
  officialFacts,
  modelsDev,
  modelsDevSha256,
  modelsDevBytes,
  catalogScan,
}) {
  const facts = validateOfficialFacts(officialFacts);
  const groups = groupModelsDevModels(modelsDev);
  const officialById = new Map(
    facts.models.map((model) => [
      model.id,
      { ...model, contextWindow: facts.contextWindow, maxOutput: facts.maxOutput },
    ]),
  );
  assertEqual(facts.models.length, 2, 'official model count');

  const provenance = {
    official: {
      sourceId: 'deepseek-pricing',
      url: OFFICIAL_URL,
      retrievedAt: RETRIEVED_AT,
      sha256: facts.officialPageSha256,
      bytes: facts.officialPageBytes,
    },
    modelsDev: {
      sourceId: 'models.dev',
      url: MODELS_DEV_URL,
      retrievedAt: RETRIEVED_AT,
      sha256: modelsDevSha256,
      bytes: modelsDevBytes,
    },
    peakPolicy: facts.peakPolicy,
  };

  const models = [];
  for (const [canonicalId, rows] of groups) {
    const active = rows.find((model) => model.status !== 'deprecated');
    if (!active || !EXPECTED_MODEL_IDS.includes(active.id)) continue;
    const officialModel = officialById.get(active.id);
    if (!officialModel) throw new Error('official page has no column for ' + active.id);
    models.push(buildModel(canonicalId, rows, officialModel, provenance));
  }
  models.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  assertEqual(models.length, 2, 'creator model count');

  const catalogScanData = catalogScan;
  if (!catalogScanData || catalogScanData.catalogCommit === undefined) {
    throw new Error('catalog-scan fixture is missing or incomplete');
  }

  const providers = [
    {
      id: modelsDev.provider.id,
      name: modelsDev.provider.name,
      official: true,
      api: modelsDev.provider.api,
      doc: modelsDev.provider.doc,
      npm: modelsDev.provider.npm,
      env: modelsDev.provider.env.slice(),
    },
  ];
  assertEqual(providers.length, 1, 'provider count');
  assertEqual(providers.filter((provider) => !provider.official).length, 0, 'third-party providers');

  const aliasesFolded = models.reduce((count, model) => count + model.aliases.length, 0);

  const artifact = {
    $schema: SCHEMA_URL,
    schemaVersion: '1',
    asOf: RETRIEVED_AT,
    creator: {
      id: 'deepseek',
      name: 'DeepSeek',
      iconName: 'deepseek',
      officialProvider: 'deepseek',
      homepage: 'https://www.deepseek.com/',
      pricingUrl: OFFICIAL_URL,
      docsUrl: 'https://api-docs.deepseek.com/',
    },
    currencyAssumption: facts.currencyAssumption,
    icons: {
      iconName: 'deepseek',
      formats: ['svg', 'png', 'webp'],
      avif: 'experimental',
      providerLogoFallback: false,
      note: 'Creator mark only. No provider logo fallback. Not wired into site UI in this slice; AVIF is not a P0 requirement.',
    },
    providers,
    models,
    sources: [
      {
        id: 'deepseek-pricing',
        kind: 'official-pricing',
        url: OFFICIAL_URL,
        retrievedAt: RETRIEVED_AT,
        sha256: facts.officialPageSha256,
        bytes: facts.officialPageBytes,
        license:
          'DeepSeek API Docs. Only factual values (prices, limits, peak window) are recorded with the source URL; the page text is not included or redistributed. Upstream terms continue to apply.',
      },
      {
        id: 'models.dev',
        kind: 'identity-and-parameters',
        url: MODELS_DEV_URL,
        retrievedAt: RETRIEVED_AT,
        sha256: modelsDevSha256,
        bytes: modelsDevBytes,
        sourceSha256: modelsDev.sourceSha256,
        sourceBytes: modelsDev.sourceBytes,
        license: 'MIT',
        licenseUrl: 'https://github.com/anomalyco/models.dev/blob/dev/LICENSE',
      },
    ],
    audit: {
      artifact: {
        activeModels: models.length,
        providers: providers.length,
        thirdPartyProviders: 0,
        aliasesFolded,
      },
      catalogSnapshot: {
        catalogCommit: catalogScan.catalogCommit,
        catalogAsOf: catalogScan.catalogAsOf,
        catalogModels: catalogScan.catalogModels,
        catalogProviders: catalogScan.catalogProviders,
        deepseekRows: catalogScan.deepseekRows,
        deepseekProviders: catalogScan.deepseekProviders,
        officialRows: catalogScan.officialRows,
        thirdPartyRowsDropped: catalogScan.thirdPartyRowsDropped,
        thirdPartyProvidersDropped: catalogScan.thirdPartyProvidersDropped,
        canonicalIds: catalogScan.canonicalIds,
      },
    },
  };

  return artifact;
}

/**
 * Schema validation plus the invariants the schema cannot express.
 * Returns an array of {path, message}; empty means valid.
 */
export function validateCreatorArtifact(artifact, schema) {
  const errors = validate(schema, artifact);
  const push = (path, message) => errors.push({ path, message });

  if (artifact.providers.length !== 1 || artifact.providers[0].id !== 'deepseek') {
    push('/providers', 'must contain exactly the official deepseek provider');
  }
  if (artifact.providers.some((provider) => provider.official !== true)) {
    push('/providers', 'third-party providers are not allowed');
  }
  const modelIds = artifact.models.map((model) => model.id).sort();
  assertArrayEqual(modelIds, EXPECTED_MODEL_IDS.slice().sort(), '/models', 'model ids', push);

  for (const model of artifact.models) {
    const expectedAliases = EXPECTED_ALIASES[model.id];
    if (!expectedAliases) {
      push('/models/' + model.id, 'unexpected model id');
      continue;
    }
    assertArrayEqual(model.aliases, expectedAliases, '/models/' + model.id + '/aliases', 'aliases', push);
    if (model.aliases.includes(model.id)) {
      push('/models/' + model.id + '/aliases', 'active model id must not be an alias');
    }
    if (model.canonicalId !== EXPECTED_CANONICAL_IDS[model.id]) {
      push('/models/' + model.id + '/canonicalId', 'canonical id mismatch');
    }
    if (model.status !== 'active') push('/models/' + model.id + '/status', 'must be active');
    if (model.capabilities.contextWindow !== EXPECTED_CONTEXT_WINDOW) {
      push('/models/' + model.id + '/capabilities/contextWindow', 'context window mismatch');
    }
    if (model.capabilities.maxOutput !== EXPECTED_MAX_OUTPUT) {
      push('/models/' + model.id + '/capabilities/maxOutput', 'max output mismatch');
    }
    const imageModality = model.capabilities.modalities.input.includes('image');
    if (imageModality !== model.capabilities.vision) {
      push('/models/' + model.id + '/capabilities/vision', 'vision must match the image input modality');
    }
    if (model.id === 'deepseek-flash' && model.capabilities.vision !== true) {
      push('/models/deepseek-flash/capabilities/vision', 'flash must support vision');
    }
    if (model.id === 'deepseek-v4-pro' && model.capabilities.vision !== false) {
      push('/models/deepseek-v4-pro/capabilities/vision', 'pro must not claim vision');
    }

    const tiers = model.pricing.timeTiers;
    assertArrayEqual(
      tiers.map((tier) => tier.id),
      ['off-peak', 'peak'],
      '/models/' + model.id + '/pricing/timeTiers',
      'time tier ids',
      push,
    );
    const offPeak = tiers.find((tier) => tier.id === 'off-peak');
    const peak = tiers.find((tier) => tier.id === 'peak');
    if (offPeak && peak) {
      if (JSON.stringify(offPeak.prices) !== JSON.stringify(model.pricing.baseline)) {
        push('/models/' + model.id + '/pricing/baseline', 'baseline must equal the off-peak tier');
      }
      for (const key of ['input', 'output', 'cacheRead']) {
        const expected = offPeak.prices[key] * 2;
        if (Math.abs(peak.prices[key] - expected) > 1e-9) {
          push('/models/' + model.id + '/pricing/timeTiers/1/prices/' + key, 'peak must be 2x off-peak');
        }
      }
      if (peak.prices.cacheWrite !== null) {
        push('/models/' + model.id + '/pricing/timeTiers/1/prices/cacheWrite', 'cache write is not published');
      }
      const peakWindow = peak.window;
      for (const key of ['timezone', 'days', 'ranges', 'excludes']) {
        if (JSON.stringify(peakWindow?.[key]) !== JSON.stringify(EXPECTED_PEAK_WINDOW[key])) {
          push(
            '/models/' + model.id + '/pricing/timeTiers/1/window/' + key,
            'peak window must match the official UTC weekday window',
          );
        }
      }
    }
    for (const section of ['capabilities', 'pricing']) {
      const value = model[section];
      if (value.sourceUrl !== OFFICIAL_URL) {
        push('/models/' + model.id + '/' + section + '/sourceUrl', 'must point at the official pricing page');
      }
      if (value.retrievedAt !== RETRIEVED_AT) {
        push('/models/' + model.id + '/' + section + '/retrievedAt', 'unexpected retrieval date');
      }
      if (!/^[a-f0-9]{64}$/.test(value.sha256)) {
        push('/models/' + model.id + '/' + section + '/sha256', 'missing source sha256');
      }
    }
  }

  const sourceIds = artifact.sources.map((source) => source.id).sort();
  assertArrayEqual(
    sourceIds,
    ['deepseek-pricing', 'models.dev'],
    '/sources',
    'source ids',
    push,
  );
  const officialSource = artifact.sources.find((source) => source.id === 'deepseek-pricing');
  const modelsDevSource = artifact.sources.find((source) => source.id === 'models.dev');
  if (officialSource && officialSource.url !== OFFICIAL_URL) {
    push('/sources/deepseek-pricing/url', 'official source URL mismatch');
  }
  if (modelsDevSource && modelsDevSource.url !== MODELS_DEV_URL) {
    push('/sources/models.dev/url', 'models.dev source URL mismatch');
  }
  for (const model of artifact.models) {
    if (officialSource && model.pricing.sha256 !== officialSource.sha256) {
      push('/models/' + model.id + '/pricing/sha256', 'must match the official fixture digest');
    }
    if (officialSource && model.capabilities.sha256 !== officialSource.sha256) {
      push('/models/' + model.id + '/capabilities/sha256', 'must match the official fixture digest');
    }
    if (modelsDevSource && model.identitySource.sha256 !== modelsDevSource.sha256) {
      push('/models/' + model.id + '/identitySource/sha256', 'must match the models.dev fixture digest');
    }
  }

  if (artifact.audit.artifact.activeModels !== artifact.models.length) {
    push('/audit/artifact/activeModels', 'audit does not match model count');
  }
  if (artifact.audit.artifact.aliasesFolded !== artifact.models.reduce((sum, model) => sum + model.aliases.length, 0)) {
    push('/audit/artifact/aliasesFolded', 'audit does not match alias count');
  }
  if (artifact.audit.artifact.thirdPartyProviders !== 0) {
    push('/audit/artifact/thirdPartyProviders', 'must be zero');
  }
  return errors;
}

function assertArrayEqual(actual, expected, pathLabel, label, push) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    push(pathLabel, label + ' mismatch: ' + JSON.stringify(actual));
  }
}

export function renderCreatorArtifact(artifact) {
  return JSON.stringify(artifact, null, 2) + '\n';
}

/**
 * Read fixtures, build, validate, and return the exact bytes.
 */
export async function buildCreatorArtifact({ root = ROOT } = {}) {
  const officialPath = path.join(root, path.relative(ROOT, OFFICIAL_FACTS_FIXTURE));
  const modelsDevPath = path.join(root, path.relative(ROOT, MODELS_DEV_FIXTURE));
  const catalogScanPath = path.join(root, path.relative(ROOT, CATALOG_SCAN_FIXTURE));
  const schemaPath = path.join(root, path.relative(ROOT, SCHEMA_PATH));
  const [officialRaw, modelsDevRaw, catalogScanRaw, schemaText] = await Promise.all([
    readFile(officialPath),
    readFile(modelsDevPath),
    readFile(catalogScanPath),
    readFile(schemaPath, 'utf8'),
  ]);
  const officialFacts = JSON.parse(officialRaw.toString('utf8'));
  const modelsDev = JSON.parse(modelsDevRaw.toString('utf8'));
  const catalogScan = JSON.parse(catalogScanRaw.toString('utf8'));
  const schema = JSON.parse(schemaText);
  const artifact = buildDeepSeekArtifact({
    officialFacts,
    modelsDev,
    modelsDevSha256: createHash('sha256').update(modelsDevRaw).digest('hex'),
    modelsDevBytes: modelsDevRaw.length,
    catalogScan,
  });
  const errors = validateCreatorArtifact(artifact, schema);
  if (errors.length > 0) {
    throw new Error(
      'creator artifact validation failed:\n' +
        errors.map((error) => '  ' + (error.path || '/') + ': ' + error.message).join('\n'),
    );
  }
  return { artifact, text: renderCreatorArtifact(artifact), schema };
}

function parseArgs(argv) {
  const args = { check: false, out: DEFAULT_OUT, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--check') {
      args.check = true;
    } else if (arg === '--out') {
      index += 1;
      if (!argv[index]) throw new Error('--out requires a path');
      args.out = path.resolve(argv[index]);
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
    console.log('Usage: node scripts/build-creators.mjs [--check] [--out <path>]');
    return;
  }
  const { artifact, text } = await buildCreatorArtifact();
  if (args.check) {
    let committed;
    try {
      committed = await readFile(args.out, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        console.error('check failed: ' + args.out + ' does not exist');
        process.exitCode = 1;
        return;
      }
      throw error;
    }
    if (committed !== text) {
      console.error('check failed: ' + args.out + ' differs from a build of the committed fixtures');
      process.exitCode = 1;
      return;
    }
    console.error(
      'check ok: ' +
        args.out +
        ' (' +
        artifact.audit.artifact.activeModels +
        ' models, ' +
        artifact.audit.artifact.providers +
        ' provider, official sha256 ' +
        artifact.sources.find((source) => source.id === 'deepseek-pricing').sha256.slice(0, 12) +
        ')',
    );
    return;
  }
  await mkdir(path.dirname(args.out), { recursive: true });
  await writeFile(args.out, text, 'utf8');
  console.error(
    'wrote ' +
      args.out +
      ' (' +
      artifact.audit.artifact.activeModels +
      ' active models, ' +
      artifact.audit.artifact.providers +
      ' provider, ' +
      artifact.audit.artifact.thirdPartyProviders +
      ' third-party providers, ' +
      artifact.audit.artifact.aliasesFolded +
      ' aliases)',
  );
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('creator build failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
