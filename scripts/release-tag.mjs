#!/usr/bin/env node
// Compute the next CalVer release tag for a catalog snapshot:
//   vYYYY.MM.DD        for the first release using that asOf date
//   vYYYY.MM.DD.N      for same-day (same asOf) repeats, N = 1, 2, ...
// The tag is independent of schemaVersion.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidIsoDate } from './lib/lite.mjs';

export function baseReleaseTag(isoDate) {
  if (!isValidIsoDate(isoDate)) {
    throw new Error('release tag date must be a valid YYYY-MM-DD date, got ' + JSON.stringify(isoDate));
  }
  const parts = isoDate.split('-');
  return 'v' + parts[0] + '.' + parts[1] + '.' + parts[2];
}

export function nextReleaseTag(isoDate, existingTags = []) {
  const base = baseReleaseTag(isoDate);
  const prefix = base + '.';
  let baseExists = false;
  let maxSuffix = 0;
  for (const raw of existingTags) {
    const tag = typeof raw === 'string' ? raw.trim() : '';
    if (tag === '') continue;
    if (tag === base) {
      baseExists = true;
      continue;
    }
    if (tag.startsWith(prefix)) {
      const suffix = tag.slice(prefix.length);
      if (/^[1-9]\d*$/.test(suffix)) {
        const value = Number(suffix);
        if (Number.isSafeInteger(value)) maxSuffix = Math.max(maxSuffix, value);
      }
    }
  }
  if (!baseExists && maxSuffix === 0) return base;
  if (maxSuffix === 0) return base + '.1';
  return base + '.' + (maxSuffix + 1);
}

export function parseTagList(text) {
  if (text === null || text === undefined) return [];
  return String(text)
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
}

function parseArgs(argv) {
  const args = { date: null, tags: [], help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--date') {
      index += 1;
      if (argv[index] === undefined) throw new Error('--date requires YYYY-MM-DD');
      args.date = argv[index];
    } else if (arg.startsWith('--date=')) {
      args.date = arg.slice('--date='.length);
    } else if (arg === '--tags') {
      index += 1;
      if (argv[index] === undefined) throw new Error('--tags requires a (possibly empty) tag list');
      args.tags.push(...parseTagList(argv[index]));
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node scripts/release-tag.mjs --date YYYY-MM-DD [--tags "v2026.12.16 v2026.12.16.1"]');
    return;
  }
  if (!args.date) throw new Error('--date is required');
  console.log(nextReleaseTag(args.date, args.tags));
}

const invokedDirectly = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('release-tag failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
