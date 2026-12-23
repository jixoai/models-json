## Summary

<!-- What changed and why. Link the issue/change if any. -->

## UI Design Grail checks

- [ ] Read `docs/UI-DESIGN-GRAIL.md` and applied it to every touched screen.
- [ ] No new eyebrow labels, all-caps labels, `word · word` / `a | b` separators, `IconSparkles`, decorative gradients/glows/blinking dots.
- [ ] No new text `max-w-*` constraints; controls sit beside what they change; sibling controls match size.
- [ ] Badges are reserved for exceptions/actionable states, not default metadata.
- [ ] One solid primary button per view; no nested bordered containers; no nested modals.
- [ ] Filters/tabs/model/icon state stays in the URL; long lists offer summary + Show more/Show less.
- [ ] Whole rows/controls are clickable with a visible pre-hover cue.
- [ ] Charts use straight segments and square markers; isolated points are visible.
- [ ] All 12 locale catalogs updated (`site-v2/src/i18n/messages/*.json`).
- [ ] Removed UI left no unused CSS/components/docs/tests behind.

## Checks

- [ ] `node scripts/ui-grail-check.mjs`
- [ ] `node scripts/i18n-check.mjs`
- [ ] `node --test scripts/test.mjs`
- [ ] `pnpm --prefix site-v2 typecheck`
- [ ] `pnpm --prefix site-v2 test`
- [ ] `pnpm --prefix site-v2 build`
- [ ] `node scripts/build-site-v2.mjs --skip-build`
- [ ] `node scripts/verify-site-v2-artifact.mjs --dir _site-v2`
- [ ] `pnpm --prefix site-v2 check:mobile` (or note why not run)
