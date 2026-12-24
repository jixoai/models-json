// RFC 4180 CSV projection of catalog models.
//
// One row per model, columns in a fixed documented order (see COLUMNS).
// Scalars are written as text (numbers/booleans included); null/absent values
// become empty cells; values that do not flatten (arrays, tiers, raw pricing)
// are written as compact JSON text. The machine-readable column contract lives
// in dist/models.csv.columns.json, generated from the same COLUMNS array.

export const COLUMNS = [
  {
    name: 'provider',
    sourcePath: 'provider',
    type: 'string',
    required: true,
    nullable: false,
    description: 'Catalog provider id.',
  },
  {
    name: 'id',
    sourcePath: 'id',
    type: 'string',
    required: true,
    nullable: false,
    description: 'Provider-scoped model id.',
  },
  {
    name: 'displayName',
    sourcePath: 'displayName',
    type: 'string',
    required: true,
    nullable: false,
    description: 'Human-readable model name.',
  },
  {
    name: 'family',
    sourcePath: 'family',
    type: 'string',
    required: true,
    nullable: true,
    description: 'Model family, or empty when upstream publishes none.',
  },
  {
    name: 'avgCacheHitRatePct',
    sourcePath: 'avgCacheHitRatePct',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Optional estimated typical session prompt-cache hit rate (percent) for LLM rows with a published cache-read price; curated comparison default, not a provider SLA.',
  },
  {
    name: 'kind',
    sourcePath: 'kind',
    type: 'string',
    required: true,
    nullable: false,
    description: 'Keel taxonomy kind (llm, realtime, image, audio, embedding, systemone, video).',
  },
  {
    name: 'subcategories',
    sourcePath: 'subcategories',
    type: 'json',
    required: true,
    nullable: false,
    description: 'JSON array of first-class Keel subcategory tokens.',
  },
  {
    name: 'capabilities.modalities.input',
    sourcePath: 'capabilities.modalities.input',
    type: 'json',
    required: true,
    nullable: false,
    description: 'JSON array of accepted input modalities.',
  },
  {
    name: 'capabilities.modalities.output',
    sourcePath: 'capabilities.modalities.output',
    type: 'json',
    required: true,
    nullable: false,
    description: 'JSON array of emitted output modalities.',
  },
  {
    name: 'capabilities.contextWindow',
    sourcePath: 'capabilities.contextWindow',
    type: 'integer',
    required: true,
    nullable: true,
    description: 'Context window in tokens.',
  },
  {
    name: 'capabilities.maxOutput',
    sourcePath: 'capabilities.maxOutput',
    type: 'integer',
    required: true,
    nullable: true,
    description: 'Maximum output tokens (embedding upstream uses this field for vector dimensions).',
  },
  {
    name: 'capabilities.reasoning',
    sourcePath: 'capabilities.reasoning',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Reasoning capability flag; empty when unknown/omitted.',
  },
  {
    name: 'capabilities.toolCall',
    sourcePath: 'capabilities.toolCall',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Tool-call capability flag; empty when unknown/omitted.',
  },
  {
    name: 'capabilities.structuredOutput',
    sourcePath: 'capabilities.structuredOutput',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Structured-output capability flag; empty when unknown/omitted.',
  },
  {
    name: 'capabilities.attachment',
    sourcePath: 'capabilities.attachment',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Attachment/file-input capability flag; empty when unknown/omitted.',
  },
  {
    name: 'capabilities.temperature',
    sourcePath: 'capabilities.temperature',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Temperature-sampling capability flag; empty when unknown/omitted.',
  },
  {
    name: 'capabilities.openWeights',
    sourcePath: 'capabilities.openWeights',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Open-weights flag; empty when unknown/omitted.',
  },
  {
    name: 'capabilities.knowledgeCutoff',
    sourcePath: 'capabilities.knowledgeCutoff',
    type: 'string',
    required: false,
    nullable: true,
    description: 'Upstream knowledge cutoff string, or empty when null.',
  },
  {
    name: 'capabilities.releaseDate',
    sourcePath: 'capabilities.releaseDate',
    type: 'string',
    required: false,
    nullable: true,
    description: 'Release date (YYYY-MM-DD when upstream provides it), or empty.',
  },
  {
    name: 'capabilities.lastUpdated',
    sourcePath: 'capabilities.lastUpdated',
    type: 'string',
    required: false,
    nullable: true,
    description: 'Last-updated date (YYYY-MM-DD when upstream provides it), or empty.',
  },
  {
    name: 'capabilities.status',
    sourcePath: 'capabilities.status',
    type: 'string',
    required: false,
    nullable: true,
    description: 'Upstream lifecycle status, or empty.',
  },
  {
    name: 'capabilities.webSearch',
    sourcePath: 'capabilities.webSearch',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Native/first-party web search or grounding capability flag; empty when omitted.',
  },
  {
    name: 'capabilities.systemMessages',
    sourcePath: 'capabilities.systemMessages',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Top-level system instructions capability flag; empty when omitted.',
  },
  {
    name: 'capabilities.midConversationSystemMessages',
    sourcePath: 'capabilities.midConversationSystemMessages',
    type: 'boolean',
    required: false,
    nullable: false,
    description: 'Mid-conversation system/developer message capability flag; empty when omitted.',
  },
  {
    name: 'capabilities.reasoningModes',
    sourcePath: 'capabilities.reasoningModes',
    type: 'json',
    required: false,
    nullable: false,
    description: 'JSON array of reasoning controls (toggle, effort, budget_tokens); empty when omitted.',
  },
  {
    name: 'capabilities.reasoningEffort',
    sourcePath: 'capabilities.reasoningEffort',
    type: 'json',
    required: false,
    nullable: false,
    description: 'JSON object with reasoning effort levels, optional default and mandatory flag; empty when omitted.',
  },
  {
    name: 'capabilities.reasoningBudget',
    sourcePath: 'capabilities.reasoningBudget',
    type: 'json',
    required: false,
    nullable: false,
    description: 'JSON object with optional reasoning token budget min/max; empty when omitted.',
  },
  {
    name: 'capabilities.supportedParameters',
    sourcePath: 'capabilities.supportedParameters',
    type: 'json',
    required: false,
    nullable: false,
    description: 'JSON array of OpenRouter supported_parameters; empty when absent.',
  },
  {
    name: 'pricing.currency',
    sourcePath: 'pricing.currency',
    type: 'string',
    required: true,
    nullable: false,
    description: 'Price currency (USD, or CNY for native official pricing).',
  },
  {
    name: 'pricing.unit',
    sourcePath: 'pricing.unit',
    type: 'string',
    required: true,
    nullable: false,
    description: 'Price unit (always per_1m_tokens).',
  },
  {
    name: 'pricing.baseline.input',
    sourcePath: 'pricing.baseline.input',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Baseline input price in pricing.currency per 1M tokens; empty when baseline is null or field unspecified.',
  },
  {
    name: 'pricing.baseline.output',
    sourcePath: 'pricing.baseline.output',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Baseline output price in pricing.currency per 1M tokens; empty when baseline is null or field unspecified.',
  },
  {
    name: 'pricing.baseline.cacheRead',
    sourcePath: 'pricing.baseline.cacheRead',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Baseline cache-read price in pricing.currency per 1M tokens; empty when unspecified.',
  },
  {
    name: 'pricing.baseline.cacheWrite',
    sourcePath: 'pricing.baseline.cacheWrite',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Baseline cache-write price in pricing.currency per 1M tokens; empty when unspecified.',
  },
  {
    name: 'pricing.baseline.reasoning',
    sourcePath: 'pricing.baseline.reasoning',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Baseline reasoning-token price in pricing.currency per 1M tokens; empty when unspecified.',
  },
  {
    name: 'pricing.baseline.inputAudio',
    sourcePath: 'pricing.baseline.inputAudio',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Baseline audio-input price in pricing.currency per 1M tokens; empty when unspecified.',
  },
  {
    name: 'pricing.baseline.outputAudio',
    sourcePath: 'pricing.baseline.outputAudio',
    type: 'number',
    required: false,
    nullable: true,
    description: 'Baseline audio-output price in pricing.currency per 1M tokens; empty when unspecified.',
  },
  {
    name: 'pricing.tiers',
    sourcePath: 'pricing.tiers',
    type: 'json',
    required: true,
    nullable: false,
    description: 'JSON array of context-size price tiers, ascending by minContextTokens.',
  },
  {
    name: 'pricing.source',
    sourcePath: 'pricing.source',
    type: 'string',
    required: true,
    nullable: true,
    description: 'Upstream that supplied the baseline price line, or empty when baseline is null.',
  },
  {
    name: 'pricing.raw',
    sourcePath: 'pricing.raw',
    type: 'json',
    required: false,
    nullable: false,
    description: 'JSON object of unmodified upstream pricing objects (modelsDev/openrouter); empty when absent.',
  },
  {
    name: 'sources',
    sourcePath: 'sources',
    type: 'json',
    required: true,
    nullable: false,
    description: 'JSON array of provenance source ids.',
  },
];

