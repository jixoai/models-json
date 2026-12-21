# models-json

A public, daily-built catalog snapshot of AI models: provider, model id,
display name, family, Keel's seven-kind taxonomy plus first-class
subcategories, capabilities and modalities, context window, max output, and a
normalized **baseline token price** with optional **context-size tiers**.
Upstream pricing is preserved verbatim alongside the normalized view.

This repository is a **producer of data**, not a runtime service:

- It builds a creator-only catalog (`dist/creators/catalog.json`) and projects
  it to `dist/models.json` (schema v1) with `dist/models.lite.json` (lite)
  selected from that creator-only set, plus RFC 4180 CSV views.
- Sources are models.dev official-provider rows plus first-party OpenRouter
  author entries (chat, image, video, audio/TTS/ASR, rerank); reseller and
  deployer gateways are excluded. Consumers embed a snapshot pinned to a commit
  or release.
- There is **no network dependency at runtime**: a consumer never has to call
  this repository or any upstream to render a model list.
- Local differences (negotiated prices, regional catalog edits, capability
  corrections) are applied by the consumer through the **patch contract**;
  they are never written back into `dist/models.json`.

## Contents

| Path | Purpose |
| --- | --- |
| `dist/models.json` | Generated creator-only catalog projection (schema v1 shape, ~0.5 MB: 32 creators / 526 models, no deployer gateways). Commit it; pin a commit or release as needed. |
| `dist/models.lite.json` | Generated lite snapshot selected from the creator-only catalog: at most 3 newest dated models per provider (top-per-provider), with explicit selection counts. |
| `dist/models.csv` | RFC 4180 CSV projection of `dist/models.json` (one row per model; creator-only). |
| `dist/models.lite.csv` | RFC 4180 CSV projection of `dist/models.lite.json`. |
| `dist/models.csv.columns.json` | Machine-readable column contract for both CSV files. |
| `dist/creators/deepseek.json` | Additive creator-only DeepSeek artifact (schema v1): 2 active official models, 1 official provider, peak/off-peak official prices and provenance. |
| `dist/creators/catalog.json` | Aggregate creator-only catalog (schema v2): 16 creators, 187 official models, 17 official providers, vendor/iconName per creator, no deployer/reseller rows. |
| `schema/creator/v1/deepseek.schema.json` | Versioned JSON Schema for the DeepSeek creator artifact. |
| `schema/creator/v2/catalog.schema.json` | Versioned JSON Schema for the aggregate creator-only catalog. |
| `scripts/build-creators.mjs` | Deterministic fixture-only builder for both creator artifacts. |
| `fixtures/creators/deepseek/` | Committed official pricing facts JSON, models.dev DeepSeek subset, and issue #23 catalog-scan snapshots used by the DeepSeek creator artifact. |
| `fixtures/creators/models-dev-official-2026-12-18.json` | Committed official-provider subset of the models.dev API used for the 16-creator catalog; source URL, SHA-256 and bytes are recorded. |
| `fixtures/creators/catalog-scan-2026-12-18.json` | Pre-cutover catalog scan (10,399 models / 332 providers) used for audit and before/after stats. |
| `config/mainstream-providers.json` | Curated, auditable first-party provider registry plus the lite selection policy/rationale. |
| `config/creators.json` | Creator registry: 16 creators, official provider ids, canonical namespaces, iconName and the narrow missing-canonical rules. |
| `schema/v1/models-catalog.schema.json` | Versioned JSON Schema (draft 2020-12) for full and lite snapshots. |
| `schema/v1/patch.schema.json` | Versioned JSON Schema for consumer patch files. |
| `patches/example.patch.json` | Example local override file; validated in CI but never applied to `dist`. |
| `scripts/build.mjs` | Deterministic builder for all dist artifacts (Node 22, no npm install, no dependencies). |
| `scripts/validate.mjs` | Schema + semantic + lite-subset + CSV validator for all committed artifacts. |
| `scripts/validate-patch.mjs` | Patch validator; applies the patch to a snapshot and validates the merged models. |
| `scripts/lib/` | Dependency-free schema validator, price conversion, merge patch, lite selection, and CSV encoder/parser. |
| `scripts/build-site.mjs` | Builds the static Pages site: renders the shell, generates the search index (`site-data/search-index.json`), catalog metadata, and 32 lazy detail shards from `dist/models.json`. |
| `scripts/release-tag.mjs` | Computes the next CalVer release tag (`vYYYY.MM.DD[.N]`). |
| `scripts/checksums.mjs` | Writes deterministic `SHA256SUMS.txt`. |
| `scripts/release-notes.mjs` | Generates release notes with counts, source revisions, and asset digests. |
| `site/` | Shell template, `CNAME` (`models.jixoai.com`), and dependency-free `assets/` (CSS + ES modules for the router, search, detail view, and price calculator). |
| `site/evidence/` | Browser-smoke screenshots referenced by the site work (home/search/detail/calculator at 1280 and 390). |
| `.github/workflows/update.yml` | Daily build, validation, commit-if-changed, and release publishing workflow. |
| `.github/workflows/pages.yml` | Builds the site and deploys it via GitHub Actions Pages (`actions/upload-pages-artifact` + `actions/deploy-pages`). |

## Quick start

```bash
node --version            # v22 or newer
node scripts/build.mjs --as-of=2026-12-16   # all artifacts; asOf defaults to UTC today
node scripts/build-creators.mjs             # dist/creators/deepseek.json + catalog.json
node scripts/validate.mjs
node scripts/validate-patch.mjs --catalog dist/models.json --patch patches/example.patch.json
node --test scripts/test.mjs
node scripts/build-creators.mjs --check     # creator artifacts match committed fixtures
node scripts/build.mjs --check   # main/schedule gate: live rebuild vs committed dist/
node scripts/build-site.mjs --out _site
```

The site-v2 data source is the creator-only catalog:

```bash
pnpm --prefix site-v2 install --frozen-lockfile
pnpm --prefix site-v2 build
node scripts/build-site-v2.mjs --skip-build
node scripts/verify-site-v2-artifact.mjs --dir _site-v2
node scripts/build-icons.mjs --check       # verify committed icon matrix/manifests
node scripts/i18n-check.mjs                # verify 12 locale catalogs, keys, plurals
node scripts/build-icons.mjs               # regenerate icons explicitly when sources change
```

The built site fetches JSON modules, so preview it through an HTTP origin rather
than `file://` (for example `python3 -m http.server 8000 --directory _site`).
Canonical model deep links use `/#/models/<provider>/<id>` and therefore load
the 200 home document on any static server. Legacy path-style
`/models/<provider>/<id>` URLs rely on the Pages `404.html` fallback, which a
plain static server does not implement.

Nothing is installed and no secrets are needed. The build uses global `fetch`
and only Node built-ins (`node:crypto`, `node:fs/promises`, `node:path`,
`node:os`).

For an offline or reproducible build from bytes you already have:

```bash
node scripts/build.mjs \
  --as-of=2026-12-16 \
  --out-dir /tmp/models-out \
  --models-dev-file /path/to/models.dev.api.json \
  --openrouter-file /path/to/openrouter.models.json
```

`--as-of=YYYY-MM-DD` (or `--as-of YYYY-MM-DD`) is explicit and defaults to the
current UTC date for normal builds. A fixed `asOf` plus fixed upstream bytes
produces byte-identical outputs: sorted providers/models, fixed field order,
exact decimal price conversion, no wall-clock timestamps. `--out <path>` still
overrides the full catalog path; sibling artifacts are written in the same
directory with the standard names. `--check` defaults to the `asOf` recorded
in the committed `dist/models.lite.json` (unless `--as-of` is supplied), so a
PR check stays deterministic across calendar days; with explicit `--as-of` it
checks that pinned date instead.

## Artifacts

### Full snapshot (`dist/models.json`)

The full snapshot has the same schema v1 shape as before: `$schema`,
`schemaVersion`, `sources`, `taxonomy`, `providers`, `models`. It has no
`asOf` or other time-dependent metadata, so its bytes still change only when
upstream bytes change.

### Lite snapshot (`dist/models.lite.json`)

The lite snapshot shares the schema v1 shape and adds two optional top-level
fields (both required in the lite file, absent from the full file):

