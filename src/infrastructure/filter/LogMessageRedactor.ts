const REDACTED = '[REDACTED]';
const MAX_INSPECTED_CHARS = 8_192;
const DEFAULT_KEY_PATTERNS = new Set([
  'password', 'token', 'secret', 'api[_-]?key', 'authorization', 'credit[_-]?card', 'ssn', 'cpf',
]);
const SENSITIVE_KEY = /(?:^|[._-])(?:password|passwd|pwd|senha|secret|token|authorization|cookie|api[_-]?key|credit[_-]?card|ssn|cpf|cnpj)$/i;
const KEY_VALUE = /\b([A-Za-z][A-Za-z0-9_.-]{0,127})["']?\s*[:=]\s*/g;
const DIRECT = [
  /\b[A-Za-z0-9._%+-]{1,256}@[A-Za-z0-9.-]{1,256}\.[A-Za-z]{2,63}\b/g,
  /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
  /\b\d{3}-\d{2}-\d{4}\b/g,
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,
];
const AUTH = /\b(?:Bearer|Basic)\s+/gi;
const TOKEN_END = /[\s,;&|"'[\]{}<>]/;

export function redactLogMessage(message: string, sensitivePatterns: RegExp[]): string {
  if (!message) return message;
  if (message.length > MAX_INSPECTED_CHARS) return REDACTED;

  const spans: Array<{ start: number; end: number; quoted?: boolean }> = [];
  function add(start: number, end: number, quoted?: boolean): void {
    if (start < end) spans.push({ start, end, quoted });
  }
  for (const match of message.matchAll(KEY_VALUE)) {
    const key = match[1];
    const start = match.index + match[0].length;
    if (!SENSITIVE_KEY.test(key) && !sensitivePatterns.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(key);
    })) continue;
    const first = message[start];
    const maskedEnd = start + REDACTED.length;
    if (message.startsWith(REDACTED, start) && tokenEnd(message, maskedEnd) === maskedEnd) continue;
    if (first === '"' || first === "'") {
      add(start + 1, closingQuote(message, start));
      continue;
    }
    const header = /(?:^|[._-])(?:authorization|cookie)$/i.test(key);
    const schemeLength = /(?:^|[._-])authorization$/i.test(key)
      ? /^(?:Basic|Bearer)[ \t]+/i.exec(message.slice(start))?.[0].length ?? 0
      : 0;
    const json = /"\s*:\s*$/.test(match[0]);
    if (first === '{' || first === '[' || first === '\\' || first === '<') {
      // With no reliable boundary, keep the prefix and suppress the ambiguous suffix.
      add(start, message.length, json);
    } else {
      const valueStart = start + schemeLength;
      const end = header && schemeLength === 0 ? lineEnd(message, start) : tokenEnd(message, valueStart);
      add(valueStart, end, json);
    }
  }
  for (const match of message.matchAll(AUTH)) {
    const start = match.index + match[0].length;
    if (!message.startsWith(REDACTED, start)) add(start, tokenEnd(message, start));
  }
  for (const pattern of DIRECT) {
    for (const match of message.matchAll(pattern)) add(match.index, match.index + match[0].length);
  }
  for (const pattern of sensitivePatterns) {
    if (pattern.flags === 'i' && DEFAULT_KEY_PATTERNS.has(pattern.source)) continue;
    const scanner = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    for (const match of message.matchAll(scanner)) add(match.index, match.index + match[0].length);
  }
  if (spans.length === 0) return message;
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  let result = '';
  let end = 0;
  for (let i = 0; i < spans.length;) {
    const first = spans[i++];
    result += message.slice(end, first.start) + (first.quoted ? '"' + REDACTED + '"' : REDACTED);
    end = first.end;
    while (i < spans.length && spans[i].start <= end) end = Math.max(end, spans[i++].end);
  }
  return result + message.slice(end);
}

function closingQuote(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === text[start]) return i;
  }
  return text.length;
}

function tokenEnd(text: string, start: number): number {
  let index = start;
  while (index < text.length && !TOKEN_END.test(text[index])) index++;
  return index;
}

function lineEnd(text: string, start: number): number {
  let index = start;
  while (index < text.length && text[index] !== '\r' && text[index] !== '\n') index++;
  return index;
}