export const COLUMN_NAMES = COLUMNS.map((column) => column.name);

export const CSV_DIALECT = {
  rfc4180: true,
  encoding: 'UTF-8',
  header: true,
  delimiter: ',',
  quote: '"',
  quoteEscaping: 'double-quote',
  lineEnding: 'CRLF',
  quoting: 'Quote a field only when it contains a comma, double quote, CR, or LF.',
  emptyCellMeans: 'null, an absent optional member, or an unspecified price field',
  jsonCells: 'Compact JSON text (no insignificant whitespace); parse with JSON.parse.',
  rowOrder: 'Same order as models[] in the corresponding JSON catalog.',
};

export function buildColumnsSidecar() {
  return {
    sidecarVersion: '1',
    appliesTo: ['models.csv', 'models.lite.csv'],
    description:
      'Machine-readable column contract for the catalog CSV files. Generated by scripts/build.mjs ' +
      'from scripts/lib/csv.mjs; keep CSV consumers pointed at this file instead of hard-coding columns.',
    dialect: { ...CSV_DIALECT },
    columns: COLUMNS.map((column) => ({ ...column })),
  };
}

export function serializeColumnsSidecar() {
  return JSON.stringify(buildColumnsSidecar(), null, 2) + '\n';
}

export function getPath(object, dottedPath) {
  let node = object;
  for (const key of dottedPath.split('.')) {
    if (node === null || node === undefined || typeof node !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(node, key)) return undefined;
    node = node[key];
  }
  return node;
}

