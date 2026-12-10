import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {canonicalize} from './jcs.ts';
import type {JsonValue} from './json.ts';

export type SchemaBundle = {
  project: any;
  evidence: any;
  handoff: any;
  proposal: any;
  review: any;
};

export type ValidationIssue = {
  code: string;
  path: string;
  message: string;
};

const schemaDir = fileURLToPath(new URL('../../schemas/self008/', import.meta.url));

export function loadSchemas(): SchemaBundle {
  const read = (name: string) => JSON.parse(readFileSync(schemaDir + name, 'utf8'));
  return {
    project: read('project-state.schema.json'),
    evidence: read('evidence-reference.schema.json'),
    handoff: read('handoff.schema.json'),
    proposal: read('update-proposal.schema.json'),
    review: read('material-review.schema.json'),
  };
}

function typeMatches(value: unknown, type: string): boolean {
  switch (type) {
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'integer': return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    default: return false;
  }
}

const isDateTime = (value: string): boolean => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-](\d{2}):(\d{2}))$/);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, second, 0);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour ||
    calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) return false;
  if (offsetHourText !== undefined) {
    const offsetHour = Number(offsetHourText), offsetMinute = Number(offsetMinuteText);
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return true;
};

const isUri = (value: string): boolean => {
  try { new URL(value); return true; } catch { return false; }
};

const codePointLength = (value: string): number => [...value].length;

