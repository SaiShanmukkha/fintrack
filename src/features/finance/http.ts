import 'server-only';

import { logger } from '@/lib/logger';
import {
  AuthenticationNotConfiguredError,
  AuthenticationRequiredError,
  ForbiddenError,
} from './authorization';
import { ReceiptStorageError, ReceiptStorageNotConfiguredError } from './receipt-storage';
import { ConflictError, InputValidationError, NotFoundError, parseObjectJson } from './validation';

const maximumRequestBodyBytes = 16_384;

export function jsonResponse(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  });
}

export async function readObjectJson(
  request: Request,
  maxBytes = maximumRequestBodyBytes,
): Promise<unknown> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maxBytes) {
    throw new InputValidationError('Request body is too large.');
  }

  const reader = request.body?.getReader();
  if (!reader) return parseObjectJson('', maxBytes);

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new InputValidationError('Request body is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new InputValidationError('Request body must be valid JSON.');
  }
  return parseObjectJson(raw, maxBytes);
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  let isSameOrigin = false;
  try {
    isSameOrigin =
      Boolean(origin) && new URL(origin as string).origin === new URL(request.url).origin;
  } catch {
    isSameOrigin = false;
  }
  if (!isSameOrigin) {
    throw new ForbiddenError();
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new ForbiddenError();
}

export function errorResponse(error: unknown, event: string): Response {
  if (error instanceof InputValidationError) return jsonResponse({ error: error.message }, 400);
  if (error instanceof ForbiddenError) return jsonResponse({ error: error.message }, 403);
  if (error instanceof NotFoundError) return jsonResponse({ error: error.message }, 404);
  if (error instanceof ConflictError) return jsonResponse({ error: error.message }, 409);
  if (error instanceof AuthenticationRequiredError) {
    return jsonResponse({ error: error.message }, 401);
  }
  if (
    error instanceof AuthenticationNotConfiguredError ||
    error instanceof ReceiptStorageNotConfiguredError
  ) {
    return jsonResponse({ error: error.message }, 503);
  }
  if (error instanceof ReceiptStorageError) {
    logger.error({ err: error, event }, 'Receipt storage request failed');
    return jsonResponse({ error: error.message }, 502);
  }
  if ((error as { code?: number })?.code === 11000) {
    return jsonResponse({ error: 'An item with that name already exists.' }, 409);
  }

  logger.error({ err: error, event }, 'Finance API request failed');
  return jsonResponse({ error: 'Something went wrong. Please try again.' }, 500);
}
