#!/usr/bin/env node
// Shift-left guard for docs/UI-DESIGN-GRAIL.md.
// Scans site-v2 sources and all twelve locale catalogs for the rules that can
// be checked statically: banned icons/components, separators, all-caps labels,
// decorative effects, text max-width constraints, non-exception badges and
// circular chart markers. Runtime/layout rules live in check-mobile-polish.mjs
// and the Vitest suite.

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'site-v2', 'src');
const MESSAGES_DIR = path.join(SRC_DIR, 'i18n', 'messages');
const REACTBITS_DIR = path.join(SRC_DIR, 'components', 'reactbits');

// Widths that are controls, overlays or shell containers, not text columns.
const ALLOWED_MAX_W = [
  { pattern: /^max-w-(full|none)$/, reason: 'reset/utility' },
  { pattern: /^max-w-\(--available-width\)$/, reason: 'control popup' },
  { pattern: /^max-w-xl$/, reason: 'toast overlay', requires: 'pointer-events-none absolute inset-x-0 top-3 z-50' },
  { pattern: /^max-w-lg$/, reason: 'toast overlay', requires: 'pointer-events-none absolute inset-x-0 top-3 z-50' },
  { pattern: /^max-w-\[24rem\]$/, reason: 'calculator library drawer' },
  { pattern: /^max-w-\[1200px\]$/, reason: 'icons matrix shell container' },
  { pattern: /^max-w-\[1500px\]$/, reason: 'app shell container' },
  { pattern: /^max-w-\[23rem\]$/, reason: 'icon artboard preview' },
];

export function scanSourceText(relPath, text) {
  const violations = [];
  const add = (line, rule, detail) => {
    violations.push({ file: relPath, line, rule, detail });
  };
  const lines = text.split('\n');
  let inCheckerboard = false;

  lines.forEach((line, index) => {
    if (/\.checkerboard\b/.test(line) && /\{/.test(line)) inCheckerboard = true;
    const lineNo = index + 1;
    if (/<Badge\b/.test(line)) {
      // Badges are only allowed for exceptional/actionable states.
      if (!/variant="destructive"/.test(line)) {
        add(lineNo, 'badge-default', 'Badge used for default metadata; use plain text or layout');
      }
    }
    if (/\b(IconSparkles|SparklesIcon|Sparkles|DotGrid|SpotlightCard|DotLoader)\b/.test(line)) {
      add(lineNo, 'banned-identifier', 'decorative icon/component (use a meaningful icon)');
    }
    if (/\buppercase\b|[a-z]:uppercase/.test(line)) {
      add(lineNo, 'uppercase', 'all-caps label; use sentence case');
    }
    if (/section-label|hero-cover|hero-glow|animate-ping|animate-bounce|animate-dot-flash|status-shimmer|progress-glow/.test(line)) {
      add(lineNo, 'decorative-effect', 'eyebrow/decorative motion or glow');
    }
    if (/\bborder-[ls]-\[?\d/.test(line)) {
      add(lineNo, 'colored-left-border', 'colored left border is decorative; use spacing or background');
    }
    if (/radial-gradient|conic-gradient|bg-gradient-|bg-linear-/.test(line)) {
      add(lineNo, 'decorative-gradient', 'decorative CSS gradient');
    }
    if (/linear-gradient/.test(line)) {
      const allowedAcross = inCheckerboard || /--glass-state/.test(line) || /color-mix\(in oklch, var\(--muted-foreground\)/.test(line);
      if (!allowedAcross) add(lineNo, 'decorative-gradient', 'gradient outside brand/glass/checkerboard exception');
    }
    if (line.includes('·')) {
      add(lineNo, 'middle-dot', 'separator "·"; use layout, comma or semantic punctuation');
    }
    // JSX text or a single quoted UI string joining words with " | ".
    const jsxPipe = />[^<>{}]*\s\|\s[^<>{}]*</.test(line);
    const stringPipe = [...line.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)].some((match) =>
      /\s\|\s/.test(match[2] || ''),
    );
    if (jsxPipe || stringPipe) {
      add(lineNo, 'pipe-separator', 'separator "|" in UI copy; use layout or semantic punctuation');
    }
    if (inCheckerboard && line.includes('}')) inCheckerboard = false;
    for (const match of line.matchAll(/\b(max-w-(?:xs|sm|md|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl|prose|\[[^\]]+\]|\([^)]+\)))\b/g)) {
      const token = match[1];
      const allowed = ALLOWED_MAX_W.find(
        (entry) => entry.pattern.test(token) && (!entry.requires || line.includes(entry.requires)),
      );
      if (!allowed) {
        add(lineNo, 'text-max-width', token + ' constrains content; use the shared page container');
      }
    }
  });

  if (relPath.endsWith('cost-curve.tsx') || relPath.endsWith('price-explorer.tsx')) {
    lines.forEach((line, index) => {
      if (/<circle\b/.test(line)) {
        add(index + 1, 'chart-circle', 'chart data markers must be square (<rect>), not circles');
      }
      if (/linearGradient|chart\.area/.test(line)) {
        add(index + 1, 'chart-area-fill', 'decorative chart area fill; use straight lines only');
      }
    });
  }

  return violations;
}

