// Documents and attachments (API_Documentation.md §6 "Documents (file upload)", §13 "Attachments";
// Database_Design.md `document`; PRD DOC-1, ESC-1). Agreed on Day 12:
//   * upload-url hands out a signed upload link and a signed ticket; the browser sends the file
//     straight to storage; `complete` checks the file arrived and only then creates the row;
//   * a document follows its record (money entry, task), enforced by the database (migration
//     20261220000000); attaching needs documents.create or the record module's create right;
//   * the uploader or documents.edit may change or archive a document.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  MAX_DOCUMENT_BYTES,
  completeUploadRequestSchema,
  documentListQuerySchema,
  documentSchema,
  downloadUrlResponseSchema,
  listOf,
  updateDocumentRequestSchema,
  uploadUrlRequestSchema,
  uploadUrlResponseSchema,
  type DocumentInfo,
  type DocumentRecordType,
} from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { recordActivity } from '../activity.ts';
import { withUser } from '../db.ts';
import { HttpError, forbidden, notFound, parse } from '../http.ts';
import { errorReply } from '../openapi.ts';
import {
  DOWNLOAD_SECONDS, UPLOAD_SECONDS, readTicket, safeFileName, signTicket, storageMissing, type Storage,
} from '../storage.ts';
import {
  UUID, businessParams, checkAccess, childParams, common, conflict, iso, json, page, pick, requireModule, updateVersioned, type Db,
} from './common.ts';

const TODAY = `(now() at time zone 'Africa/Addis_Ababa')::date`;
/** A ticket may be completed up to an hour after it was issued (slow connections). */
const TICKET_SECONDS = 60 * 60;

/** The module that must be switched on, and whose create right is enough, for each record type. */
const MODULE_OF: Record<DocumentRecordType, string> = {
  business: 'documents',
  money_entry: 'money',
  escalation: 'escalations',
  task: 'tasks',
  contact: 'contacts',
  quick_log: 'notes',
  pipeline_record: 'pipelines',
  purchase_order: 'pipelines',
  unit: 'units',
};

const DOC_SELECT = `
  select d.id, d.business_id, d.record_type, d.record_id, d.doc_type, d.title, d.file_key, d.mime_type, d.size_bytes,
         d.issue_date::text as issue_date, d.expiry_date::text as expiry_date, d.uploaded_by, p.full_name as uploaded_by_name,
         d.created_at, d.updated_at, d.version, d.archived_at
  from document d
  left join profile p on p.id = d.uploaded_by`;

/** The original (storage-safe) file name: the last part of the key without the `{id}-` prefix. */
const fileNameOf = (id: string, key: string) => {
  const last = key.slice(key.lastIndexOf('/') + 1);
  return last.startsWith(`${id}-`) ? last.slice(id.length + 1) : last;
};

const toDocument = (r: any): DocumentInfo => ({
  id: r.id,
  businessId: r.business_id,
  record: r.record_id ? { recordType: r.record_type, recordId: r.record_id } : null,
  docType: r.doc_type,
  title: r.title,
  fileName: fileNameOf(r.id, r.file_key),
  mimeType: r.mime_type,
  sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes),
  issueDate: r.issue_date,
  expiryDate: r.expiry_date,
  uploadedBy: r.uploaded_by ? { id: r.uploaded_by, name: r.uploaded_by_name } : null,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  version: r.version,
  archivedAt: iso(r.archived_at),
});

async function loadDocument(db: Db, businessId: string, id: string) {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query(`${DOC_SELECT} where d.id = $1 and d.business_id = $2`, [id, businessId]);
  return rows[0] ? { doc: toDocument(rows[0]), key: rows[0].file_key as string } : null;
}

/**
 * The record must be visible (404 otherwise) and the user must have documents.create or the
 * record module's create right (403); the record's module must be on (422 module_off).
 */
async function checkAttach(db: Db, businessId: string, recordType: DocumentRecordType, recordId: string) {
  const module = MODULE_OF[recordType];
  const { rows: [r] } = await db.query(
    `select private.document_record_visible($1, $2, $3) as visible,
            private.can($1, 'documents', 'create') or private.grant_allows($2, $3, 'add_files')
              or ($4 <> 'documents' and private.can($1, $4, 'create')) as may`,
    [businessId, recordType, recordId, module]);
  if (!r.visible) throw notFound('Record');
  if (!r.may) throw forbidden('Your role cannot add files here.');
  await requireModule(db, businessId, module);
}

/** The uploader or documents.edit (the owner always). */
async function checkChange(db: Db, businessId: string, doc: DocumentInfo, me: string) {
  if (doc.uploadedBy?.id === me) return;
  const { rows } = await db.query(`select private.can($1, 'documents', 'edit') as ok`, [businessId]);
  if (!rows[0].ok) throw forbidden('Only the person who added this file, or someone who may edit documents, can change it.');
}

const ruleError = (rule: string, message: string) => new HttpError(422, 'BUSINESS_RULE', message, { rule });

