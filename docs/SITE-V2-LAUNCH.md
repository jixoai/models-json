# JixoAI Models site v2 — Slice 7 launch acceptance (2026-12-18)

Status of the final slice (#25): state-matrix evidence, automated launch audit,
browser icon-download smoke and the definition-of-done checklist. The site
builds from the creator-only catalog (187 models, 17 official providers, 16
creator marks) with the calculator follow-ups, the brand icon service and the
twelve-locale i18n slice merged.

## Evidence index

| Evidence | Path | Notes |
| --- | --- | --- |
| Top-level route matrix (refreshed) | `site-v2/evidence/manifest.json` + screenshots | home/browse/model/calculator × light/dark × 1280/390, 2× DPR; bound to the final code commit and artifact hash |
| Route × state matrix | `site-v2/evidence/state-matrix/` (`report.html`, `manifest.json`) | 80 screenshots + 40 explicit N/A cells = 120/120 cells, UNCOVERED=0; every covered cell uses a real held/aborted/empty/success trigger |
| Mobile polish | `site-v2/evidence/mobile-polish/report.json` | 112 checks / 0 failures at 320/360/390/1280 |
| Brand icons | `site-v2/evidence/icons/` | 16 screenshots of `/icons/` (color + monochrome) and model/home marks |
| i18n / RTL | `site-v2/evidence/i18n/` | 16 screenshots: Japanese home, German browse, Russian calculator, Arabic RTL icons; `lang`/`dir` verified per route |
| Launch audit | `site-v2/evidence/launch-audit.json` | 24 route × theme × width cells, 0 failures |
| Icon download smoke | `site-v2/evidence/launch-icons.json` | Static SVG/WebP packs, real browser ZIP + canvas PNG/WebP downloads |

## Route × state matrix

States are captured with real triggers, not query-string mock states:

- **loading**: the same-origin data request is held pending (catalog meta, search
  index, detail shard or icon manifest) until the skeleton/status is visible.
- **error**: the same-origin request is aborted; the route shows its real error
  panel with retry.
- **empty**: real user paths — browse `?q=zzzz-no-match`, unknown model id,
  unknown custom calculator id, icon filter with no matches.
- **success**: the default committed data.
- **permission**: **N/A on every route** — this is a public, read-only static
  site with no accounts, roles or restricted content; no fake permission gate
  is invented.

| Route | loading | empty | error | permission | success |
| --- | --- | --- | --- | --- | --- |
| Home `/` | ✓ | N/A (snapshot always present) | ✓ | N/A (public read-only) | ✓ |
| Browse `/models/` | ✓ | ✓ (`?q=zzzz-no-match`) | ✓ | N/A (public read-only) | ✓ |
| Model `/models/...` | ✓ | ✓ (unknown id) | ✓ | N/A (public read-only) | ✓ |
| Calculator `/calculator/` | ✓ | ✓ (unknown custom id) | ✓ | N/A (public read-only) | ✓ |
| Icon service `/icons/` | ✓ | ✓ (filter no match) | ✓ | N/A (public read-only) | ✓ |
| 404 `/this-route-does-not-exist` | N/A (static) | N/A (is the 404 state) | N/A (no data request) | N/A (public read-only) | ✓ |

Every covered cell was shot at light/dark × 1280/390 (1× viewport captures,
state scrolled into view). `site-v2/evidence/state-matrix/manifest.json` lists
each cell with its trigger, URL, file, bytes and SHA-256; `report.html` is
generated from the manifest.

## Automated launch audit

`pnpm --prefix site-v2 audit:launch` (24 cells: 6 routes × light/dark ×
1280/390, local unthrottled preview):

- HTTP 200 on every route; no console errors, page errors, external requests or
  horizontal overflow; document `lang`/`dir`, title, description, canonical,
  main heading, image width/height/alt, interactive accessible names and form
  control labels all pass; no debug/fixture text matched.
- **LCP**: max 448 ms locally (all cells < 2.0 s target; 404–448 ms across audit runs).
- **CLS**: max 0.0129 on the final run (observed ≤ 0.033 across reruns; all cells < 0.05 target). The footer is rendered only
  with the Suspense-resolved page, the main shell reserves
  `calc(100svh - 3rem)`, and the calculator featured quick-picks render only
  after the picker is focused/searched, so loading data does not push visible
  content.
- **INP**: not measured synthetically in this local audit; it needs field or a
  dedicated synthetic interaction harness. Recorded as a residual follow-up.
- **Touch targets**: 0 small targets on home/browse/model/calculator at 390;
  `/icons/` has 24 compact buttons/links (matrix/small controls) below 44 px at
  390 — counted as informational `smallTouchTargets`, tracked as a P2 polish
  item rather than a launch blocker.
- Bundle: largest JS chunk `index-*.js` 641.64 KB raw / 202.57 KB gzip (all
  twelve locale catalogs bundled statically for no-flash switching), below the
  250 KB gzip ceiling; CSS 40 KB gzip budget unchanged.

## Icon download smoke

`pnpm --prefix site-v2 audit:icons`:

- Browser-built ZIP for the DeepSeek selection contains 7 entries including
  `manifest.json`, `LICENSE-lobe-icons`, `NOTICE`, `deepseek-vector.svg`,
  `deepseek-32.webp`, `deepseek-64.webp`, `deepseek-128.webp`; unzip listing
  matches; no missing entries.
- Canvas custom re-render at 96 px: `deepseek-custom-96.png` (2,314 bytes, PNG
  magic OK) and `deepseek-custom-96.webp` (2,058 bytes, RIFF/WEBP magic OK);
  the downloaded extension matches the actual `blob.type`.

## Definition-of-done checklist (§9.5)

- [x] Every canonical route is HTTP 200 in the static artifact audit; deep-link
      shells, CNAME, `.nojekyll` and sitemap verified by
      `verify-site-v2-artifact.mjs` (live Pages check repeated after merge).
- [x] `/models/` is the single browse/search surface; `/search/` is an alias;
      SearchModel contract covered by existing tests.
- [x] Every model row carries creator `vendor`/`iconName`; every catalog
      creator mark exists in `/icons/manifest.json`; missing icons fall back to
      a neutral monogram (explicit `iconName: null` fixture covered).
- [x] `/icons/` serves the full committed matrix (16 icons, 1,075 files, 2.03
      MB variant bytes) and ZIP/canvas paths produce valid, correctly typed
      files (see smoke above); AVIF is available in the static matrix and
      experimental in canvas as agreed.
- [x] Twelve locales (`en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `fr`, `de`, `ru`,
      `es`, `ar`, `pt-BR`, `it`), Arabic RTL, `?lang=` URL state, hreflang +
      x-default, sitemap, and no runtime translation service; `i18n-check`
      passes 12 locales / 247 keys / 0 unused warnings. Non-English catalogs
      are recorded as `ai-assisted` pending native review (honest status).
- [x] Bundle / LCP / CLS budgets pass locally (figures above); INP remains a
      field-measurement follow-up; CSS budget unchanged.
- [x] Evidence matrix covers route × state × theme × width with
      `UNCOVERED=0` and explicit N/A rationale; screenshots are generated from
      real triggers and bound to the commit/artifact hash.
- [x] Catalog schema v1, full/lite/CSV artifacts and the no-npm catalog
      pipeline remain unchanged (`validate.mjs`, `build-creators --check`).
- [ ] Independent human/visual sign-off before an Owner-facing launch
      announcement: automated audit + self spot-checks are complete, but an
      independent reviewer sign-off is still recommended (the previous
      sessions' independent reviewer lane was unavailable during this run).

## Residual follow-ups (non-blocking)

1. Native-language review of the eleven AI-assisted translation catalogs;
   calculator transient status/error messages and a few advanced custom-model
   field captions still render in English.
2. Lazy-load non-English locale catalogs if the initial JS budget tightens
   (currently 202.57 KB gzip < 250 KB ceiling).
3. Raise the 24 compact touch targets on `/icons/` at 390 px to ≥44 px.
4. Generation-specific icon marks (kimi/qwen/doubao/etc.) once the catalog data
   references them; optional usage audit / old hash cleanup.
5. INP field measurement on the deployed origin.
6. Live GitHub Pages verification after deploy: route status, `Content-Type`
   for `.svg`/`.webp`/`.avif`, and spot checks of RTL and icon assets.

## Gates

```
node scripts/validate.mjs
node scripts/build-creators.mjs --check
node scripts/build-icons.mjs --check
node scripts/i18n-check.mjs
node --test scripts/test.mjs                      # 44 pass
node --test scripts/build-site-v2.test.mjs        # 9 pass
pnpm --prefix site-v2 typecheck
pnpm --prefix site-v2 test                        # 107 pass
pnpm --prefix site-v2 build
node scripts/build-site-v2.mjs --skip-build
node scripts/verify-site-v2-artifact.mjs --dir _site-v2
pnpm --prefix site-v2 check:mobile                # 112 checks / 0 failures
pnpm --prefix site-v2 evidence                    # top-level matrix refresh
pnpm --prefix site-v2 evidence:matrix             # 80 covered + 40 N/A, UNCOVERED=0
pnpm --prefix site-v2 audit:launch                # 24 cells / 0 failures
pnpm --prefix site-v2 audit:icons                 # ZIP + canvas smoke
```

To reproduce: `pnpm --prefix site-v2 install --frozen-lockfile`,
`pnpm --prefix site-v2 build`, start `pnpm --prefix site-v2 preview` on
127.0.0.1:13681, commit code (evidence scripts require a clean worktree), run
the evidence/audit commands, then reclaim the preview process and verify the
port is closed.


## Redesign pass (2026-12-18)

- Brand/logo: JixoAI Models naming across shells, metadata, header/footer and
  12 locale catalogs; squircle + liquid-glass `LogoMark` and static
  `favicon.svg`.
- Home: plain `glass-panel` hero with logo/search/lead and a two-metric
  snapshot card; removed duplicate browse/calculator/download sections
  covered by navigation; search trigger is an `InputGroup`; official GitHub
  mark. The 2026-12-23 UI Design Grail pass removed decorative React Bits
  components, gradients/glows and redundant copy.
- Browse: all models on one page (no pagination), six grouping modes, seven
  sort modes, sticky group jump navigation; fixed locale-only filter labels.
- Model detail: pricing-first hierarchy, interactive price explorer with
  draggable/hoverable curve, context/hit-rate/output sliders and numeric
  inputs, currency/fx, pricing mode and time-of-day tiers.
- Scroll/i18n: removed nested `overflow-y-auto` trap in the `/icons/` list;
  wheel and touch scroll verified on `/icons/` and `/calculator/`; 388 keys
  across 12 locales with transient statuses and custom-model captions
  localized; `i18n-check` 0 warnings.
- Verification: `pnpm --prefix site-v2 typecheck`, 110 site-v2 tests,
  `node --test scripts/test.mjs` (44), `node --test
  scripts/build-site-v2.test.mjs` (9), `check:mobile` 112/0, site build and
  artifact verification.
