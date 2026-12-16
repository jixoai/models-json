// Reference implementation of the consumer-side patch contract.
// Patches are never written into dist/models.json: a consumer merges a local
// patch over its embedded snapshot at load time. Merge semantics follow
// RFC 7386 (JSON Merge Patch): objects merge recursively, arrays and scalars
// replace, and null removes an object member.

export function applyMergePatch(target, patch) {
  if (Array.isArray(patch)) return structuredClone(patch);
  if (patch !== null && typeof patch === 'object') {
    const base = target !== null && typeof target === 'object' && !Array.isArray(target)
      ? target
      : {};
    const result = {};
    for (const [key, value] of Object.entries(base)) result[key] = structuredClone(value);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) {
        delete result[key];
      } else {
        result[key] = applyMergePatch(result[key], value);
      }
    }
    return result;
  }
  return patch;
}

/**
 * Apply every override in a v1 patch to a catalog snapshot and return a new
 * catalog object. Structural identity (provider, id, sources) is never
 * overridable; unknown targets throw instead of silently doing nothing.
 *
 * @param {object} catalog parsed dist/models.json
 * @param {object} patch parsed patch file
 * @returns {{ catalog: object, applied: string[] }}
 */
export function applyPatchToCatalog(catalog, patch) {
  if (!catalog || !Array.isArray(catalog.models)) {
    throw new Error('catalog must be an object with a models array');
  }
  if (!patch || !Array.isArray(patch.overrides)) {
    throw new Error('patch must be an object with an overrides array');
  }
  const models = catalog.models.map((model) => structuredClone(model));
  const index = new Map();
  models.forEach((model, position) => {
    const key = model.provider + '\u0000' + model.id;
    if (index.has(key)) throw new Error('duplicate catalog entry for ' + model.provider + '/' + model.id);
    index.set(key, position);
  });
  const applied = [];
  for (const override of patch.overrides) {
    const key = override.provider + '\u0000' + override.id;
    const position = index.get(key);
    if (position === undefined) {
      throw new Error('patch target not found in catalog: ' + override.provider + '/' + override.id);
    }
    const before = models[position];
    const merged = applyMergePatch(before, override.set);
    if (merged.provider !== before.provider || merged.id !== before.id) {
      throw new Error('patch must not change provider or id: ' + override.provider + '/' + override.id);
    }
    if (JSON.stringify(merged.sources) !== JSON.stringify(before.sources)) {
      throw new Error('patch must not change provenance sources: ' + override.provider + '/' + override.id);
    }
    models[position] = merged;
    applied.push(override.provider + '/' + override.id);
  }
  return { catalog: { ...catalog, models }, applied };
}
