import 'server-only';

import { context, trace } from '@opentelemetry/api';
import pino, { type DestinationStream } from 'pino';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

export interface LoggerOptions {
  level?: string;
  serviceName?: string;
  environment?: string;
  destination?: DestinationStream;
}

export function createLogger(options: LoggerOptions = {}) {
  const level =
    options.level ??
    process.env.LOG_LEVEL ??
    (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

  if (!logLevels.includes(level)) {
    throw new Error(`Invalid LOG_LEVEL: ${level}`);
  }

  return pino(
    {
      level,
      base: {
        'service.name': options.serviceName ?? process.env.OTEL_SERVICE_NAME ?? 'fintrack-web',
        'service.version': process.env.APP_VERSION ?? process.env.npm_package_version ?? '0.1.0',
        'deployment.environment':
          options.environment ??
          process.env.DEPLOYMENT_ENVIRONMENT ??
          process.env.NODE_ENV ??
          'development',
      },
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      messageKey: 'message',
      formatters: {
        level: (label) => ({ severity_text: label.toUpperCase() }),
        log: (fields) => {
          const activeSpan = trace.getSpan(context.active())?.spanContext();
          if (!activeSpan) return fields;

          return {
            ...fields,
            trace_id: activeSpan.traceId,
            span_id: activeSpan.spanId,
            trace_flags: activeSpan.traceFlags.toString(16).padStart(2, '0'),
          };
        },
      },
      redact: {
        paths: [
          'password',
          '*.password',
          'authorization',
          '*.authorization',
          'req.headers.authorization',
          'request.headers.authorization',
          'req.headers.cookie',
          'request.headers.cookie',
          'res.headers.cookie',
          'response.headers.cookie',
          'req.headers.set-cookie',
          'request.headers.set-cookie',
          'res.headers.set-cookie',
          'response.headers.set-cookie',
          'access_token',
          '*.access_token',
          'id_token',
          '*.id_token',
          'refresh_token',
          '*.refresh_token',
          'client_secret',
          '*.client_secret',
          'token',
          '*.token',
          'cookie',
          '*.cookie',
          'set-cookie',
          '*.set-cookie',
          'email',
          '*.email',
          'phone',
          '*.phone',
          'ssn',
          '*.ssn',
          'amount',
          '*.amount',
          'accountNumber',
          '*.accountNumber',
          'account_number',
          '*.account_number',
        ],
        censor: '[REDACTED]',
      },
    },
    options.destination,
  );
}

export const logger = createLogger();
