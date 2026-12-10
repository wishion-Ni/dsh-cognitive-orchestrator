import {createHash} from 'node:crypto';
import type {JsonValue} from './json.ts';

export class CanonicalizationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'CanonicalizationError';
    this.code = code;
  }
}

const isWellFormed = (value: string): boolean => {
  const candidate = value as string & {isWellFormed?: () => boolean};
  if (typeof candidate.isWellFormed === 'function') return candidate.isWellFormed();
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
};

function canonicalString(value: string): string {
  if (!isWellFormed(value)) throw new CanonicalizationError('INVALID_UNICODE', 'string contains an unpaired surrogate');
  return JSON.stringify(value);
}

function canonicalNumber(value: number): string {
  if (!Number.isFinite(value)) throw new CanonicalizationError('NON_FINITE_NUMBER', 'number is not finite');
  if (Object.is(value, -0)) return '0';
  return String(value);
}

/**
 * RFC 8785 JSON Canonicalization Scheme.
 *
 * This implementation accepts only JSON data (no undefined, functions, BigInt,
 * cycles, or custom prototypes), rejects unpaired surrogates, and serializes
 * finite numbers with ECMAScript Number::toString, including the -0 -> 0 rule.
 * Object keys are sorted by UTF-16 code units, as required by RFC 8785.
 */
export function canonicalize(value: JsonValue): string {
  return canon(value, new WeakSet<object>());
}

function canon(value: JsonValue, stack: WeakSet<object>): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean': return value ? 'true' : 'false';
    case 'number': return canonicalNumber(value);
    case 'string': return canonicalString(value);
    case 'object': break;
    default: throw new CanonicalizationError('UNSUPPORTED_VALUE', 'unsupported JSON value type');
  }
  if (typeof value === 'object' && value !== null) {
    if (stack.has(value)) throw new CanonicalizationError('CYCLIC_VALUE', 'cyclic object graph is not JSON');
    stack.add(value);
    try {
      if (Array.isArray(value)) {
        if (Object.keys(value).length !== value.length)
          throw new CanonicalizationError('SPARSE_ARRAY', 'sparse arrays are not JSON');
        return '[' + value.map(entry => canon(entry, stack)).join(',') + ']';
      }
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null)
        throw new CanonicalizationError('UNSUPPORTED_VALUE', 'only plain objects are canonicalized');
      const keys = Object.keys(value).sort();
      return '{' + keys.map(key => canonicalString(key) + ':' + canon((value as {[key: string]: JsonValue})[key], stack)).join(',') + '}';
    } finally {
      stack.delete(value);
    }
  }
  throw new CanonicalizationError('UNSUPPORTED_VALUE', 'unsupported JSON value');
}
export function canonicalBytes(value: JsonValue): Buffer {
  return Buffer.from(canonicalize(value), 'utf8');
}

export function sha256Canonical(value: JsonValue): string {
  return createHash('sha256').update(canonicalBytes(value)).digest('hex');
}
