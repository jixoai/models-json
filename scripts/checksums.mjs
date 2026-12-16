#!/usr/bin/env node
// Write a deterministic SHA256SUMS.txt over the given asset files.
// Format: "<64-hex-sha256>  <basename>\n" (the standard sha256sum text format,
// sorted by basename so repeated runs are byte-identical).

import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function sha256File(filePath) {
  return sha256Bytes(await readFile(filePath));
}

export function formatChecksumLine(name, hex) {
  return hex + '  ' + name;
}

export async function buildChecksumText(filePaths) {
  const entries = [];
  const seen = new Set();
  for (const filePath of filePaths) {
    const name = path.basename(filePath);
    if (seen.has(name)) throw new Error('duplicate asset basename: ' + name);
    seen.add(name);
    entries.push({ name, hex: await sha256File(filePath) });
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries.map((entry) => formatChecksumLine(entry.name, entry.hex)).join('\n') + '\n';
}

async function main() {
  const argv = process.argv.slice(2);
  let out = null;
  const files = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out') {
      index += 1;
      if (!argv[index]) throw new Error('--out requires a path');
      out = path.resolve(argv[index]);
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/checksums.mjs --out <SHA256SUMS.txt> <file...>');
      return;
    } else if (arg.startsWith('--')) {
      throw new Error('unknown argument: ' + arg);
    } else {
      files.push(path.resolve(arg));
    }
  }
  if (!out) throw new Error('--out is required');
  if (files.length === 0) throw new Error('at least one asset file is required');
  const text = await buildChecksumText(files);
  await writeFile(out, text, 'utf8');
}

const invokedDirectly = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error('checksums failed: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  });
}
