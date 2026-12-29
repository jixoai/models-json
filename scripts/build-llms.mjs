#!/usr/bin/env node
// Generate /llms.txt and /llms-full.txt for the static GitHub Pages site.
//
// Format follows llmstxt.org v2.1: H1 title, blockquote summary, Base URL
// line, then H2-delimited link lists using relative markdown links plus short
// notes. Content is derived from the same catalog metadata the site uses so
// the counts and featured models stay in sync with each snapshot.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_ORIGIN = "https://models.jixoai.com";

export function buildLlmsText(creatorCatalog, options = {}) {
  const baseUrl = options.baseUrl || SITE_ORIGIN + "/";
  const creators = creatorCatalog?.creators || [];
  const models = creators.flatMap((creator) => creator.models || []);
  const llmModels = models.filter((model) => model.kind === "llm");
  const priced = models.filter((model) => model.pricing && model.pricing.baseline !== null);
  const featured = [...models]
    .filter((model) => model.capabilities?.releaseDate)
    .sort((a, b) => {
      const byDate = String(b.capabilities.releaseDate).localeCompare(String(a.capabilities.releaseDate));
      return byDate !== 0 ? byDate : String(a.provider + "/" + a.id).localeCompare(String(b.provider + "/" + b.id));
    })
    .slice(0, 12);

  const lines = [
    "# JixoAI Models",
    "",
    "> Public AI model catalog snapshot: creator-only models, capabilities, context tiers, official and reference prices, and an interactive price comparator. Static site, no runtime third-party requests.",
    "",
    "Base URL: " + baseUrl,
    "",
    "Key facts: snapshot asOf " + creatorCatalog.asOf + "; " + models.length + " models across " + creators.length + " creators; " + llmModels.length + " LLM rows; " + priced.length + " rows with a published baseline price. Upstream prices come from models.dev official-provider rows, official creator pricing pages (DeepSeek native CNY), and first-party OpenRouter creator catalogs. Reseller/deployer gateways are excluded.",
    "",
    "Pricing defaults: cache hit rate defaults to a curated session estimate per creator (OpenAI 96%, DeepSeek 99%, Anthropic 98%, MiniMax 80%, others conservative estimates) and is editable per model; it is not a provider SLA. Daily USD reference rates cover 17 display currencies.",
    "",
    "## Documentation",
    "",
    "- [Documentation](/docs/): capabilities, pricing semantics, data provenance, icons and agent access (localized with ?lang=).",
    "- [Models browser](/models/): search and filter every creator model by name, provider or kind.",
    "- [Price comparator](/calculator/): compare session and per-step costs across models with shared assumptions.",
    "- [Brand icon service](/icons/): creator marks with SVG/PNG/WebP/AVIF matrix and ZIP export.",
    "",
    "## Data endpoints",
    "",
    "- [Catalog metadata](/site-data/catalog-meta.json): counts, providers, sources, featured models and release assets.",
    "- [Search index](/site-data/search-index.json): one compact row per model with pricing baseline and cache-hit defaults.",
    "- [Search names](/site-data/search-names.json): compact name tuple list for the search overlay.",
    "- [Detail shards](/site-data/models/00.json): 32 hashed detail shards under /site-data/models/NN.json.",
    "- [agents.json](/agents.json): OpenSpec supported agents with logo coverage and FrontierHarness metadata.",
    "- [agents.lite.json](/agents.lite.json): 10-20 frontier agents.",
    "- [llms-full.txt](/llms-full.txt): expanded version of this file with the full model inventory summary.",
    "",
    "## Release artifacts",
    "",
    "- [models.json](https://github.com/jixoai/models-json/releases/latest/download/models.json): full schema-v1 catalog.",
    "- [models.lite.json](https://github.com/jixoai/models-json/releases/latest/download/models.lite.json): top-three newest dated models per provider.",
    "- [models.csv](https://github.com/jixoai/models-json/releases/latest/download/models.csv): RFC 4180 CSV projection.",
    "- [models-catalog.schema.json](https://github.com/jixoai/models-json/releases/latest/download/models-catalog.schema.json): JSON Schema for full and lite catalogs.",
    "- [agents.json](https://github.com/jixoai/models-json/releases/latest/download/agents.json): OpenSpec agent catalog with logo coverage.",
    "- [agents.lite.json](https://github.com/jixoai/models-json/releases/latest/download/agents.lite.json): 10-20 frontier agents.",
    "- [models-json-icons-svg.zip](https://github.com/jixoai/models-json/releases/latest/download/models-json-icons-svg.zip): transparent SVG icon pack for creator and agent marks.",
    "- [models-json-icons-webp.zip](https://github.com/jixoai/models-json/releases/latest/download/models-json-icons-webp.zip): transparent 512 px WebP icon pack for creator and agent marks.",
    "- [SHA256SUMS.txt](https://github.com/jixoai/models-json/releases/latest/download/SHA256SUMS.txt): checksums for all release assets.",
    "",
    "## WebMCP",
    "",
    "When document.modelContext is available, the site registers read-only tools: search_models, get_model_detail, compare_model_cost, get_catalog_info. Agents without WebMCP can fetch the same-origin JSON endpoints or read this file.",
    "",
    "## Latest dated models",
    "",
  ];

  for (const model of featured) {
    const release = model.capabilities?.releaseDate || "";
    const price = model.pricing?.baseline ?? null;
    const line =
      (price && typeof price.input === "number" ? "input $" + price.input + "/1M" : "no baseline price");
    lines.push(
      "- [" + model.displayName + "](" + baseUrl + "models/" + model.provider + "/" + model.id + "/?lang=en): " +
        model.kind + ", " + release + ", " + line,
    );
  }
  lines.push("");
  lines.push("## Creators");
  lines.push("");
  for (const creator of creators) {
    lines.push(
      "- " + creator.name + " (" + creator.id + "): " + (creator.models || []).length + " models; icon `" + creator.iconName + "`.",
    );
  }
  lines.push("");
  return lines.join("\n");
}

