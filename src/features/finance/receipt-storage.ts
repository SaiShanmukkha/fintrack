import 'server-only';

import { createHash, createHmac } from 'node:crypto';
import { InputValidationError } from './validation';

export const maximumReceiptSizeBytes = 5 * 1024 * 1024;
export const maximumReceiptsPerTransaction = 10;

export const allowedReceiptMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedReceiptMimeType = (typeof allowedReceiptMimeTypes)[number];

const mimeExtensions: Record<AllowedReceiptMimeType, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export class ReceiptStorageNotConfiguredError extends Error {
  constructor() {
    super(
      'Receipt storage is not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY to enable receipt uploads.',
    );
    this.name = 'ReceiptStorageNotConfiguredError';
  }
}

export class ReceiptStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReceiptStorageError';
  }
}

export type S3StorageConfig = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

function stripTrailingSlashes(value: string): string {
  let result = value;
  while (result.endsWith('/')) {
    result = result.slice(0, -1);
  }
  return result;
}

export function getReceiptStorageConfig(): S3StorageConfig | null {
  const s3EndpointRaw = process.env.S3_ENDPOINT?.trim();
  const s3Bucket = process.env.S3_BUCKET?.trim();
  const s3AccessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const s3SecretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();

  if (s3EndpointRaw && s3Bucket && s3AccessKeyId && s3SecretAccessKey) {
    return {
      endpoint: stripTrailingSlashes(s3EndpointRaw),
      region: process.env.S3_REGION?.trim() || 'us-east-1',
      bucket: s3Bucket,
      accessKeyId: s3AccessKeyId,
      secretAccessKey: s3SecretAccessKey,
    };
  }

  const minioUser = process.env.MINIO_ROOT_USER?.trim();
  const minioPassword = process.env.MINIO_ROOT_PASSWORD?.trim();
  if (minioUser && minioPassword) {
    const endpointRaw =
      s3EndpointRaw || process.env.MINIO_ENDPOINT?.trim() || 'http://127.0.0.1:9000';
    return {
      endpoint: stripTrailingSlashes(endpointRaw),
      region: process.env.S3_REGION?.trim() || process.env.MINIO_REGION?.trim() || 'us-east-1',
      bucket: s3Bucket || process.env.MINIO_BUCKET?.trim() || 'fintrack-receipts',
      accessKeyId: s3AccessKeyId || minioUser,
      secretAccessKey: s3SecretAccessKey || minioPassword,
    };
  }

  return null;
}

export function isReceiptStorageConfigured(): boolean {
  return getReceiptStorageConfig() !== null;
}

export function sanitizeReceiptFileName(rawName: string, mimeType: AllowedReceiptMimeType): string {
  const base = rawName
    .split(/[/\\]/)
    .pop()
    ?.normalize('NFKC')
    .replace(/[^\w.\- ]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const fallback = `receipt${mimeExtensions[mimeType]}`;
  if (!base) return fallback;
  const trimmed = base.slice(0, 120);
  return trimmed.includes('.') ? trimmed : `${trimmed}${mimeExtensions[mimeType]}`;
}

export function detectReceiptMimeType(bytes: Uint8Array): AllowedReceiptMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }
  return null;
}

export function validateReceiptUpload(input: {
  fileName: string;
  declaredMimeType: string;
  bytes: Uint8Array;
}): {
  fileName: string;
  contentType: AllowedReceiptMimeType;
  sizeBytes: number;
  extension: string;
} {
  if (input.bytes.byteLength === 0) {
    throw new InputValidationError('Receipt file cannot be empty.');
  }
  if (input.bytes.byteLength > maximumReceiptSizeBytes) {
    throw new InputValidationError('Receipt files must be 5 MB or smaller.');
  }
  const detected = detectReceiptMimeType(input.bytes);
  if (!detected) {
    throw new InputValidationError('Upload a valid JPEG, PNG, WebP image, or PDF receipt.');
  }
  if (
    input.declaredMimeType &&
    input.declaredMimeType !== 'application/octet-stream' &&
    input.declaredMimeType !== detected
  ) {
    throw new InputValidationError('Receipt file content does not match its declared file type.');
  }
  return {
    fileName: sanitizeReceiptFileName(input.fileName, detected),
    contentType: detected,
    sizeBytes: input.bytes.byteLength,
    extension: mimeExtensions[detected],
  };
}

