import { DOCUMENT_MIME_TYPES, MAX_DOCUMENT_BYTES, type DocumentInfo, type DocumentRecordType, type MeResponse } from '@obh/shared';

// Shared pieces of the document screens (API_Documentation.md §6 "Documents (file upload)", §13
// "Attachments"; Architecture.md §12 "Images compressed in the browser before upload").

const has = (me: MeResponse, businessId: string, permission: string) => {
  const m = me.memberships.find((x) => x.businessId === businessId);
  return !!m && (m.permissions.includes('*') || m.permissions.includes(permission));
};

/** The module whose create right is enough to attach a file to each record type (agreed on Day 12). */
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

/** May add a file to a record of this type (the server checks again, including that the record is visible). */
export const canAttach = (me: MeResponse, businessId: string, recordType: DocumentRecordType) =>
  has(me, businessId, 'documents.create') || has(me, businessId, `${MODULE_OF[recordType]}.create`)
  // An outside party adds files to the shipments granted to them (Day 20; the only records they see).
  || (recordType === 'pipeline_record' && !!me.memberships.find((m) => m.businessId === businessId)?.contactId);

/** The uploader, or documents.edit. */
export const canChangeDocument = (me: MeResponse, businessId: string, doc: DocumentInfo) =>
  doc.uploadedBy?.id === me.id || has(me, businessId, 'documents.edit');

export const isImage = (mime: string | null) => !!mime && mime.startsWith('image/');
export const ACCEPT = 'image/*,application/pdf';

/** Days until the expiry date (negative when expired), on the Addis Ababa calendar. */
export function daysLeft(expiryDate: string, today: string) {
  return Math.round((Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

const MAX_SIDE = 1600;
const QUALITY = 0.8;

/**
 * Makes a photo smaller before it is sent (receipts stay readable at 1600 px). PDFs and photos the
 * browser cannot read (HEIC outside Safari) are sent as they are. Returns the file to send and
 * its name, or an error key when the file cannot be accepted.
 */
export async function prepareFile(file: File): Promise<{ blob: Blob; name: string } | { error: 'type' | 'size' }> {
  const type = file.type || (file.name.toLowerCase().endsWith('.heic') ? 'image/heic' : '');
  if (!(DOCUMENT_MIME_TYPES as readonly string[]).includes(type)) return { error: 'type' };
  let blob: Blob = type === file.type ? file : new Blob([file], { type });
  let name = file.name;
  if (type.startsWith('image/')) {
    const smaller = await shrink(file).catch(() => null);
    if (smaller && smaller.size < blob.size) {
      blob = smaller;
      name = name.replace(/\.[^.]+$/, '') + '.jpg';
    }
  }
  if (blob.size > MAX_DOCUMENT_BYTES) return { error: 'size' };
  return { blob, name };
}

async function shrink(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff'; // transparent PNGs become white, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
}
