import { describe, expect, it } from 'vitest';
import { InputValidationError } from './validation';
import { readObjectJson } from './http';

describe('finance HTTP helpers', () => {
  it('reads JSON object request bodies', async () => {
    const request = new Request('http://localhost/api/finance', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Checking' }),
    });

    await expect(readObjectJson(request)).resolves.toEqual({ name: 'Checking' });
  });

  it('rejects oversized request bodies from the content-length header', async () => {
    const request = new Request('http://localhost/api/finance', {
      method: 'POST',
      headers: { 'content-length': '16385' },
      body: '{}',
    });

    await expect(readObjectJson(request)).rejects.toThrow(InputValidationError);
  });

  it('limits streamed request bodies when content-length is absent', async () => {
    const request = new Request('http://localhost/api/finance', {
      method: 'POST',
      body: JSON.stringify({ value: 'x'.repeat(16_384) }),
    });

    await expect(readObjectJson(request)).rejects.toThrow('Request body is too large.');
  });
});