export function formatCell(column, value) {
  if (value === undefined || value === null) return '';
  switch (column.type) {
    case 'string':
      if (typeof value !== 'string') {
        throw new Error('column ' + column.name + ' expected string, got ' + typeof value);
      }
      return value;
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error('column ' + column.name + ' expected finite number, got ' + String(value));
      }
      if (column.type === 'integer' && !Number.isInteger(value)) {
        throw new Error('column ' + column.name + ' expected integer, got ' + String(value));
      }
      return String(value);
    case 'boolean':
      if (typeof value !== 'boolean') {
        throw new Error('column ' + column.name + ' expected boolean, got ' + typeof value);
      }
      return value ? 'true' : 'false';
    case 'json': {
      const encoded = JSON.stringify(value);
      if (encoded === undefined) {
        throw new Error('column ' + column.name + ' value is not JSON-serializable');
      }
      return encoded;
    }
    default:
      throw new Error('unknown column type: ' + column.type);
  }
}

export function decodeCell(column, cell) {
  if (cell === '') return undefined;
  switch (column.type) {
    case 'string':
      return cell;
    case 'number':
    case 'integer': {
      const value = Number(cell);
      if (!Number.isFinite(value) || (column.type === 'integer' && !Number.isInteger(value))) {
        throw new Error('column ' + column.name + ' is not a valid ' + column.type + ': ' + cell);
      }
      return value;
    }
    case 'boolean':
      if (cell === 'true') return true;
      if (cell === 'false') return false;
      throw new Error('column ' + column.name + ' is not a valid boolean: ' + cell);
    case 'json':
      return JSON.parse(cell);
    default:
      throw new Error('unknown column type: ' + column.type);
  }
}

/**
 * Flatten one model into a record of column name -> cell text.
 */
export function flattenModel(model) {
  const record = {};
  for (const column of COLUMNS) {
    record[column.name] = formatCell(column, getPath(model, column.sourcePath));
  }
  return record;
}

export function flattenModelRow(model) {
  const record = flattenModel(model);
  return COLUMN_NAMES.map((name) => record[name]);
}

/**
 * RFC 4180 encoder: CRLF record separator (including after the last record),
 * comma delimiter, double-quote escaping with doubled quotes.
 */
export function encodeCsvField(field) {
  const value = field === undefined || field === null ? '' : String(field);
  if (/[",\r\n]/.test(value)) {
    return '"' + value.replaceAll('"', '""') + '"';
  }
  return value;
}

export function encodeCsv(rows) {
  let out = '';
  for (const row of rows) {
    out += row.map(encodeCsvField).join(',') + '\r\n';
  }
  return out;
}

/**
 * Strict RFC 4180 parser used by validation and tests. Accepts CRLF or LF
 * record separators (and CRLF embedded inside quoted fields is preserved),
 * doubled quotes inside quoted fields, and rejects stray quotes or text after
 * a closing quote.
 */
export function parseCsv(text) {
  if (typeof text !== 'string') throw new Error('CSV input must be a string');
  if (text === '') return [];
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;
  let quotedField = false;
  let index = 0;
  const length = text.length;

  const endField = () => {
    row.push(field);
    field = '';
    fieldStarted = false;
    quotedField = false;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  while (index < length) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        // After a closing quote the next character must end the field/record.
        const next = text[index];
        if (next !== undefined && next !== ',' && next !== '\r' && next !== '\n') {
          throw new Error('CSV parse error: unexpected character after closing quote at offset ' + index);
        }
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (char === '"') {
      if (!fieldStarted) {
        inQuotes = true;
        quotedField = true;
        fieldStarted = true;
        index += 1;
        continue;
      }
      throw new Error('CSV parse error: unescaped quote in unquoted field at offset ' + index);
    }
    if (char === ',') {
      endField();
      index += 1;
      continue;
    }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index += 2;
      else index += 1;
      endRow();
      continue;
    }
    if (quotedField) {
      throw new Error('CSV parse error: character after quoted field at offset ' + index);
    }
    field += char;
    fieldStarted = true;
    index += 1;
  }
  if (inQuotes) throw new Error('CSV parse error: unterminated quoted field');
  // Trailing newline closes the last record; do not emit an empty extra row.
  if (field !== '' || fieldStarted || quotedField || row.length > 0) {
    endRow();
  }
  // An empty line is technically a record with one empty field in RFC 4180;
  // our files never contain one, and the parser preserves it if present.
  return rows;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (typeof a === 'object') {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && deepEqual(a[key], b[key]));
  }
  return false;
}