export function buildLlmsFullText(creatorCatalog, options = {}) {
  const base = buildLlmsText(creatorCatalog, options);
  const baseUrl = options.baseUrl || SITE_ORIGIN + "/";
  const creators = creatorCatalog?.creators || [];
  const lines = [base, "", "## Full model inventory", ""];
  for (const creator of creators) {
    const models = [...(creator.models || [])].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    if (models.length === 0) continue;
    lines.push("### " + creator.name + " (" + creator.id + ")");
    lines.push("");
    for (const model of models) {
      const pricing = model.pricing || {};
      const baseline = pricing.baseline;
      const parts = [model.kind];
      if (model.capabilities?.releaseDate) parts.push(model.capabilities.releaseDate);
      if (model.capabilities?.reasoning) {
        const effort = model.capabilities.reasoningEffort?.values?.length
          ? "effort " + model.capabilities.reasoningEffort.values.join("/")
          : null;
        parts.push(["reasoning", effort].filter(Boolean).join(" "));
      }
      if (model.capabilities?.webSearch === true) parts.push("web-search");
      if (model.capabilities?.systemMessages === true) parts.push("system-messages");
      if (model.capabilities?.midConversationSystemMessages === true) parts.push("mid-conversation-system");
      if (model.capabilities?.structuredOutput === true) parts.push("structured-output");
      if (baseline) {
        const currency = pricing.currency || "USD";
        const fields = [];
        if (typeof baseline.input === "number") fields.push("input " + baseline.input);
        if (typeof baseline.output === "number") fields.push("output " + baseline.output);
        if (typeof baseline.cacheRead === "number") fields.push("cacheRead " + baseline.cacheRead);
        if (fields.length) parts.push(fields.join(", ") + " " + currency + "/1M");
      } else {
        parts.push("no baseline price");
      }
      if (typeof model.avgCacheHitRatePct === "number") parts.push("hit " + model.avgCacheHitRatePct + "%");
      lines.push(
        "- [" + model.displayName + "](" + baseUrl + "models/" + model.provider + "/" + model.id + "/?lang=en): " +
          parts.join(" · "),
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

async function main() {
  const catalogPath = path.join(ROOT, "dist", "creators", "catalog.json");
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  const text = buildLlmsText(catalog);
  const full = buildLlmsFullText(catalog);
  process.stdout.write(JSON.stringify({ llmsBytes: Buffer.byteLength(text), llmsFullBytes: Buffer.byteLength(full) }) + "\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
  });
}
