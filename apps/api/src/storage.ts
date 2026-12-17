// File storage: Cloudflare R2 in staging and production, SeaweedFS locally and in CI; both speak
// the S3 protocol (Architecture.md "File storage"; Database_Design.md "document"). The bucket is
// private: the browser uploads and downloads only through short-lived signed links.
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  GetObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { StorageConfig } from './config.ts';
import { HttpError } from './http.ts';

/** Upload links last 15 minutes; download links 5 minutes (Architecture.md §9). */
export const UPLOAD_SECONDS = 15 * 60;
export const DOWNLOAD_SECONDS = 5 * 60;

export interface Storage {
  bucket: string;
  uploadUrl(key: string, mimeType: string, sizeBytes: number): Promise<string>;
  downloadUrl(key: string, fileName: string, inline: boolean): Promise<string>;
  /** Size and type of a stored file, or null when it is not there. */
  head(key: string): Promise<{ sizeBytes: number; mimeType: string | null } | null>;
  remove(key: string): Promise<void>;
  /** Creates the bucket with browser CORS if missing (local and CI only). */
  ensureBucket(webOrigin: string): Promise<void>;
}

export function createStorage(cfg: StorageConfig): Storage {
  const client = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: true,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    // R2 and SeaweedFS do not need the newer default checksums, which would break browser uploads.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const Bucket = cfg.bucket;
  return {
    bucket: Bucket,
    uploadUrl: (key, mimeType, sizeBytes) =>
      getSignedUrl(client, new PutObjectCommand({ Bucket, Key: key, ContentType: mimeType, ContentLength: sizeBytes }), {
        expiresIn: UPLOAD_SECONDS,
        signableHeaders: new Set(['content-type', 'content-length']),
      }),
    downloadUrl: (key, fileName, inline) =>
      getSignedUrl(client, new GetObjectCommand({
        Bucket, Key: key,
        ResponseContentDisposition: `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      }), { expiresIn: DOWNLOAD_SECONDS }),
    async head(key) {
      try {
        const res = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return { sizeBytes: Number(res.ContentLength ?? 0), mimeType: res.ContentType ?? null };
      } catch (err: any) {
        if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') return null;
        throw err;
      }
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    async ensureBucket(webOrigin) {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch {
        await client.send(new CreateBucketCommand({ Bucket }));
      }
      await client.send(new PutBucketCorsCommand({
        Bucket,
        CORSConfiguration: {
          CORSRules: [{ AllowedOrigins: [webOrigin], AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['*'], MaxAgeSeconds: 3600 }],
        },
      })).catch(() => { /* some local stores allow every origin and do not support CORS settings */ });
    },
  };
}

export const storageMissing = () =>
  new HttpError(500, 'INTERNAL', 'File storage is not set up on the server (S3_* settings).');

// ---------------------------------------------------------------- upload tickets

/**
 * The ticket handed out with an upload link and sent back on `complete` (agreed on Day 12): it
 * carries what the API promised to store, signed so the browser cannot change it. The key is
 * derived from the auth secret, so no new secret is needed.
 */
export interface UploadTicket {
  documentId: string;
  businessId: string;
  userId: string;
  key: string;
  recordType: string;
  recordId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Seconds since 1970 after which the ticket is refused. */
  exp: number;
}

const ticketKey = (secret: string) => createHmac('sha256', secret).update('obh-upload-ticket-v1').digest();

export function signTicket(secret: string, ticket: UploadTicket): string {
  const body = Buffer.from(JSON.stringify(ticket)).toString('base64url');
  const sig = createHmac('sha256', ticketKey(secret)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

/** The ticket, or null when it was changed, is not a ticket, or has run out. */
export function readTicket(secret: string, token: string): UploadTicket | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', ticketKey(secret)).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString()) as UploadTicket;
    return t.exp * 1000 > Date.now() ? t : null;
  } catch {
    return null;
  }
}

/** A storage-safe version of a file name: letters, digits, dot, dash, underscore; at most 100 characters. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-100);
  return cleaned || 'file';
}
