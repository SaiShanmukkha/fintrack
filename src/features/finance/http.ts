import 'server-only';

import { logger } from '@/lib/logger';
import { AuthenticationNotConfiguredError, ForbiddenError } from './authorization';
import { InputValidationError } from './validation';

export function jsonResponse(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  });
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
  if (error instanceof AuthenticationNotConfiguredError) {
    return jsonResponse({ error: error.message }, 503);
  }
  if ((error as { code?: number })?.code === 11000) {
    return jsonResponse({ error: 'An item with that name already exists.' }, 409);
  }

  logger.error({ err: error, event }, 'Finance API request failed');
  return jsonResponse({ error: 'Something went wrong. Please try again.' }, 500);
}