function resolveRef(ref: string, root: any, schemas: SchemaBundle): {schema: any; root: any} | null {
  if (ref.startsWith('#/')) {
    let node: any = root;
    for (const part of ref.slice(2).split('/')) {
      node = node?.[part];
      if (node === undefined) return null;
    }
    return {schema: node, root};
  }
  if (ref === '#') return {schema: root, root};
  if (ref === './evidence-reference.schema.json') return {schema: schemas.evidence, root: schemas.evidence};
  if (ref === './update-proposal.schema.json') return {schema: schemas.proposal, root: schemas.proposal};
  if (ref === './material-review.schema.json') return {schema: schemas.review, root: schemas.review};
  const external = ref.match(/^\.\/(project-state|evidence-reference|handoff|update-proposal|material-review)\.schema\.json(#.*)?$/);
  if (external) {
    const root = external[1] === 'project-state' ? schemas.project
      : external[1] === 'evidence-reference' ? schemas.evidence
      : external[1] === 'handoff' ? schemas.handoff
      : external[1] === 'update-proposal' ? schemas.proposal : schemas.review;
    if (!external[2]) return {schema: root, root};
    if (external[2].startsWith('#/')) {
      let node: any = root;
      for (const part of external[2].slice(2).split('/')) { node = node?.[part]; if (node === undefined) return null; }
      return {schema: node, root};
    }
  }
  return null;
}

function equalJson(a: unknown, b: unknown): boolean {
  try { return canonicalize(a as JsonValue) === canonicalize(b as JsonValue); } catch { return false; }
}

function childPath(path: string, key: string | number): string {
  return typeof key === 'number' ? path + '[' + key + ']' : path + '.' + key;
}

const SUPPORTED_KEYWORDS = new Set([
  '$schema', '$ref', '$defs', 'title', 'description', 'type', 'const', 'enum',
  'required', 'properties', 'additionalProperties', 'items', 'minItems', 'maxItems',
  'uniqueItems', 'minLength', 'maxLength', 'pattern', 'format', 'minimum', 'maximum',
  'allOf', 'oneOf', 'if', 'then',
]);

export function auditSchemaKeywords(schema: any, path = '$'): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const visit = (node: any, at: string): void => {
    if (node === true || node === false || !node || typeof node !== 'object') return;
    for (const keyword of Object.keys(node)) {
      if (!SUPPORTED_KEYWORDS.has(keyword))
        issues.push({code: 'SCHEMA_UNSUPPORTED_KEYWORD', path: at, message: 'unsupported schema keyword: ' + keyword});
    }
    if (node.properties && typeof node.properties === 'object')
      for (const [key, child] of Object.entries(node.properties)) visit(child, at + '.properties.' + key);
    if (node.items) visit(node.items, at + '.items');
    if (node.additionalProperties && typeof node.additionalProperties === 'object') visit(node.additionalProperties, at + '.additionalProperties');
    for (const keyword of ['allOf', 'oneOf']) if (Array.isArray(node[keyword]))
      node[keyword].forEach((child: any, index: number) => visit(child, at + '.' + keyword + '[' + index + ']'));
    if (node.if) visit(node.if, at + '.if');
    if (node.then) visit(node.then, at + '.then');
    if (node.$defs && typeof node.$defs === 'object')
      for (const [key, child] of Object.entries(node.$defs)) visit(child, at + '.$defs.' + key);
  };
  visit(schema, path);
  return issues;
}

export function validateSchemaValue(
  value: unknown,
  schema: any,
  root: any,
  schemas: SchemaBundle,
  path = '$',
  errors: ValidationIssue[] = [],
): ValidationIssue[] {
  if (schema === true) return errors;
  if (schema === false) {
    errors.push({code: 'SCHEMA_FALSE', path, message: 'value is not allowed here'});
    return errors;
  }
  if (!schema || typeof schema !== 'object') return errors;

  for (const keyword of Object.keys(schema)) {
    if (!SUPPORTED_KEYWORDS.has(keyword))
      errors.push({code: 'SCHEMA_UNSUPPORTED_KEYWORD', path, message: 'unsupported schema keyword: ' + keyword});
  }
  if (errors.some(error => error.code === 'SCHEMA_UNSUPPORTED_KEYWORD')) return errors;

  if (typeof schema.$ref === 'string') {
    const resolved = resolveRef(schema.$ref, root, schemas);
    if (!resolved) {
      errors.push({code: 'SCHEMA_REF_UNRESOLVED', path, message: 'unresolved schema reference: ' + schema.$ref});
      return errors;
    }
    validateSchemaValue(value, resolved.schema, resolved.root, schemas, path, errors);
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type: string) => typeMatches(value, type))) {
      errors.push({code: 'SCHEMA_TYPE', path, message: 'expected ' + types.join('|')});
      return errors;
    }
  }

  if (schema.const !== undefined && !equalJson(value, schema.const))
    errors.push({code: 'SCHEMA_CONST', path, message: 'must equal ' + JSON.stringify(schema.const)});

  if (Array.isArray(schema.enum) && !schema.enum.some((entry: unknown) => equalJson(value, entry)))
    errors.push({code: 'SCHEMA_ENUM', path, message: 'must be one of the declared values'});

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && codePointLength(value) < schema.minLength)
      errors.push({code: 'SCHEMA_MIN_LENGTH', path, message: 'string is shorter than ' + schema.minLength});
    if (typeof schema.maxLength === 'number' && codePointLength(value) > schema.maxLength)
      errors.push({code: 'SCHEMA_MAX_LENGTH', path, message: 'string is longer than ' + schema.maxLength});
    if (typeof schema.pattern === 'string' && !(new RegExp(schema.pattern)).test(value))
      errors.push({code: 'SCHEMA_PATTERN', path, message: 'string does not match the required pattern'});
    if (schema.format === 'date-time' && !isDateTime(value))
      errors.push({code: 'SCHEMA_FORMAT', path, message: 'invalid date-time'});
    if (schema.format === 'uri' && !isUri(value))
      errors.push({code: 'SCHEMA_FORMAT', path, message: 'invalid uri'});
  }

  if (typeof value === 'number' && typeof schema.minimum === 'number' && value < schema.minimum)
    errors.push({code: 'SCHEMA_MINIMUM', path, message: 'number is below ' + schema.minimum});
  if (typeof value === 'number' && typeof schema.maximum === 'number' && value > schema.maximum)
    errors.push({code: 'SCHEMA_MAXIMUM', path, message: 'number is above ' + schema.maximum});

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems)
      errors.push({code: 'SCHEMA_MIN_ITEMS', path, message: 'array has fewer than ' + schema.minItems + ' items'});
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems)
      errors.push({code: 'SCHEMA_MAX_ITEMS', path, message: 'array has more than ' + schema.maxItems + ' items'});
    if (schema.uniqueItems === true) {
      const seen = new Set<string>();
      for (const entry of value) {
        const key = JSON.stringify(entry);
        if (seen.has(key)) errors.push({code: 'SCHEMA_UNIQUE_ITEMS', path, message: 'array items must be unique'});
        seen.add(key);
      }
    }
    if (schema.items !== undefined) {
      value.forEach((entry, index) => validateSchemaValue(entry, schema.items, root, schemas, childPath(path, index), errors));
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!(key in record)) errors.push({code: 'SCHEMA_REQUIRED', path, message: 'missing required field: ' + key});
      }
    }
    const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    for (const [key, entry] of Object.entries(record)) {
      if (Object.prototype.hasOwnProperty.call(properties, key)) {
        validateSchemaValue(entry, (properties as any)[key], root, schemas, childPath(path, key), errors);
      } else if (schema.additionalProperties === false) {
        errors.push({code: 'SCHEMA_UNKNOWN_FIELD', path: childPath(path, key), message: 'unknown field'});
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateSchemaValue(entry, schema.additionalProperties, root, schemas, childPath(path, key), errors);
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const entry of schema.allOf) validateSchemaValue(value, entry, root, schemas, path, errors);
  }

  if (Array.isArray(schema.oneOf)) {
    let valid = 0;
    for (const entry of schema.oneOf) {
      const branch: ValidationIssue[] = [];
      validateSchemaValue(value, entry, root, schemas, path, branch);
      if (branch.length === 0) valid++;
    }
    if (valid !== 1) errors.push({code: 'SCHEMA_ONE_OF', path, message: 'must match exactly one allowed shape'});
  }

  if (schema.if !== undefined) {
    const condition: ValidationIssue[] = [];
    validateSchemaValue(value, schema.if, root, schemas, path, condition);
    if (condition.length === 0 && schema.then !== undefined)
      validateSchemaValue(value, schema.then, root, schemas, path, errors);
  }

  return errors;
}
