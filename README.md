# models-json

A public, daily-built catalog snapshot of AI models: provider, model id,
display name, family, Keel's seven-kind taxonomy plus first-class
subcategories, capabilities and modalities, context window, max output, and a
normalized **baseline token price** with optional **context-size tiers**.
Upstream pricing is preserved verbatim alongside the normalized view.

This repository is a **producer of data**, not a runtime service:

- It builds `dist/models.json` from documented public upstreams once a day.
- Consumers (Keel and others) embed or vendor a snapshot pinned to a commit.
- There is **no network dependency at runtime**: a consumer never has to call
  this repository or any upstream to render a model list.
- Local differences (negotiated prices, regional catalog edits, capability
  corrections) are applied by the consumer through the **patch contract**;
  they are never written back into `dist/models.json`.

## Contents

| Path | Purpose |
| --- | --- |
| `dist/models.json` | Generated catalog snapshot. Commit it; pin a commit or release as needed. |
| `schema/v1/models-catalog.schema.json` | Versioned JSON Schema (draft 2020-12) for the snapshot. |
| `schema/v1/patch.schema.json` | Versioned JSON Schema for consumer patch files. |
| `patches/example.patch.json` | Example local override file; validated in CI but never applied to `dist`. |
| `scripts/build.mjs` | Deterministic builder (Node 22, no npm install, no dependencies). |
| `scripts/validate.mjs` | Schema + semantic validator for the snapshot. |
| `scripts/validate-patch.mjs` | Patch validator; applies the patch to a snapshot and validates the merged models. |
| `scripts/lib/` | Dependency-free schema validator, price conversion, and reference merge implementation. |
| `.github/workflows/update.yml` | Daily build, validation, and commit-if-changed workflow. |

## Quick start

```bash
node --version            # v22 or newer
node scripts/build.mjs    # fetch upstreams and write dist/models.json
node scripts/validate.mjs
node scripts/validate-patch.mjs --catalog dist/models.json --patch patches/example.patch.json
node --test scripts/test.mjs
node scripts/build.mjs --check   # build to a temp file and compare with dist/models.json
```

Nothing is installed and no secrets are needed. The build uses global `fetch`
and only Node built-ins (`node:crypto`, `node:fs/promises`, `node:path`,
`node:os`).

For an offline or reproducible build from bytes you already have:

```bash
node scripts/build.mjs \
  --models-dev-file /path/to/models.dev.api.json \
  --openrouter-file /path/to/openrouter.models.json
```

## Upstreams and field provenance

The build records, for every input, the URL that actually answered and the
SHA-256 of the exact bytes in `sources[]`. Digests are the change signal for
the daily job; there are no wall-clock timestamps in the snapshot, so the same
upstream bytes always produce byte-identical output.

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
- The URL actually used is recorded in `sources[].url`.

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
  back to the next lower tier and finally to the top-level `baseline`, so a
  tier only needs to spell out what changes.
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

## Schema versioning

- The snapshot declares `"schemaVersion": "1"` and embeds the schema `$id`
  (`/schema/v1/models-catalog.schema.json`).
- Additive optional fields can appear within v1; existing consumers ignore
  them. Removing or changing required fields, types, enum values, or the
  meaning of existing fields is a breaking change and bumps the version to
  `"2"` under a new `/schema/v2/` path.
- `schemaVersion` is not a data version. Data freshness is the git commit that
  last changed `dist/models.json`; input freshness is the per-source
  `sha256`/`bytes` in `sources[]`.

## Daily build and CI

`.github/workflows/update.yml`:

- Runs at **04:17 UTC every day** (`cron: "17 4 * * *"`) and on manual
  `workflow_dispatch`.
- Fetch upstreams, rebuild, validate the snapshot, validate the example patch,
  run unit tests, and commit `dist/models.json` **only if its bytes changed**.
  The commit message carries the bot alias marker
  `🤖jixoai/keel@quarry49⌨️`.
- Uses only the default `GITHUB_TOKEN` (`contents: write`); no repository
  secrets are required.
- Pull requests run the same validation plus
  `node scripts/build.mjs --check`, which builds to a temporary file and
  compares it byte-for-byte with the committed snapshot. If upstream changed
  since the last daily commit, the check reports a difference; rebuild and
  commit the snapshot (or let the daily job do it) and rebase the PR.

The build is deterministic for the same upstream bytes: sorted providers and
models, a fixed field order, exact decimal conversion, and no timestamps.

## Licensing and provenance

- **Code, schemas, documentation, and example patches authored here** are
  licensed under the MIT License (`LICENSE`).
- **Upstream data is not owned or relicensed by this repository.**
  `dist/models.json` is a compilation of upstream facts; the upstream terms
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
  auditable per build.

## Known gaps

- Some models publish no token price upstream; their `baseline` is `null`
  (447 of 10,381 models in the initial snapshot). Image/video/speech catalogs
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
- If an upstream changes shape in a way this builder cannot interpret, the
  build or validation fails loudly instead of guessing.
