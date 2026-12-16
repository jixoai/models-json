// Compact name-only index for the SearchModel overlay.
//
// Tuple fields: [provider, id, displayName, kind, vendor, iconName].
// vendor/iconName stay null until the overlay slice fills them from site data.

export function buildSearchNames(searchIndex) {
  const models = searchIndex.models.map((model) => [
    model.provider,
    model.id,
    model.displayName,
    model.kind,
    model.vendor ?? null,
    model.iconName ?? null,
  ]);
  return {
    schemaVersion: 1,
    source: "dist/models.json",
    count: models.length,
    models,
  };
}

export function searchNamesText(searchIndex) {
  return JSON.stringify(buildSearchNames(searchIndex));
}
