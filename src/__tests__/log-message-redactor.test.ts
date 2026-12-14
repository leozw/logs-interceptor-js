import { redactLogMessage } from '../infrastructure/filter/LogMessageRedactor';
import { LogFilter } from '../infrastructure/filter/LogFilter';

const defaultPatterns = [/password/i, /token/i, /secret/i, /cpf/i];

test.each([
  ['token expired; status=503', 'token expired; status=503'],
  ['checkout failed cpf=123.456.789-00 reason=timeout', 'checkout failed cpf=[REDACTED] reason=timeout'],
  ['login failed authorization=Bearer fixture-secret status=401', 'login failed authorization=Bearer [REDACTED] status=401'],
  ['retry password:\n  fixture status=503', 'retry password:\n  [REDACTED] status=503'],
  ['{"cpf":12345678900,"status":503}', '{"cpf":"[REDACTED]","status":503}'],
  ['{"password":"two words","status":503}', '{"password":"[REDACTED]","status":503}'],
])('redacts only known sensitive parts of a text body', (input, expected) => {
  expect(redactLogMessage(input, defaultPatterns)).toBe(expected);
});

test('honors custom fragments and fails closed when a message cannot be inspected', () => {
  expect(redactLogMessage('failed fixture-123 retry', [/fixture-\d+/i]))
    .toBe('failed [REDACTED] retry');
  expect(redactLogMessage('x'.repeat(8193), defaultPatterns)).toBe('[REDACTED]');
});

test('the filter masks before truncating and respects the explicit legacy switch', () => {
  const entry = {
    id: 'fixture',
    timestamp: '2026-12-14T00:00:00.000Z',
    level: 'error' as const,
    message: 'failed cpf=123.456.789-00 action=retry',
    traceId: 'sample-trace',
  };
  const config = {
    levels: ['error' as const], patterns: [], samplingRate: 1,
    maxMessageLength: 19, maxContextBytes: 8192, sensitivePatterns: defaultPatterns,
  };
  const filtered = new LogFilter({ ...config, sanitize: true }).filter(entry);
  expect(filtered.message).toBe('failed cpf=[REDACTE...[truncated]');
  expect(filtered.traceId).toBe(entry.traceId);
  const raw = new LogFilter({ ...config, maxMessageLength: 80, sanitize: false }).filter(entry);
  expect(raw.message).toBe(entry.message);
});
