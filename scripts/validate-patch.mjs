#!/usr/bin/env node
// Validate a consumer patch file, apply it to a catalog snapshot, and validate
// every patched model against the catalog schema.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './lib/json-schema-lite.mjs';
import { applyPatchToCatalog } from './lib/merge-patch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULTS = {
  patch: path.join(ROOT, 'patches', 'example.patch.json'),
  catalog: path.join(ROOT, 'dist', 'models.json'),
  patchSchema: path.join(ROOT, 'schema', 'v1', 'patch.schema.json'),
  catalogSchema: path.join(ROOT, 'schema', 'v1', 'models-catalog.schema.json'),
};

function parseArgs(argv) {
  const args = { ...DEFAULTS, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--patch' || arg === '--catalog' || arg === '--patch-schema' || arg === '--catalog-schema') {
      index += 1;
      if (!argv[index]) throw new Error(arg + ' requires a path');
      const key = {
        '--patch': 'patch',
        '--catalog': 'catalog',
        '--patch-schema': 'patchSchema',
        '--catalog-schema': 'catalogSchema',
      }[arg];
      args[key] = path.resolve(argv[index]);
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
    console.log(
      'Usage: node scripts/validate-patch.mjs [--patch <path>] [--catalog <path>] ' +
      '[--patch-schema <path>] [--catalog-schema <path>]',
    );
    return;
  }

  const patchSchema = JSON.parse(await readFile(args.patchSchema, 'utf8'));
  const catalogSchema = JSON.parse(await readFile(args.catalogSchema, 'utf8'));
  const patch = JSON.parse(await readFile(args.patch, 'utf8'));

  const errors = validate(patchSchema, patch).map((error) => ({
    path: 'patch' + error.path,
    message: error.message,
  }));

  if (!errors.length && Array.isArray(patch.overrides)) {
    const seen = new Set();
    for (const override of patch.overrides) {
      const key = override.provider + '/' + override.id;
      if (seen.has(key)) {
        errors.push({ path: 'patch/overrides', message: 'duplicate override target: ' + key });
      }
      seen.add(key);
    }
  }

  let applied = [];
  if (!errors.length) {
    const catalog = JSON.parse(await readFile(args.catalog, 'utf8'));
    let result = null;
    try {
      result = applyPatchToCatalog(catalog, patch);
    } catch (error) {
      errors.push({ path: 'patch/overrides', message: error.message });
    }
    if (result) {
      applied = result.applied;
      const index = new Map();
      for (const model of result.catalog.models) index.set(model.provider + '/' + model.id, model);
      for (const key of applied) {
        const model = index.get(key);
        const modelErrors = validate(catalogSchema, model, { pointer: '#/$defs/model' });
        for (const error of modelErrors) {
          errors.push({ path: 'models/' + key + error.path, message: error.message });
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error('patch validation failed with ' + errors.length + ' error(s):');
    for (const error of errors.slice(0, 50)) console.error('  ' + error.path + ': ' + error.message);
    if (errors.length > 50) console.error('  ... and ' + (errors.length - 50) + ' more');
    process.exitCode = 1;
    return;
  }

  console.log(
    'patch ok: version=' + patch.patchVersion +
    ', overrides=' + patch.overrides.length +
    ', applied=' + applied.length,
  );
}

main().catch((error) => {
  console.error('patch validation failed: ' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