export function serializeCsvForCatalog(catalog) {
  const rows = [COLUMN_NAMES.slice()];
  for (const model of catalog.models) rows.push(flattenModelRow(model));
  return encodeCsv(rows);
}

/**
 * Validate CSV text against a catalog: header equals the documented columns,
 * row count equals models.length, every cell equals the flattened value for
 * that model, JSON cells parse back to the same value, and the text is in
 * canonical RFC 4180 encoding.
 */
export function validateCsvText(csvText, catalog) {
  const errors = [];
  let rows;
  try {
    rows = parseCsv(csvText);
  } catch (error) {
    return { errors: [{ row: null, column: null, message: error.message }], rowCount: 0 };
  }
  if (rows.length === 0) {
    return { errors: [{ row: null, column: null, message: 'CSV is empty' }], rowCount: 0 };
  }
  const header = rows[0];
  if (JSON.stringify(header) !== JSON.stringify(COLUMN_NAMES)) {
    errors.push({
      row: 1,
      column: null,
      message: 'header does not match documented columns (' + COLUMN_NAMES.length + ' columns)',
    });
    return { errors, rowCount: rows.length - 1 };
  }
  const models = Array.isArray(catalog.models) ? catalog.models : [];
  const dataRows = rows.slice(1);
  if (dataRows.length !== models.length) {
    errors.push({
      row: null,
      column: null,
      message: 'CSV row count ' + dataRows.length + ' does not equal catalog model count ' + models.length,
    });
  }
  for (let rowIndex = 0; rowIndex < dataRows.length; rowIndex += 1) {
    const row = dataRows[rowIndex];
    if (row.length !== COLUMNS.length) {
      errors.push({
        row: rowIndex + 2,
        column: null,
        message: 'row has ' + row.length + ' cells, expected ' + COLUMNS.length,
      });
      continue;
    }
    const model = models[rowIndex];
    if (!model) continue;
    for (let columnIndex = 0; columnIndex < COLUMNS.length; columnIndex += 1) {
      const column = COLUMNS[columnIndex];
      const cell = row[columnIndex];
      const raw = getPath(model, column.sourcePath);
      let expectedCell;
      try {
        expectedCell = formatCell(column, raw);
      } catch (error) {
        errors.push({ row: rowIndex + 2, column: column.name, message: error.message });
        continue;
      }
      if (cell !== expectedCell) {
        errors.push({
          row: rowIndex + 2,
          column: column.name,
          message: 'cell differs from flattened catalog value',
        });
        continue;
      }
      let decoded;
      try {
        decoded = decodeCell(column, cell);
      } catch (error) {
        errors.push({ row: rowIndex + 2, column: column.name, message: error.message });
        continue;
      }
      if (raw === null || raw === undefined) {
        if (cell !== '') {
          errors.push({ row: rowIndex + 2, column: column.name, message: 'null/absent value must be an empty cell' });
        }
      } else if (!deepEqual(decoded, raw)) {
        errors.push({
          row: rowIndex + 2,
          column: column.name,
          message: 'cell does not decode back to the catalog value',
        });
      }
      if (column.type === 'json' && cell !== '') {
        try {
          if (formatCell(column, JSON.parse(cell)) !== cell) {
            errors.push({
              row: rowIndex + 2,
              column: column.name,
              message: 'JSON cell is not in compact canonical form',
            });
          }
        } catch (error) {
          errors.push({ row: rowIndex + 2, column: column.name, message: 'invalid JSON cell: ' + error.message });
        }
      }
    }
  }
  try {
    if (encodeCsv(rows) !== csvText) {
      errors.push({
        row: null,
        column: null,
        message: 'CSV is not in canonical RFC 4180 encoding (CRLF line endings, minimal quoting)',
      });
    }
  } catch (error) {
    errors.push({ row: null, column: null, message: 're-encoding failed: ' + error.message });
  }
  return { errors, rowCount: dataRows.length };
}