function collectMessageStrings(value, out, keyPath = '') {
  if (typeof value === 'string') {
    out.push({ key: keyPath, value });
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      collectMessageStrings(child, out, keyPath ? keyPath + '.' + key : key);
    }
  }
  return out;
}

export function scanMessages(code, messages) {
  const violations = [];
  for (const { key, value } of collectMessageStrings(messages, [])) {
    const add = (rule, detail) => violations.push({ file: 'messages/' + code + '.json', line: 0, rule, detail: key + ': ' + detail });
    if (value.includes('·')) add('middle-dot', 'separator "·"');
    if (/\s\|\s/.test(value)) add('pipe-separator', 'separator "|"');
    if (/cfg=|localStorage|minContextTokens|blob\.type|HTTP\s*\d/.test(value)) {
      add('ui-jargon', 'technical detail leaked into UI copy');
    }
    if (value.toLowerCase().includes('uppercase')) add('uppercase', 'all-caps copy');
  }
  return violations;
}

async function collectFiles(dir, extensions) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'i18n' || entry.name === 'evidence') continue;
      out.push(...(await collectFiles(target, extensions)));
    } else if (extensions.some((ext) => entry.name.endsWith(ext)) && !/\.test\./.test(entry.name)) {
      out.push(target);
    }
  }
  return out;
}

export async function run(root = ROOT) {
  const srcDir = path.join(root, 'site-v2', 'src');
  const messagesDir = path.join(srcDir, 'i18n', 'messages');
  const violations = [];
  const files = await collectFiles(srcDir, ['.ts', '.tsx', '.css']);
  for (const file of files) {
    const rel = path.relative(root, file);
    violations.push(...scanSourceText(rel, await readFile(file, 'utf8')));
  }
  let localeCount = 0;
  for (const entry of await readdir(messagesDir)) {
    if (!entry.endsWith('.json')) continue;
    localeCount += 1;
    const code = entry.replace(/\.json$/, '');
    violations.push(...scanMessages(code, JSON.parse(await readFile(path.join(messagesDir, entry), 'utf8'))));
  }
  try {
    await stat(path.join(srcDir, 'components', 'reactbits'));
    violations.push({
      file: 'site-v2/src/components/reactbits',
      line: 0,
      rule: 'zombie-component',
      detail: 'removed React Bits components must stay deleted',
    });
  } catch {
    // expected: directory is absent
  }
  return { files: files.length, locales: localeCount, violations };
}

async function main() {
  const result = await run();
  if (result.violations.length > 0) {
    console.error('UI Design Grail check failed:');
    for (const violation of result.violations) {
      console.error(
        '  - ' + violation.file + (violation.line ? ':' + violation.line : '') +
          ' [' + violation.rule + '] ' + violation.detail,
      );
    }
    process.exitCode = 1;
  } else {
    console.log(
      'UI Design Grail check ok: ' + result.files + ' source files, ' +
        result.locales + ' locale catalogs, 0 violations',
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
