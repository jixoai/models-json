# models-json site v2

Isolated scaffold for the site v2 plan in [`../docs/SITE-V2.md`](../docs/SITE-V2.md).
The live `../site/` output and GitHub Pages workflow are untouched; this package
builds a separate artifact at `../_site-v2/`.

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
- `search-index.json` — one row per model for browse and the overlay
- `models/NN.json` — 32 detail shards, `fnv1a32(provider/id) % 32`

`vite-site-data.ts` serves those payloads in `vite dev` and `vite preview` and
writes them into `dist/` on build. The root build script writes the same payloads
into `_site-v2/`. No runtime request leaves the origin.

## Scope

Slice 1 covers the shell, browse, model detail, calculator and SearchModel
overlay. Vendor data, the icon service, i18n and the calculator's custom-model
import/export are later slices; the data types already reserve `vendor` and
`iconName` fields for them.

The calculator ports `../site/assets/lib/pricing.mjs` without changing the
formula. `src/pricing/pricing.test.ts` compares the port with the original module
on real catalog models and randomized cases.

## Evidence

With `pnpm preview` running:

```bash
pnpm evidence
```

Writes 16 screenshots at 2× device scale (home/browse/detail/calculator × light/dark × 1280/390)
and a generated `evidence/index.html` report to `evidence/`.

## Deviations from the design document

- This package is `site-v2/` rather than replacing `site/`, as requested for
  slice 1.
- The model shells are generated now (the plan assigns them to slice 4) so the
  static artifact can be validated without changing the Pages workflow.
- The calculator uses catalog models only; custom models, import/export and the
  `cfg=` share format remain for slice 6.
