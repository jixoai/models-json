# models-json

A public, daily-built snapshot of AI models from their creators: capabilities (web search, system messages, structured output, reasoning effort levels), context window, max output, normalized token prices with context tiers and time-of-day tiers, plus a static explorer, price comparator and brand icon service.

- **Site:** https://models.jixoai.com/ — models, comparator, icons and localized docs at `/docs/`.
- **Machine-readable:** https://models.jixoai.com/llms.txt · `/llms-full.txt`
- **Data:** `dist/models.json`, `dist/models.lite.json`, CSVs, schemas and transparent icon packs attached to every GitHub Release.
- **Policy:** creator-only catalog — reseller/deployer gateways are excluded.

## Quick start

```bash
node --version                                  # v22+
node scripts/refresh-upstreams.mjs --as-of=YYYY-MM-DD   # optional: fetch current upstream fixtures
node scripts/build-creators.mjs                 # creator catalog + DeepSeek artifact
node scripts/build-creator-dist.mjs             # schema-v1 models.json / lite / CSV
node scripts/refresh-agents.mjs --as-of=YYYY-MM-DD   # optional: refresh OpenSpec/FrontierHarness fixtures
node scripts/build-agents.mjs                   # agents.json / agents.lite.json
node scripts/validate.mjs && node --test scripts/test.mjs
pnpm --prefix site-v2 install --frozen-lockfile
pnpm --prefix site-v2 build && node scripts/build-site-v2.mjs --skip-build
node scripts/ui-grail-check.mjs                  # UI Design Grail static guard
node scripts/verify-site-v2-artifact.mjs --dir _site-v2
```

Nothing is installed for the catalog pipeline; it uses only Node built-ins and global `fetch`. The site-v2 build uses Vite/React in `site-v2/`.

## What is published

| Output | Contents |
| --- | --- |
| `dist/models.json` | Full creator-only catalog in schema v1 shape. |
| `dist/models.lite.json` | Top three newest dated models per provider. |
| `dist/models.csv`, `dist/models.lite.csv` | RFC 4180 CSV views + `models.csv.columns.json`. |
| `dist/creators/catalog.json` | Creator catalog (schema v2) with `vendor`, `iconName`, provenance. |
| `dist/creators/deepseek.json` | Frozen DeepSeek official artifact (native CNY, off-peak/peak). |
| `dist/agents.json` | Agent catalog aligned to OpenSpec supported tools, with logo availability and FrontierHarness metadata. |
| `dist/agents.lite.json` | Curated 10–20 frontier agents from the agent catalog. |
| GitHub Release | All data files, schemas, agent catalogs, transparent icon packs (`models-json-icons-svg.zip`, `models-json-icons-webp.zip`) and `SHA256SUMS.txt`; release notes include agent logo coverage. |

Capabilities carry `webSearch`, `systemMessages`, `midConversationSystemMessages`, `reasoningModes` (`toggle` / `effort` / `budget_tokens`), `reasoningEffort` (`values` plus optional `default` / `mandatory`) and `reasoningBudget` alongside the existing flags. Upstream values come from models.dev `reasoning_options` and OpenRouter reasoning/web-search metadata; `config/provider-capabilities.json` records the documented OpenAI, Anthropic and Gemini standards (with source URLs) for gaps upstream leaves unset, and only LLM rows receive those rules.

Each LLM row with a published cache-read price can carry `avgCacheHitRatePct` (optional): a curated session-level comparison estimate (OpenAI 96%, DeepSeek 99%, Anthropic 98%, MiniMax 80%, etc.), editable per model in the UI. It is not a provider SLA.

## Daily update and releases

`.github/workflows/update.yml` runs three times daily (`17 4 * * *`, `17 12 * * *`, `17 20 * * *` UTC):

1. `scripts/refresh-upstreams.mjs --as-of …` fetches models.dev, the DeepSeek and Kimi official pricing pages and OpenRouter creator endpoints into dated fixtures under `fixtures/creators/`; `scripts/refresh-agents.mjs` refreshes the OpenSpec supported-agent list and FrontierHarness metadata under `fixtures/agents/`.
2. The deterministic builders rebuild `dist/` from those fixtures, including `dist/agents.json` and `dist/agents.lite.json`.
3. Changed artifacts and fixtures are committed to `main`; a CalVer release (`vYYYY.MM.DD[.N]`) is created when artifacts changed or `force_release=true`. OpenSpec supported-agent changes open an issue and appear in the release notes logo coverage.
4. `pages.yml` deploys the site-v2 artifact to GitHub Pages.

PRs run read-only checks only (`verify` and `site-v2` jobs); they never commit or release.

## Docs and agents

- Human docs live on GitHub Pages at `/docs/` in all 12 site locales, including artifact links, pricing semantics, icon service and agent usage.
- `/llms.txt` and `/llms-full.txt` follow llmstxt.org v2.1 and index data endpoints and the full model inventory.
- Agent logos cover creator marks plus OpenSpec's supported agents (LobeHub MIT marks and FrontierHarness harness logos). `dist/agents.json` lists every OpenSpec tool with logo coverage; `dist/agents.lite.json` selects 10–20 frontier agents. Release notes show coverage like **28/48**, and the update workflow opens an issue when OpenSpec's list changes.
- When `document.modelContext` is available, the site registers read-only WebMCP tools (`search_models`, `get_model_detail`, `compare_model_cost`, `get_catalog_info`).

Deeper design notes and slice history remain in `docs/` (`docs/SITE-V2.md`, `docs/ICONS-V2.md`, `docs/UI-DESIGN-GRAIL.md`).