```json
{
  "schemaVersion": "1",
  "asOf": "2026-12-17",
  "selection": {
    "policy": "top-per-provider",
    "windowMonths": null,
    "cutoffDate": null,
    "topPerProvider": 3,
    "ranking": "effectiveDate desc, model id asc",
    "mainstreamConfig": "config/mainstream-providers.json",
    "mainstreamProviders": ["alibaba", "alibaba-cn", "..."],
    "counts": {
      "candidates": 10399,
      "included": 924,
      "excludedNoDate": 41,
      "excludedFuture": 0,
      "excludedBeyondTop": 9434
    }
  },
  "sources": [],
  "taxonomy": {},
  "providers": [],
  "models": []
}
```

Selection rule (deterministic for a fixed `asOf`; current snapshot
`2026-12-17`: 924 lite models / 10,399 full = **8.9%**, 331 of 332 providers):

1. **Per-provider top**: group full-catalog rows by `provider` id and keep at
   most `topPerProvider` (3) rows per provider. Every provider with at least one
   dated row is represented; a provider with no dated rows is absent and
   reported through `counts.excludedNoDate`.
2. **Effective date**: `capabilities.releaseDate` when it is a complete real
   `YYYY-MM-DD` date, otherwise `capabilities.lastUpdated` when that is a
   complete real date. Partial values such as `2026-07`, malformed values, and
   missing values are not dates; those rows are excluded explicitly
   (`counts.excludedNoDate`). Dates after `asOf` are excluded explicitly
   (`counts.excludedFuture`).
3. **Ranking**: effective date descending, then model id ascending. The output
   preserves full-catalog order; only membership is ranked.
4. **Counts**: `counts.included + counts.excludedNoDate +
   counts.excludedFuture + counts.excludedBeyondTop = counts.candidates`. There
   is no silent drop.
5. `providers` in the lite snapshot is the subset of full providers referenced
   by at least one included model (same order and objects as full);
   `sources` and `taxonomy` are copied verbatim from full. Every lite model is
   byte-equivalent (deep-equal) to its full catalog entry; lite is a strict
   subset of full in the current snapshot.
6. `asOf` is the explicit UTC build date (CLI `--as-of`, default UTC today).
   `windowMonths` and `cutoffDate` are `null` under `top-per-provider`; the
   legacy `mainstream-or-recent` policy is still accepted by the parser and
   schema for old files, but the current config selects `top-per-provider`.
7. The curated mainstream list is retained as an auditable first-party
   registry and for product context. It is **not** the lite inclusion rule
   under `top-per-provider`; the provider id is ranked exactly like every other
   provider id.

#### Curated mainstream providers

`config/mainstream-providers.json` is the curated first-party registry. The
list is auditable and every id must exist in the full snapshot's
`providers[]`; a typo or a future upstream rename fails `scripts/build.mjs`,
`scripts/validate.mjs`, and `scripts/test.mjs` loudly (never silently shrinks
the registry). Under `top-per-provider` the registry does not decide lite
membership; it records the first-party provider ids used for product context
and the creator-only catalog. The list is therefore not the same thing as the
16-creator creator catalog: `google-vertex` is a Google deployment endpoint,
not a separate creator, and Perplexity has no active official row in this
snapshot.

| Provider id | Vendor | Group | Note |
| --- | --- | --- | --- |
| `alibaba` | Alibaba Cloud / Qwen | china-flagship | Model Studio international endpoint |
| `alibaba-cn` | Alibaba Cloud / Qwen | china-flagship | Model Studio China endpoint |
| `anthropic` | Anthropic | frontier-lab | Claude API |
| `byteplus` | ByteDance / BytePlus | china-flagship | BytePlus ModelArk (international) |
| `cohere` | Cohere | frontier-lab | Command / Embed API |
| `deepseek` | DeepSeek | frontier-lab | DeepSeek first-party API |
| `google` | Google | frontier-lab | Gemini API |
| `google-vertex` | Google Cloud | first-party-cloud | Vertex AI endpoint (explicitly in scope) |
| `meta` | Meta | frontier-lab | Meta first-party model API |
| `minimax` | MiniMax | china-flagship | MiniMax global endpoint |
| `minimax-cn` | MiniMax | china-flagship | MiniMax China endpoint |
| `mistral` | Mistral AI | frontier-lab | Mistral platform API |
| `moonshotai` | Moonshot AI / Kimi | china-flagship | Moonshot global endpoint |
| `moonshotai-cn` | Moonshot AI / Kimi | china-flagship | Moonshot China endpoint |
| `openai` | OpenAI | frontier-lab | OpenAI API |
| `perplexity` | Perplexity | frontier-lab | Sonar API |
| `stepfun` | StepFun | china-flagship | StepFun China endpoint |
| `stepfun-ai` | StepFun | china-flagship | StepFun global endpoint |
| `tencent-tokenhub` | Tencent | china-flagship | Tencent TokenHub model gateway |
| `volcengine` | ByteDance / Volcengine | china-flagship | Volcengine Ark (China) |
| `xai` | xAI | frontier-lab | Grok API |
| `zhipuai` | Zhipu AI | china-flagship | GLM API |

Rationale and product-name mapping (also recorded in the config's
`rationale` and `ownerRequestMapping`):

- The list is a curated set of model vendors' first-party API catalogs that
  ordinary consumers recognize as mainstream; regional endpoint variants are
  included when upstream publishes separate provider entries (for example
  `alibaba`/`alibaba-cn`, `moonshotai`/`moonshotai-cn`,
  `minimax`/`minimax-cn`, `stepfun`/`stepfun-ai`).
- `bytedance` has no provider id with that name in this snapshot. ByteDance is
  represented by `byteplus` (BytePlus ModelArk, international) and
  `volcengine` (Volcengine Ark, China).
- `tencent` is represented by `tencent-tokenhub` (Tencent's main model
  gateway). Tencent's subscription/plan clones (`tencent-token-plan`,
  `tencent-token-plan-intl`, `tencent-coding-plan`) are excluded.
- `alibaba/qwen` maps to `alibaba` + `alibaba-cn`.
- `baidu` has no `baidu`/`qianfan`/ERNIE provider entry in this snapshot, so
  it cannot be listed; never add an id that does not exist.
- Multi-vendor routers and reseller clouds (`openrouter`, `amazon-bedrock`,
  `azure`, `togetherai`, `fireworks-ai`, `groq`, `siliconflow`, etc.) and
  coding/token-plan clones (`alibaba-coding-plan*`, `alibaba-token-plan*`,
  `kimi-code-plan-*`, `minimax*-coding-plan`, `zhipuai-coding-plan`,
  `stepfun-*-step-plan`, `tencent-*`, `volcengine-coding-plan`) are excluded
  because they resell or clone catalogs rather than representing a vendor's
  primary catalog. Their recent models are still picked up by rule 2 when
  applicable.

### CSV (`dist/models.csv`, `dist/models.lite.csv`)

Both CSV files are RFC 4180-correct, UTF-8 (no BOM), header row + one row per
model in the same order as `models[]` in the corresponding JSON catalog:

- delimiter `,`; quote `"`; quotes inside a field escaped as `""`; a field is
  quoted only when it contains `,`, `"`, CR, or LF; records end with CRLF
  (`\r\n`), including after the last record.
- No comment lines (`#generated` is intentionally not emitted): the file is
  machine-first header + rows. `dist/models.csv.columns.json` is the
  machine-readable sidecar describing the columns; all dialect details are in
  its `dialect` object.
- Scalars flatten to text (numbers use canonical JSON decimal text; booleans
  are `true`/`false`). Empty cell means `null`, an absent optional member, or
  an unspecified price field. Arrays/objects that do not flatten are compact
  JSON text (parse with `JSON.parse`).
- `dist/models.csv` row count equals `models.json` model count; everything
  above applies identically to `dist/models.lite.csv` against
  `models.lite.json`.

Column order (35 columns; also emitted in `dist/models.csv.columns.json` with
`sourcePath`, type, nullability, and description):

