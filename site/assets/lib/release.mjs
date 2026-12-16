export const RELEASE_BASE = 'https://github.com/jixoai/models-json/releases/latest/download';

export const RELEASE_ASSETS = [
  { name: 'models.json', label: 'models.json', note: 'Full catalog snapshot' },
  { name: 'models.lite.json', label: 'models.lite.json', note: 'Mainstream + recent subset' },
  { name: 'models.csv', label: 'models.csv', note: 'RFC 4180 projection' },
  { name: 'models.lite.csv', label: 'models.lite.csv', note: 'Lite CSV projection' },
  { name: 'models.csv.columns.json', label: 'columns contract', note: 'CSV column order' },
  { name: 'models-catalog.schema.json', label: 'catalog schema', note: 'JSON Schema v1' },
  { name: 'patch.schema.json', label: 'patch schema', note: 'Consumer patch contract' },
  { name: 'SHA256SUMS.txt', label: 'SHA256SUMS.txt', note: 'Per-release digests' },
];
