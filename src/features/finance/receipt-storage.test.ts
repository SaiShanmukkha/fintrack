import { describe, expect, it } from 'vitest';
import {
  detectReceiptMimeType,
  sanitizeReceiptFileName,
  signS3Request,
  validateReceiptUpload,
} from './receipt-storage';
import { InputValidationError } from './validation';

describe('receipt storage helpers', () => {
  it('detects valid JPEG, PNG, WebP, and PDF magic bytes', () => {
    expect(detectReceiptMimeType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(
      detectReceiptMimeType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('image/png');
    expect(
      detectReceiptMimeType(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe('image/webp');
    expect(detectReceiptMimeType(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe(
      'application/pdf',
    );
    expect(detectReceiptMimeType(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
  });

  it('rejects mismatched MIME types and oversized or empty receipts', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(
      validateReceiptUpload({
        fileName: '../Folder/coffee receipt.png',
        declaredMimeType: 'image/png',
        bytes: pngBytes,
      }),
    ).toEqual({
      fileName: 'coffee receipt.png',
      contentType: 'image/png',
      sizeBytes: 8,
      extension: '.png',
    });

    expect(() =>
      validateReceiptUpload({
        fileName: 'fake.pdf',
        declaredMimeType: 'application/pdf',
        bytes: pngBytes,
      }),
    ).toThrow(InputValidationError);

    expect(() =>
      validateReceiptUpload({
        fileName: 'empty.png',
        declaredMimeType: 'image/png',
        bytes: new Uint8Array(),
      }),
    ).toThrow(InputValidationError);
  });

  it('sanitizes receipt filenames safely', () => {
    expect(sanitizeReceiptFileName('../../evil<script>.jpg', 'image/jpeg')).toBe(
      'evil_script_.jpg',
    );
    expect(sanitizeReceiptFileName('', 'application/pdf')).toBe('receipt.pdf');
  });

  it('generates deterministic AWS4-HMAC-SHA256 signatures for path-style S3 requests', () => {
    const signed = signS3Request({
      config: {
        endpoint: 'http://127.0.0.1:9000',
        region: 'us-east-1',
        bucket: 'fintrack-receipts',
        accessKeyId: 'test-key',
        secretAccessKey: 'test-secret',
      },
      method: 'PUT',
      key: 'receipts/user-1/tx-1/rec-1.png',
      contentType: 'image/png',
      body: new Uint8Array([1, 2, 3]),
      now: new Date('2026-12-10T00:00:00.000Z'),
    });

    expect(signed.url).toBe(
      'http://127.0.0.1:9000/fintrack-receipts/receipts/user-1/tx-1/rec-1.png',
    );
    expect(signed.headers['x-amz-date']).toBe('20261210T000000Z');
    expect(signed.headers.Authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=test-key\/20261210\/us-east-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/,
    );
  });
});