| # | Column | Kind | Notes |
| ---: | --- | --- | --- |
| 1 | `provider` | string | Catalog provider id |
| 2 | `id` | string | Provider-scoped model id |
| 3 | `displayName` | string | Human-readable name |
| 4 | `family` | string / empty | Empty when null |
| 5 | `kind` | string | One of the seven Keel kinds |
| 6 | `subcategories` | JSON array | First-class subcategory tokens |
| 7 | `avgCacheHitRatePct` | number / empty | Optional estimated typical session cache hit rate (%) for LLM rows with a published cache-read price (curated comparison default, not a provider SLA) |
| 8 | `capabilities.modalities.input` | JSON array | Input modalities |
| 9 | `capabilities.modalities.output` | JSON array | Output modalities |
| 10 | `capabilities.contextWindow` | integer / empty | Nullable |
| 11 | `capabilities.maxOutput` | integer / empty | Nullable; embedding upstream uses vector dimensions |
| 12 | `capabilities.reasoning` | boolean / empty | Absent when unknown |
| 13 | `capabilities.toolCall` | boolean / empty | Absent when unknown |
| 14 | `capabilities.structuredOutput` | boolean / empty | Absent when unknown |
| 15 | `capabilities.attachment` | boolean / empty | Absent when unknown |
| 16 | `capabilities.temperature` | boolean / empty | Absent when unknown |
| 17 | `capabilities.openWeights` | boolean / empty | Absent when unknown |
| 18 | `capabilities.knowledgeCutoff` | string / empty | Nullable |
| 19 | `capabilities.releaseDate` | string / empty | Nullable |
| 20 | `capabilities.lastUpdated` | string / empty | Nullable |
| 21 | `capabilities.status` | string / empty | Nullable |
| 22 | `capabilities.supportedParameters` | JSON array / empty | Optional OpenRouter parameter list |
| 23 | `pricing.currency` | string | `USD` (creator listings and OpenRouter); `CNY` for official DeepSeek pricing (native Chinese page) |
| 24 | `pricing.unit` | string | Always `per_1m_tokens` |
| 25 | `pricing.baseline.input` | number / empty | Empty when baseline null or unspecified |
| 26 | `pricing.baseline.output` | number / empty | Same |
| 27 | `pricing.baseline.cacheRead` | number / empty | Same |
| 28 | `pricing.baseline.cacheWrite` | number / empty | Same |
| 29 | `pricing.baseline.reasoning` | number / empty | Same |
| 30 | `pricing.baseline.inputAudio` | number / empty | Same |
| 31 | `pricing.baseline.outputAudio` | number / empty | Same |
| 32 | `pricing.tiers` | JSON array | Context-size tiers (empty array text when none) |
| 33 | `pricing.source` | string / empty | Nullable; empty when baseline null |
| 34 | `pricing.raw` | JSON object / empty | Unmodified upstream pricing; empty when absent |
| 35 | `sources` | JSON array | Provenance source ids |

Validation checks (in `scripts/validate.mjs` and tests):

- `models.lite.json` is schema-valid, has `asOf` + `selection`, is a strict
  deterministic projection of full (same providers/models objects, same
  order, no extra/missing models), the selection counts add up, and every
  mainstream registry id exists in the full snapshot.
- Both CSV files parse with the strict RFC 4180 parser, header equals the
  documented column order, row count equals model count, every cell equals the
  flattened JSON value, JSON cells are compact canonical text, cells decode
  back to the source values, and re-encoding yields byte-identical text.
- `dist/models.csv.columns.json` equals the generated column contract.
- `dist/creators/deepseek.json` and `dist/creators/catalog.json` match their
  schemas and committed fixture builds; the creator catalog has zero
  third-party providers and every model's provider, vendor, iconName and
  canonical namespace agree with the creator registry.

### Creator-only catalog (`dist/creators/catalog.json`)

Additive, creator-scoped catalog generated by `scripts/build-creators.mjs` from
`config/creators.json`, the committed official-provider fixture
`fixtures/creators/models-dev-official-2026-12-18.json`, and the pre-cutover
scan `fixtures/creators/catalog-scan-2026-12-18.json`. It is a separate
schema (`schema/creator/v2/catalog.schema.json`, `schemaVersion: "2"`) and
never replaces `dist/models.json` or `dist/models.lite.json`.

Policy (`config/creators.json`):

- A model belongs to the team or company that created it, not to the API
  gateway or reseller that deploys it.
- Rows are grouped by `canonical_model_id`. A row is accepted only from the
  creator's official provider ids, and only when the canonical namespace is the
  creator's. A canonical id whose namespace is another creator is dropped even
  when it appears under an official provider (for example Tencent TokenHub
  hosts DeepSeek, GLM, Kimi and MiniMax rows; Alibaba hosts Zhipu and Kimi
  rows; BytePlus/Volcengine host DeepSeek rows).
- A deprecated-only canonical group is not emitted. Its ids fold into the
  active model's `aliases` where the group has an active row.
- A missing `canonical_model_id` is accepted only when the official provider is
  creator-owned (`allowMissingCanonical: true`) or when an explicit
  `officialIdPrefixes` entry matches on a provider that also hosts third-party
  models (Alibaba: `qwen`, `tongyi`; Tencent: `hy`, `hunyuan`, `tencent`;
  ByteDance: `doubao-`, `seed-`). Those rows carry
  `canonicalIdSource: "official-provider-id"`; the synthetic id is
  `<creator>/<provider model id>`. Rows that cannot be attributed are dropped
  and counted, never name-guessed.
- `vendor` and `iconName` are orthogonal to `provider`. `vendor` is the
  creator id; `iconName` is the creator mark from the registry. A creator keeps
  one iconName across all official endpoints; `iconName` is never inferred from
  the provider and there is no provider-logo fallback. The brand icon service
  (`/icons/`) is implemented from LobeHub Icons (MIT) with committed
  SVG/PNG/WebP/AVIF matrices; AVIF remains optional/experimental.
- Reseller/deployer providers (`302ai`, `openrouter`, `amazon-bedrock`,
  `google-vertex`, etc.) are absent from the artifact and from site data.

Current snapshot result (`asOf 2026-12-18`):

| Metric | Before (full catalog) | Creator-only |
| --- | ---: | ---: |
| Creators | n/a (332 providers, only 22 first-party ids) | 16 |
| Creators with active models | n/a | 15 |
| Models | 10,399 | 187 |
| Providers | 332 | 17 official endpoints |
| Third-party providers | 311 | 0 |
| `302ai` rows | 127 | 0 |
| DeepSeek rows | 4 official / 921 including deployers | 2 active + 2 aliases |
| Perplexity | 4 deprecated rows | 0, explicit `no-active-official-models` gap |

The aggregate audit records `officialRowsScanned`, `activeRows`, `aliasCount`,
per-creator `coverage` (`scannedRows`, `activeRows`, `modelCount`, `aliasCount`,
`canonicalGroupCount`) and `coverage.dropped`
(`otherCreatorNamespaceRows`, `missingCanonicalIdRows`,
`malformedCanonicalIdRows`, `deprecatedOnlyGroups`), plus the catalog scan.
Missing prices are not invented: a row with no published token
price carries `pricing.baseline: null` and `pricing.status:
"missing-token-price"`.

The fixture is a **2026-12-18** models.dev snapshot and contains 433 official
rows; `audit.catalogSnapshot` is the committed **2026-12-17** catalog scan and
contains 432 official rows. The diff is +3/-2, not a one-row drift: the fixture
adds `alibaba-cn/deepseek-v4.1-flash-1214` and Mistral's `mistral-5-nano` /
`mistral-5-flash` beta rows, and removes the two deprecated Meta rows
`muse-spark-1.2-contributor` / `muse-spark-1.3-contributor`. The net +1 is
upstream drift between snapshots, recorded explicitly rather than reconciled
silently.

Pricing provenance is deliberate and two-tiered:

