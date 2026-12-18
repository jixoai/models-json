// Site v2 data built from the creator-only catalog.
//
// Tuple fields: [provider, id, displayName, kind, vendor, iconName].
// provider is the creator's official API provider id; vendor and iconName are
// the creator, independent of the provider. No deployer/reseller provider is
// present because the input is dist/creators/catalog.json.

import {
  buildCatalogMeta,
  buildDetailChunks,
  buildSearchIndex,
  payloadSizes,
} from "./build-site.mjs";

const CREATOR_SOURCE = "dist/creators/catalog.json";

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
