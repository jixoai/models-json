// Dependency-free validator for the JSON Schema subset used by this repo's
// schemas. Unsupported keywords are rejected when a schema is loaded, so the
// schemas here are never "validated" by code that cannot understand them.

const SUPPORTED_KEYWORDS = new Set([
  '$schema', '$id', '$defs', '$ref',
  'title', 'description',
  'type', 'const', 'enum',
  'required', 'properties', 'additionalProperties',
  'items', 'minItems', 'maxItems', 'uniqueItems',
  'minProperties', 'maxProperties',
  'minLength', 'maxLength', 'pattern',
  'minimum', 'maximum',
  'anyOf', 'oneOf', 'allOf', 'not',
]);

const TYPE_CHECKS = {
  object: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
  array: (value) => Array.isArray(value),
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  integer: (value) => typeof value === 'number' && Number.isInteger(value),
  boolean: (value) => typeof value === 'boolean',
  null: (value) => value === null,
};

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object') {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!deepEqual(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

function resolvePointer(root, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    throw new Error('only local JSON Pointer $ref values are supported, got ' + JSON.stringify(ref));
  }
  const parts = ref.slice(2).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  let node = root;
  for (const part of parts) {
    if (node === null || typeof node !== 'object' || !(part in node)) {
      throw new Error('unresolvable $ref: ' + ref);
    }
    node = node[part];
  }
  return node;
}

function assertSupportedSchema(schema) {
  const seen = new Set();

  function walk(node, path) {
    if (typeof node === 'boolean') return;
    if (node === null || typeof node !== 'object' || Array.isArray(node)) {
      throw new Error('schema at ' + path + ' must be an object or boolean');
    }
    if (seen.has(node)) return;
    seen.add(node);
    for (const key of Object.keys(node)) {
      if (!SUPPORTED_KEYWORDS.has(key)) {
        throw new Error('unsupported JSON Schema keyword "' + key + '" at ' + path);
      }
    }
    if (node.$defs) {
      for (const [name, sub] of Object.entries(node.$defs)) walk(sub, path + '/$defs/' + name);
    }
    if (node.properties) {
      for (const [name, sub] of Object.entries(node.properties)) {
        walk(sub, path + '/properties/' + name);
      }
    }
    if (node.items !== undefined) walk(node.items, path + '/items');
    if (node.additionalProperties !== undefined && typeof node.additionalProperties === 'object') {
      walk(node.additionalProperties, path + '/additionalProperties');
    }
    for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
      if (node[keyword] !== undefined) {
        node[keyword].forEach((sub, index) => walk(sub, path + '/' + keyword + '/' + index));
      }
    }
    if (node.not !== undefined) walk(node.not, path + '/not');
  }

  walk(schema, '#');
}

function joinPath(base, key) {
  if (base === '') return '/' + String(key);
  return base + '/' + String(key);
}