- **DeepSeek**: prices come only from the official Chinese pricing page
  (`https://api-docs.deepseek.com/zh-cn/quick_start/pricing`) in native CNY
  (¥0.02 / ¥1 / ¥4 off-peak for `deepseek-flash`, ¥0.15 / ¥4.5 / ¥13.5 for
  `deepseek-v4-pro`). Off-peak is the `baseline`; peak is a 2x `timeTiers` entry
  with the UTC weekday windows (01:00-04:00, 06:00-10:00, Monday-Friday) and
  the Chinese-holiday exclusion. The English page's rounded USD figures
  ($0.003 / $0.15 / $0.6) are approximate conversions, so the catalog keeps the
  native CNY prices and converts at display time with the committed daily USD exchange-rate snapshot (`site-v2/src/pricing/rates.json` / `site/assets/lib/rates.mjs`, sourced from exchangerate-api.com and refreshable with `node scripts/update-rates.mjs`).
  The official fixture is a **facts-only JSON**; the page markup/full text is
  not committed or redistributed.
- **Other creators**: the price is the models.dev official-provider row cost,
  recorded as `source: "models.dev-official-provider"`. It is the creator's
  list price as mirrored by models.dev, not a reseller quote. `sourceUrl`,
  `retrievedAt` and the committed fixture `sha256` are on every pricing block;
  the raw models.dev response digest/bytes are in `sources[]`.

The site projection keeps `timeTiers`, `status` and `sourceUrl`. Model pages
render the off-peak baseline plus the official peak table and UTC window;
search cards show the peak line, and the calculator has a Time-of-day pricing
selector with an explicit note so a peak calculation is never silently reduced
to off-peak.

The frozen schema-v1 DeepSeek artifact (`dist/creators/deepseek.json`) is still
generated from its own fixtures under `fixtures/creators/deepseek/` and remains
byte-for-byte reproducible:

- 2 active DeepSeek models (`deepseek-flash`, `deepseek-v4-pro`) under the
  single official `deepseek` provider; there are no third-party providers.
- Retired API names `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` are
  folded into `deepseek-flash.aliases`, not emitted as separate rows.
- Every `capabilities` and `pricing` block carries `sourceUrl`, `retrievedAt`
  and `sha256`. `iconName` is `deepseek` with no provider-logo fallback; icons
  are not wired into the site UI yet and AVIF is experimental, not a P0.
- The aggregate DeepSeek entry is checked against this frozen artifact in
  `scripts/test.mjs`.

`pnpm build:creators` regenerates both artifacts and `pnpm check:creators`
verifies the committed bytes. `scripts/validate.mjs` and `scripts/test.mjs`
validate both schemas, alias folding, official prices/parameters, the
zero-third-party-provider rule, the creator/provider/iconName separation and
the committed fixture build. The creator artifacts are pinned to their
committed fixtures; the daily catalog update does not silently rewrite them.

## Site v2 data

`site-v2` no longer reads the full deployer catalog. `scripts/build-site-v2.mjs`
reads `dist/creators/catalog.json` and writes the same payload names the app
already uses:

- `site-data/search-index.json` and `search-names.json` carry
  `[provider, id, displayName, kind, vendor, iconName]`; provider is the
  creator's official endpoint, vendor is the creator, iconName is the creator
  mark.
- `site-data/models/NN.json` detail shards carry `vendor` and `iconName` on
  every model.
- `site-data/catalog-meta.json` records
  `generatedFrom: "dist/creators/catalog.json"`, the creator policy, counts and
  `thirdPartyProviders: 0`.

The v1 site (`site/` + `scripts/build-site.mjs`) and the v1 catalog artifacts
remain buildable and schema-valid; the switch is isolated to the site-v2 data
source.

## Upstreams and field provenance

The build records, for every input, its canonical upstream URL and the
SHA-256 of the exact bytes in `sources[]`. Digests are the change signal for
the daily job; the full snapshot has no wall-clock timestamps, so the same
upstream bytes always produce byte-identical full output. If the OpenRouter
primary endpoint is unreachable, the builder transparently fetches the
documented jsDelivr mirror of the same repository file; `sources[].url` stays
the canonical primary URL so the snapshot does not vary with network routing,
and `sha256`/`bytes` cover the exact fetched bytes.

### 1. models.dev (primary)

- Endpoint: `https://models.dev/api.json?type=all`
- Repository: `https://github.com/anomalyco/models.dev` (MIT)
- Why `type=all`: the default endpoint omits specialized `decision` models.
  `type=all` includes them; they map to the `systemone` kind.
- `sources[].id`: `models.dev`

Field mapping:

| Catalog field | models.dev source |
| --- | --- |
| `providers[].id` | provider object key |
| `providers[].name` / `api` / `doc` / `env` / `npm` | same-named provider fields |
| `models[].provider` | parent provider id |
| `models[].id` | model object key |
| `models[].displayName` | `models[].name` |
| `models[].family` | `models[].family` (or `null`) |
| `models[].kind` | `models[].type`, with a modality fallback (see taxonomy) |
| `capabilities.modalities.input` / `.output` | `modalities.input` / `modalities.output` |
| `capabilities.contextWindow` | `limit.context` |
| `capabilities.maxOutput` | `limit.output` (for embedding models models.dev uses this field for vector dimensions; the catalog keeps the upstream value as-is) |
| `capabilities.reasoning`, `toolCall`, `structuredOutput`, `attachment`, `temperature`, `openWeights` | `reasoning`, `tool_call`, `structured_output`, `attachment`, `temperature`, `open_weights` when boolean |
| `capabilities.knowledgeCutoff` / `releaseDate` / `lastUpdated` / `status` | `knowledge` / `release_date` / `last_updated` / `status` or `null` |
| `pricing.baseline.*` | `cost.input`, `cost.output`, `cost.cache_read`, `cost.cache_write`, `cost.reasoning`, `cost.input_audio`, `cost.output_audio` (already USD per 1M tokens) |
| `pricing.tiers[]` | `cost.tiers[]` entries with `tier.type == "context"`; threshold is `tier.size` |
| `pricing.raw.modelsDev` | the unmodified `cost` object |

`cost.context_over_200k` is a legacy duplicate of a 200,000-token tier. It is
used only when no explicit `cost.tiers` exist, and is otherwise left in
`pricing.raw.modelsDev`. Tier types other than `context` stay in raw.

### 2. openrouter-models-json (OpenRouter enrichment)

- Endpoint: `https://raw.githubusercontent.com/kj-9/openrouter-models-json/main/models.json`
- Fallback used only if the raw endpoint is unreachable or throttled:
  `https://cdn.jsdelivr.net/gh/kj-9/openrouter-models-json@main/models.json`
- Repository: `https://github.com/kj-9/openrouter-models-json`, a daily mirror
  of OpenRouter's public Models API. It declares **no license**; see
  Licensing and provenance below.
- `sources[].id`: `openrouter-models-json`

The OpenRouter feed is used only for the `openrouter` provider:

