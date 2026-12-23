// Site v2 data built from the creator-only catalog.
//
// Tuple fields: [provider, id, displayName, kind, vendor, iconName].
// provider is the creator's official API provider id; vendor and iconName are
// the creator, independent of the provider. No deployer/reseller provider is
// present because the input is dist/creators/catalog.json.

import { execFileSync } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCatalogMeta,
  buildDetailChunks,
  buildSearchIndex,
  payloadSizes,
} from "./build-site.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CREATOR_SOURCE = "dist/creators/catalog.json";
const RELEASE_FILES = [
  ["models.json", "dist/models.json"],
  ["models.lite.json", "dist/models.lite.json"],
  ["models.csv", "dist/models.csv"],
  ["models.lite.csv", "dist/models.lite.csv"],
  ["models.csv.columns.json", "dist/models.csv.columns.json"],
  ["models-catalog.schema.json", "schema/v1/models-catalog.schema.json"],
  ["patch.schema.json", "schema/v1/patch.schema.json"],
  ["agents.json", "dist/agents.json"],
  ["agents.lite.json", "dist/agents.lite.json"],
  ["agents.schema.json", "schema/agents.schema.json"],
];

/** Release asset sizes plus the catalog/dist last-changed timestamp. */
export async function buildReleaseInfo(root = ROOT, asOf = "") {
  const assets = [];
  for (const [name, relative] of RELEASE_FILES) {
    try {
      const info = await stat(path.join(root, relative));
      assets.push({ name, bytes: info.size });
    } catch {
      // An optional release artifact may be absent in a reduced checkout.
    }
  }
  let updatedAt = asOf ? asOf + "T00:00:00.000Z" : "";
  try {
    const gitDate = execFileSync(
      "git",
      ["log", "-1", "--format=%cI", "--", "dist/models.json"],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    if (gitDate) updatedAt = gitDate;
  } catch {
    // Keep the snapshot-date fallback outside a git checkout.
  }
  return { updatedAt, assets };
}

export function buildSearchNames(searchIndex) {
  const models = searchIndex.models.map((model) => [
    model.provider,
    model.id,
    model.displayName,
    model.kind,
    model.vendor ?? null,
    model.iconName ?? null,
  ]);
  return {
    schemaVersion: 1,
    source: searchIndex.source ?? "dist/models.json",
    count: models.length,
    models,
  };
}

export function searchNamesText(searchIndex) {
  return JSON.stringify(buildSearchNames(searchIndex));
}

/**
 * Project the creator-only catalog into the same model/provider shape the
 * site data builders consume. vendor and iconName stay on every model, so the
 * tuple and detail shards carry the creator through to the UI.
 */
export function buildCreatorSiteCatalog(creatorCatalog) {
  const models = creatorCatalog.creators.flatMap((creator) =>
    creator.models.map((model) => ({
      provider: model.provider,
      id: model.id,
      displayName: model.displayName,
      family: model.family,
      kind: model.kind,
      subcategories: model.subcategories,
      capabilities: model.capabilities,
      pricing: {
        currency: model.pricing.currency,
        unit: model.pricing.unit,
        baseline: model.pricing.baseline,
        tiers: model.pricing.tiers,
        timeTiers: model.pricing.timeTiers,
        source: model.pricing.source,
        sourceUrl: model.pricing.sourceUrl,
        status: model.pricing.status,
      },
      sources: model.sources,
      vendor: model.vendor,
      iconName: model.iconName,
      creator: model.creator,
      ...(typeof model.avgCacheHitRatePct === 'number'
        ? { avgCacheHitRatePct: model.avgCacheHitRatePct }
        : {}),
    })),
  );
  return {
    schemaVersion: creatorCatalog.schemaVersion,
    sources: creatorCatalog.sources,
    taxonomy: creatorCatalog.taxonomy,
    providers: creatorCatalog.providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      api: provider.api,
      doc: provider.doc,
      npm: provider.npm,
      env: provider.env,
    })),
    models,
  };
}

function creatorSelection(creatorCatalog, models, providers) {
  return {
    policy: creatorCatalog.policy.name,
    windowMonths: null,
    cutoffDate: null,
    mainstreamConfig: "config/creators.json",
    mainstreamProviders: providers.map((provider) => provider.id).slice().sort(),
    creators: creatorCatalog.creators.length,
    creatorsWithActiveModels: creatorCatalog.audit.creatorsWithActiveModels,
    creatorModels: models.length,
    creatorProviders: providers.length,
    thirdPartyProviders: creatorCatalog.audit.thirdPartyProviders,
    provenance: CREATOR_SOURCE,
  };
}

/**
 * Build the complete site-v2 data payload from the creator-only catalog:
 * search index, 32 detail shards, catalog metadata and the compact name index.
 * The shape matches buildSiteData so the existing site components do not need
 * a separate data path; only the values are creator-scoped.
 */
export function buildCreatorSiteData(creatorCatalog, options = {}) {
  const shardCount = options.shardCount ?? 32;
  const catalog = buildCreatorSiteCatalog(creatorCatalog);
  const searchIndex = buildSearchIndex(catalog, CREATOR_SOURCE);
  const searchText = JSON.stringify(searchIndex);
  const chunks = buildDetailChunks(catalog, shardCount);
  const chunkTexts = chunks.map((chunk) => JSON.stringify(chunk));
  const payloads = payloadSizes(searchText, chunkTexts);
  const selection = creatorSelection(creatorCatalog, catalog.models, catalog.providers);
  const liteView = {
    asOf: creatorCatalog.asOf,
    selection,
    models: catalog.models,
    providers: catalog.providers,
  };

  let meta;
  let metaText = "";
  for (let pass = 0; pass < 4; pass += 1) {
    meta = buildCatalogMeta(catalog, liteView, {
      shardCount,
      payloads,
      generatedFrom: CREATOR_SOURCE,
      ...(options.release ? { release: options.release } : {}),
    });
    const nextText = JSON.stringify(meta);
    const nextBytes = Buffer.byteLength(nextText, "utf8");
    const stable = nextText === metaText;
    metaText = nextText;
    payloads.metaBytes = nextBytes;
    if (stable) break;
  }

  return {
    catalog,
    searchIndex,
    searchText,
    chunks,
    chunkTexts,
    meta,
    metaText,
    payloads,
  };
}
