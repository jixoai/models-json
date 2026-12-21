# models-json site v2: design and phased plan

Status: research and design proposal (docs only). No product code is changed by this
document.

- Owner issue: [jixoai/keel#428](https://github.com/jixoai/keel/issues/428)
- Repository: [jixoai/models-json](https://github.com/jixoai/models-json)
- Worktree: `/Users/admin/Development/GitHub/jixoai/fde2e/.worktrees/models-json-site-v2-plan`
- Branch: `docs/site-v2-plan`, based on `origin/main` at `0942b73`
- Research date: 2026-12-17
- Scope: stack, information architecture and routing, vendor/iconName model, icon
  service, responsive icon loading, internationalization, ZCode design workflow,
  and an implementable slice plan.

Catalog counts in this document are historical design inputs from the `0942b73`
snapshot (`2026-12-16`: 10,387 models, 332 providers). They are not assertions;
the daily catalog changes size and every test derives counts from the current
catalog instead.

There is no `docs/site-v2/` directory at `0942b73`. This file establishes
`docs/SITE-V2.md` as the single design source for the v2 site. Implementation
decisions that follow from this document belong in a separate change after this
design is accepted.

## 0. Decisions at a glance

| Area | Decision |
| --- | --- |
| Stack | Vite 7.x + React 19.2 + TypeScript 5.9 + Tailwind CSS 4.1; shadcn/ui with the Base UI (`base-nova`) components; solid-glass stylesheet; `@ui-sdk/react` and `@ui-sdk/core` for the two interactions they own (SearchModel and the icon matrix grid); React Router 7 in library/data mode. |
| Static output | Vite client build plus a hand-written post-build shell generator. No Next.js, no Vike, no `vite-react-ssg`. |
| GitHub Pages deep links | Path canonical URLs with a real static HTML shell for every model, vendor, and top-level route. No hash canonical routes. `404.html` is only the fallback for unknown paths. |
| Browse and search | `/models/` is the single browse-and-search surface. `/search/` is a 200 compatibility alias whose canonical points at `/models/`. |
| Search overlay | A global `SearchModel` dialog opened by click or `mod+k`; client-side, name-only, no URL change while open, keyboard and focus complete, full-screen sheet on small screens. |
| Vendor model | `vendor` is the team or company that created the model. It is separate from the API `provider` and from `iconName`. It lives in the creator-only catalog (`dist/creators/catalog.json`), not in catalog schema v1. |
| iconName model | `iconName` names a concrete mark, which may be a vendor mark or a generation mark. It is resolved from the family and id first, then the vendor default, then a neutral placeholder. |
| Icon source | `@lobehub/icons-static-svg@1.107.0` (MIT) for drawings, plus explicitly licensed custom marks. No proprietary zcode assets. |
| Icon matrix | 32, 48, 64, 96, 128, 192, 256, and 512 px; SVG, PNG, WebP lossless, AVIF lossless, and AVIF lossy (q60) variants; all statically generated and committed for Pages. |
| Responsive serving | SVG first through `<picture type="image/svg+xml">`, then a WebP `srcset` with `sizes`, then a PNG fallback. An explicit `size` prop is the source of truth; a small Vite plugin exposes the manifest and validates usage in dev and build. |
| i18n | Twelve locales, static JSON catalogs, no runtime translation service. Locale is URL state through `?lang=<bcp47>`; the default `en` is unprefixed. |
| Design workflow | ZCode in-app browser and design mode for element picking, token inspection, and screenshots; a reproducible state matrix with light/dark, 1280/390, and real loading/empty/error/success triggers. The permission state is explicitly not applicable because the site is public read-only. |
| Load budgets | Home: at most 180 KB gzip JavaScript, 40 KB gzip CSS, 13 KB gzip metadata, and 30 KB of above-the-fold icons. No route ships more than 250 KB gzip JavaScript. LCP at most 2.0 s on a simulated 4G mobile profile; CLS below 0.05; INP below 200 ms. |

The rest of this document explains each decision, the evidence behind it, and the
slices that implement it.

## 1. Context and constraints

### 1.1 What the Owner asked for

The original issue asked for:

1. model detail pages with parameters and prices;
2. search;
3. real routing;
4. the exact price formula from the attached `models-price-chart.html`;
5. a dedicated price calculator with catalog import, custom models, and custom
   prices.

PR [jixoai/models-json#2](https://github.com/jixoai/models-json/pull/2) delivered
those five points on `0942b73`: 10,387 models, 332 providers, 36 passing tests,
`/search/`, `/models/`, `/calculator/`, and hash model deep links. The follow-up
comments on #428 add the real v2 scope:

1. browse and search are the same page and must be merged;
2. search becomes a `SearchModel` overlay, client-side, name-only;
3. introduce `vendor` as the team that made the model, orthogonal to `iconName`;
4. add internationalization;
5. use [deeplethe/solid-glass](https://github.com/deeplethe/solid-glass) plus
   shadcn/ui plus ui-sdk;
6. redesign with the ZCode design mode;
7. support the mainstream languages: Simplified Chinese, Traditional Chinese,
   English, Japanese, Korean, French, German, Russian, Spanish, Arabic, and any
   sensible additions.

The icon comments add three constraints that shape this design:

- every model carries an `iconName` that matches an icon service;
- the service offers 512 px down to 32 px in PNG, WebP, and AVIF, lossless by
  default and highly optimized;
- because GitHub Pages cannot adapt to `Accept` headers, all variants are static,
  and a dedicated icon service page lets a reader select rows and columns and
  download a ZIP that is assembled in the browser.

The earlier comment about the lite catalog size and a top-100 style selection
policy was later implemented as the `top-per-provider` lite policy (at most
three newest dated rows per provider; 924/10,399 = 8.9% at the 2026-12-17
snapshot). It remains a catalog-selection concern, not a site-v2 concern:
site-v2 now reads the creator-only catalog, and the v1 lite artifact keeps its
own schema and consumers.

The SSG comment asks for exact required sizes, either declared by the component
or generated by a transformer, with a Vite plugin that works in both dev and
build. It explicitly asks for community research first.

### 1.2 Current implementation inventory

Measured at `0942b73`:

| Item | Current state |
| --- | --- |
| Site implementation | Dependency-free vanilla ES modules under `site/assets/`; a hand-written router in [`site/assets/lib/routes.mjs`](../site/assets/lib/routes.mjs); views for home, search, detail, calculator, and not-found. |
| Site build | [`scripts/build-site.mjs`](../scripts/build-site.mjs) renders five HTML entry points, copies assets, writes `catalog-meta.json`, a 2.52 MB search index, and 32 detail shards. |
| Built output | 55 files, 9.5 MB total in `_site` at the current snapshot. |
| Home payload | 63 KB raw metadata, about 13 KB gzip. |
| Search payload | 2.52 MB raw, about 237 KB gzip. |
| Detail payload | One shard, 189 to 244 KB raw, about 18 KB gzip. |
| Tests | 36 tests, all passing with `node --test scripts/test.mjs`. |
| Model deep links | Canonical `/#/models/<provider>/<id>` because GitHub Pages cannot rewrite path routes to a 200 document. Legacy path routes are parsed by `404.html` and upgraded to the hash URL. |
| Catalog contract | Schema v1 in [`schema/v1/models-catalog.schema.json`](../schema/v1/models-catalog.schema.json); full `dist/models.json` is 14 MB; lite is 11 MB and 7,946 models at `0942b73` (now 924 models under the top-per-provider policy). |

The v2 design must preserve the catalog's v1 contract and the dependency-free
catalog pipeline. Only the site pipeline gains JavaScript dependencies.

### 1.3 Hard platform constraints

GitHub Pages is a static file host:

- no rewrites, no `try_files`, no `_headers`, no per-request content negotiation;
- published sites are limited to 1 GB; files over 50 MB warn and over 100 MB are
  rejected; the deployment timeout is 10 minutes;
- response headers are fixed by GitHub, so `Cache-Control`, `Content-Type`, and
  security headers cannot be customized per file or per repository;
- `200.html` is not a documented Pages convention; `404.html` is the documented
  fallback, but it returns HTTP 404.

These constraints are the reason for the static-shell routing decision in
section 3.4 and the full static icon matrix in section 5.

### 1.4 Non-negotiables for v2

- Zero runtime network beyond the site origin. No APIs, fonts, analytics, image
  CDNs, or third-party scripts at runtime.
- Catalog schema v1 is not broken. Anything site-specific stays in a site
  overlay until a separate schema review.
- Every canonical URL is HTTP 200 on GitHub Pages, including a direct load and a
  refresh of a model page.
- The calculator keeps byte-for-byte behavioral parity with the Owner formula
  and its existing tests.
- No fake states and no fake data in design evidence.

## 2. Stack decision

### 2.1 Chosen stack

**Decision:** the site becomes a Vite application:

| Layer | Choice | Reason |
| --- | --- | --- |
| Build | Vite 7.x with `@vitejs/plugin-react` 5.x | Fast dev server, route-level code splitting, a mature static build, and no server runtime. |
| UI runtime | React 19.2 and React DOM 19.2 | Required by shadcn/ui Base UI, solid-glass, and `@ui-sdk/react`; the current ecosystem baseline. |
| Language | TypeScript 5.9 | The vendor and icon resolvers, route parsing, and pricing need checked data shapes; the catalog stays JSON. |
| Styling | Tailwind CSS 4.1 through `@tailwindcss/vite` | Required by shadcn/ui and solid-glass; Tailwind 4 is CSS-first, so no JavaScript config file. |
| Component source | shadcn/ui with `base-nova` (Base UI) | shadcn/ui made Base UI the default in July 2026; solid-glass is written against the Base UI shadcn project. Components are copied into the repository, so they remain auditable and locally themeable. |
| Visual material | [solid-glass](https://github.com/deeplethe/solid-glass) stylesheet | One MIT stylesheet that themes shadcn/ui through its own tokens; light and dark are both designed. |
| Behavior library | `@ui-sdk/react` 0.1.0-beta.x and `@ui-sdk/core` | Used only for the two interactions that need behavior beyond shadcn's components: the command-palette overlay and two-dimensional grid selection. |
| Router | React Router 7 in library/data mode | Standard history, link, and scroll-restoration behavior without a framework or SSR requirement. |
| Static generation | Hand-written `scripts/prerender.mjs` plus `scripts/build-route-shells.mjs` | Renders the stable top-level and vendor pages with `react-dom/server`, then writes one small shell for each model path. This avoids a 10,000-page React render and keeps deploy time inside the Pages limit. |

The dependency set is deliberately small. React, React DOM, React Router,
shadcn components, solid-glass, and ui-sdk are the runtime; everything else is a
build or test dependency.

### 2.2 Responsibilities, so the layers do not duplicate each other

Mixing three UI sources is only safe if each behavior has exactly one owner.

| Surface | Owner |
| --- | --- |
| Buttons, inputs, fields, selects, tabs, tables, cards, badges, alerts, skeletons, spinners, empty states | shadcn/ui Base UI components, copied into `site/src/components/ui/` |
| Dialogs, sheets, popovers, menus, tooltips used by normal pages | shadcn/ui Base UI |
| Search overlay (dialog plus command list, keyboard and focus) | `@ui-sdk/react` `Dialog` and `Command` |
| Icon matrix roving focus and rectangular cell selection | `@ui-sdk/core` `createGridFocus` and `createCellRange` |
| Color, depth, radius, motion, and light/dark material | solid-glass tokens |
| Styling of the two ui-sdk surfaces | One compatibility stylesheet that maps ui-sdk `data-slot` attributes to solid-glass tokens; no second visual language |

`@ui-sdk/react` is beta software. It is pinned exactly, imported only from its
component entries, and covered by keyboard and focus tests. If the beta blocks a
slice, the fallback is shadcn `Command` inside a shadcn `Dialog`; the interaction
contract in section 3.3 does not change. This fallback is a risk control, not a
second plan.

Scaffold commands and CSS order are part of the decision:

```bash
npx shadcn@latest init          # choose the Base UI / base-nova style
npx shadcn@latest add deeplethe/solid-glass/solid-glass
npm install @ui-sdk/react @ui-sdk/core
```

```css
@layer ui-sdk;
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
@import "./solid-glass.css";
@import "./ui-sdk-solid-glass.css";
```

The solid-glass file replaces the `:root` and `.dark` color variables that
`shadcn init` writes; the ui-sdk compatibility file maps the two ui-sdk surfaces
onto solid-glass tokens and lives after the theme.

### 2.3 Build topology

```
models-json/
  dist/                         unchanged catalog output
  scripts/                      dependency-free catalog pipeline
    build.mjs
    validate.mjs
    ...
    build-site-data.mjs         new: catalog -> site/public/site-data
    build-icons.mjs             new: icon sources -> committed static matrix
    build-route-shells.mjs      new: built index + catalog -> 10k shells
  site/
    package.json                new: only the site toolchain
    package-lock.json
    vite.config.ts
    components.json             base-nova, aliases, Tailwind 4
    index.html                  Vite shell
    public/
      icons/                    committed generated icons + manifest
      site-data/                generated by build-site-data.mjs
    src/
      main.tsx
      app.tsx
      router/
      pages/
      components/
      data/
      i18n/
      pricing/
      styles/
    i18n/                       source JSON catalogs
    data/                       vendor, alias, icon registry overlays
    tests/
```

The catalog pipeline keeps running with bare Node 22 and no `npm install`. The
Pages workflow installs only the site dependencies:

```bash
npm ci --prefix site
npm --prefix site run build
node scripts/build-site-data.mjs
node scripts/build-icons.mjs --check
node scripts/build-route-shells.mjs
```

`build-icons.mjs --check` verifies that the committed matrix matches the registry
and hashes; it does not re-encode icons on every deploy. Icon regeneration is an
explicit command when the registry or the pinned source version changes.

Alternative stacks considered:

- **Next.js / Astro**: both can prerender, but they introduce a framework,
  routing model, and output conventions that the issue did not ask for; Astro's
  React islands also split the shadcn/solid-glass component model.
- **Vike**: capable and Vite-native, but it is a full framework for six routes;
  the static shell generator is less code and keeps the 10,000 model shells
  out of the React renderer.
- **`vite-react-ssg`**: maintained for React Router 6-era applications; the
  project now points React Router 7 users at React Router's own prerendering.
- **Keep vanilla JS**: fails the shadcn, solid-glass, and ui-sdk requirement and
  makes the vendor, icon, and i18n state hard to type and test.

### 2.4 Bundle and initial-load budgets

Budgets are per route, gzip, and enforced in CI. They include React, the router,
the components on that route, and the compatibility CSS. Catalog data is measured
separately so a data regression cannot hide inside a JavaScript budget.

| Route | JavaScript | CSS | Data on first load | Icons above the fold |
| --- | --- | --- | --- | --- |
| Home `/` | 180 KB | 40 KB | 14 KB metadata | 30 KB |
| Browse `/models/` | 210 KB | 40 KB | 236 KB total: 13 KB metadata + 223 KB search index; the 90 KB name index is only for the overlay | 30 KB |
| Model `/models/...` | 190 KB | 40 KB | 32 KB: 13 KB metadata + at most 18.9 KB one shard | 10 KB |
| Vendor `/vendors/<id>/` | 190 KB | 40 KB | 30 KB vendor data | 10 KB |
| Calculator `/calculator/` | 220 KB | 40 KB | 32 KB initial: 13 KB metadata + at most 18.9 KB one shard; the 90 KB name index loads only when the picker is used | 5 KB |
| Icon service `/icons/` | 200 KB | 40 KB | 60 KB manifest | 50 KB |
| Hard ceiling | 250 KB on any route | 40 KB | 260 KB browse, 34 KB model/calculator initial, 112 KB overlay | n/a |

The data column was revised on 2026-12-17 after the slice-1 measurement at
catalog snapshot `2026-12-16`: metadata is 64,975 bytes raw / 13,166 bytes gzip
(level 9), the search index is 2,640,262 bytes raw / 228,602 bytes gzip, the
largest detail shard is 19,314 bytes gzip, and the name index is 758,967 bytes
raw / 91,749 bytes gzip. The earlier 168 KB browse-index estimate is not
reachable with the current row shape; the browse surface uses the full search
index so the overlay can stay on the compact name index. `scripts/build-site-v2.mjs`
enforces these ceilings with `checkDataBudgets`, and the `site-v2` job in
`update.yml` runs typecheck, unit tests, build and shell/data validation on pull
requests.

Additional targets: LCP at most 2.0 s on a simulated 4G mobile profile, CLS below
0.05, INP below 200 ms, no more than 10 first-load requests on home, and zero
requests to another origin.

Slice 2 lowers the data column by switching site-v2 to the creator-only catalog:
187 models, 17 official providers, search index 53,628 bytes raw / 5,362 bytes
gzip (level 9), meta 7,694 bytes raw / 2,763 bytes gzip (featured rows carry
vendor/iconName and defaultTimeTier) and name index 14,038 bytes raw / 2,378
bytes gzip at the 2026-12-18 creator snapshot. The icon slice adds a committed
static asset matrix (not in the initial route payload): 16 creator marks, 1,075
files, 2.03 MB of variant bytes (single path; stable aliases and manifests add
disk copies) with per-icon models served on demand. For detail shards, the
largest by raw size is `1f.json` at 12,722 bytes raw / 1,604 bytes gzip, while
the largest by gzip is `05.json` at 10,551 bytes raw / 1,746 bytes gzip; the
budget uses the max gzip shard (1,746 bytes). The budgets above are unchanged
ceilings, not targets to fill; they leave room for the 12-locale slice.

Enforcement:

- `scripts/check-bundle.mjs` reads the Vite manifest and fails when a route
  entry exceeds its budget.
- A build-time check asserts that every route chunk is below the hard ceiling and
  that no external URL appears in the built HTML, CSS, or JavaScript.
- The icon manifest check asserts that above-the-fold icons referenced by the
  home and browse pages are within the icon budget.
- A performance budget check runs Lighthouse or equivalent in the evidence
  slice; the numbers are stored with the build commit.

Solid-glass itself is 55.8 KB raw and 14.1 KB gzip. The current site CSS is 28.9
KB raw and 6.2 KB gzip. The budget leaves room for Tailwind utilities and the
ui-sdk compatibility layer without returning to a monolithic stylesheet.

### 2.5 Keeping zero runtime network

The runtime contract:

- every `fetch` is same-origin and points at a build artifact under
  `/site-data/` or `/icons/`;
- no fonts are loaded from a CDN; the font stack is the system UI stack with
  explicit CJK and Arabic fallbacks;
- no analytics, no third-party scripts, no remote images, no runtime translation
  service;
- the calculator, icon service, and search run entirely in the browser;
- the ZIP download fetches only same-origin icon files that already exist.

The built HTML carries a CSP meta tag compatible with a static host:

```text
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self';
connect-src 'self';
object-src 'none';
base-uri 'self';
form-action 'self';
```

`style-src 'unsafe-inline'` is present because React and some component
libraries set style attributes; scripts stay strict. If a later audit removes
inline styles, that token is removed as well.

A service worker is not required for the zero-runtime-network guarantee and is
not part of v2. Offline caching can be added later without changing the data
contract.

### 2.6 Migration from the vanilla implementation

The migration is behavior-preserving and route-preserving:

| Current file | v2 destination | Migration rule |
| --- | --- | --- |
| `site/assets/lib/routes.mjs` | `site/src/router/routes.ts` | Keep the same parse rules for provider/id including slashes; add path canonicalization and locale query handling. |
| `site/assets/lib/data.mjs` | `site/src/data/catalog.ts` | Same shard algorithm and cache semantics; typed responses. |
| `site/assets/lib/search.mjs` | `site/src/search/name-search.ts` | Replace full-field scoring with name-only scoring for the overlay; keep deterministic tie-breaks. |
| `site/assets/lib/pricing.mjs` | `site/src/pricing/pricing.ts` | Port first, with the existing tests as the oracle; no formula edits. |
| `site/assets/lib/store.mjs` | `site/src/calculator/storage.ts` | Keep the storage key and export format. |
| `site/assets/views/*` | `site/src/pages/*` and `site/src/components/*` | Rebuild as React components; do not port HTML strings. |
| `site/assets/styles.css` | `site/src/styles/*` | Delete after visual parity; solid-glass and shadcn are the only visual sources. |
| `site/index.html` | `site/index.html` plus shell generator | Keep the no-inline-script rule and absolute release links. |

Cutover rules:

1. Port the pricing module and its 36 tests before any view work. The calculator
   is the highest-risk behavior and the easiest to compare numerically.
2. Keep the URL contract during migration; old model links, calculator presets,
   and `cfg=` share links must continue to resolve.
3. Build the new site in `site/`; do not leave two live visual systems. The old
   assets are deleted when the new routes reach parity.
4. Keep `scripts/test.mjs` as the catalog and pricing oracle; add Vitest and
   Playwright for React behavior and browser evidence. A test is not removed
   because it moved frameworks.
5. Rollback is a revert of the Pages deployment commit. No runtime feature flag
   is needed because the output is static.

### 2.7 Accessibility and RTL

Target WCAG 2.2 AA:

- one visible focus style defined once and used by every interactive element;
- 44 by 44 px minimum touch targets;
- semantic landmarks, one `h1` per page, ordered headings, skip link;
- labels for every input, `aria-live` for async result counts and status;
- no color-only state; badges include text;
- tables have captions and header scopes;
- `prefers-reduced-motion` disables non-essential motion;
- contrast checked in a real browser against solid-glass composited surfaces,
  not against token values in isolation.

RTL:

- `<html lang>` and `<html dir>` are set from the locale metadata;
- layout uses logical properties (`margin-inline`, `padding-inline`,
  `inset-inline`, `text-align: start`) and no fixed `left`/`right`;
- directional icons (chevrons, arrows) mirror under `[dir="rtl"]`;
- the icon matrix and tables are tested at 390 px in Arabic;
- model ids, code, and prices stay left-to-right (`dir="ltr"` on those spans).

## 3. Information architecture and routing

### 3.1 Canonical routes

| Route | Purpose | Status |
| --- | --- | --- |
| `/` | Home: snapshot summary, search trigger, featured models and vendors, release artifacts. | 200 static shell |
| `/models/` | The single browse-and-search surface. Query state: `q`, `vendor`, `kind`, `sort`, `page`, `lang`. | 200 static shell |
| `/models/<provider>/<id>/` | Canonical model page. `<id>` may contain slashes; each segment uses the reversible `~HH` escape below. | 200 shell per model |
| `/vendors/` | Vendor index, grouped by kind and model count. | 200 static shell |
| `/vendors/<vendor>/` | Vendor page: brand, families, models across providers, price range. | 200 shell per vendor |
| `/calculator/` | Price calculator, catalog import, custom models, share URLs. | 200 static shell |
| `/icons/` | Icon service: matrix, preview, ZIP download. | 200 static shell |
| `/search/` | Compatibility alias for old links; renders `/models/` and canonicalizes to `/models/`. | 200 alias |
| `/404.html` | Unknown paths and malformed URLs. | 404 fallback |

Canonical model identity stays `provider/id`. Vendor is metadata and a separate
navigation axis; putting vendor into the model path would duplicate the same
model across providers and create canonical ambiguity. A model page shows both
"Vendor" and "Available via provider", and each links to its own page.

Canonical URL examples:

```text
https://models.jixoai.com/
https://models.jixoai.com/models/
https://models.jixoai.com/models/deepseek/deepseek-v4-pro/
https://models.jixoai.com/models/abacus/MiniMaxAI/MiniMax-M3/
https://models.jixoai.com/models/amazon-bedrock/amazon.nova-2-lite-v1~3A0/
https://models.jixoai.com/models/cloudflare-workers-ai/~40cf/aisingapore/gemma-sea-lion-v4-27b-it/
https://models.jixoai.com/vendors/
https://models.jixoai.com/vendors/deepseek/
https://models.jixoai.com/calculator/?model=deepseek%2Fdeepseek-v4-pro
https://models.jixoai.com/icons/?icon=deepseek&sizes=64%2C128&formats=svg%2Cwebp
```

Model ids with slashes stay readable: the first segment after `/models/` is the
provider, and the remaining segments are joined back into the id.

Path segments use a reversible URL-safe escape instead of percent-encoding:
each UTF-16 code unit outside `A-Za-z0-9._-` becomes `~HH` (`:` is `~3A`, `@`
is `~40`, `+` is `~2B`, and a literal `~` is `~7E`). The same text is the URL
segment and the static shell directory name, so a standard static server finds
the file after one URL decode. Percent-encoded segments are not canonical.

### 3.2 Merging browse and search

**Decision:** `/models/` is the only browse surface. `/search/` disappears from
the navigation and becomes a 200 compatibility alias.

- `/models/` has a compact toolbar: name filter, vendor filter, kind filter,
  price-availability filter, sort, and a result count.
- The same page owns the result list, pagination, URL state, and empty state.
- `/search/?q=...` renders the `/models/` surface, keeps the query, and sets the
  canonical to `/models/?q=...`. It is not linked from the UI.
- The global header search control opens `SearchModel`; it does not navigate to
  a search page.
- The home hero search control opens `SearchModel` too. There is no second search
  implementation.

`/models/` paginates or windows results; it never renders 10,387 rows at once.
The URL carries the page or cursor so back and forward restore the same view.

### 3.3 SearchModel overlay

`SearchModel` is a global overlay, not a page.

Behavior contract:

| Concern | Contract |
| --- | --- |
| Trigger | Header button, home hero search button, and `mod+k` (`Cmd+K` on Apple platforms, `Ctrl+K` elsewhere). The trigger has an accessible name and a visible keyboard hint only where it is genuinely useful. |
| Data | A generated `site-data/search-names.json` containing `displayName`, `provider`, `id`, `kind`, `vendor`, and `iconName` per model. Measured name-only index with vendor and iconName: about 0.85 MB raw, 112 KB gzip at the current snapshot. The browse page uses a separate `browse-index.json` with context and baseline prices (1.04 MB raw, 168 KB gzip). |
| Matching | Client-side, name-only. Normalize case and diacritics; score exact, prefix, token-prefix, and substring matches; tie-break by display name, provider, id. No provider, family, or description search in the overlay. |
| URL | Opening, typing, moving the highlight, and closing do not change the URL. Selecting a result navigates to the model path. Deep-linkable filtered browse state stays on `/models/?q=`. |
| Keyboard | `mod+k` opens from anywhere; `ArrowDown` and `ArrowUp` move the active option; `Enter` opens; `Esc` closes; `Home` and `End` move to the ends; `Tab` stays inside the dialog. |
| Focus | Focus moves into the input on open; the list uses `aria-activedescendant` and `role="listbox"` semantics; focus returns to the trigger on close. No focus trap escapes, no background scroll. |
| Mouse and touch | Click opens; click on a result navigates; clicking the scrim closes; a full-screen sheet is used below 640 px. |
| States | Loading (index fetch), empty (no match with a clear query), error (index fetch failed with retry), success. These are real states, not demo fixtures. |
| Performance | Index is fetched on first open and cached for the session; the first 50 results render; no virtualization is needed for the result set; typing is debounced at 80 to 120 ms. |
| Accessibility | Dialog title and description; input label; live result count; no keyboard-only action without a pointer equivalent. |

The overlay uses `@ui-sdk/react` `Dialog` and `Command`. The command list is
fed from the name index rather than from command definitions; the `Command`
behavior provides keyboard movement, active-option tracking, and list semantics.
A small adapter maps the command item value to the model key and renders vendor
icon plus display name plus provider id.

Opening the overlay must not scroll the page or jump the layout. The dialog is
portaled and the background is inert; the page scroll position is preserved.
Closing restores the previous focus and scroll position.

### 3.4 GitHub Pages 200 deep links

**Decision:** generate a real static shell for every canonical model path and
every vendor path. Do not use hash routes as canonical, and do not rely on
`404.html` to render deep links.

Why this is the defensible choice:

- a file at `_site/models/<provider>/<id>/index.html` is served with HTTP 200 on
  direct load, refresh, and share;
- there is no redirect, no hash, no 404 status, and no client-side URL rewriting
  before the first paint;
- GitHub Pages has a 1 GB published-site limit; 10,387 small shells are well
  below it, and there is no documented file-count limit;
- the shell is tiny and reuses the Vite-built asset URLs, so it stays in sync
  with hashed JavaScript and CSS.

Shell construction:

1. Vite builds `_site/index.html` with hashed `/assets/*` references.
2. `scripts/build-route-shells.mjs` reads that built index once.
3. For each catalog model, it writes
   `_site/models/<provider>/<id segments>/index.html` by replacing only the
   title, description, canonical, Open Graph, and optional preload tags. A model
   shell preloads exactly the detail shard computed by the same `fnv1a32`
   function the client uses.
4. For each vendor, it writes `_site/vendors/<vendor>/index.html` the same way.
5. Top-level routes are rendered by the prerender step or copied from the Vite
   build.
6. Every shell contains the same module script and no inline script. The app
   parses `location.pathname`, selects the route, and loads one detail shard.

Model ids at the current snapshot contain only `A-Za-z0-9._~:@/+-`; there are no
spaces, `#`, or `?`, and no case-insensitive collisions. The generator splits the
id on `/`, applies the reversible `~HH` escape from section 3.1, and refuses to
write a shell for an unsafe raw segment rather than inventing a lossy slug. The
URL text and the shell directory text are identical, so a colon or `@` never
appears in a directory name and a standard static server resolves the URL after
one decode. The slice-1 build was sampled with `python3 -m http.server` for
`~3A`, `~40`, and slash-containing ids. `.github/workflows/pages.yml` now
deploys these shells to GitHub Pages; the first post-deploy deep-link
verification is tracked in jixoai/models-json#8.

Shell size estimate: about 2.0 to 2.5 KB each after minification, so 10,387
shells add about 21 to 26 MB to the published site. The current site is 9.5 MB;
the v2 artifact with icons and JavaScript is expected to be 40 to 55 MB, well
under 1 GB. The deploy gate measures the artifact and the Pages deployment time;
if either approaches the 10-minute timeout, the generator can be narrowed to a
two-tier scheme (shells for lite plus hash fallback for the long tail), but that
is a measured contingency, not the default.

Alternatives rejected:

- **Hash routes** (`/#/models/...`): HTTP 200, but a poor share URL, no clean
  canonical path, and the issue explicitly asks for proper routing.
- **`404.html` redirect trick**: the document is served with HTTP 404; the
  canonical URL is not a 200 resource, and search engines see errors.
- **`200.html`**: not documented for GitHub Pages and not guaranteed.
- **Cloudflare Worker rewrite**: adds a runtime service and a second deployment
  path; the site is meant to be static.
- **A shell for every locale**: would multiply the model shell count by twelve.
  The locale decision in section 6 avoids that.

`404.html` remains a real not-found page with a search entry and links to
`/models/`; it does not redirect canonical paths.

### 3.5 Back, forward, share, and scroll

- Model, vendor, and top-level navigation uses `pushState`.
- Filter typing and sort changes use `replaceState` after a debounce, so the back
  button does not walk through every keystroke.
- Scroll restoration is per history entry. Returning to a browse result restores
  the list scroll and the active page; opening a model starts at the top.
- The overlay does not create history entries.
- Copy-link uses the canonical URL including `?lang=` when a non-default locale
  is active.
- A route change updates `document.title`, the canonical link, the Open Graph
  title and description, and moves focus to the page `h1` or a skip target.
- Invalid provider/id combinations render a real not-found state with a link to
  the vendor or browse page; they never redirect to a random model.

### 3.6 Legacy redirects and compatibility

| Old URL | Behavior |
| --- | --- |
| `/search/?q=claude&provider=openai` | 200 alias renders browse with the query; canonical `/models/?q=claude` (provider filter becomes vendor/kind state if it is still meaningful). |
| `/#/models/<provider>/<id>` | The home document loads, the app parses the hash, and replaces the URL with the path form without a reload. Refresh then hits the 200 shell. |
| `/models/<provider>/<id>` without trailing slash | GitHub Pages serves or redirects to the slash form; canonical links always include the trailing slash. |
| `/calculator/?model=...&cfg=...` | Unchanged route and query contract. |
| Unknown paths | Real 404 page with search and browse links. |

The hash-to-path upgrade is one-way and idempotent. It does not run when the path
is already canonical.

### 3.7 Metadata and SEO

- Every shell has a unique title, description, canonical, and Open Graph tags.
- Model pages use the model display name and vendor name in the title; the
  description includes provider, kind, context window, and whether a baseline
  price exists.
- Vendor pages use the vendor name and model count.
- A static `sitemap.xml` lists top-level, vendor, and model pages. It is split if
  it exceeds the sitemap limits; it is generated from the same catalog as the
  shells.
- `robots.txt` points at the sitemap and allows all public pages.
- `hreflang` is emitted on the indexable top-level and vendor pages; model pages
  self-canonicalize and declare `x-default`. Section 6.5 explains the locale
  tradeoff.
- No structured data is required for v2, but `SoftwareApplication` or `Dataset`
  JSON-LD can be added later without changing routes.

## 4. Vendor and iconName model

### 4.1 Definitions

Three concepts must stay separate:

| Concept | Meaning | Example |
| --- | --- | --- |
| `provider` | The catalog's API provider or reseller that publishes this model entry and its price. | `302ai`, `openrouter`, `amazon-bedrock`, `google-vertex`, `alibaba` |
| `vendor` | The team or company that created the model. | `deepseek`, `anthropic`, `alibaba`, `bytedance` |
| `iconName` | The concrete mark to draw for this model or generation. | `deepseek`, `claude`, `qwen`, `doubao`, `gemini`, `gemma` |

They are orthogonal in both directions:

- one vendor has several iconNames (`google` uses `gemini` and `gemma`; `xai`
  uses `grok` and `xai`; `alibaba` uses `qwen`; `bytedance` uses `doubao`);
- one iconName can appear under several providers (`deepseek` appears under
  `deepseek`, `302ai`, `openrouter`, `alibaba`, `byteplus`, and others);
- one provider can host several vendors (`alibaba` hosts Qwen, GLM, DeepSeek,
  and MiniMax entries; `google-vertex` hosts Anthropic Claude entries).

The UI must never infer vendor from provider alone.

### 4.2 Resolution algorithm

Vendor resolution runs in this order; the first hit wins:

1. **Explicit model override.** `site/data/model-overrides.json` for a known
   ambiguous id. This is the escape hatch and the audit trail.
2. **Vendor namespace in the id.** The first path segment of an id such as
   `meta-llama/...`, `mistralai/...`, `qwen/...`, `MiniMaxAI/...`, or
   `tencent/...` maps through the alias table.
3. **Family map.** Longest-prefix match on `model.family`; for example
   `claude-opus` and `claude-fable` to Anthropic, `gpt-codex` to OpenAI,
   `gemini-flash` to Google, `seed-pro` to ByteDance, `deepseek-pro` to DeepSeek,
   `qwen-coder` to Alibaba, `kimi-code` to Moonshot, `glm-air` to Zhipu, and
   `minimax-m` to MiniMax.
4. **Name and id token match.** Word-boundary or separator-boundary matching for
   families without a family value: `GLM-5.2`, `Kimi K3`, `Llama 3.3`,
   `Hunyuan-A13B`, `MiMo-V2.6`, `Step 5`, `ERNIE`, and similar. Matching is
   case-insensitive and never substring-only inside an unrelated word.
5. **First-party provider prior.** Only when no family or name evidence exists:
   a provider listed as a vendor's first-party endpoint in
   [`config/mainstream-providers.json`](../config/mainstream-providers.json)
   maps to that vendor. This is a weak prior, not a rule; hosted third-party
   models under the same provider are caught by steps 2 to 4 first.
6. **Explicit unknown.** `vendorId: "unknown"`, `vendorName: "Unknown vendor"`,
   and a neutral icon. The model is still browsable and priced; it is not
   assigned a wrong brand.

`iconName` resolution runs separately:

1. explicit `iconName` override;
2. family-specific icon map, longest prefix;
3. vendor default icon;
4. `null`, which renders the neutral placeholder.

A missing icon is not an error; a wrong vendor's mark is. The coverage gate
requires every model to resolve to a vendor (possibly `unknown`) and every
non-null iconName to exist in the icon registry. It never falls back to the
provider's logo when the provider is a reseller.

### 4.3 Mapping sources and heuristics

| Source | Use | Limit |
| --- | --- | --- |
| `models.dev` provider and family values, already in the catalog | Primary family signal; first-party provider prior | Family values are inconsistent and sometimes null; providers host third-party models. |
| OpenRouter and reseller model ids | Vendor namespace prefixes (`meta-llama/`, `mistralai/`, `qwen/`, `MiniMaxAI/`, `tencent/`) | Prefixes are not uniform across resellers. |
| Display names | Token fallback for families with no family value | Marketing names can mention a host or a router. |
| `config/mainstream-providers.json` | Curated provider-to-vendor grouping and first-party prior | Provider-level only; not a model-level truth. |
| `site/data/vendors.json` | Curated canonical vendor registry, aliases, defaults, and ambiguity notes | Must be maintained; covered by tests. |
| `site/data/model-overrides.json` | Explicit exceptions with a reason and source | Should stay small; every entry is reviewed. |

The resolver is deterministic and pure. Given the same catalog and overlay it
produces the same output bytes, which keeps site data reproducible.

### 4.4 Alias policy

Canonical vendor ids are lower-case slugs. Aliases are exact, lower-case keys and
resolve to one canonical id:

| Alias examples | Canonical | Note |
| --- | --- | --- |
| `qwen`, `qwen-ai`, `dashscope`, `alibaba-cloud`, `alibaba-model-studio` | `alibaba` | The vendor is Alibaba; Qwen is its model family and icon. |
| `moonshot-ai`, `moonshot-kimi`, `kimi` | `moonshot` | The vendor is Moonshot AI; Kimi is the product family and icon. |
| `zhipu-ai`, `bigmodel`, `glm` | `zhipu` | Zhipu AI; GLM is the model family. |
| `bytedance`, `byteplus`, `volcengine`, `doubao` | `bytedance` | ByteDance; BytePlus and Volcengine are endpoints, Doubao and Seed are families. |
| `tencent`, `tencent-tokenhub`, `hunyuan`, `hy` | `tencent` | Tencent; Hunyuan and Hy are model families. |
| `meta-llama`, `llama` | `meta` | Meta; Llama is a model family. |
| `mistralai` | `mistral` | Mistral AI. |
| `xai`, `grok` | `xai` | xAI; Grok is a model family. |
| `google-gemini`, `gemini`, `gemma` | `google` | Google; Gemini and Gemma are families. |
| `anthropic`, `claude` | `anthropic` | Anthropic; Claude is a model family. |
| `openai`, `gpt` | `openai` | OpenAI; GPT is a model family. |

Rules:

- aliases are exact matches, never fuzzy;
- `openai-compatible` is a protocol, not OpenAI, and never resolves to OpenAI;
- `zai` and `z.ai` are a distinct international brand from Zhipu; they are not
  silently folded into `zhipu`;
- a reseller's own brand never aliases to the model creator;
- an alias never overrides an explicit model override;
- adding an alias requires a test case and a note in the registry.

### 4.5 Where the mapping lives

**Decision:** the mapping lives in the site data overlay, not in catalog schema
v1.

```
site/data/
  vendors.json            canonical vendors, display names, aliases, defaults
  vendor-families.json    family and id-token rules
  icon-registry.json      iconName -> source, license, kind, variants
  model-overrides.json    explicit model-level vendor/iconName exceptions
```

`scripts/build-site-data.mjs` joins the catalog with this overlay and writes:

```text
site/public/site-data/
  catalog-meta.json       counts, vendors, featured, payload metadata
  search-names.json       name-only rows with vendor and iconName (overlay)
  browse-index.json       compact rows with context and baseline prices (browse)
  models/NN.json          detail shards with vendor and iconName added
  vendors.json            vendor pages and family groupings
```

The full `dist/models.json` and `dist/models.lite.json` remain byte-compatible
with schema v1. If consumers later want `vendor` and `iconName` in the catalog,
that is an additive optional-field proposal with its own schema review, tests,
and release note. The site overlay remains the source until that review happens.
This avoids a daily catalog build that depends on site curation, and it avoids
breaking Keel and other consumers that pin schema v1.

**Implementation note (slice 2, 2026-12-18).** The creator-only data source
landed ahead of the overlay described above. `config/creators.json` is the
audited 16-creator registry; `scripts/build-creators.mjs` reads the committed
models.dev official-provider fixture and writes
`dist/creators/catalog.json` (schema
[`schema/creator/v2/catalog.schema.json`](../schema/creator/v2/catalog.schema.json),
`schemaVersion: "2"`). The artifact carries `vendor` (creator id) and
`iconName` (creator mark) on every model, and only official provider rows.
`scripts/build-site-v2-data.mjs` projects that artifact into the existing
`catalog-meta.json`, `search-index.json`, `search-names.json` and
`models/NN.json` payloads; `scripts/build-site-v2.mjs` consumes those payloads
instead of `dist/models.json`. The `vendor`/`iconName` overlay files in
`site/data/` and the vendor-page grouping below remain the design target for a
later slice; the current data semantics are already creator-scoped and
deployer-free.

### 4.6 Worked model to vendor to iconName examples

These are rows from the creator-only catalog (`dist/creators/catalog.json`,
2026-12-18), chosen to show provider, vendor, and iconName as three independent
axes. `iconName` is the creator mark in this slice; generation marks are later
work.

| Model row | Provider | Vendor | iconName | Why |
| --- | --- | --- | --- | --- |
| `deepseek/deepseek-flash` | `deepseek` | `deepseek` | `deepseek` | First-party DeepSeek. |
| `alibaba/qwen3.8-max` | `alibaba` | `alibaba` | `alibaba` | Alibaba's own Qwen family; the creator mark is Alibaba. |
| `alibaba-cn/qwen-doc-turbo` | `alibaba-cn` | `alibaba` | `alibaba` | Regional official endpoint: provider differs from the creator. |
| `minimax/MiniMax-M3` | `minimax` | `minimax` | `minimax` | First-party MiniMax. |
| `byteplus/seed-2-0-pro-260328` | `byteplus` | `bytedance` | `bytedance` | ByteDance Seed; BytePlus is the official endpoint. |
| `volcengine/doubao-seed-2-2-turbo-261215` | `volcengine` | `bytedance` | `bytedance` | Same creator and generation, different official endpoint. |
| `tencent-tokenhub/hy4` | `tencent-tokenhub` | `tencent` | `tencent` | Tencent Hy family on Tencent's official gateway. |
| `zhipuai/glm-4.6` | `zhipuai` | `zhipu` | `zhipu` | Zhipu's own GLM family. |
| `moonshotai/kimi-k3` | `moonshotai` | `moonshot` | `moonshot` | Moonshot's own Kimi family. |
| `meta/muse-spark-1.2` | `meta` | `meta` | `meta` | Meta's own Muse family. |
| `anthropic/claude-opus-4-6` | `anthropic` | `anthropic` | `anthropic` | Anthropic's own Claude family. |
| `google/gemini-3.1-pro-preview` | `google` | `google` | `google` | Google's own Gemini family. |
| `openai/gpt-5.2` | `openai` | `openai` | `openai` | OpenAI's own GPT family. |

The creator catalog deliberately drops rows whose canonical id belongs to
another creator even when they appear under an official provider: for example
`tencent-tokenhub/deepseek-v4-pro`, `alibaba/ZHIPU/GLM-5.2`, and
`byteplus/deepseek-v4-pro` are hosted third-party offers, not creator
declarations. They do not get a vendor or an iconName in the creator artifact.

Generation-specific marks (a `qwen` or `kimi` mark distinct from the creator
mark) and the full icon registry remain later slices. The current contract is
strictly: `iconName` is the creator mark, it is orthogonal to `provider`, and a
missing icon is rendered as a neutral placeholder rather than a provider logo.

### 4.7 Coverage and quality gates

- Every model resolves to a vendor or explicit `unknown`; coverage is 100%, with
  `unknown` capped and reviewed.
- Every non-null iconName exists in the icon registry and has at least an SVG
  plus one raster format.
- The creator-catalog tests cover the provider/vendor/iconName rows above and
  assert that hosted third-party rows are dropped, not assigned to the host.
- A test asserts that a reseller provider never forces its own vendor when the
  family clearly belongs to another vendor.
- A test asserts that an unknown vendor gets the neutral placeholder, not a
  provider logo and not another vendor's mark.
- The resolver is deterministic: the same catalog and overlay produce identical
  output bytes.
- Vendor display names are checked for duplicates; aliases cannot collide with
  canonical ids.
- Each override has a `reason` and a `source`; an override without both fails
  the data check.

### 4.8 Vendor page view model

A vendor page groups catalog rows so a reader can see the vendor's work without
reading 10,000 provider entries:

- header: vendor name, icon, total models, number of providers, families, price
  range for models with a baseline;
- family sections: one section per family prefix, ordered by model count;
- one row per normalized display name within a family, showing the best
  (lowest) baseline input and output price, the number of providers, and a link
  to a canonical provider/id row;
- expanding a row lists the provider-specific entries with their own prices and
  links.

The canonical link for a grouped row prefers a first-party provider row; if
none exists, it uses the lexicographically first provider id. This is a view
model only; every provider-specific model page remains addressable.

## 5. Icon service

### 5.1 Source and licensing

**Decision:** use the MIT-licensed drawings from
`@lobehub/icons-static-svg@1.107.0` and explicitly licensed custom marks. Do not
copy any zcode asset.

Evidence and precedent:

- `@lobehub/icons-static-svg@1.107.0` is MIT and published by LobeHub
  ([npm](https://www.npmjs.com/package/@lobehub/icons-static-svg),
  [repository](https://github.com/lobehub/lobe-icons),
  [MIT license](https://github.com/lobehub/lobe-icons/blob/master/LICENSE)).
- The package tarball is 812 KB; its unpacked `icons/` directory is 4.8 MB and
  contains 1,001 files (390 base names, with `-color`, `-text`, and `-mono`
  variants).
- Keel's [`docs/PROVIDER-LOGOS.md`](https://github.com/jixoai/keel/blob/main/docs/PROVIDER-LOGOS.md)
  and [`web/src/data/provider-logos.ts`](https://github.com/jixoai/keel/blob/main/web/src/data/provider-logos.ts)
  already use this package, normalize the marks, record the pinned source, and
  explicitly reject zcode's proprietary `app.asar` assets because no
  redistribution grant is documented. v2 follows the same position.

Licensing rules:

- Copy the MIT text to `site/icons/LICENSE-lobe-icons` and add a `NOTICE` entry.
- `icon-registry.json` records, per iconName, the pinned source file, the upstream
  version, the license (`MIT` or an explicit custom license), the kind
  (`brand` or `mono`), the optional dark ink, and a trademark note.
- The marks are used nominatively to identify the model or vendor; no endorsement
  is claimed. A takedown request replaces the file and the registry row without
  changing component code.
- Custom marks are allowed only when the repository owns them or has a written
  license. A missing license means the neutral placeholder, not a guessed logo.
- No zcode icons, no icons extracted from proprietary applications, and no
  unlicensed brand marks from screenshots.

Availability findings from the pinned set:

- available for the requested examples: `deepseek`, `qwen`, `kimi`, `zhipu`,
  `minimax`, `doubao`, `hunyuan`, `meta`, `mistral`, `grok`, `xai`, `openai`,
  `anthropic`, `claude`, `gemini`, `gemma`;
- not present as a dedicated mark: `seed`, `llama`, `codestral`, and a plain
  `glm`; the registry uses `doubao`, `meta`, `mistral`, and `zhipu`/`glmv`
  respectively, unless a custom, licensed mark is added.

### 5.2 Asset matrix

Sizes: 32, 48, 64, 96, 128, 192, 256, 512 px.

Formats:

| Row | File | Lossless | Notes |
| --- | --- | --- | --- |
| SVG | `vector.svg` | yes | One vector file serves every size; a matrix cell for SVG points at the same file. |
| PNG | `<size>.png` | yes | Rendered fresh from the vector at each size, palette plus maximum compression. |
| WebP | `<size>.webp` | yes | Lossless WebP; the best general raster default for flat marks. |
| AVIF | `<size>.avif` | yes | Lossless AVIF; larger than WebP for these graphics, but provided because the Owner asked for lossless default. |
| AVIF optimized | `<size>-q60.avif` | no | Optional lossy variant for readers who want a smaller AVIF; clearly labeled, never the default. |

The page also offers client-side WebP/PNG re-rendering at custom sizes and a
lossy quality preview. AVIF client-side encoding is not promised; section 5.5
covers the feature detection and fallback.

File naming:

```text
/icons/<iconName>/vector.svg
/icons/<iconName>/32.png  ... 512.png
/icons/<iconName>/32.webp ... 512.webp
/icons/<iconName>/32.avif ... 512.avif
/icons/<iconName>/32-q60.avif ... 512-q60.avif
/icons/manifest.json
```

For mono marks, the raster matrix is generated in two inks (light and dark) or
the page selects the ink from the current theme. The SVG keeps `currentColor` for
downloads; the registry documents that a standalone SVG inherits the page color
and that raster files carry an explicit ink. The service page exposes a light/dark
preview toggle, not a silent color change.

### 5.3 Optimization and measured storage

All rasters are rendered fresh from the vector at the target size, not resampled
from the 512 px file. SVGs are normalized with SVGO: remove editor metadata,
normalize the `1em` box to the source viewBox, and keep the path geometry and
brand colors. Encoders are pinned and deterministic; the manifest stores a
SHA-256 of each output.

Measured on 2026-12-17 with `sharp` 0.35.5 on 18 representative marks (OpenAI,
Anthropic, Gemini, DeepSeek, Moonshot, Zhipu, Alibaba Cloud, Volcengine,
MiniMax, Qwen, ByteDance, Tencent, Meta, Mistral, Doubao, Hunyuan, Kimi, Grok)
across the eight sizes:

| Variant | Bytes for 18 icons | Average per icon |
| --- | ---: | ---: |
| SVG source | 30,492 | 1.7 KB |
| PNG, 8 sizes, lossless | 453,964 | 25.2 KB |
| WebP, 8 sizes, lossless | 400,828 | 22.3 KB |
| AVIF, 8 sizes, lossless | 854,345 | 47.5 KB |
| AVIF q60, 8 sizes | 315,590 | 17.5 KB |
| WebP q90, 8 sizes | 461,734 | 25.7 KB |
| WebP q80, 8 sizes | 410,000 | 22.8 KB |

Two findings matter:

1. lossless AVIF is larger than WebP and PNG for flat icon artwork; it is still
   offered because the Owner asked for lossless default, but the page shows the
   byte comparison rather than implying AVIF is always smaller;
2. WebP lossless is already close to WebP q80 and smaller than q90 for this
   artwork, so a WebP quality slider is a preview tool, not a reason to ship a
   second WebP matrix.

Projected published size:

| Registry size | SVG | PNG | WebP | AVIF lossless | AVIF q60 | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 40 iconNames | 68 KB | 1.01 MB | 0.89 MB | 1.90 MB | 0.70 MB | 4.57 MB |
| 64 iconNames | 109 KB | 1.61 MB | 1.43 MB | 3.04 MB | 1.12 MB | 7.31 MB |
| 100 iconNames | 170 KB | 2.52 MB | 2.23 MB | 4.75 MB | 1.75 MB | 11.42 MB |

The target registry is 40 to 64 iconNames: one default per vendor plus the
generation marks that actually appear in the catalog. A full 390-base-name
LobeHub dump would be about 44 MB and 12,870 files; it is not the default because
it adds no catalog value and slows the icon build and review. If the Owner wants
the full LobeHub set, it is a separate slice with its own 1 GB and 10-minute
deploy gate.

Build time: the 18-icon measurement took about two minutes for seven variants
across eight sizes with high-effort AVIF. The generated matrix is committed, so
the Pages deploy does not pay this cost. `build-icons.mjs --check` only verifies
hashes and file presence; a full regeneration is explicit and measured before
merge.

### 5.4 Manifest contract

`icons/manifest.json` is the single source for the page, the icon component, and
the download service:

```json
{
  "schemaVersion": 1,
  "sourceVersion": "@lobehub/icons-static-svg@1.107.0",
  "generatedAt": "2026-12-17",
  "icons": [
    {
      "iconName": "deepseek",
      "vendor": "deepseek",
      "kind": "brand",
      "viewBox": "0 0 24 24",
      "license": "MIT",
      "source": "@lobehub/icons-static-svg@1.107.0/icons/deepseek-color.svg",
      "trademark": "DeepSeek",
      "variants": [
        { "format": "svg", "path": "/icons/deepseek/vector.svg", "bytes": 2164, "sha256": "..." },
        { "format": "webp", "size": 512, "path": "/icons/deepseek/512.webp", "bytes": 7236, "sha256": "..." }
      ]
    }
  ]
}
```

The manifest is generated from the registry and verified against the files. A
per-icon query is not needed; the page filters the manifest in memory. The
component imports a smaller generated module through the Vite plugin so it does
not ship the service manifest to every page.

### 5.5 Icon service page

Route: `/icons/`.

Layout:

- left rail: search by iconName or vendor, icon list with the current theme ink;
- main: preview at actual size on a checkerboard, format and size details, byte
  count, and a light/dark toggle for mono marks;
- right: the matrix and selection toolbar.

Matrix interaction:

| Action | Result |
| --- | --- |
| Click a row header | Toggle the whole format row across all sizes. |
| Click a column header | Toggle the whole size column across all formats. |
| Click a cell | Toggle that format and size for the current icon. |
| Shift-click a cell | Select the rectangular range; implemented with `@ui-sdk/core` `createCellRange`. |
| Drag across cells | Extend the rectangular selection. |
| Arrow keys | Move focus by row and column with `createGridFocus`; one tab stop for the grid. |
| Space | Toggle the focused cell. |
| Select all / clear | Toolbar commands with an accessible name. |
| Presets | "Web UI set" (32/64/128 WebP plus SVG), "favicon set" (32/48/192 PNG), "full lossless set". |

The SVG row has one logical vector cell per size; selecting any cell selects the
same `vector.svg`, and the ZIP includes it once. The toolbar always shows the
number of files and the total bytes before download. A selection over 512 files
or 25 MB asks for confirmation rather than silently building a huge archive.

Preview and conversion:

- the source is the SVG when available, else the 512 px WebP;
- the preview canvas renders at the exact selected size with
  `imageSmoothingQuality = "high"`;
- WebP and PNG can be generated client-side with
  `canvas.toBlob(type, quality)`; the quality slider is enabled for WebP only;
- the blob's `type` is checked after encoding. `toBlob` silently falls back to
  PNG when a type is unsupported, so a PNG result is never labeled or downloaded
  as WebP;
- AVIF encoding is feature-detected and is not part of the guaranteed path. If
  the browser returns AVIF, the quality slider applies; otherwise the page says
  AVIF preview and custom AVIF generation are unavailable in this browser and
  points at the static AVIF matrix;
- custom sizes from 16 to 1024 px are allowed with WebP/PNG. They are explicitly
  labeled as re-rendered, not part of the optimized static matrix;
- no WASM AVIF encoder is bundled in v2. It would add hundreds of kilobytes to
  the initial bundle and is not needed to satisfy the static matrix requirement.
  If AVIF conversion becomes a hard requirement, it is a lazy-loaded optional
  slice with its own budget.

ZIP download:

- use [`client-zip`](https://github.com/Touffy/client-zip) lazily, only when the
  reader downloads. Its published size is 7.9 KB minified and 3.6 KB gzip;
- the archive stores files uncompressed by default. PNG, WebP, and AVIF are
  already compressed; SVG could be deflated, but the saving is small relative to
  the CPU and complexity. If compression is enabled later, use native
  `CompressionStream("deflate-raw")` through client-zip's opt-in option;
- include `manifest.json` (the selected files with bytes and hashes),
  `LICENSE-lobe-icons`, and `NOTICE`;
- file names are `<iconName>-<size>.<format>` and `<iconName>-vector.svg`;
- the download is generated entirely in the browser from same-origin files. There
  is no server packaging endpoint and no upload;
- `fflate`, a hand-written store-only ZIP, and a zlib-only library such as
  `pako` were also evaluated. `fflate` is larger than needed for this use case;
  `pako` compresses bytes but does not write a ZIP container, so it does not
  remove the need for a ZIP writer. `client-zip` is the best
  size-to-correctness tradeoff for this exact use case; a hand-written ZIP
  writer is only justified if the dependency is rejected.

Copy and single download:

- "Copy SVG" writes the source text to the clipboard;
- "Download" uses an `<a download>` with the same static URL;
- the preview and the download use the same manifest entry, so the bytes the
  reader sees are the bytes they get.

### 5.6 Community practice and platform limits

What the community does, and what applies here:

- MDN and web.dev both recommend `srcset` with `sizes` for resolution switching
  and `<picture>` with `type` for format selection. The browser chooses; the
  server does not need to inspect `Accept` headers.
- For a static host without header control, the correct pattern is a complete
  static format ladder, not content negotiation. GitHub Pages cannot set
  `Content-Type` or `Cache-Control` per file or per repository; extensions
  `.svg`, `.webp`, `.avif`, and `.png` produce the expected MIME types, and the
  cache is the platform's fixed policy (observed at about 10 minutes).
- Image CDNs and on-the-fly resizing services are rejected because they add a
  runtime origin and break the zero-runtime-network rule. The Owner explicitly
  accepted the full static set on Pages.
- Vite's `vite-imagetools` is the mature community plugin for build-time Sharp
  transforms and `srcset`/`picture` generation. It transforms import URLs, while
  this site resolves icons by `iconName` from catalog data; the design borrows
  its Sharp pipeline and `as=picture` shape, but uses a small custom plugin
  because the authoring API is different.
- `srcset` with width descriptors requires `sizes`; omitting it makes the
  browser assume `100vw`. Fixed-size icons therefore emit an exact
  `sizes="<n>px"`.
- `width` and `height` (or `aspect-ratio`) are mandatory to avoid layout shift;
  `loading="lazy"` is for below-the-fold icons and `fetchpriority="high"` is for
  the few above-the-fold marks.
- AVIF and WebP raster support is broad, but encoding support is not. Canvas
  WebP encoding is not available in every browser (notably Safari at the time of
  research), and AVIF encoding from canvas is not a reliable cross-browser
  feature. The service therefore separates static availability from client-side
  conversion.

### 5.7 Static delivery and caching

- All icon files are static and committed under `site/public/icons/`, copied to
  `_site/icons/` by Vite.
- Component references use the manifest's content hash in a query string only
  when a build needs cache busting; the public service URLs stay stable so a
  copied link keeps working.
- GitHub Pages serves the files with a short platform cache; the site cannot set
  `immutable`. Content-hashed JavaScript and CSS are handled by Vite; icons rely
  on stable paths because the matrix is already content-addressed by name, size,
  and format.
- No per-request adaptation exists. The browser picks a `srcset` candidate and a
  `<picture>` source; the server always returns the same bytes.

## 6. SSG responsive icon loading

### 6.1 Authoring contract

**Decision:** the component declares the required size explicitly.

```tsx
<ModelIcon iconName="deepseek" size={24} />
<ModelIcon iconName="gemini" size={48} priority />
```

- `size` is a literal from the design token set `16 | 20 | 24 | 32 | 40 | 48 | 64`
  for UI icons, plus `96 | 128` for larger surfaces. Arbitrary numbers are not
  allowed in page code.
- `priority` maps to `fetchpriority="high"` and disables lazy loading; it is used
  only for the first row or the vendor header.
- `decorative` sets `alt=""` and `aria-hidden`; otherwise the accessible name is
  the model or vendor name, not the iconName.
- If a future surface needs a dynamic size, it selects from the token set with a
  CSS custom property; it does not measure the DOM and generate a new URL at
  runtime.

This is more robust than a JSX transformer:

- the size is visible at the call site and statically testable;
- React 19 server rendering and hydration produce the same markup;
- conditional sizes, lists, and React Compiler transforms do not break the
  transform;
- a lint rule and a test can enumerate every `iconName` literal and compare it
  with the registry.

### 6.2 Vite plugin

`site/plugins/model-icons.ts` is a small plugin, not a JSX transformer:

| Hook | Behavior |
| --- | --- |
| `configResolved` | Reads the generated icon manifest and validates its schema version. |
| `resolveId` / `load` | Serves `virtual:model-icons`, a tree-shakeable module with only the entries the app imports, or a manifest map for the icon page. |
| `handleHotUpdate` | Invalidates the virtual module when `icon-registry.json` or the manifest changes. |
| `buildStart` | Checks every iconName literal found in `site/src/**/*.tsx` against the registry; fails the build on a missing icon or an unsafe size. |
| `buildEnd` | Writes a report of used iconNames and sizes for the bundle and asset checks. |

Dev and build use the same manifest and the same static paths. In dev, Vite
serves `site/public/icons/` directly; in build, the files are copied unchanged.
There is no dev-only resizing path and no production-only path. The home and
vendor pages are prerendered, so their `<picture>` markup is in the initial HTML.
A model shell hydrates the same component and produces the same markup; there is
no second icon code path for client-rendered pages.

The plugin does not generate `srcset` strings. The component does, from the
manifest. The plugin's job is to make the registry the only input and to fail
early when a page asks for an icon that does not exist.

### 6.3 Exact size and `srcset` algorithm

Given `size` and the manifest:

1. Treat `size` as the CSS pixel box. Set `width`, `height`, and
   `sizes="<size>px"`.
2. Build a candidate set from the available raster widths:
   - start with the smallest width at or above `size` (the 1x candidate);
   - include every available width up to the smallest width at or above
     `3 * size`, capped at 512 and at six candidates.
3. De-duplicate widths, sort ascending, and emit `srcset="<url> <w>w, ..."`.
4. For a 24 px icon, the candidates are 32, 48, 64, and 96; a 2x display picks
   48, a 3x display picks 96. For a 48 px icon, the candidates are 48, 64, 96,
   128, and 192. Overfetch is bounded by the next matrix step above the 3x
   target, not by an arbitrary jump to 512.
5. If the icon is raster-only (no SVG), the WebP source is the first source. If
   it is a vector brand mark, SVG is the first source.
6. For mono marks, the component renders a CSS mask span with
   `background-color: currentColor`; the mask URL is the SVG. There is no
   per-theme image request and no `currentColor` loss in an `<img>`. The service
   page still offers raster files with explicit ink.

This is exact in the only sense a static browser can guarantee: the CSS size is
known, the candidate widths are known, and the browser chooses by device pixel
ratio. No server measurement, no `Accept` negotiation, and no runtime resize.

### 6.4 SVG first, then WebP, then PNG

The generated markup for a brand mark:

```html
<picture>
  <source type="image/svg+xml" srcset="/icons/deepseek/vector.svg" />
  <source
    type="image/webp"
    srcset="/icons/deepseek/32.webp 32w, /icons/deepseek/48.webp 48w, /icons/deepseek/96.webp 96w"
    sizes="24px"
  />
  <img
    src="/icons/deepseek/32.png"
    srcset="/icons/deepseek/32.png 32w, /icons/deepseek/48.png 48w, /icons/deepseek/96.png 96w"
    sizes="24px"
    width="24"
    height="24"
    alt=""
    decoding="async"
    loading="lazy"
  />
</picture>
```

Because every current browser supports SVG, the SVG source wins whenever it
exists. WebP is the first source only for raster-only or explicitly
`preferRaster` icons. This matches the Owner's "SVG first, then WebP" rule and
avoids shipping a larger raster for a vector mark.

`preferRaster` exists for a future case where a complex SVG is more expensive
than a 32 px WebP; it is not used by default in v2. If it is enabled, the
manifest and the page must show the reason, and the SVG remains the download
asset.

### 6.5 Layout shift, caching, and failure

- `width`, `height`, and `aspect-ratio: 1` reserve the box before the image
  loads; the icon never shifts text.
- The box is a square with transparent padding; wide custom marks are contained
  in the safe area rather than cropped.
- `loading="lazy"` is the default below the first viewport; `fetchpriority="high"`
  is used only for the first featured row or vendor header.
- The component keeps a per-session failure set: a 404 or decode error replaces
  the image with the neutral placeholder once and does not retry in a loop.
- The SVG and raster files are static and content-addressed by iconName, size,
  and format. The manifest hash is the version. There is no per-request
  adaptation.
- GitHub Pages' cache is short and fixed; the component URLs include the manifest
  hash when a release changes an icon, so a stale cache resolves by URL rather
  than by a forced reload.

### 6.6 Why not use `vite-imagetools` directly

`vite-imagetools` is the strongest community precedent and remains the reference
for the Sharp pipeline. It is not the authoring API here because:

- the page does not import an image path; it receives an `iconName` from catalog
  data, often inside a map over 10,000 rows;
- the icon matrix is a service asset set, not a per-page import graph;
- the generated files must be stable public URLs for downloads, not only hashed
  build assets;
- the component needs a manifest lookup at render time, including a fallback for
  a missing icon.

The custom plugin is a thin manifest and validation layer around the same
Sharp-generated files. It is less code than adapting `vite-imagetools` to a
data-driven lookup and it works identically in dev and build.

## 7. Internationalization

### 7.1 Locale set

Launch:

| Locale | Language | Direction | Notes |
| --- | --- | --- | --- |
| `en` | English | ltr | Source and default. |
| `zh-CN` | Simplified Chinese | ltr | Mainland China. |
| `zh-TW` | Traditional Chinese | ltr | Taiwan; Traditional Chinese content. |
| `ja` | Japanese | ltr | |
| `ko` | Korean | ltr | |
| `fr` | French | ltr | |
| `de` | German | ltr | Long compounds; layout test. |
| `ru` | Russian | ltr | Plural categories; long words. |
| `es` | Spanish | ltr | Neutral Spanish. |
| `ar` | Arabic | rtl | Modern Standard Arabic; RTL layout test. |
| `pt-BR` | Brazilian Portuguese | ltr | Added because the AI developer audience is large. |
| `it` | Italian | ltr | Added as a mainstream European language. |

Next tier, not in the launch: `id` (Indonesian), `tr` (Turkish), `vi`
(Vietnamese), `hi` (Hindi), `nl` (Dutch), `pl` (Polish), `uk` (Ukrainian). They
are added only with a review plan; a locale is not published just because a
machine translation exists.

### 7.2 URL strategy

**Decision:** locale is URL state through a query parameter, not a path prefix:

- default English: `https://models.jixoai.com/models/deepseek/deepseek-v4-pro/`
- Japanese: `.../models/deepseek/deepseek-v4-pro/?lang=ja`
- Arabic: `.../models/deepseek/deepseek-v4-pro/?lang=ar`

Why not `/ja/models/...`:

- 10,387 model shells times 12 locales is 124,644 static files; it is within the
  1 GB limit in principle, but it multiplies build and deployment time and
  approaches the 10-minute Pages deploy budget;
- the model page is mostly proper nouns, numbers, and prices; the translated
  content is UI chrome, so the SEO benefit of per-language model URLs is small;
- a query locale preserves one canonical model identity and one shell per model;
- `?lang=` is a distinct crawlable URL and can be annotated with `hreflang`.

Rules:

- `en` is unprefixed and canonical without `lang`;
- `?lang=en` canonicalizes to the unprefixed URL;
- every internal navigation preserves `lang`;
- the language switch changes only `lang`, preserving path, filters, and hash;
- no automatic redirect based on `navigator.language`; a first visit may show a
  small "View this page in Japanese?" suggestion, but the canonical URL does not
  redirect;
- the choice is persisted in `localStorage` and applied on the next visit by
  rewriting the URL client-side after load, or by the switch only; the design
  prefers no flash and no forced redirect.

If the Owner later prioritizes per-language SEO for model pages, path prefixes
can be added as a separate migration with a redirect map; the i18n catalogs and
keys do not change.

### 7.3 Catalogs, interpolation, and pluralization

- Source catalog: `site/i18n/messages/en.json`.
- Other catalogs: `site/i18n/messages/<locale>.json`.
- Metadata: `site/i18n/locales.json` with code, native name, English name,
  direction, status (`reviewed` or `draft`), and fallback.
- Shape: namespaced flat keys (`nav.models`, `browse.empty.title`,
  `calculator.warning.missingPrice`) or one level of nesting; values are strings
  or plural objects. No HTML in messages.
- Interpolation: `{name}`, `{count}`, `{provider}`. React renders the result as
  text; no `dangerouslySetInnerHTML`.
- Pluralization: `Intl.PluralRules(locale).select(count)` with message keys for
  the categories the locale actually uses (`zero`, `one`, `two`, `few`, `many`,
  `other`). Arabic and Russian are tested; Chinese, Japanese, and Korean use the
  `other` form.
- Numbers and dates: `Intl.NumberFormat` and `Intl.DateTimeFormat`. Counts use
  locale grouping; model ids and prices keep the existing technical formatting
  so the calculator remains comparable. Prices may use Latin digits in all
  locales to avoid copy errors; this is a deliberate product choice, documented
  in the calculator help.
- Fallback: missing key in a reviewed locale is a build failure; a draft locale
  falls back to `en` with a warning. A page never silently mixes languages
  without a visible locale indicator.
- Validation: `scripts/i18n-check.mjs` checks key parity, placeholder parity,
  plural categories, unused keys, and empty strings. It runs in CI.

### 7.4 RTL

- `dir="rtl"` on `<html>` for Arabic; the locale metadata is the only source.
- The layout uses logical properties; the icon matrix, breadcrumbs, tables,
  pagination, and dialogs are tested in RTL.
- Directional icons mirror; brand marks do not.
- Code, model ids, URLs, and numeric price tables stay LTR with `dir="ltr"`.
- Arabic font fallback is part of the system stack; no external font request.
- The evidence matrix includes Arabic at 390 px in light and dark.

### 7.5 SEO and hreflang

- Top-level pages and vendor pages emit reciprocal `hreflang` links for all
  launched locales plus `x-default` pointing at the unprefixed English URL.
- Each localized URL self-canonicalizes to itself; it never canonicalizes to the
  English page.
- Model pages self-canonicalize and declare `x-default`; they do not emit twelve
  alternates per shell. The UI locale still works through `?lang=`. This keeps
  the 10,000 shells small and the deploy predictable. If model-page language SEO
  becomes a goal, a split sitemap with hreflang is the next step, not 120,000
  link tags in the shells.
- `sitemap.xml` lists the canonical top-level, vendor, and model URLs. The
  multilingual URLs are included for the pages that emit hreflang.
- `<title>`, `<meta name="description">`, and Open Graph text are localized for
  top-level and vendor pages; model page titles use the model and vendor names,
  which do not translate.

### 7.6 Translation workflow

1. English catalog is the source of truth and changes in the same PR as the UI.
2. A translator edits the target JSON; no code changes are required.
3. `npm --prefix site run check:i18n` validates keys, placeholders, plurals, and
   status.
4. Machine translation may produce a draft, but a locale is marked `reviewed`
   only after a human review. Unreviewed locales are not in the production
   switcher.
5. A missing key in a reviewed locale blocks merge; a stale key is reported and
   removed.
6. The locale status and reviewer are recorded in `locales.json`.

### 7.7 No runtime translation service

There is no translation API call, no locale detection service, and no runtime
message compilation. The catalogs are static JSON bundled or fetched from the
same origin. A locale switch is a static data swap plus a URL update.

### 7.8 Implementation status (2026-12-18)

The i18n slice is implemented in `site-v2/src/i18n/`:

- `locales.json` lists the twelve launch locales (`en`, `zh-CN`, `zh-TW`, `ja`,
  `ko`, `fr`, `de`, `ru`, `es`, `ar`, `pt-BR`, `it`); `ar` is the only RTL
  locale. All twelve are enabled in the header language switcher. Translation
  provenance is recorded honestly as `reviewStatus: "source"` for English and
  `"ai-assisted"` for the other eleven, pending native review (a review can
  flip the status without code changes).
- `messages/<locale>.json` holds 247 flat keys (including plural objects for
  `search.foundCount` and `icons.selected`) and the runtime selects plural
  categories with `Intl.PluralRules(locale)`; numbers use `Intl.NumberFormat`.
  Catalogs are bundled static JSON from this origin; there is no runtime
  translation service. All twelve catalogs add about 87 KB gzip to the main
  bundle (largest JS chunk 641.64 KB raw / 202.57 KB gzip, still under the
  250 KB gzip ceiling); lazy per-locale catalog loading is a follow-up if the
  initial budget tightens.
- `LocaleProvider` reads `?lang=`, persists the choice in `localStorage`,
  rewrites `?lang=en` to the unprefixed URL, preserves `lang` across internal
  navigation (including queries and hashes), updates `<html lang dir>`, and
  never auto-redirects. Locale switches change only `lang` and keep path,
  filters and hash. The switcher exposes native names; `<html dir="rtl">`
  drives logical layout, mirrored directional chevrons and LTR isolation for
  price figures and model ids.
- Static shells emit reciprocal `hreflang` links for the twelve locales plus
  `x-default` on top-level pages, `x-default` only on the 187 model shells,
  and `sitemap.xml` lists top-level and model URLs with top-level alternates.
  The client canonicalizes localized top-level URLs to themselves; model
  shells keep their canonical model URL with `x-default`.
- `scripts/i18n-check.mjs` runs in both CI workflows: metadata, key parity,
  placeholder parity, plural categories, empty strings, HTML tags and every
  `t("key")` reference (currently 247 keys, 0 unused warnings).
- Scope note: primary UI and page chrome across home, browse, model detail,
  calculator controls, search overlay, icon service and 404 are localized.
  Calculator transient status/error messages and some advanced custom-model
  field captions remain English in this slice and are tracked as a follow-up.

## 8. ZCode design workflow

### 8.1 Environment

- Run `npm --prefix site run dev -- --host 127.0.0.1 --port 13680`.
- Open the ZCode in-app browser at `http://127.0.0.1:13680/`, not an external
  browser, unless a specific browser-engine check requires otherwise.
- Use the design mode element picker to select a rendered element, read its
  `data-slot`, computed color, spacing, radius, and font, and jump to the owning
  component. Token names are recorded; raw hex values are not copied into code.
- Use the device toolbar for 1280 and 390 widths; use the color-scheme toggle for
  light and dark; use the direction override for `ar`.

### 8.2 Redesign pass

For each surface:

1. Pick the existing element and record its current token usage and dimensions.
2. Compare it with the solid-glass material rules: finish at the edge, heavy not
   airy, depth is thickness, one state.
3. Replace ad hoc colors with semantic tokens (`bg-background`, `text-muted-
   foreground`, `border-border`, `bg-card`, `text-primary`) and shadcn variants.
4. Check the type scale: body text at least the design minimum, labels never
   larger than their section heading, numbers not larger than the title in the
   same card.
5. Check the spacing scale: 4, 8, 12, 16, 20, 24, 32, 40; no one-off values.
6. Check touch targets at 390 px: at least 44 px.
7. Check contrast in the browser against the composited glass background, not
   against a token value in isolation.
8. Record before and after screenshots at 1280 and 390 in both themes.

The icon service and SearchModel are new surfaces, so they get the same pass
before implementation is considered complete.

### 8.3 State matrix and real triggers

| Route | Loading | Empty | Error | Permission | Success |
| --- | --- | --- | --- | --- | --- |
| Home | meta fetch in flight, skeleton | n/a (there is always a snapshot) | meta fetch blocked, retry | n/a public read-only | normal |
| Browse | meta or index in flight, skeleton rows | `?q=zzzz-no-match` with zero results | index fetch blocked, retry | n/a public read-only | results |
| Model | shard in flight, skeleton | model not found (unknown provider/id) | shard fetch blocked, retry | n/a public read-only | model |
| Vendor | vendor data in flight | vendor with no current models | vendor fetch blocked | n/a public read-only | vendor |
| Calculator | shard in flight | no model selected, empty state | shard or import failure | n/a public read-only | calculation |
| Icon service | manifest in flight | icon filter with no match | manifest fetch blocked | n/a public read-only | matrix |

The permission state is genuinely not applicable: the site has no accounts,
roles, or restricted content. The design does not invent a fake permission gate.
The closest real states are "model not found", "icon unavailable", and "vendor
with no models"; those are covered by empty and error states. The evidence
report records the permission cells as N/A with this rationale, not as
untested or fake.

Real triggers:

- loading: throttle the network or delay the data response in the dev server;
  the UI must show the real skeleton, not a static mock;
- empty: use a query with no matches or an unknown model id;
- error: abort the data request in Playwright or block the route in devtools;
  the UI must receive a real failed `fetch`;
- success: default data;
- no `?state=error` fixture that renders an error without a failed request.

### 8.4 Screenshots, evidence, and UNCOVERED=0

- Evidence path: `site/evidence/v2/<route>/<state>-<theme>-<width>.png`.
- A Playwright script drives the real routes and triggers, captures screenshots,
  and writes `site/evidence/v2/manifest.json` with the commit SHA, build hash,
  route, state, theme, width, trigger, viewport, timestamp, and file SHA-256.
- An HTML report is generated by the script from the manifest. It is not
  hand-written.
- The matrix is route × state × theme × width. A cell is either covered by a
  screenshot or explicitly marked N/A with a reason. `UNCOVERED=0` means no cell
  is silently missing.
- Every screenshot must show the state in the viewport; a screenshot of a blank
  area above the fold does not count.
- The report names the commit it was generated from. A later CSS change
  invalidates the report and requires a rerun.
- An independent visual review reads only the screenshots and the report, not
  the implementation, and returns findings before merge.

### 8.5 Light/dark, 1280/390, and RTL

- Light and dark are both first-class; dark follows the class on `<html>` and
  the toggle persists. A blocking same-origin theme script in `<head>` sets the
  class before first paint to avoid a flash; it contains no inline code.
- 1280 and 390 are mandatory; 768 is recommended for the browse toolbar and
  calculator.
- Arabic at 390 is mandatory for RTL; check mirrored chevrons, table alignment,
  and the icon matrix.
- Verify with real content: long German compounds, Russian plurals, Japanese
  line breaking, and Arabic numerals in price tables.

### 8.6 Review gates

- automated: token presence and computed-style hit, contrast, touch target,
  focus visibility, no overflow, no half-line clipping, no debug strings, no
  fixture text in the UI;
- visual: independent review of the screenshot report;
- performance: budget check and Lighthouse on the final build;
- accessibility: axe or equivalent on the six routes in both themes;
- evidence: reproducible from the recorded commit and script.

## 9. Phased implementation plan

### 9.1 Research decisions versus implementation

This document is the research and design gate. The decisions in sections 2 to 8
are inputs to implementation; implementation starts only in a separate change
after this document is accepted. There is no product code in this PR, and no
catalog schema change.

The measurements in section 5.3 are a sample, not a final asset set. Slice 2
re-measures the chosen registry and records the real manifest before the icon
service slice starts.

### 9.2 Slices

Estimates are engineer-days for one experienced front-end engineer, including
tests and evidence for that slice. They are not calendar promises; parallel
work and review time are separate.

| Slice | Scope | Files | Risk | Estimate | Depends on | Gates |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Design and decision record (this document) | `docs/SITE-V2.md` | Low | 0.5 | none | markdown links, `git diff --check`, no product code |
| 1 | Scaffold and build pipeline | `site/package.json`, `site/package-lock.json`, `site/vite.config.ts`, `site/tsconfig*.json`, `site/components.json`, `site/index.html`, `site/src/main.tsx`, `site/src/app.tsx`, `site/src/styles/*`, `site/src/components/ui/*`, `.github/workflows/pages.yml`, root `package.json` | Medium: first npm dependency in the repo; Pages install and build time; bundle baseline | 2 to 3 | 0 | `npm ci`, build, typecheck, existing 36 tests, bundle budgets, no external requests, five-route smoke |
| 2 | Catalog, vendor, and icon data pipeline | `site/data/vendors.json`, `vendor-families.json`, `icon-registry.json`, `model-overrides.json`; `site/icons/src/**`, `LICENSE-lobe-icons`, `NOTICE`; `scripts/build-site-data.mjs` (metadata, name index, browse index, detail shards, vendor data), `scripts/build-icons.mjs`, `scripts/check-icons.mjs`; generated `site/public/icons/**`, `site/public/site-data/**` | High: mapping accuracy; license; asset size; deterministic generation | 3 to 4 | 1 | 100% vendor coverage, explicit unknown cap, all iconNames exist, 20 fixture examples, license/source per icon, manifest hashes, generated size under 10 MB |
| 3 | SearchModel overlay | `site/src/search/name-search.ts`, `site/src/components/search-model.tsx`, `search-trigger.tsx`, `site/src/styles/search.css`, `site/public/site-data/search-names.json`, tests | Medium: ui-sdk beta; focus trap; mobile sheet; no URL churn | 2 | 1, 2 | `mod+k`, click, arrows, Enter, Esc, focus restore, no URL change, no page jump, empty/loading/error, screen-reader labels, 115 KB gzip index |
| 4 | Routes, shells, browse, model, vendor, and home pages | `site/src/router/*`, `site/src/pages/{home,browse,model,vendor,not-found}.tsx`, `site/src/components/{model-card,vendor-card,pagination}.tsx`, `scripts/build-route-shells.mjs`, `scripts/check-routes.mjs` | High: 10,387 shells; deploy time; route encoding; canonical and legacy behavior | 5 to 7 | 2, 3 | every model has a 200 shell, direct load and refresh, back/forward, copy link, legacy hash upgrade, `/search/` alias, 404, artifact and deploy budget, no route 404 for canonical URLs |
| 5 | i18n and RTL | `site/i18n/locales.json`, `site/i18n/messages/*.json`, `site/src/i18n/*`, locale switcher, RTL styles, `scripts/i18n-check.mjs`, hreflang and sitemap generator | Medium: translation quality; German and Russian expansion; RTL regressions; plural categories | 4 to 5 | 4 | 12 reviewed locales, key and placeholder parity, plural tests, `?lang=` canonical, hreflang reciprocity, Arabic RTL at 390, no external font |
| 6 | Icon service and calculator | `site/src/pages/icons.tsx`, `icon-matrix.tsx`, `icon-preview.tsx`, `icon-download.tsx`, `site/src/lib/zip.ts`, `canvas-encode.ts`; `site/src/pages/calculator.tsx`, `site/src/pricing/*`; tests | High: canvas encoding reality; ZIP correctness; matrix selection; calculator parity | 5 to 6 | 2, 4 | 30,000 random differential cases for the price formula, import/export round-trip, ZIP opens and matches manifest, MIME checks, AVIF fallback, 1280/390, a11y |
| 7 | Design polish and evidence | `site/src/theme/*`, state components, `site/scripts/evidence.mjs`, `site/evidence/v2/**`, generated HTML report | Medium: visual regressions; evidence completeness; performance | 3 to 4 | all | UNCOVERED=0 matrix, light/dark, 1280/390, RTL, axe, Lighthouse budgets, no external requests, independent visual review |

Total: about 24 to 32 engineer-days for one engineer, or about 3 to 4 calendar
weeks with parallel review. With two or three agents, the critical path is
slice 1, then 2 and 3 in parallel, then 4, then 5 and 6 in parallel, then 7.

### 9.3 Critical path and parallelization

- Slice 1 must land first; it establishes the build, the shadcn/solid-glass
  baseline, and the bundle gate.
- Slice 2 and slice 3 can run in parallel after slice 1, but slice 3 needs the
  name index schema from slice 2.
- Slice 4 is the critical path: route shells and pages. It depends on the
  vendor/icon data and the SearchModel component.
- Slice 5 and slice 6 can run in parallel after slice 4; they touch different
  pages but share the design tokens.
- Slice 7 is the final gate and should not start until all screens are stable.

### 9.4 Risk register

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| `@ui-sdk/react` beta breaks command/dialog behavior | Medium | High | Pin exact version, conformance tests, fallback to shadcn `Command` + `Dialog` with the same contract. |
| 10,387 shells push deployment near the 10-minute limit | Low to medium | High | Measure artifact and deploy time in slice 4; keep shells at 2 to 2.5 KB; if needed, shell only lite plus a documented hash fallback for the long tail. |
| Vendor mapping is wrong for reseller-hosted models | High | High | Family-first resolution, curated overrides, 20 fixtures, 100% coverage review, explicit unknown instead of a guess. |
| Icon licensing or trademark complaint | Low | Medium | MIT source, per-icon source record, NOTICE, nominative use, takedown replacement path, no proprietary assets. |
| AVIF lossless is larger than expected | Certain | Low | Measure and show bytes; offer AVIF q60 as an explicit optimized variant; keep lossless as the default per Owner. |
| Canvas AVIF/WebP encoding is unavailable | High | Medium | Feature-detect `blob.type`; static matrix is the guaranteed path; no mislabeled downloads; no WASM in v2. |
| Bundle grows past budget after shadcn/ui-sdk | Medium | Medium | Route-level splitting, no root imports, visualizer check in slice 1, hard ceiling per route. |
| i18n expansion breaks layouts | Medium | Medium | German/Russian fixtures, 390 px tests, no fixed-width labels, plural tests, RTL review. |
| Translation quality is poor | Medium | Medium | Reviewed-only locales; machine drafts are not published; native review for ar, ja, ko, zh-TW. |
| GitHub Pages cache hides an icon update | Low | Low | Manifest hash in component URLs; stable download URLs remain; no forced reload pattern. |
| Calculator regression | Medium | High | Port pricing first, keep the 36 tests, add 30,000 random differential cases against the attachment formula. |

### 9.5 Definition of done

- Every canonical route is HTTP 200 on GitHub Pages; refresh and share work.
- `/models/` is the only browse/search surface; `/search/` is an alias.
- SearchModel meets its keyboard, focus, URL, and state contract.
- Every model resolves to a vendor and an iconName or an explicit unknown and a
  neutral placeholder.
- The icon service serves the full static matrix, and the ZIP and canvas paths
  produce valid, correctly typed files.
- 12 reviewed locales, RTL Arabic, hreflang, and no runtime translation service.
- Bundle, LCP, CLS, and INP budgets pass on the final build.
- The evidence report covers the full matrix with `UNCOVERED=0`, and an
  independent review has signed off.
- The catalog schema v1 is unchanged; the catalog pipeline still runs without
  npm dependencies.
- No product code is merged in the design PR; implementation lands in separate
  reviewed changes.

### 9.6 Calculator follow-ups and time-tier semantics (2026-12-18)

The calculator follow-ups (#28) align v2 with the v1 store/calculator where the
follow-ups ask for it:

- a large catalog (`> 200` models) or a large top-level array is imported into
  session memory while invalid rows (non-objects or rows without an
  id/model/name) are skipped with a warning, instead of rejecting the whole
  file;
- a valid `cfg=` link opens its shared model when the requested model parameter
  is unavailable (catalog miss or custom id miss);
- deleting the last custom model keeps no selection (the empty state applies)
  rather than auto-selecting a featured catalog model;
- `/calculator/` with no `model=` or `cfg=` selects the first saved custom model
  before falling back to a featured catalog model;
- internal URL sync enforces both the `cfg=` length budget and the 6000-character
  whole-URL budget (dropping `cfg=` first; never writing an over-budget URL);
- a malformed `cfg=` notice persists across the URL rewrite until the next user
  action or valid `cfg=`;
- a successful save clears a previous storage-failure notice, and an optional
  non-null `defaultContextK` survives custom export/edit/import while the plain
  v1 export shape stays byte-identical.

Time-of-day pricing layering is now explicit (#29): context tiers and the
long-context multiplier resolve first; then the selected time tier applies. An
explicit time-tier price replaces the resolved line for that price key; a
time-tier without explicit prices multiplies the resolved line by its
multiplier; an unknown/missing `timeTierId` falls back to the default tier. The
baseline and search rows carry `defaultTimeTier` so “Off-peak” labels are only
shown when the default tier is actually `off-peak`, and model cards distinguish
context tiers from time-of-day tiers (`time-of-day` instead of “Baseline only”
when only time tiers exist). The 2026-12-18 creator snapshot has no model with
both context and time tiers, so the combo layering is covered by a dedicated
pricing fixture test.

Native-currency and dedupe follow-up (2026-12-20): official DeepSeek pricing is
recorded in native CNY from the Chinese pricing page (`pricing.currency:
"CNY"`, `¥0.02 / ¥1 / ¥4` off-peak) instead of the English page's rounded USD
figures; search rows carry `pricing.currency`, v1 and v2 views format each model
in its native currency, and the calculator defaults its display currency to the
model's currency. Real cross-currency display comes from a committed daily
USD-based exchange-rate snapshot (`site-v2/src/pricing/rates.json`, mirrored
to `site/assets/lib/rates.mjs`, fetched from exchangerate-api.com by
`scripts/update-rates.mjs`): 17 currencies (USD, CNY, TWD, JPY, KRW, EUR, RUB,
SAR, AED, BRL, GBP, HKD, INR, CAD, AUD, SGD, CHF) cover all site locales. The
UI shows the snapshot date/source and makes no runtime third-party requests.
Currency selectors and labels show the symbol plus ISO code; the active
conversion pair's rate is displayed and editable as a local override
(`overrideRate` copies the USD-based table and updates one pair, with a reset
button restoring the snapshot; share URLs store the pair rate in `fx=`), while
the kernel keeps `fxRate` as an explicit legacy option for parity tests. The creator
catalog now drops OpenRouter rows whose normalized canonical id matches an
official-provider row (`audit.dropped.duplicateCanonicalRows`), so duplicate
Anthropic / ByteDance / DeepSeek rows with divergent prices do not coexist.
The calculator also keeps context, hit rate, output, display currency and
metric assumptions when the current model is switched, and shows the effective
hit rate with meaningful precision. A bare `/calculator/` defaults to DeepSeek
V4.1 Flash when it is featured (or the first featured DeepSeek model), falling
back to the first featured row; saved custom models still take precedence.
Cache-hit defaults and effective-prices carousel (2026-12-21): optional
`avgCacheHitRatePct` (0–100) is curated in `config/cache-hit-defaults.json`
(version 2: session-level estimates for multi-turn coding-agent/chat workloads,
anchored to public session telemetry where available—OpenAI 96%, DeepSeek 99%,
Anthropic 98%, MiniMax 80%—plus mechanism-based creator estimates) and populated
only for LLM rows with a cache-read price (210 of 292 LLM rows in the 2026-12-18
snapshot; e.g. DeepSeek Flash 99%, MiniMax-M3 80%). Both kernels default
`hitRatePct` to the model's value (98% fallback when absent); the UI labels it
as an editable session estimate, not a provider SLA. The comparator's Effective prices
card is a carousel over the current + compared models with previous/next and
model tabs, plus in-card time-of-day tier toggles (active model tier updates the
share URL; peer slides keep local tiers and can be promoted). Cache hit rate is
edited per model from the card with a reset-to-model-default control; switching
models restores that model's override or catalog default instead of carrying a
single global hit rate across providers. The detail Price Explorer starts from
the model's catalog default and exposes the same reset. Custom models can carry
`avgCacheHitRatePct` in exports/imports; share URLs keep `hit=` only for an
explicit active-model override. Catalog detail/search payloads and the CSV
`avgCacheHitRatePct` column carry the optional field.

Mobile polish (2026-12-20): below the `sm` breakpoint the comparator
assumptions render as a two-column form with labels above full-width controls,
a full-width segmented metric toggle, 36-40px touch targets and an internally
scrollable inputs pane; the explorer metric/unit toggles, FX reset and range
sliders also enlarge to 32-36px touch targets. Below `xl`, comparison rows
switch from the desktop grid to stacked cards: model identity/badges on top,
total cost right-aligned on its own summary line, input/output/mixed input/applied
tier as wrapping chips below, and row action buttons anchored top-right so text
keeps the full card width (fixes the wrapped one-character-per-line mobile
column seen at 320–390px). `check-mobile-polish.mjs` asserts these layouts,
comparison card heights/wrapping/clipping, default model and touch targets at
320/360/390/1280 alongside the table and heading checks.
Models with multiple time-of-day tiers (DeepSeek off-peak/peak) draw one
price line per tier in both the comparator cost curve and the detail Price
Explorer: the selected tier is the solid active line, other tiers are dashed
in the same model color, and the legend/hover/tooltip label each line with
its tier. The "Steps / 1M out" unit toggle is an output unit conversion
(`1000 / outPerTurnK` steps per 1M output tokens).

Session-cost model (2026-12-20): because output accumulates into context, the
comparator and Price Explorer default to **Session total** (`calcSessionCost`
/ `sampleSessionCurve` in both kernels). Each step reads context before it
emits output. The default span starts at 0 and fills `contextK` in
`contextK / outPerTurnK` steps; step `i` reads
`startContextK + i * outPerTurnK`, so cumulative input cost is quadratic on a
constant line and convex overall (growth accelerates as the context grows),
with jumps at context tiers, long-context multipliers and time-of-day tiers.
`Start context (K)` and `Run steps` are optional: start+steps derives the end
context (`start + steps * outPerTurnK`); steps-only walks back from the
context target when the implied start is non-negative; start-only fills from
start to the context target; neither auto-fills from 0. The result reports
start/end/average context and `finalStepCost` is evaluated at the last step's
input context. Piecewise segments between price boundaries are summed
analytically (`sum i = (a+b)(b-a+1)/2`) with fractional tail support, so 1M
context at 4K output per step renders quickly. The **Per step** metric remains
available as the linear single-step reference (and keeps the `metric=step`
share parameter). Screenshot reconciliation (2026-12-14, DeepSeek V4.1 Flash
off-peak): 898,627 uncached input + 100,324,608 cache-read + 559,238 output
tokens total **¥5.14207116**; the 229-step linear span starts at 163.624904K,
averages 442.022860K and ends at 722.862904K. Aggregate totals cannot show
whether compression happened mid-session, and billed cost from actual token
totals is unchanged either way.

### 9.7 Brand icon implementation (2026-12-18)

The brand icon slice is implemented in the `site-v2/` architecture:

- `site-v2/icons/src/<iconName>.svg` holds the normalized vendored vectors
  from `@lobehub/icons-static-svg@1.107.0` (MIT); `site-v2/icons/registry.json`
  records source/license/trademark/vendorIds; `LICENSE-lobe-icons` and `NOTICE`
  are copied to `/icons/` and ZIPs. The current set is the 16 catalog creator
  `iconName` marks (`alibaba`, `anthropic`, `bytedance`, `cohere`, `deepseek`,
  `google`, `meta`, `minimax`, `mistral`, `moonshot`, `openai`, `perplexity`,
  `stepfun`, `tencent`, `xai`, `zhipu`); generation-specific marks are deferred
  with the catalog data that would reference them.
- `scripts/build-icons.mjs` renders `32,48,64,96,128,192,256,512` px in PNG,
  WebP lossless, AVIF lossless (optional/experimental per Owner) and AVIF q60
  from the vector, writing hashed and stable paths, per-icon manifests and the
  index `/icons/manifest.json`; `--check` verifies files/hashes/dimensions/
  manifests/orphans/generated TS and runs in the PR and Pages workflows after a
  frozen install.
- `ModelIcon` renders color marks as `<picture>` (SVG → WebP `srcset`+`sizes`
  → PNG; fixed dimensions; lazy by default, eager/high for the detail heading)
  and mono marks with a CSS mask; any missing icon falls back to a neutral
  monogram. The `/icons/` route provides search/filter, preview, matrix
  selection (cell/row/column/range, presets), URL state, single download/copy,
  lazy `client-zip` browser ZIPs (selection manifest + LICENSE + NOTICE, >512
  files or >25 MB confirmation) and canvas custom-size re-renders that verify
  `blob.type`. Measured matrix: 16 icons, 1,075 files, 2.03 MB variant bytes.
- Licensing/trademark: nominative use with NOTICE/LICENSE and a takedown path;
  Owner decision (issue #6, 2026-12-18) is to ship the marks directly and
  replace/remove on complaint without component changes.

## 10. Open questions for the Owner

These are the only decisions that materially change the plan and cannot be
settled from the repository:

1. **Locale URL strategy.** The recommendation is `?lang=` plus a client switch
   because path prefixes would multiply 10,387 model shells by 12. If per-language
   model URLs are a hard SEO requirement, the plan needs a separate shell and
   sitemap strategy. Confirm the priority.
2. **Icon source.** The recommendation is LobeHub MIT plus explicitly licensed
   custom marks, with no zcode assets. If a proprietary icon service or a
   specific brand asset package is expected, its license and redistribution terms
   need to be supplied before slice 2.
3. **Icon registry scope.** The recommendation is 40 to 64 vendor and generation
   iconNames, not all 390 LobeHub base names. The full set adds about 44 MB and
   more review surface without serving the catalog. Confirm whether the full
   library is desired.

Everything else in this document is a recommendation with a stated tradeoff, not
a blocking question.

## Appendix A: research references

Checked on 2026-12-17. Platform and library behavior can change; re-check before
implementation.

Responsive images and static hosting:

- [MDN: Responsive images](https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images)
- [MDN: `<picture>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/picture)
- [web.dev: Responsive images](https://web.dev/learn/images/responsive-images)
- [web.dev: Prescriptive image syntaxes](https://web.dev/learn/images/prescriptive)
- [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- [GitHub Pages cannot customize response headers](https://github.com/github/pages-gem/issues/415)
- [rafgraph/spa-github-pages: the 404 fallback pattern and its status-code tradeoff](https://github.com/rafgraph/spa-github-pages/)

Vite, SSG, and build tooling:

- [vite-imagetools](https://github.com/JonasKruckenberg/imagetools)
- [vite-react-ssg](https://github.com/daydreamer-riri/vite-react-ssg)
- [Vike pre-rendering](https://vike.dev/pre-rendering)
- [Vite server-side rendering guide](https://vite.dev/guide/ssr)

UI stack:

- [shadcn/ui Vite installation](https://ui.shadcn.com/docs/installation/vite)
- [shadcn/ui: Base UI became the default in July 2026](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default)
- [solid-glass](https://github.com/deeplethe/solid-glass)
- [solid-glass registry](https://deeplethe.github.io/solid-glass/r/registry.json)
- [ui-sdk documentation](https://ui-sdk.dev/docs)
- [ui-sdk installed docs: `@ui-sdk/react/docs/llms.txt`](https://ui-sdk.dev/docs)

Icons:

- [LobeHub icons repository](https://github.com/lobehub/lobe-icons)
- [LobeHub MIT license](https://github.com/lobehub/lobe-icons/blob/master/LICENSE)
- [`@lobehub/icons-static-svg` on npm](https://www.npmjs.com/package/@lobehub/icons-static-svg)

Browser image and ZIP APIs:

- [MDN: `HTMLCanvasElement.toBlob`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob)
- [Can I use: canvas `toBlob` WebP](https://caniuse.com/mdn-api_htmlcanvaselement_toblob_type_parameter_webp)
- [MDN: `CompressionStream`](https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream)
- [client-zip](https://github.com/Touffy/client-zip)
- [fflate](https://github.com/101arrowz/fflate)

Internationalization:

- [Google: managing multi-regional and multilingual sites](https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites)
- [Google: localized versions and hreflang](https://developers.google.com/search/docs/specialty/international/localized-versions)
- [MDN: `dir` global attribute](https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/dir)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## Appendix B: measurement notes

- Catalog counts: `dist/models.json` at `43b9dd4`, 10,399 models, 332 providers;
  `dist/models.lite.json`, 924 models, 331 providers under the top-per-provider
  policy (8.9% of full).
- Creator-only catalog at `2026-12-18`: 16 creators, 15 with active models,
  187 models, 17 official providers, 0 third-party providers. The pre-cutover
  scan is 10,399 models / 332 providers, so site-v2 model shells drop from
  10,399 to 187 until the creator set grows.
- Current site build: `node scripts/build-site.mjs --out /tmp/models-json-site-current`
  produced 55 files and 9.5 MB.
- Current tests: `node --test scripts/test.mjs`, 44 passed; `pnpm --prefix site-v2 test`, 107 passed (including calculator, icon, i18n catalog/plural and locale behaviour tests); `node scripts/build-icons.mjs --check` and `node scripts/i18n-check.mjs` pass.
- Name-only index: 10,387 rows of `[displayName, provider, id, kind]` serialize
  to 0.62 MB raw and 93.0 KB gzip. Adding vendor and iconName fields (measured
  with family values as a proxy) gives 0.85 MB raw and 112 KB gzip; this is the
  budget used in the plan.
- Browse index: 10,387 rows with display name, provider, id, kind, context
  window, baseline input/output, and tier count serialize to 1.04 MB raw and
  168 KB gzip. The current full search index is 2.52 MB raw and 237 KB gzip.
- Icon measurements: `@lobehub/icons-static-svg@1.107.0`, 18 representative
  marks, eight sizes, `sharp` 0.35.5, PNG palette compression, WebP and AVIF
  effort 6. The values in section 5.3 are from that run; slice 2 re-measures the
  final registry.
- LobeHub package: 812 KB tarball, 4.8 MB unpacked `icons/`, 1,001 files, 390
  base names.
- Shell estimate: 10,387 model shells at 2.0 to 2.5 KB each, about 21 to 26 MB,
  before Vite assets, data shards, and icons. The slice 4 gate measures the real
  artifact and deploy time.
