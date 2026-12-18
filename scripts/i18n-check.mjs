#!/usr/bin/env node
// Static validation for the twelve site-v2 locales: metadata, complete key
// parity, interpolation placeholders, plural categories, empty strings, HTML
// tags, and every t("key") used by the UI. Unused catalog keys are warnings so
// an upcoming surface can land its key before the component.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES_DIR = path.join(ROOT, 'site-v2', 'src', 'i18n');
const MESSAGES_DIR = path.join(LOCALES_DIR, 'messages');
const SRC_DIR = path.join(ROOT, 'site-v2', 'src');
const EXPECTED = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'fr', 'de', 'ru', 'es', 'ar', 'pt-BR', 'it'];

function placeholders(value) {
  const text = typeof value === 'string' ? value : Object.values(value).join(' ');
  return [...new Set([...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]))].sort();
}

async function collectSourceFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'i18n' || entry.name === 'test' || entry.name === 'evidence') continue;
      files.push(...(await collectSourceFiles(target)));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      files.push(target);
    }
  }
  return files;
}

const failures = [];
const warnings = [];

const locales = JSON.parse(await readFile(path.join(LOCALES_DIR, 'locales.json'), 'utf8'));
const codes = locales.map((locale) => locale.code);
if (JSON.stringify(codes) !== JSON.stringify(EXPECTED)) {
  failures.push('locales.json codes ' + JSON.stringify(codes) + ' != ' + JSON.stringify(EXPECTED));
}
for (const locale of locales) {
  for (const field of ['code', 'nativeName', 'englishName', 'dir', 'status', 'reviewStatus']) {
    if (!locale[field]) failures.push('locale ' + locale.code + ' is missing ' + field);
  }
  if (!['ltr', 'rtl'].includes(locale.dir)) failures.push('locale ' + locale.code + ' has bad dir ' + locale.dir);
}
if (locales.find((locale) => locale.code === 'ar')?.dir !== 'rtl') failures.push('ar must be rtl');
if (locales.filter((locale) => locale.dir === 'rtl').length !== 1) failures.push('only ar may be rtl');

const catalogs = {};
for (const code of EXPECTED) {
  try {
    catalogs[code] = JSON.parse(await readFile(path.join(MESSAGES_DIR, code + '.json'), 'utf8'));
  } catch (error) {
    failures.push('cannot read messages/' + code + '.json: ' + error.message);
  }
}
const english = catalogs.en;
if (english) {
  for (const code of EXPECTED) {
    const catalog = catalogs[code];
    if (!catalog) continue;
    const keys = Object.keys(catalog).sort();
    const enKeys = Object.keys(english).sort();
    for (const key of enKeys) {
      if (!(key in catalog)) failures.push(code + ': missing key ' + key);
    }
    for (const key of keys) {
      if (!(key in english)) failures.push(code + ': extra key ' + key);
      const value = catalog[key];
      const enValue = english[key];
      if (typeof value === 'string') {
        if (!value.trim()) failures.push(code + ': empty ' + key);
        if (/[<>]/.test(value)) failures.push(code + ': HTML tag in ' + key);
        if (JSON.stringify(placeholders(value)) !== JSON.stringify(placeholders(enValue))) {
          failures.push(code + ': placeholder mismatch in ' + key);
        }
      } else if (value && typeof value === 'object') {
        if (!('other' in value)) failures.push(code + ': plural ' + key + ' missing other');
        for (const [category, text] of Object.entries(value)) {
          if (typeof text !== 'string' || !text.trim()) failures.push(code + ': empty plural ' + key + ':' + category);
          if (/[<>]/.test(text)) failures.push(code + ': HTML tag in ' + key + ':' + category);
          if (JSON.stringify(placeholders(text)) !== JSON.stringify(placeholders(enValue))) {
            failures.push(code + ': placeholder mismatch in ' + key + ':' + category);
          }
        }
        const required = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
        for (const category of required) {
          if (!(category in value)) {
            failures.push(code + ': plural ' + key + ' missing category ' + category);
          }
        }
      } else {
        failures.push(code + ': invalid value for ' + key);
      }
    }
  }
}

const used = new Set();
for (const file of await collectSourceFiles(SRC_DIR)) {
  const text = await readFile(file, 'utf8');
  for (const match of text.matchAll(/\bt\(\s*["']([^"']+)["']/g)) {
    used.add(match[1]);
    if (english && !(match[1] in english)) {
      failures.push(path.relative(ROOT, file) + ': unknown i18n key ' + match[1]);
    }
  }
}
if (english) {
  for (const key of Object.keys(english)) {
    if (!used.has(key)) warnings.push('unused i18n key: ' + key);
  }
}

if (warnings.length > 0) {
  console.warn('i18n warnings:\n' + warnings.map((warning) => '  - ' + warning).join('\n'));
}
if (failures.length > 0) {
  console.error('i18n check failed:\n' + failures.map((failure) => '  - ' + failure).join('\n'));
  process.exitCode = 1;
} else {
  console.log(
    'i18n check ok: ' + EXPECTED.length + ' locales, ' + Object.keys(english || {}).length + ' keys, ' +
      used.size + ' used, ' + warnings.length + ' unused warnings',
  );
}
