import {createHash} from 'node:crypto';

export type JsonValue = null | boolean | number | string | JsonValue[] | {[key: string]: JsonValue};

export class JsonSyntaxError extends Error {
  readonly code: string;
  readonly offset: number;
  constructor(code: string, message: string, offset: number) {
    super(message);
    this.name = 'JsonSyntaxError';
    this.code = code;
    this.offset = offset;
  }
}

const isWellFormed = (value: string): boolean => {
  const candidate = value as string & {isWellFormed?: () => boolean};
  if (typeof candidate.isWellFormed === 'function') return candidate.isWellFormed();
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
};

/** Decode UTF-8 strictly. A BOM is tolerated and removed; invalid bytes fail. */
export function decodeUtf8Strict(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw new JsonSyntaxError('INVALID_UTF8', 'input is not valid UTF-8', 0);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

class Parser {
  readonly text: string;
  index = 0;
  constructor(text: string) {
    this.text = text;
  }
  fail(code: string, message: string, at = this.index): never {
    throw new JsonSyntaxError(code, message, at);
  }
  ws(): void {
    while (this.index < this.text.length) {
      const c = this.text.charCodeAt(this.index);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) this.index++;
      else break;
    }
  }
  value(): JsonValue {
    this.ws();
    const c = this.text[this.index];
    if (c === '{') return this.object();
    if (c === '[') return this.array();
    if (c === '"') return this.string();
    if (c === 't' && this.text.startsWith('true', this.index)) { this.index += 4; return true; }
    if (c === 'f' && this.text.startsWith('false', this.index)) { this.index += 5; return false; }
    if (c === 'n' && this.text.startsWith('null', this.index)) { this.index += 4; return null; }
    if (c === '-' || (c >= '0' && c <= '9')) return this.number();
    return this.fail('INVALID_JSON', 'unexpected token');
  }
  object(): {[key: string]: JsonValue} {
    this.index++;
    const result: {[key: string]: JsonValue} = Object.create(null) as {[key: string]: JsonValue};
    const seen = new Set<string>();
    this.ws();
    if (this.text[this.index] === '}') { this.index++; return result; }
    for (;;) {
      this.ws();
      if (this.text[this.index] !== '"') this.fail('INVALID_JSON', 'object key must be a string');
      const key = this.string();
      if (seen.has(key)) this.fail('DUPLICATE_KEY', 'duplicate object key: ' + JSON.stringify(key));
      seen.add(key);
      this.ws();
      if (this.text[this.index] !== ':') this.fail('INVALID_JSON', 'expected colon');
      this.index++;
      result[key] = this.value();
      this.ws();
      const c = this.text[this.index];
      if (c === ',') { this.index++; continue; }
      if (c === '}') { this.index++; return result; }
      this.fail('INVALID_JSON', 'expected comma or closing brace');
    }
  }
  array(): JsonValue[] {
    this.index++;
    const result: JsonValue[] = [];
    this.ws();
    if (this.text[this.index] === ']') { this.index++; return result; }
    for (;;) {
      result.push(this.value());
      this.ws();
      const c = this.text[this.index];
      if (c === ',') { this.index++; continue; }
      if (c === ']') { this.index++; return result; }
      this.fail('INVALID_JSON', 'expected comma or closing bracket');
    }
  }
  string(): string {
    const start = this.index;
    this.index++;
    let output = '';
    for (;;) {
      if (this.index >= this.text.length) this.fail('INVALID_JSON', 'unterminated string', start);
      const c = this.text.charCodeAt(this.index);
      if (c === 0x22) { this.index++; break; }
      if (c < 0x20) this.fail('INVALID_JSON', 'unescaped control character in string');
      if (c === 0x5c) {
        this.index++;
        const esc = this.text[this.index];
        if (esc === undefined) this.fail('INVALID_JSON', 'unterminated escape');
        const simple: Record<string, string> = {'"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t'};
        if (simple[esc] !== undefined) { output += simple[esc]; this.index++; continue; }
        if (esc === 'u') {
          const hex = this.text.slice(this.index + 1, this.index + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.fail('INVALID_JSON', 'invalid unicode escape');
          output += String.fromCharCode(parseInt(hex, 16));
          this.index += 5;
          continue;
        }
        this.fail('INVALID_JSON', 'invalid escape');
      }
      output += this.text[this.index];
      this.index++;
    }
    if (!isWellFormed(output)) this.fail('INVALID_UNICODE', 'string contains an unpaired surrogate', start);
    return output;
  }
  number(): number {
    const start = this.index;
    if (this.text[this.index] === '-') this.index++;
    if (this.text[this.index] === '0') {
      this.index++;
      if (/[0-9]/.test(this.text[this.index] ?? '')) this.fail('INVALID_JSON', 'leading zero in number', start);
    } else if (/[1-9]/.test(this.text[this.index] ?? '')) {
      while (/[0-9]/.test(this.text[this.index] ?? '')) this.index++;
    } else {
      this.fail('INVALID_JSON', 'invalid number', start);
    }
    let integer = true;
    if (this.text[this.index] === '.') {
      integer = false;
      this.index++;
      if (!/[0-9]/.test(this.text[this.index] ?? '')) this.fail('INVALID_JSON', 'invalid fraction', start);
      while (/[0-9]/.test(this.text[this.index] ?? '')) this.index++;
    }
    if (this.text[this.index] === 'e' || this.text[this.index] === 'E') {
      integer = false;
      this.index++;
      if (this.text[this.index] === '+' || this.text[this.index] === '-') this.index++;
      if (!/[0-9]/.test(this.text[this.index] ?? '')) this.fail('INVALID_JSON', 'invalid exponent', start);
      while (/[0-9]/.test(this.text[this.index] ?? '')) this.index++;
    }
    const raw = this.text.slice(start, this.index);
    const value = Number(raw);
    if (!Number.isFinite(value)) this.fail('NON_FINITE_NUMBER', 'number is not finite', start);
    if (integer && !Number.isSafeInteger(value)) this.fail('UNSAFE_INTEGER', 'integer is outside the safe range', start);
    return value;
  }
}

export function parseJsonStrict(text: string): JsonValue {
  const parser = new Parser(text);
  const value = parser.value();
  parser.ws();
  if (parser.index !== text.length) parser.fail('TRAILING_CONTENT', 'trailing content after JSON value');
  return value;
}