1. **Matched entries** (same model id as models.dev's `openrouter` provider):
   the model keeps models.dev as its primary facts, and gains
   `pricing.raw.openrouter` plus `capabilities.supportedParameters`. If
   models.dev publishes no usable token price, the OpenRouter baseline/tiers
   fill the gap (source becomes `openrouter-models-json`).
2. **OpenRouter-only entries** (present in the feed, absent from models.dev):
   they are added under provider `openrouter`, marked with
   `sources: ["openrouter-models-json"]`. These are mostly batch SKUs and very
   new listings; they have no models.dev family/capability normalization.

Field mapping for OpenRouter-only entries and pricing fallback:

| Catalog field | OpenRouter source |
| --- | --- |
| `displayName` | `name` (includes its vendor prefix) |
| `family` | `null` (OpenRouter publishes no family) |
| `capabilities.modalities.input` / `.output` | `architecture.input_modalities` / `output_modalities`; `file` is mapped to `pdf` |
| `capabilities.contextWindow` | `top_provider.context_length`, else `context_length` |
| `capabilities.maxOutput` | `top_provider.max_completion_tokens` |
| `capabilities.reasoning`, `toolCall`, `structuredOutput`, `temperature` | positive facts from `supported_parameters` (`reasoning`/`include_reasoning`/`reasoning_effort`, `tools`/`tool_choice`, `structured_outputs`/`response_format`, `temperature`); absent bits stay unknown and are omitted |
| `capabilities.attachment` | true when image or pdf is an input modality |
| `capabilities.openWeights` | `is_open_weight` |
| `capabilities.knowledgeCutoff` | `knowledge_cutoff` |
| `capabilities.releaseDate` | date part (UTC) of the `created` Unix timestamp |
| `pricing.baseline.input` / `.output` / `.cacheRead` / `.cacheWrite` / `.reasoning` / `.inputAudio` / `.outputAudio` | `prompt` / `completion` / `input_cache_read` / `input_cache_write` / `internal_reasoning` / `audio` / `audio_output`, converted from USD-per-token decimal strings to USD per 1M tokens by exact decimal shifting |
| `pricing.tiers[]` | `pricing.overrides[]` entries with an integer `min_prompt_tokens`; threshold is `min_prompt_tokens` |
| `pricing.raw.openrouter` | the unmodified `pricing` object, including non-token facets and time-window overrides |

OpenRouter publishes per-image (`image`, `image_output`), per-request
(`request`), web-search (`web_search`), and 1-hour cache-write prices. These do
not share the per-token unit and are **not** forced into `baseline`; they stay
in `pricing.raw.openrouter`. OpenRouter `overrides` that are time-window based
(`utc_start`, `utc_end`, `utc_days`) also stay raw.

### Upstream failure behavior

- models.dev is required: if it cannot be fetched or parsed, the build fails
  and the workflow does not commit.
- openrouter-models-json is enrichment: if it cannot be fetched or parsed, the
  build still succeeds from models.dev alone, logs the failure, and records
  `{"status": "unavailable"}` for that source in `sources[]`. No values are
  fabricated and no stale copy is silently reused.
- `sources[].url` records the canonical upstream URL (a documented mirror may
  serve the same bytes when the primary is unreachable), while `sha256`/`bytes`
  always cover the exact fetched bytes.

## Taxonomy

`kind` is one of the seven Keel provider kinds:
`llm | realtime | image | audio | embedding | systemone | video`.
`subcategories` is a closed, first-class-only subset of the Keel vocabulary:

| Kind | First-class subcategories |
| --- | --- |
| `llm` | `chat`, `reasoning`, `code`, `vision` |
| `realtime` | `voice` |
| `image` | `t2i`, `i2i` |
| `audio` | `asr`, `tts` |
| `embedding` | `text` |
| `systemone` | `moderation`, `guardrail`, `classification`, `rerank`, `scoring` |
| `video` | `t2v`, `i2v` |

Derivation rules (only facts derivable from the contributing upstream are
emitted; nothing is guessed):

- `models.dev` `type`: `chat` or missing -> `llm`; `image` -> `image`;
  `video` -> `video`; `transcription` -> `audio`; `speech` -> `audio`;
  `embedding` -> `embedding`; `reranking` -> `systemone`; `realtime` ->
  `realtime`; `decision` -> `systemone`.
- When `type` is missing: video output -> `video`; image-only output ->
  `image`; audio-only output -> `audio`; otherwise `llm`.
- `llm`: always `chat`; `reasoning` when the upstream reasoning flag is true;
  `vision` when image or video is an input modality. `code` is not derived from
  upstream data.
- `image`: `t2i` when text input; `i2i` when image input (both can apply).
- `video`: `t2v` when text input; `i2v` when image input.
- `audio`: `asr` only for `type == "transcription"`; `tts` only for
  `type == "speech"`. Music-like text-to-audio models stay `audio` with no
  subcategory instead of being mislabeled as TTS.
- `embedding`: `text` only for text-only input. Multimodal embeddings are a
  deferred Keel subcategory and are not emitted.
- `systemone`: `rerank` only for `type == "reranking"`. `decision` models do
  not name a first-class subcategory and keep an empty list.
- `realtime`: `voice` when audio is an input or output modality.
- OpenRouter-only entries use the same modality rules; image-output models
  that also accept only text/image input are `image`, while routers that
  advertise every modality stay `llm`.

Deferred tokens (`ocr`, `omni`, `inpaint`, `upscale`, `voice-clone`, `music`,
`multimodal`, `v2v`, `lip-sync`) are deliberately absent from snapshots, as
required by the Keel taxonomy contract. The schema's enum rejects them.

## Pricing semantics

Every model has a `pricing` object:

```json
{
  "currency": "USD",
  "unit": "per_1m_tokens",
  "baseline": { "input": 1.75, "output": 14, "cacheRead": 0.175 },
  "tiers": [
    {
      "minContextTokens": 200000,
      "baseline": { "input": 3.5, "output": 28, "cacheRead": 0.35 },
      "source": "models.dev"
    }
  ],
  "source": "models.dev",
  "raw": { "modelsDev": { "...": "unmodified upstream cost object" } }
}
```

- `baseline` is **always present as a field**. It is the default token price
  line, used when the request context is below the first tier threshold.
  When the contributing upstreams publish no usable token price, `baseline` is
  `null`, `tiers` is empty, and `source` is `null`; the builder never invents a
  price. Zero is a valid price; negative upstream values (for example
  OpenRouter's `-1` router sentinel) are ignored rather than emitted.
- `tiers` describe how the baseline price can vary with context size. They are
  sorted ascending by `minContextTokens` (an integer number of input/context
  tokens). A tier applies when the context is at or above its threshold; pick
  the highest applicable tier. Fields omitted from a tier's `baseline` fall
  back to the top-level `baseline`, so a tier only needs to spell out what
  changes (it does not inherit from the previous tier).
- `source` records which upstream supplied the top-level baseline
  (`models.dev` or `openrouter-models-json`); each tier carries its own
  `source` when it came from a different upstream than the baseline.
- `raw` keeps the unmodified upstream pricing objects (`modelsDev` and/or
  `openrouter`). Use it for provenance and for the facets that intentionally
  do not fit the token baseline: per-image, per-request, web search, 1-hour
  cache writes, and time-window overrides.
- Number conversion: models.dev prices are already USD per 1M tokens.
  OpenRouter prices are USD-per-token decimal strings; the build shifts the
  decimal point exactly (BigInt arithmetic) instead of multiplying floats, so
  `0.0000008` becomes `0.8`, not `0.7999999999999999`.
- This is intentionally a **baseline**, not a complete price model. Upstream
  pricing is multi-faceted; consumers that need a facet not represented by
  `baseline` should read `pricing.raw` and/or apply a local patch.

## Patch / override contract

A consumer may merge a local patch over its embedded snapshot. The patch is
local state: it is not part of `dist/models.json`, is not published in
releases, and is not needed by other consumers.

- Schema: `schema/v1/patch.schema.json`
- Example: `patches/example.patch.json`
- Reference merge implementation: `applyPatchToCatalog` in
  `scripts/lib/merge-patch.mjs`

Patch shape (v1):

```json
{
  "patchVersion": "1",
  "description": "Local deployment overrides",
  "overrides": [
    {
      "provider": "openai",
      "id": "gpt-5.2",
      "comment": "Negotiated input price",
      "set": {
        "pricing": {
          "baseline": { "input": 1.5 }
        }
      }
    }
  ]
}
```

Semantics:

- `provider` + `id` select exactly one model. Every override must target an
  existing snapshot entry; a missing target is an error, not a silent no-op.
- `set` is applied to the matched model with RFC 7386 JSON Merge Patch
  semantics: objects merge recursively, arrays replace wholesale, scalars
  replace, and `null` removes an optional member. Because arrays replace, a
  tier list in a patch is the complete new tier list.
- The allowed override fields are `displayName`, `family`, `kind`,
  `subcategories`, `capabilities`, and `pricing`. `provider`, `id`, and
  `sources` are structural provenance and cannot be changed by a patch.
- After merging, the resulting model must still validate against
  `schema/v1/models-catalog.schema.json`. The validator performs that check.
- `pricing.source` continues to name the upstream price shape the override
  started from; the patch file itself is the audit trail for local deltas.

Validate a patch (and its merged result):

```bash
node scripts/validate-patch.mjs \
  --catalog dist/models.json \
  --patch patches/example.patch.json
```

Validation checks the patch schema, duplicate targets, missing targets,
structural edits, and the schema validity of every merged model.

## Releases

Catalog releases use CalVer independent of `schemaVersion`:

- `vYYYY.MM.DD` for the first release whose artifact `asOf` is that UTC date
  (for example `v2026.12.16`).
- `vYYYY.MM.DD.N` for repeats using the same `asOf` date, where `N` starts at
  `1` and increments (`v2026.12.16.1`, `v2026.12.16.2`, ...). Unrelated tags
  and invalid suffixes are ignored by `scripts/release-tag.mjs`.
- The tag date comes from the explicit `asOf` embedded in `dist/models.lite.json`,
  not from `schemaVersion` and not from an upstream version.

Each release publishes these assets:

- `models.json`, `models.lite.json`, `models.csv`, `models.lite.csv`,
  `models.csv.columns.json`
- `models-catalog.schema.json` and `patch.schema.json` (copied from
  `schema/v1/` and named as release assets)
- `SHA256SUMS.txt` (sha256sum text format, `<hex>  <basename>`, sorted by name;
  covers every other asset in the release)

Release notes (`scripts/release-notes.mjs`) include counts (full and lite
providers/models, kinds, baseline-missing, tiered, CSV rows), the lite
selection metadata, source revisions (id, status, SHA-256, bytes, URL from
`sources[]`), and an asset table with bytes and SHA-256.

Workflow behavior:

- Pull requests run the `verify` job (validate all committed artifacts,
  example patch, unit tests, site artifact build) and the parallel `site-v2`
  job (frozen install, typecheck, Vitest, build-script tests, site-v2 build,
  shell/CSP/canonical/data-budget validation) with `contents: read`. PRs
  never commit to `main` and never create releases or tags. The verify job
  deliberately does **not** run `node scripts/build.mjs --check`: that check
  fetches live upstreams and can fail merely because upstream data moved after
  the committed snapshot date, which is not a PR defect. `dist/` freshness is
  the daily `update` job's responsibility.
- The daily schedule (`17 4 * * *` UTC) and `workflow_dispatch` run the
  `update` job (`contents: write`, built-in `GITHUB_TOKEN`, no repository
  secrets). It rebuilds all artifacts with explicit `asOf` (today UTC by
  default, or the `as_of` dispatch input), validates, tests, builds the site
  artifact, and commits `dist/` (explicit path add) only when any artifact
  changed. Because lite records its `asOf`/window, the snapshot normally
  refreshes once per UTC day; full `models.json` still changes only when
  upstream bytes change. After a commit, or when `workflow_dispatch` sets
  `force_release=true`, it computes the next CalVer tag from existing tags,
  stages assets, writes `SHA256SUMS.txt` and notes, and creates the release
  with `gh release create` using the built-in token.
- To publish the current snapshot manually after merging to `main`, dispatch
  the workflow with `force_release=true` (optional `as_of`); this is also how
  the first release can be cut if the artifacts were already committed.
  `force_release=true` is only allowed on `main`: a dispatch on any other ref
  fails without creating a tag or release.
- No secrets are used: `permissions: contents: write` on the update job is
  sufficient for push and release creation.

## GitHub Pages (`models.jixoai.com`)

The static site lives in `site/` and is built by `scripts/build-site.mjs`:

- `site/index.html` is a dependency-free shell (header, nav, footer, absolute
  release-artifact links, no inline script) shared by every route. The browser
  app is `site/assets/app.js` plus ES modules in `site/assets/lib/` and
  `site/assets/views/`; styles are `site/assets/styles.css`. There are no
  external fonts, icons, CSS, or runtime network requests beyond same-origin
  static JSON.
- `site/CNAME` contains exactly `models.jixoai.com`.
- `scripts/build-site.mjs` renders five HTML entry points (`index.html`,
  `search/index.html`, `models/index.html`, `calculator/index.html`,
  `404.html`), copies `assets/`, writes an empty `.nojekyll`, and generates the
  site data described below. The build is deterministic for a fixed snapshot.

### Routes and GitHub Pages fallback

| Route | Load behavior |
| --- | --- |
| `/` | Home: snapshot stats, entry points, featured models, release artifacts. Loads only `site-data/catalog-meta.json`. |
| `/search/?q=claude&provider=openai&kind=llm` | Static 200 entry point; client-side search across every model with URL-addressable filters and keyboard navigation. |
| `/#/models/<provider>/<id>` | Model detail: capabilities, modalities, context/max output, baseline pricing, context tiers, provider, provenance. Model ids may contain `/` (e.g. `/#/models/abacus/MiniMaxAI/MiniMax-M3`). Loads the 200 home document and renders client-side. |
| `/models/` | Static 200 search/browse entry point. |
| `/calculator/` | Static 200 price calculator entry point; query carries the selected model and shared inputs, custom models via `cfg=` when needed. |
| `/404.html` | Fallback for unknown paths and legacy path-style model URLs. |

Routing choice: **static History API entry points for home/search/models/
calculator, plus a hash route for canonical model deep links**. GitHub Pages
has no server rewrites, so path-style `/models/<provider>/<id>` documents
would return HTTP 404 on direct load/refresh. Canonical model links therefore
use `/#/models/<provider>/<id>`: the document is `/` (HTTP 200), and the client
reads `location.hash`, fetches one detail shard, and renders the model. Direct
load, refresh, sharing and back/forward all work with HTTP 200. The older
path-style URL is still parsed by the 404 shell for compatibility and is
upgraded to the hash form immediately, but it is not canonical. Hash forms of
`#/search?...` and `#/calculator?...` are also accepted, while `/search/` and
`/calculator/` remain the canonical 200 static entries.

### Site data: no 14 MB blocking download

`scripts/build-site.mjs` reads the committed `dist/models.json` and emits:

| Built file | Contents | Measured size (current snapshot) |
| --- | --- | --- |
| `site-data/catalog-meta.json` | Counts, providers, sources, taxonomy, featured models, shard/payload metadata | 63 KB raw (~13 KB gzip) |
| `site-data/search-index.json` | `provider`, `id`, `displayName`, `kind`, `family`, `contextWindow`, `releaseDate`, compact pricing baseline + tier count for every model | 2.52 MB raw (~237 KB gzip) |
| `site-data/models/00.json` … `1f.json` | 32 detail shards, `fnv1a32(provider/id) % 32`; full model details with `pricing.raw` omitted | 189–244 KB each (~18 KB gzip) |

The home page loads only the 63 KB metadata file. Search/calculator load the
search index. A model detail or a calculator preset loads exactly one shard.
The creator-only `dist/models.json` (≈0.5 MB) is not sent to the browser as a whole; the site-v2 uses compact same-origin search/detail payloads; the existing
release assets remain the canonical downloadable catalog.

### Price calculator

The dedicated `/calculator/` page implements the Owner attachment
`models-price-chart.html` (functions `getEffectivePrices`, `calcMetrics`,
`toDisplayCurrency`). The arithmetic is in
`site/assets/lib/pricing.mjs` and is the same code imported by the unit tests:

- `h = clamp(hitRatePct, 0, 100) / 100`
- `mixedInputPricePer1M = h × cacheHitPrice + (1 − h) × uncachedInputPrice`
- `inputCost = contextK / 1000 × mixedInputPricePer1M`
- `outputCost = outPerTurnK / 1000 × outputPrice`
- `totalCost = inputCost + outputCost`
- `per1mEquivalent = contextK > 0 ? mixedInputPricePer1M + (outPerTurnK / contextK) × outputPrice : mixedInputPricePer1M`
- Multiplier mode follows the attachment exactly: when `contextK > thresholdK`
  (strict `>`), cache-hit and uncached input are multiplied by the input
  multiplier and output by the output multiplier. Multipliers are clamped to
  `>= 1`, matching the attachment. Fractional `thresholdK` values are preserved
  so the strict comparison boundary does not move. Catalog context tiers are
  also supported with the catalog schema's semantics: the highest tier with
  `contextTokens >= minContextTokens` applies, and omitted tier fields fall
  back to the baseline.
- Currency: each catalog model stores prices in its native currency (`USD`, or
  `CNY` for official DeepSeek pricing); the calculator defaults its display
  currency to that native currency. A committed daily USD-based exchange-rate
  snapshot (`site-v2/src/pricing/rates.json`, mirrored to
  `site/assets/lib/rates.mjs`) provides real cross-rates for 17 display
  currencies mapped to the site locales: USD, CNY, TWD, JPY, KRW, EUR, RUB,
  SAR, AED, BRL, GBP, HKD, INR, CAD, AUD, SGD and CHF. The snapshot is fetched
  from exchangerate-api.com (`open.er-api.com/v6/latest/USD`) by
  `node scripts/update-rates.mjs`; the UI shows its date and source, and no
  third-party request happens at runtime (CSP stays `connect-src 'self'`).
  Currency selectors show the symbol plus ISO code (for example `¥ CNY`,
  `$ USD`, `€ EUR`) and model pricing descriptions use the same label. The UI
  displays the active source→display pair rate and lets the user edit it as a
  local override (share URL `fx=` stores that pair rate), with a reset button
  that restores the dated snapshot; `overrideRate` updates one pair in a copy
  of the USD-based table without mutating the snapshot. The legacy API-level
  `fxRate` option still works for direct kernel callers and differential tests.
  Context size, hit rate, output per step, display currency and metric are kept
  when the current model is switched, so compared rows always share assumptions.
  A bare `/calculator/` (or one without a `model=` parameter) defaults to
  DeepSeek V4.1 Flash when it is in the featured list (or the first featured
  DeepSeek model), falling back to the first featured row; a saved custom model
  still takes precedence as in v1.
- Cache hit rate: each LLM row with a published cache-read price may carry
  optional `avgCacheHitRatePct` (0–100), curated per creator in
  `config/cache-hit-defaults.json` (version 2) and embedded in `dist/models.json`,
  detail/search payloads and the `avgCacheHitRatePct` CSV column. Baselines are
  session-level estimates for multi-turn coding-agent/chat workloads: where
  public session telemetry exists, values are anchored to measured production
  sessions (OpenAI 96%, DeepSeek 99%, Anthropic 98%, MiniMax 80%, plus Qwen,
  Moonshot, Gemini and other mechanism-based estimates); they are comparison
  defaults, not provider SLAs and not gateway-wide traffic averages. Rows
  without a cache-read price get no default.
  The comparator and detail explorer initialize each model independently from
  this value (falling back to 98% when absent); editing a model's hit rate
  stores a per-model override in the session and the effective prices carousel
  offers a one-click reset to the model default. Compared rows no longer share
  a single global hit rate; share URLs store only the active model's explicit
  override (`hit=` when it differs from its catalog default).
- Cost metrics: the default **Session total** metric models a growing context.
  Every step reads the context before it emits its output. By default the span
  starts at 0 and fills `contextK` in `contextK / outPerTurnK` steps; step `i`
  reads `startContextK + i * outPerTurnK`, so cumulative input cost is
  quadratic on a constant line and therefore convex (growth accelerates as the
  context grows), with jumps at context tiers, long-context multipliers and
  time-of-day tiers. `Start context (K)` and `Run steps` are optional:
  - start + steps: the end context is derived as `start + steps * outPerTurnK`
    (this reproduces a real multi-step session from its starting context and
    step count);
  - steps only + context target: the implied start is `end - steps * out`;
  - start only + context target: the span is filled from start to target;
  - neither: auto span from 0 to target.
  Cumulative costs are summed analytically per piecewise price segment and
  support fractional steps. The **Per step** metric is the single-step linear
  reference from the attachment formula. `Steps / 1M out` remains an
  output-unit conversion (`1000 / outPerTurnK` steps per 1M output tokens).
  Screenshot reconciliation (2026-12-14 off-peak DeepSeek V4.1 Flash): 898,627
  uncached input + 100,324,608 cache-read tokens and 559,238 output tokens over
  229 steps bills **¥5.14207116** (`898627×1 + 100324608×0.02 +
  559238×4` micro-CNY). The exact hit rate is 99.11223248%; with a linear
  session starting at 163.624904K and emitting 2.442087K per step, the average
  context is 442.022860K and the end context is 722.862904K. Aggregate token
  totals cannot reveal whether context compression happened mid-session, and
  compression does not change the billed total computed from actual tokens.
- Time-of-day tiers draw one price line per tier where they exist (selected tier
  solid, others dashed) in both the comparator and the detail explorer;
  selecting another tier flips which line is solid. The comparator's **Effective
  prices** card is a carousel across the current + compared models (previous/next
  buttons and model tabs) with in-card time-of-day tier buttons; non-current
  slides show that model's prices without changing the current model and offer
  a "Set as current model" action.
- Missing prices degrade explicitly: missing `cacheRead` falls back to the
  uncached input price; missing input/output are treated as 0 with a visible
  warning; models with no baseline start at 0 so negotiated prices can be
  entered.
- Model sources: any catalog model (searchable picker, one lazy shard), a
  catalog JSON, a single-model JSON, or a custom-set JSON. Custom models can
  edit base prices, context tiers, and the long-context multiplier; the custom
  set persists in `localStorage` and exports/imports as JSON. A full-catalog
  import (>200 models) is kept in memory for the session and selectable from
  the picker; editing one saves it into the custom set.
- Share URLs encode the selected model and calculation inputs. Custom configs
  use a compact `cfg=` base64url payload, so a shared link works without the
  recipient's local storage.

### Site tests and browser evidence

`pnpm --prefix site-v2 check:mobile` runs the Playwright mobile regression
check at 320, 360, 390 and 1280 px: pricing/tier tables stay in a single
scrollable shadcn container, long headings wrap, the comparator assumptions
form keeps 32px+ touch heights and unclipped labels without horizontal
overflow, its bare route selects DeepSeek, and the explorer toggles/sliders
meet mobile touch targets. `node --test scripts/test.mjs` covers the attachment formula (including the
strict `>` multiplier step, fractional thresholds, multiplier/fx clamping,
per-1M equivalent, CNY conversion, and catalog `>=` tiers with baseline
fallback), import/export round-trips, search index/filters, route parsing
(including model ids with slashes), payload
bounds, and the built artifact tree. Site-v2 pricing tests additionally cover
the convex session summation against direct per-step loops, explicit
start/steps screenshot reconciliation, decimal tier and multiplier boundaries
inside a session, the dated cross-rate snapshot for all 17 currencies, local
FX pair overrides, and the multi-currency calculator/explorer UI.
`node scripts/build-site.mjs --out _site` builds and reports payload sizes. The PR browser smoke covers home, search
(keyboard + Enter, Load more highlight), a direct `/#/models/<provider>/<id>`
deep link (HTTP 200, including refresh), back/forward, the calculator at 1280 px
and 390 px, and a custom import with a fractional threshold, multi-tier
baseline fallback, sub-1 multiplier clamping, and legacy fx-rate clamping (the
site UI uses the daily rate snapshot with an editable per-pair override). The hash route
loads the 200 home document; the legacy path-style `/models/...` fallback
remains only for old links. Screenshots:

- `site/evidence/home-1280.png`, `site/evidence/home-390.png`,
  `site/evidence/home-dark-390.png`
- `site/evidence/search-1280.png`, `site/evidence/search-390.png`
- `site/evidence/detail-1280.png`, `site/evidence/detail-390.png`
- `site/evidence/calculator-1280.png`, `site/evidence/calculator-390.png`,
  `site/evidence/calculator-dark-390.png`,
  `site/evidence/calculator-custom-precision-1280.png`

Deployment choice: **GitHub Actions Pages artifact deployment**
(`actions/configure-pages` + `actions/upload-pages-artifact` +
`actions/deploy-pages`), not a `gh-pages` branch. This matches the repository's
Pages `build_type: workflow` configuration and binds each deployment to the
main commit that triggered it. `.github/workflows/pages.yml` checks out `main`,
builds `_site`, verifies every entry point, the data files, search/chunk
coverage, absolute release links, and the absence of inline scripts/template
tokens, then uploads the artifact and deploys through the `github-pages`
environment with `pages: write` + `id-token: write` (no `contents: write`, no
secrets). It runs on pushes to `main` touching
site/dist/schema/config/scripts/workflow files, on `workflow_run` completion of
the successful non-PR main `Update model catalog` workflow (so daily bot
commits, which do not trigger `push` workflows, still deploy), and on
`workflow_dispatch`. PRs never deploy.

Pages configuration and DNS:

- Repository Pages is enabled with `build_type: workflow`, custom domain
  `models.jixoai.com` (`CNAME` file included in the built artifact plus the
  Pages API custom domain), and `https_enforced` enabled once GitHub's
  certificate is approved. The first deployment occurs from merged `main`
  (workflow run on `main`), never from a feature branch.
- DNS in the `jixoai.com` Cloudflare zone has an explicit `models` CNAME
  `jixoai.github.io` (DNS-only/unproxied) plus the pre-existing wildcard
  `*.jixoai.com` CNAME `jixoai.github.io`. Both resolve `models.jixoai.com` to
  GitHub Pages; keep the explicit record if the wildcard is ever removed.
- Verification: check `gh api repos/jixoai/models-json/pages` for `cname`,
  `https_enforced`, and `https_certificate.state` (`approved` is required for
  valid HTTPS). Until the certificate is approved, `https://models.jixoai.com/`
  can fail with a certificate name mismatch even when `http://` or the
  `github.io` host returns 200; verify with curl only after `approved`.

## Schema versioning

- The snapshot declares `"schemaVersion": "1"` and embeds the schema `$id`
  (`/schema/v1/models-catalog.schema.json`).
- Additive optional fields can appear within v1; existing consumers ignore
  them. This change adds optional top-level `asOf` and `selection` for
  `dist/models.lite.json` only; `dist/models.json` omits them and keeps the
  exact full-catalog shape (required fields, types, enums, model field order
  unchanged). The lite `selection.policy` enum gains `top-per-provider`, and
  `windowMonths`/`cutoffDate` accept `null` under that policy; old
  `mainstream-or-recent` lite files remain valid. Removing or changing
  required fields, types, enum values, or the meaning of existing fields is a
  breaking change and bumps the version to `"2"` under a new `/schema/v2/`
  path.
- The creator-only artifacts are separately versioned:
  `schema/creator/v1/deepseek.schema.json` stays byte-compatible for the frozen
  DeepSeek artifact, and the aggregate 16-creator catalog uses
  `schema/creator/v2/catalog.schema.json` with `schemaVersion: "2"`. The two
  schemas are additive to each other and do not alter catalog schema v1.
- `schemaVersion` is not a data version and is independent of release tags.
  Data freshness is the git commit that last changed `dist/models.json`;
  input freshness is the per-source `sha256`/`bytes` in `sources[]`; lite
  freshness is its explicit `asOf` and selection metadata. Creator artifacts
  are pinned to their committed fixtures and record their own `asOf` and
  source digests.
- The CSV column contract is separately versioned in
  `dist/models.csv.columns.json` (`sidecarVersion: "1"`). Columns are
  append-only for consumers following the documented sidecar; any breaking
  column change requires a new sidecar version and documentation.

## Daily build and CI

`.github/workflows/update.yml`:

- Runs at **04:17 UTC every day** (`cron: "17 4 * * *"`), on manual
  `workflow_dispatch` (inputs `force_release` and optional `as_of`), and on
  `pull_request`.
- The `verify` job (PR only) validates committed artifacts, validates the
  example patch, runs unit tests, and verifies the site artifact build. It does
  not fetch live upstreams and does not run `node scripts/build.mjs --check`.
  It has read-only permissions and never releases.
- The `site-v2` job (PR only) installs `site-v2` dependencies from the frozen
  lockfile, runs typecheck, unit tests, the build-script tests, the site-v2
  build, `node scripts/build-site-v2.mjs --skip-build` to validate shells,
  CSP, canonical URLs and data budgets, and `pnpm --prefix site-v2 check:mobile`
  against a Vite preview in the runner's Chrome. It has read-only permissions
  and does not deploy.
- The `update` job (schedule/dispatch) rebuilds from upstream with explicit
  `asOf`, verifies a deterministic live rebuild (`node scripts/build.mjs
  --check --as-of=...`), validates, tests, and commits `dist/` only if
  artifacts changed, then creates the CalVer release with staged assets,
  `SHA256SUMS.txt`, and notes. `contents: write` is granted only to this job and
  only the built-in `GITHUB_TOKEN` is used; there are no repository secrets.

`.github/workflows/pages.yml` deploys site v2:

- Runs on pushes to `main` that touch the site, catalog, schema, config, or
  scripts, on manual dispatch, and after a successful non-PR `Update model
  catalog` run (schedule or dispatch on `main`). The `workflow_run` gate checks
  `head_repository.full_name` and explicitly allows `schedule`, because a
  scheduled run does not report `head_branch` reliably.
- Installs `site-v2` dependencies from the frozen lockfile, runs the Vite build,
  assembles `_site-v2` with `node scripts/build-site-v2.mjs --skip-build`
  (shells, CNAME, `.nojekyll`, `404.html`, `site-data`), verifies the artifact
  with `node scripts/verify-site-v2-artifact.mjs`, and uploads `_site-v2` to
  Pages. The v1 `node scripts/build-site.mjs --out _site` build remains
  available and is still exercised by the PR `verify` job.

The build is deterministic for fixed upstream bytes and fixed `asOf`: sorted
providers and models, fixed field order, exact decimal conversion, explicit
`asOf` in lite, and no wall-clock timestamps.

## Licensing and provenance

- **Code, schemas, documentation, and example patches authored here** are
  licensed under the MIT License (`LICENSE`).
- **The creator-only DeepSeek fixture records facts only** — context/output
  limits, vision, prices, peak window, and source references. It does not
  include or redistribute the official page markup or full text.
- **Upstream data is not owned or relicensed by this repository.**
  `dist/models.json`, `dist/models.lite.json`, their CSV projections, and the
  generated site stats are compilations of upstream facts; the upstream terms
  continue to apply to those facts.
- models.dev is MIT-licensed:
  `https://github.com/anomalyco/models.dev` (LICENSE in that repository).
  Attribution: models.dev / anomalyco contributors.
- `kj-9/openrouter-models-json` declares **no license**. Its README states
  that it does not grant rights in OpenRouter-provided data or third-party
  content. The data originates from OpenRouter's public Models API. This
  repository records the provenance and does not claim ownership; consumers
  should review OpenRouter's terms before redistributing derived data.
- The snapshot records source URLs and SHA-256 digests so provenance is
  auditable per build; release notes repeat the source revisions and asset
  digests. The site links to the latest release and this README rather than
  implying ownership of upstream data.

## Known gaps

- Some models publish no token price upstream; their `baseline` is `null`
  (447 of 10,399 models in the 2026-12-17 snapshot). Image/video/speech catalogs
  often price per image/second/request instead; look in `pricing.raw` or apply
  a patch. No price is invented to fill the gap.
- OpenRouter-only entries have no `family`, no normalized knowledge cutoff, and
  no models.dev display-name normalization.
- `models.dev` `limit.output` is the vector dimension for embedding models; it
  is kept as `capabilities.maxOutput` with that upstream meaning.
- Time-window and non-token OpenRouter price facets are not normalized; they
  remain in `pricing.raw.openrouter`.
- Taxonomy subcategories are derived only from explicit upstream signals.
  Anything the upstream does not state (for example `code`, or a specific
  `systemone` subcategory for `decision` models) is left empty.
- Lite ranking accepts only complete `YYYY-MM-DD` dates; partial upstream
  values such as `YYYY-MM` are treated as no date and their rows are excluded
  from the per-provider ranking. They remain in the full catalog and are
  counted in `selection.counts.excludedNoDate`.
- Lite is the top 3 dated rows per provider; providers with many old rows keep
  only their newest three, and providers with no dated row are absent. It is
  currently 924/10,399 = 8.9%, near the Owner's one-tenth target, but the exact
  count follows the catalog and is not a hard constant.
- The creator-only catalog currently has 187 models: 15 creators with active
  official rows and Perplexity with an explicit `no-active-official-models`
  gap (its four snapshot rows are deprecated). Alibaba rows without a
  `canonical_model_id` are accepted only under the explicit `qwen`/`tongyi`
  prefixes; other unattributable rows are counted and dropped, not guessed.
- Creator `pricing.source` is the official pricing page for DeepSeek and the
  models.dev official-provider row for the other 14 creators with models. It is
  not a reseller quote, but it is also not a per-creator official-page adapter;
  adding those adapters is later work.
- `baidu` is absent from the upstream provider list, so the curated mainstream
  config has no Baidu id; do not add a placeholder id.
- If an upstream changes shape in a way this builder cannot interpret, the
  build or validation fails loudly instead of guessing.
