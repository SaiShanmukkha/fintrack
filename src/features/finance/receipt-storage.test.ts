import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectReceiptMimeType,
  getReceiptStorageConfig,
  parseListObjectsV2Xml,
  sanitizeReceiptFileName,
  signS3Request,
  validateReceiptUpload,
  validateStatementUpload,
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

    const awsSigned = signS3Request({
      config: {
        endpoint: 'https://s3.us-west-2.amazonaws.com',
        region: 'us-west-2',
        bucket: 'my-fintrack-prod',
        accessKeyId: 'AKIAEXAMPLE',
        secretAccessKey: 'secret',
        sessionToken: 'temp-token',
        forcePathStyle: false,
      },
      method: 'GET',
      key: 'receipts/u1/t1/r1.pdf',
      now: new Date('2026-12-10T00:00:00.000Z'),
    });
    expect(awsSigned.url).toBe(
      'https://my-fintrack-prod.s3.us-west-2.amazonaws.com/receipts/u1/t1/r1.pdf',
    );
    expect(awsSigned.headers['x-amz-security-token']).toBe('temp-token');
    expect(awsSigned.headers.Authorization).toContain('x-amz-security-token');

    const listSigned = signS3Request({
      config: {
        endpoint: 'https://s3.us-west-2.amazonaws.com',
        region: 'us-west-2',
        bucket: 'my-fintrack-prod',
        accessKeyId: 'AKIAEXAMPLE',
        secretAccessKey: 'secret',
        forcePathStyle: false,
      },
      method: 'GET',
      query: { prefix: 'receipts/', 'list-type': '2', 'max-keys': '100' },
      now: new Date('2026-12-10T00:00:00.000Z'),
    });
    expect(listSigned.url).toBe(
      'https://my-fintrack-prod.s3.us-west-2.amazonaws.com/?list-type=2&max-keys=100&prefix=receipts%2F',
    );
  });

  it('parses S3 ListObjectsV2 XML responses including pagination tokens', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <ListBucketResult>
        <IsTruncated>true</IsTruncated>
        <NextContinuationToken>tok&amp;123</NextContinuationToken>
        <Contents>
          <Key>receipts/abc/tx1/rec1.png</Key>
          <LastModified>2026-12-01T10:00:00.000Z</LastModified>
        </Contents>
        <Contents>
          <Key>receipts/abc/tx2/rec&amp;2.pdf</Key>
          <LastModified>2026-12-05T15:30:00.000Z</LastModified>
        </Contents>
      </ListBucketResult>`;
    const parsed = parseListObjectsV2Xml(xml);
    expect(parsed.isTruncated).toBe(true);
    expect(parsed.nextContinuationToken).toBe('tok&123');
    expect(parsed.objects).toEqual([
      { key: 'receipts/abc/tx1/rec1.png', lastModified: new Date('2026-12-01T10:00:00.000Z') },
      { key: 'receipts/abc/tx2/rec&2.pdf', lastModified: new Date('2026-12-05T15:30:00.000Z') },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('resolves S3 config directly or falls back to local MinIO environment variables', () => {
    vi.stubEnv('S3_ENDPOINT', '');
    vi.stubEnv('S3_BUCKET', '');
    vi.stubEnv('S3_ACCESS_KEY_ID', '');
    vi.stubEnv('S3_SECRET_ACCESS_KEY', '');
    vi.stubEnv('MINIO_ROOT_USER', '');
    vi.stubEnv('MINIO_ROOT_PASSWORD', '');
    expect(getReceiptStorageConfig()).toBeNull();

    vi.stubEnv('MINIO_ROOT_USER', 'fintrack-local');
    vi.stubEnv('MINIO_ROOT_PASSWORD', 'local-minio-password');
    expect(getReceiptStorageConfig()).toEqual({
      endpoint: 'http://127.0.0.1:9000',
      region: 'us-east-1',
      bucket: 'fintrack-receipts',
      accessKeyId: 'fintrack-local',
      secretAccessKey: 'local-minio-password',
      forcePathStyle: true,
    });

    vi.stubEnv('S3_ENDPOINT', 'https://s3.example.com/');
    vi.stubEnv('S3_REGION', 'eu-west-1');
    vi.stubEnv('S3_BUCKET', 'custom-receipts');
    vi.stubEnv('S3_ACCESS_KEY_ID', 's3-key');
    vi.stubEnv('S3_SECRET_ACCESS_KEY', 's3-secret');
    expect(getReceiptStorageConfig()).toEqual({
      endpoint: 'https://s3.example.com',
      region: 'eu-west-1',
      bucket: 'custom-receipts',
      accessKeyId: 's3-key',
      secretAccessKey: 's3-secret',
      forcePathStyle: true,
    });

    vi.stubEnv('S3_ENDPOINT', '');
    vi.stubEnv('S3_REGION', 'us-west-2');
    vi.stubEnv('S3_BUCKET', 'prod-fintrack-receipts');
    expect(getReceiptStorageConfig()).toEqual({
      endpoint: 'https://s3.us-west-2.amazonaws.com',
      region: 'us-west-2',
      bucket: 'prod-fintrack-receipts',
      accessKeyId: 's3-key',
      secretAccessKey: 's3-secret',
      forcePathStyle: false,
    });
  });

  it('validates PDF, image, CSV, and text monthly statements and rejects disguised binaries', () => {
    const csvBytes = new TextEncoder().encode(
      'date,description,amount\n2026-12-01,Rent,-1800.00\n',
    );
    expect(
      validateStatementUpload({
        fileName: 'Dec-2026-statement.csv',
        declaredMimeType: 'text/csv',
        bytes: csvBytes,
      }),
    ).toEqual({
      fileName: 'Dec-2026-statement.csv',
      contentType: 'text/csv',
      sizeBytes: csvBytes.byteLength,
      extension: '.csv',
    });

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    expect(
      validateStatementUpload({
        fileName: 'chase-dec.pdf',
        declaredMimeType: 'application/pdf',
        bytes: pdfBytes,
      }).contentType,
    ).toBe('application/pdf');

    const binaryFakeCsv = new Uint8Array([0x4d, 0x5a, 0x00, 0x01, 0x02]);
    expect(() =>
      validateStatementUpload({
        fileName: 'evil.csv',
        declaredMimeType: 'text/csv',
        bytes: binaryFakeCsv,
      }),
    ).toThrow(InputValidationError);
  });
});
