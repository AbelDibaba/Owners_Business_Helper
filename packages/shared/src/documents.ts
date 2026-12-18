import { z } from 'zod';

// Documents and attachments (API_Documentation.md §6 "Documents (file upload)", §13 "Attachments";
// Database_Design.md `document`; PRD DOC-1, ESC-1). Agreed on Day 12: files go straight from the
// browser to R2 with a signed link; the row is created only when the upload is completed; a
// document follows its record (money entry, task); the record's create right is enough to attach.

/** Records a file can be attached to today (more come with their modules). */
export const DOCUMENT_RECORD_TYPES = ['business', 'money_entry', 'escalation', 'task', 'contact', 'quick_log', 'pipeline_record', 'purchase_order', 'unit'] as const;
export const documentRecordTypeSchema = z.enum(DOCUMENT_RECORD_TYPES);
export type DocumentRecordType = z.infer<typeof documentRecordTypeSchema>;

/** Photos (JPEG, PNG, WebP, HEIC) and PDF. */
export const DOCUMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'] as const;
export const documentMimeTypeSchema = z.enum(DOCUMENT_MIME_TYPES);

/** 20 MB (API_Documentation.md §6). */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

/** Suggested kinds; any short text is accepted. */
export const DOC_TYPES = ['receipt', 'license', 'contract', 'customs', 'minutes', 'photo', 'other'] as const;

const id = z.uuid();
const text = (max: number) => z.string().trim().max(max).nullable().optional();
const date = z.iso.date().nullable().optional();

export const documentSchema = z.object({
  id,
  businessId: id,
  record: z.object({ recordType: z.string(), recordId: id }).nullable(),
  docType: z.string().nullable(),
  title: z.string().nullable(),
  fileName: z.string(),
  mimeType: z.string().nullable(),
  sizeBytes: z.number().int().nullable(),
  issueDate: z.string().nullable(),
  expiryDate: z.string().nullable(),
  uploadedBy: z.object({ id, name: z.string().nullable() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type DocumentInfo = z.infer<typeof documentSchema>;

export const uploadUrlRequestSchema = z.object({
  recordType: documentRecordTypeSchema,
  recordId: id,
  fileName: z.string().trim().min(1).max(200),
  mimeType: documentMimeTypeSchema,
  sizeBytes: z.number().int().min(1).max(MAX_DOCUMENT_BYTES, 'Files can be at most 20 MB'),
});
export type UploadUrlRequest = z.infer<typeof uploadUrlRequestSchema>;

export const uploadUrlResponseSchema = z.object({
  documentId: id,
  /** PUT the file here with the same Content-Type. */
  uploadUrl: z.string(),
  /** Send back with `complete`. */
  uploadToken: z.string(),
  expiresAt: z.string(),
});
export type UploadUrlResponse = z.infer<typeof uploadUrlResponseSchema>;

const detailFields = {
  docType: text(40),
  title: text(200),
  issueDate: date,
  expiryDate: date,
};

export const completeUploadRequestSchema = z.object({ uploadToken: z.string().min(10).max(4000), ...detailFields });
export type CompleteUploadRequest = z.infer<typeof completeUploadRequestSchema>;

export const updateDocumentRequestSchema = z.object({ version: z.number().int(), ...detailFields });
export type UpdateDocumentRequest = z.infer<typeof updateDocumentRequestSchema>;

export const documentListQuerySchema = z.object({
  recordType: documentRecordTypeSchema.optional(),
  recordId: id.optional(),
  /** Documents whose expiry date is within this many days (already expired ones included). */
  expiringWithinDays: z.coerce.number().int().min(0).max(3650).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
export type DocumentListQuery = z.input<typeof documentListQuerySchema>;

export const downloadUrlResponseSchema = z.object({ url: z.string(), expiresAt: z.string() });
export type DownloadUrlResponse = z.infer<typeof downloadUrlResponseSchema>;