function validateNode(root, schema, data, dataPath, errors, context) {
  if (schema === true) return;
  if (schema === false) {
    errors.push({ path: dataPath || '/', message: 'value is not allowed' });
    return;
  }
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new Error('schema node must be an object or boolean at ' + (dataPath || '/'));
  }
  if (typeof schema.$ref === 'string') {
    validateNode(root, resolvePointer(root, schema.$ref), data, dataPath, errors, context);
    return;
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    for (const type of types) {
      if (!Object.prototype.hasOwnProperty.call(TYPE_CHECKS, type)) {
        throw new Error('unsupported type keyword value: ' + String(type));
      }
    }
    if (!types.some((type) => TYPE_CHECKS[type](data))) {
      errors.push({
        path: dataPath || '/',
        message: 'expected type ' + types.join('|') + ', got ' + (data === null ? 'null' : typeof data),
      });
      return;
    }
  }

  if (schema.const !== undefined && !deepEqual(data, schema.const)) {
    errors.push({ path: dataPath || '/', message: 'expected const ' + JSON.stringify(schema.const) });
  }

  if (schema.enum !== undefined && !schema.enum.some((value) => deepEqual(data, value))) {
    errors.push({ path: dataPath || '/', message: 'expected one of ' + JSON.stringify(schema.enum) });
  }

  if (typeof data === 'string') {
    if (schema.minLength !== undefined && data.length < schema.minLength) {
      errors.push({ path: dataPath || '/', message: 'string shorter than ' + schema.minLength });
    }
    if (schema.maxLength !== undefined && data.length > schema.maxLength) {
      errors.push({ path: dataPath || '/', message: 'string longer than ' + schema.maxLength });
    }
    if (schema.pattern !== undefined) {
      let regexp = context.patternCache.get(schema.pattern);
      if (!regexp) {
        regexp = new RegExp(schema.pattern);
        context.patternCache.set(schema.pattern, regexp);
      }
      if (!regexp.test(data)) {
        errors.push({ path: dataPath || '/', message: 'string does not match ' + schema.pattern });
      }
    }
  }

  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum) {
      errors.push({ path: dataPath || '/', message: 'number smaller than ' + schema.minimum });
    }
    if (schema.maximum !== undefined && data > schema.maximum) {
      errors.push({ path: dataPath || '/', message: 'number larger than ' + schema.maximum });
    }
  }

  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      errors.push({ path: dataPath || '/', message: 'array has fewer than ' + schema.minItems + ' items' });
    }
    if (schema.maxItems !== undefined && data.length > schema.maxItems) {
      errors.push({ path: dataPath || '/', message: 'array has more than ' + schema.maxItems + ' items' });
    }
    if (schema.uniqueItems === true) {
      for (let i = 0; i < data.length; i += 1) {
        for (let j = i + 1; j < data.length; j += 1) {
          if (deepEqual(data[i], data[j])) {
            errors.push({ path: dataPath || '/', message: 'array items are not unique (index ' + i + ' and ' + j + ')' });
          }
        }
      }
    }
    if (schema.items !== undefined) {
      if (Array.isArray(schema.items)) {
        throw new Error('tuple-style items arrays are not supported');
      }
      data.forEach((item, index) => {
        validateNode(root, schema.items, item, joinPath(dataPath, index), errors, context);
      });
    }
  }

  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    const keys = Object.keys(data);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      errors.push({ path: dataPath || '/', message: 'object has fewer than ' + schema.minProperties + ' properties' });
    }
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
      errors.push({ path: dataPath || '/', message: 'object has more than ' + schema.maxProperties + ' properties' });
    }
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(data, key)) {
          errors.push({ path: dataPath || '/', message: 'missing required property "' + key + '"' });
        }
      }
    }
    const declared = schema.properties || {};
    for (const [key, subSchema] of Object.entries(declared)) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        validateNode(root, subSchema, data[key], joinPath(dataPath, key), errors, context);
      }
    }
    if (schema.additionalProperties !== undefined) {
      const extraKeys = keys.filter((key) => !Object.prototype.hasOwnProperty.call(declared, key));
      if (schema.additionalProperties === false) {
        for (const key of extraKeys) {
          errors.push({ path: joinPath(dataPath, key), message: 'additional property is not allowed' });
        }
      } else if (schema.additionalProperties !== true) {
        for (const key of extraKeys) {
          validateNode(root, schema.additionalProperties, data[key], joinPath(dataPath, key), errors, context);
        }
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const subSchema of schema.allOf) {
      validateNode(root, subSchema, data, dataPath, errors, context);
    }
  }

  if (Array.isArray(schema.anyOf)) {
    const matched = schema.anyOf.some((subSchema) => {
      const subErrors = [];
      validateNode(root, subSchema, data, dataPath, subErrors, context);
      return subErrors.length === 0;
    });
    if (!matched) errors.push({ path: dataPath || '/', message: 'value does not match any anyOf branch' });
  }

  if (Array.isArray(schema.oneOf)) {
    let matches = 0;
    for (const subSchema of schema.oneOf) {
      const subErrors = [];
      validateNode(root, subSchema, data, dataPath, subErrors, context);
      if (subErrors.length === 0) matches += 1;
    }
    if (matches !== 1) {
      errors.push({ path: dataPath || '/', message: 'value must match exactly one oneOf branch (matched ' + matches + ')' });
    }
  }

  if (schema.not !== undefined) {
    const subErrors = [];
    validateNode(root, schema.not, data, dataPath, subErrors, context);
    if (subErrors.length === 0) errors.push({ path: dataPath || '/', message: 'value matches a forbidden "not" schema' });
  }
}

export function validate(schemaRoot, data, options = {}) {
  assertSupportedSchema(schemaRoot);
  const errors = [];
  const start = options.pointer ? resolvePointer(schemaRoot, options.pointer) : schemaRoot;
  validateNode(schemaRoot, start, data, '', errors, { patternCache: new Map() });
  return errors;
}
