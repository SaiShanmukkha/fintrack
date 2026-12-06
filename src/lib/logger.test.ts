import { trace } from '@opentelemetry/api';
import type { Span } from '@opentelemetry/api';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from './logger';

vi.mock('@opentelemetry/api', () => ({
  context: { active: vi.fn(() => ({})) },
  trace: { getSpan: vi.fn() },
}));

function captureLogger() {
  const lines: string[] = [];
  const destination = { write: (line: string) => lines.push(line) };
  const testLogger = createLogger({
    level: 'info',
    serviceName: 'test-service',
    environment: 'test',
    destination,
  });

  return { lines, testLogger };
}

describe('structured logger', () => {
  beforeEach(() => {
    vi.mocked(trace.getSpan).mockReturnValue(undefined);
  });

  it('rejects unsupported log levels', () => {
    expect(() => createLogger({ level: 'verbose' })).toThrow('Invalid LOG_LEVEL: verbose');
  });

  it('emits stable service and event fields and redacts sensitive values', () => {
    const { lines, testLogger } = captureLogger();

    testLogger.info(
      {
        'event.name': 'auth.login.rejected',
        request_id: 'request-123',
        password: 'never-log-this',
        authorization: 'Bearer secret-token',
        amount: 12345,
        user: { email: 'private@example.test' },
      },
      'Login rejected',
    );

    const record = JSON.parse(lines[0]);
    expect(record).toMatchObject({
      severity_text: 'INFO',
      'service.name': 'test-service',
      'deployment.environment': 'test',
      'event.name': 'auth.login.rejected',
      request_id: 'request-123',
      password: '[REDACTED]',
      authorization: '[REDACTED]',
      amount: '[REDACTED]',
      user: { email: '[REDACTED]' },
    });
    expect(record.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(lines[0]).not.toContain('never-log-this');
    expect(lines[0]).not.toContain('secret-token');
    expect(lines[0]).not.toContain('private@example.test');
  });

  it('adds active OpenTelemetry trace context to each log record', () => {
    const { lines, testLogger } = captureLogger();
    const span = {
      spanContext: () => ({
        traceId: '0123456789abcdef0123456789abcdef',
        spanId: '0123456789abcdef',
        traceFlags: 1,
      }),
    } as Span;
    vi.mocked(trace.getSpan).mockReturnValue(span);

    testLogger.error({ 'event.name': 'transaction.write.failed' }, 'Transaction write failed');

    expect(JSON.parse(lines[0])).toMatchObject({
      severity_text: 'ERROR',
      trace_id: '0123456789abcdef0123456789abcdef',
      span_id: '0123456789abcdef',
      trace_flags: '01',
    });
  });

  it('redacts cookies nested in request and response headers', () => {
    const { lines, testLogger } = captureLogger();

    testLogger.info(
      {
        req: { headers: { cookie: 'session=request-secret' } },
        res: { headers: { 'set-cookie': 'session=response-secret; HttpOnly' } },
      },
      'Request completed',
    );

    expect(lines[0]).not.toContain('request-secret');
    expect(lines[0]).not.toContain('response-secret');
    expect(lines[0].match(/\[REDACTED\]/g)).toHaveLength(2);
  });
});