export function documentRoutes(
  v1: FastifyInstance,
  opts: {
    apiPool: pg.Pool;
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
    storage: Storage | null;
    /** Signs upload tickets (the auth secret). */
    secret: string;
  },
) {
  const { apiPool, requireUser, storage, secret } = opts;
  const run = <T>(req: FastifyRequest, fn: (db: Db) => Promise<T>) => withUser(apiPool, req.userId!, fn);
  const pre = { preHandler: requireUser };
  const tags = ['Documents'];
  const docParams = childParams('documentId');
  const rule422 = {
    422: errorReply('Not allowed now (BUSINESS_RULE): module_off, upload_missing (the file did not arrive), upload_mismatch, file_too_large'),
  };
  const needStorage = () => {
    if (!storage || secret.length < 16) throw storageMissing();
    return storage;
  };

  v1.post('/businesses/:businessId/documents/upload-url', {
    ...pre,
    schema: {
      tags, summary: 'Step 1: get a link to upload a file to a record',
      description: 'PUT the file to `uploadUrl` with the same Content-Type within 15 minutes, then call `complete` with `uploadToken`. ' +
        'Photos (JPEG, PNG, WebP, HEIC) and PDF, at most 20 MB. Needs documents.create, or the create right of the record\'s module.',
      params: businessParams, body: json(uploadUrlRequestSchema),
      response: { 200: json(uploadUrlResponseSchema), ...common, ...rule422 },
    },
  }, async (req) => {
    const body = parse(uploadUrlRequestSchema, req.body);
    const { businessId } = req.params as { businessId: string };
    const me = req.userId!;
    const store = needStorage();
    const ticket = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      await checkAttach(db, businessId, body.recordType, body.recordId);
      const { rows: [b] } = await db.query(`select account_id from business where id = $1`, [businessId]);
      const documentId = uuidv7();
      const key = `${b.account_id}/${businessId}/${body.recordType}/${body.recordId}/${documentId}-${safeFileName(body.fileName)}`;
      return {
        documentId, businessId, userId: me, key, recordType: body.recordType, recordId: body.recordId,
        fileName: body.fileName, mimeType: body.mimeType, sizeBytes: body.sizeBytes,
        exp: Math.floor(Date.now() / 1000) + TICKET_SECONDS,
      };
    });
    return {
      documentId: ticket.documentId,
      uploadUrl: await store.uploadUrl(ticket.key, ticket.mimeType, ticket.sizeBytes),
      uploadToken: signTicket(secret, ticket),
      expiresAt: new Date(Date.now() + UPLOAD_SECONDS * 1000).toISOString(),
    };
  });

  v1.post('/businesses/:businessId/documents/:documentId/complete', {
    ...pre,
    schema: {
      tags, summary: 'Step 3: save the uploaded file as a document',
      description: 'Checks that the file arrived, then creates the document and logs activity on its record. ' +
        'Sending the same ticket again returns the document (200).',
      params: docParams, body: json(completeUploadRequestSchema),
      response: { 200: json(documentSchema), 201: json(documentSchema), ...common, ...rule422 },
    },
  }, async (req, reply) => {
    const body = parse(completeUploadRequestSchema, req.body);
    const { businessId, documentId } = req.params as { businessId: string; documentId: string };
    const me = req.userId!;
    const store = needStorage();
    const t = readTicket(secret, body.uploadToken);
    if (!t || t.documentId !== documentId || t.businessId !== businessId || t.userId !== me) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Some fields are not valid.', {
        fields: [{ path: 'uploadToken', message: 'This upload ticket is not valid or has run out; upload the file again' }],
      });
    }
    const result = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const existing = await loadDocument(db, businessId, documentId);
      if (existing) return { status: 200, doc: existing.doc };
      await checkAttach(db, businessId, t.recordType as DocumentRecordType, t.recordId);

      const stored = await store.head(t.key);
      if (!stored) throw ruleError('upload_missing', 'The file has not arrived yet. Upload it again.');
      if (stored.sizeBytes > MAX_DOCUMENT_BYTES) {
        await store.remove(t.key);
        throw ruleError('file_too_large', 'Files can be at most 20 MB.');
      }
      if (stored.sizeBytes !== t.sizeBytes) {
        await store.remove(t.key);
        throw ruleError('upload_mismatch', 'The uploaded file is not the one announced. Upload it again.');
      }

      await db.query(
        `insert into document (id, business_id, record_type, record_id, doc_type, title, file_key, mime_type, size_bytes,
                               issue_date, expiry_date, uploaded_by, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $12)`,
        [documentId, businessId, t.recordType, t.recordId, body.docType ?? null, body.title ?? null, t.key, t.mimeType,
         t.sizeBytes, body.issueDate ?? null, body.expiryDate ?? null, me]);
      // On the record's own feed, so it is seen by exactly the people who see the record.
      await recordActivity(db, {
        businessId, recordType: t.recordType, recordId: t.recordId, actorId: me, action: 'document_added',
        summary: body.title || fileNameOf(documentId, t.key),
      });
      return { status: 201, doc: (await loadDocument(db, businessId, documentId))!.doc };
    });
    return reply.code(result.status).send(result.doc);
  });

  v1.get('/businesses/:businessId/documents', {
    ...pre,
    schema: {
      tags, summary: 'Documents of a business or of one record',
      description: 'Filters `recordType`, `recordId`, `expiringWithinDays` (expiry within that many days, expired ones included, soonest first).',
      params: businessParams, querystring: json(documentListQuerySchema, 'input'),
      response: { 200: json(listOf(documentSchema)), ...common },
    },
  }, async (req) => {
    const q = parse(documentListQuerySchema, req.query);
    const { businessId } = req.params as { businessId: string };
    const pg_ = page(q);
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const expiring = q.expiringWithinDays !== undefined;
      const { rows } = await db.query(
        `${DOC_SELECT}
         where d.business_id = $1 and d.archived_at is null
           and ($2::text is null or d.record_type = $2) and ($3::uuid is null or d.record_id = $3)
           and ($4::int is null or (d.expiry_date is not null and d.expiry_date <= ${TODAY} + $4::int))
         order by ${expiring ? 'd.expiry_date asc,' : ''} d.created_at desc, d.id desc
         limit $5 offset $6`,
        [businessId, q.recordType ?? null, q.recordId ?? null, q.expiringWithinDays ?? null, pg_.limit + 1, pg_.offset]);
      return pg_.result(rows.map(toDocument));
    });
  });

  v1.get('/businesses/:businessId/documents/:documentId', {
    ...pre,
    schema: { tags, summary: 'One document', params: docParams, response: { 200: json(documentSchema), 401: common[401], 404: common[404] } },
  }, async (req) => {
    const { businessId, documentId } = req.params as { businessId: string; documentId: string };
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const found = await loadDocument(db, businessId, documentId);
      if (!found) throw notFound('Document');
      return found.doc;
    });
  });

  v1.get('/businesses/:businessId/documents/:documentId/download-url', {
    ...pre,
    schema: {
      tags, summary: 'A link to open or download the file, valid for 5 minutes',
      description: '`inline=true` opens it in the browser (photos, PDF); otherwise it downloads.',
      params: docParams,
      querystring: { type: 'object', properties: { inline: { type: 'string', enum: ['true', 'false'] } } },
      response: { 200: json(downloadUrlResponseSchema), 401: common[401], 404: common[404] },
    },
  }, async (req) => {
    const { businessId, documentId } = req.params as { businessId: string; documentId: string };
    const inline = (req.query as { inline?: string }).inline === 'true';
    const store = needStorage();
    const found = await run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const f = await loadDocument(db, businessId, documentId);
      if (!f || f.doc.archivedAt) throw notFound('Document');
      return f;
    });
    return {
      url: await store.downloadUrl(found.key, found.doc.fileName, inline),
      expiresAt: new Date(Date.now() + DOWNLOAD_SECONDS * 1000).toISOString(),
    };
  });

  v1.patch('/businesses/:businessId/documents/:documentId', {
    ...pre,
    schema: {
      tags, summary: 'Change a document\'s type, title or dates (the uploader or documents.edit)', params: docParams,
      body: json(updateDocumentRequestSchema), response: { 200: json(documentSchema), ...common, ...conflict },
    },
  }, async (req) => {
    const body = parse(updateDocumentRequestSchema, req.body);
    const { businessId, documentId } = req.params as { businessId: string; documentId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const found = await loadDocument(db, businessId, documentId);
      if (!found || found.doc.archivedAt) throw notFound('Document');
      await checkChange(db, businessId, found.doc, me);
      return updateVersioned(db, {
        table: 'document', where: { id: documentId, business_id: businessId }, version: body.version, userId: me,
        what: 'Document',
        sets: pick(body, { docType: 'doc_type', title: 'title', issueDate: 'issue_date', expiryDate: 'expiry_date' }),
        load: async () => (await loadDocument(db, businessId, documentId))?.doc ?? null,
      });
    });
  });

  v1.delete('/businesses/:businessId/documents/:documentId', {
    ...pre,
    schema: {
      tags, summary: 'Archive a document (the uploader or documents.edit); the file is kept', params: docParams,
      response: { 200: json(documentSchema), ...common },
    },
  }, async (req) => {
    const { businessId, documentId } = req.params as { businessId: string; documentId: string };
    const me = req.userId!;
    return run(req, async (db) => {
      await checkAccess(db, businessId, 'member');
      const found = await loadDocument(db, businessId, documentId);
      if (!found || found.doc.archivedAt) throw notFound('Document');
      await checkChange(db, businessId, found.doc, me);
      await db.query(`update document set archived_at = now(), updated_by = $2 where id = $1`, [documentId, me]);
      if (found.doc.record) {
        await recordActivity(db, {
          businessId, recordType: found.doc.record.recordType, recordId: found.doc.record.recordId, actorId: me,
          action: 'document_removed', summary: found.doc.title || found.doc.fileName,
        });
      }
      return (await loadDocument(db, businessId, documentId))!.doc;
    });
  });
}
