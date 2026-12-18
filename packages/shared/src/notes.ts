import { z } from 'zod';

// Notes and decisions (PRD NOT-1; API_Documentation.md §6 "Notes", §13; Database_Design.md `note`).
// Agreed on Day 15: a note follows its record (money entry, task, escalation, contact), or sits on
// the business itself (or the owner's General space); a decision records what was agreed, with
// whom (a contact) and when; its author or notes.edit may change or archive it. Quick logs are
// notes too but have their own list.

const id = z.uuid();
const person = z.object({ id, name: z.string().nullable() });

/** Records a note can be written on today (none = the business itself). */
export const NOTE_RECORD_TYPES = ['money_entry', 'task', 'escalation', 'contact', 'pipeline_record', 'purchase_order', 'unit'] as const;
export const noteRecordTypeSchema = z.enum(NOTE_RECORD_TYPES);
export type NoteRecordType = z.infer<typeof noteRecordTypeSchema>;

export const noteSchema = z.object({
  id,
  /** null = the owner's General space. */
  businessId: id.nullable(),
  /** The record it is on; null for a note on the business itself. */
  recordType: noteRecordTypeSchema.nullable(),
  recordId: id.nullable(),
  /** With whom (for a decision), or the contact it is about. */
  contact: person.nullable(),
  body: z.string(),
  isDecision: z.boolean(),
  /** When it was agreed (decisions). */
  decidedOn: z.string().nullable(),
  author: person.nullable(),
  /** You may change or archive it (its author, or notes.edit; General: the owner). */
  canChange: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Note = z.infer<typeof noteSchema>;

const body = z.string().trim().min(1).max(4000);

export const createNoteRequestSchema = z.object({
  id: id.optional(),
  body,
  isDecision: z.boolean().optional(),
  /** Defaults to today (Addis Ababa) for a decision. */
  decidedOn: z.iso.date().nullable().optional(),
  contactId: id.nullable().optional(),
  recordType: noteRecordTypeSchema.nullable().optional(),
  recordId: id.nullable().optional(),
}).refine((n) => !n.recordType === !n.recordId, { message: 'Give both recordType and recordId, or neither', path: ['recordId'] });
export type CreateNoteRequest = z.infer<typeof createNoteRequestSchema>;

export const updateNoteRequestSchema = z.object({
  version: z.number().int(),
  body: body.optional(),
  isDecision: z.boolean().optional(),
  decidedOn: z.iso.date().nullable().optional(),
  contactId: id.nullable().optional(),
});
export type UpdateNoteRequest = z.infer<typeof updateNoteRequestSchema>;

export const noteListQuerySchema = z.object({
  recordType: noteRecordTypeSchema.optional(),
  recordId: id.optional(),
  /** Decisions only (`true`) or plain notes only (`false`). */
  isDecision: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** Notes with this contact (as "with whom", or written on the contact). */
  contactId: id.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(20).optional(),
});
export type NoteListQuery = z.input<typeof noteListQuerySchema>;
