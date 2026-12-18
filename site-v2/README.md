# models-json site v2

Isolated scaffold for the site v2 plan in [`../docs/SITE-V2.md`](../docs/SITE-V2.md).
`.github/workflows/pages.yml` deploys the artifact built at `../_site-v2/`; the
v1 `../site/` output and `node scripts/build-site.mjs` pipeline stay buildable.

## Stack

- Vite 7.3 + `@vitejs/plugin-react` 5.2
- React 19.2 + React DOM 19.2
- TypeScript 5.9 (strict)
- Tailwind CSS 4.1 through `@tailwindcss/vite`
- shadcn/ui Base UI components (`base-nova` style, `@base-ui/react` 1.9, `cn`)
- solid-glass stylesheet, light and dark
- React Router 7 in library mode
- `@ui-sdk/react` 0.1.0-beta.9 for the SearchModel dialog and command list

## Commands

```bash
pnpm install
pnpm dev        # http://127.0.0.1:13680
pnpm typecheck
pnpm test
pnpm build      # dist/, including generated site-data for preview
pnpm preview    # http://127.0.0.1:13681, serves dist/ with same-origin site-data
```

From the repository root:

```bash
node scripts/build-site-v2.mjs              # build site-v2, write _site-v2, validate
node scripts/build-site-v2.mjs --skip-build # reuse site-v2/dist
node scripts/build-site-v2.mjs --no-detail-shells
```

`_site-v2/` contains static shells for `/`, `/models/`, `/calculator/`,
`/search/`, `404.html`, and (by default) one shell per model path. The build
validates asset references, CSP, canonical URLs, shard coverage, bundle gzip
budgets and that runtime JavaScript does not fetch another origin.

## Data

The app reads only same-origin static payloads under `/site-data/`:

- `catalog-meta.json` — counts, providers, featured rows, shard metadata
- `search-index.json` — full browse rows (context, baseline pricing)
- `search-names.json` — compact name-only rows for the SearchModel overlay
- `models/NN.json` — 32 detail shards, `fnv1a32(provider/id) % 32`

`vite-site-data.ts` serves those payloads in `vite dev` and `vite preview` and
writes them into `dist/` on build. The root build script writes the same payloads
into `_site-v2/`. No runtime request leaves the origin.

## Scope

Slice 1 covers the shell, browse, model detail, calculator and SearchModel
overlay. The calculator now also restores the v1 custom-model workflow. Vendor
data, the icon service and i18n remain later slices; the data types already
reserve `vendor` and `iconName` fields for them.

The calculator ports `../site/assets/lib/pricing.mjs` without changing the
formula. `src/pricing/pricing.test.ts` compares the port with the original module
on real catalog models, 30,000 randomized custom configs (tiers, multipliers,
FX, clamps) and non-numeric boundaries. The calculator loads the full browse
index only when its picker is focused or typed into; the overlay uses the
compact name index. Data budgets are enforced by
`../scripts/build-site-v2.mjs` and are recorded in `../docs/SITE-V2.md`.

### Calculator custom models

- `src/calculator/storage.ts` owns the v1-compatible export format
  (`models-json-calculator-model`, version 1), the localStorage key
  `models-json.calculator.custom.v1`, safe parsing (corrupt/unsupported payloads
  fall back to an empty set) and the `cfg=` base64url codec.
- The page can add/edit/delete custom models (prices, tiers, long-context
  multiplier, max context and currency), import a single model or a full
  catalog JSON (catalogs above 200 models stay in memory for the session
  picker), export the custom set or one model as re-importable JSON, and copy a
  share URL.
- Share URLs keep the v1 query contract (`model`, `cfg`, `ctx`, `hit`, `out`,
  `cur`, `fx`, `mode`). `cfg=` is capped at 4,096 characters and the whole URL
  at 6,000; over-budget configs show an error and direct the user to the JSON
  export instead of emitting a broken link.

## Evidence

With `pnpm preview` running and a clean worktree (evidence itself excluded):

```bash
pnpm build
pnpm preview
pnpm evidence
```

Writes 16 screenshots at 2× device scale (home/browse/detail/calculator × light/dark × 1280/390)
and a generated `evidence/index.html` report. `evidence/manifest.json` records
`codeHead`, the build command, a SHA-256 of `dist/`, per-file hashes, console
errors, overflow counts and `UNCOVERED=0`. The script refuses to run when the
worktree is dirty, so evidence is always generated from a committed revision and
committed separately.

For the #435 taste-review round:

```bash
pnpm evidence:taste
```

Writes `evidence/fix-20261217/`: the route matrix, search overlay (open and
empty query), browse loading/error/empty states, a long-id detail sample at
390/360/320, a generated `report.html` with before/after images and measured
values, plus a manifest bound to `codeHead`, the Node version, the build-test
count, the artifact-hash algorithm/file count and the `dist/` hash. It also
refuses a dirty worktree.

For the #14/#15/#21 narrow-viewport checks:

```bash
pnpm build
pnpm preview
pnpm check:mobile
```

Asserts at 320/360/390 that the baseline pricing table, the tier table on
`302ai/MiniMax-M3`, and the calculator `Tier boundaries` table each scroll to
their last column (Cache write / Total), that `PaddlePaddle/PaddleOCR-VL-1.5`
wraps inside the heading card, and that 1280 keeps the original one-line heading
and fitting tables (a real wheel must leave scrollLeft at 0). Writes screenshots
and `report.json` to `evidence/mobile-polish/`. The PR `site-v2` job runs the
same check against a Vite preview using the runner's Chrome.

Model path segments use a reversible `~HH` escape (`:` → `~3A`, `@` → `~40`,
`+` → `~2B`). The URL text and the static shell directory text are identical, so
a standard static server resolves them after one URL decode.

## Deviations from the design document

- This package is `site-v2/` rather than replacing `site/`, as requested for
  slice 1.
- The model shells are generated now (the plan assigns them to slice 4) so the
  static artifact can be validated without changing the Pages workflow.
- The calculator uses catalog models plus v1-compatible custom models,
  import/export and the `cfg=` share format.
- The browse data budget is revised from the design estimate to the measured
  223 KB search index (260 KB with metadata); see `../docs/SITE-V2.md` section 2.4.