function sha256Hex(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeS3Path(path: string): string {
  return path
    .split('/')
    .map((segment) =>
      encodeURIComponent(segment).replaceAll(
        /[!'()*]/g,
        (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join('/');
}

export function signS3Request(input: {
  config: S3StorageConfig;
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD';
  key?: string;
  contentType?: string;
  body?: Uint8Array;
  now?: Date;
}): { url: string; headers: Record<string, string> } {
  const { config, method, key, contentType, body } = input;
  const now = input.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const objectPath = key ? `/${config.bucket}/${key}` : `/${config.bucket}`;
  const encodedPath = encodeS3Path(objectPath);
  const endpointUrl = new URL(config.endpoint);
  const basePath = stripTrailingSlashes(endpointUrl.pathname);
  const canonicalUri = `${basePath}${encodedPath}`;
  const url = `${endpointUrl.origin}${canonicalUri}`;

  const payloadHash = sha256Hex(body ?? '');
  const headerEntries: Record<string, string> = {
    host: endpointUrl.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headerEntries['content-type'] = contentType;

  const sortedNames = Object.keys(headerEntries).sort((a, b) => a.localeCompare(b));
  const canonicalHeaders = sortedNames
    .map((name) => `${name}:${headerEntries[name].trim()}\n`)
    .join('');
  const signedHeaders = sortedNames.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const headers: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (contentType) headers['content-type'] = contentType;
  return { url, headers };
}

function requireConfig(): S3StorageConfig {
  const config = getReceiptStorageConfig();
  if (!config) throw new ReceiptStorageNotConfiguredError();
  return config;
}

async function ensureBucketExists(config: S3StorageConfig): Promise<void> {
  const headReq = signS3Request({ config, method: 'HEAD' });
  const headRes = await fetch(headReq.url, { method: 'HEAD', headers: headReq.headers });
  if (headRes.ok) return;
  if (headRes.status !== 404) {
    throw new ReceiptStorageError(
      `Could not access receipt storage bucket (HTTP ${headRes.status}).`,
    );
  }
  const createReq = signS3Request({ config, method: 'PUT' });
  const createRes = await fetch(createReq.url, { method: 'PUT', headers: createReq.headers });
  if (!createRes.ok && createRes.status !== 409) {
    throw new ReceiptStorageError(
      `Could not create receipt storage bucket (HTTP ${createRes.status}).`,
    );
  }
}

export async function putReceiptObject(
  storageKey: string,
  bytes: Uint8Array,
  contentType: AllowedReceiptMimeType,
): Promise<void> {
  const config = requireConfig();
  const attemptPut = async () => {
    const req = signS3Request({
      config,
      method: 'PUT',
      key: storageKey,
      contentType,
      body: bytes,
    });
    return fetch(req.url, {
      method: 'PUT',
      headers: req.headers,
      body: Buffer.from(bytes),
    });
  };

  let response = await attemptPut();
  if (response.status === 404) {
    await ensureBucketExists(config);
    response = await attemptPut();
  }
  if (!response.ok) {
    throw new ReceiptStorageError(`Could not upload receipt to storage (HTTP ${response.status}).`);
  }
}

export async function getReceiptObject(
  storageKey: string,
): Promise<{ body: Uint8Array; contentType: string | null } | null> {
  const config = requireConfig();
  const req = signS3Request({ config, method: 'GET', key: storageKey });
  const response = await fetch(req.url, { method: 'GET', headers: req.headers });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new ReceiptStorageError(`Could not load receipt from storage (HTTP ${response.status}).`);
  }
  const buffer = new Uint8Array(await response.arrayBuffer());
  return { body: buffer, contentType: response.headers.get('content-type') };
}

export async function deleteReceiptObject(storageKey: string): Promise<void> {
  const config = requireConfig();
  const req = signS3Request({ config, method: 'DELETE', key: storageKey });
  const response = await fetch(req.url, { method: 'DELETE', headers: req.headers });
  if (!response.ok && response.status !== 404) {
    throw new ReceiptStorageError(
      `Could not remove receipt from storage (HTTP ${response.status}).`,
    );
  }
}
