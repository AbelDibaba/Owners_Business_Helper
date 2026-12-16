import { z } from 'zod';
import { moduleSchema } from './business.ts';

// Roles, members and invites (API_Documentation.md §5; PRD USR-1, USR-2).

export const ACTIONS = ['view', 'create', 'edit', 'approve', 'delete', 'settings'] as const;
export const actionSchema = z.enum(ACTIONS);
export type Action = z.infer<typeof actionSchema>;
export const SCOPES = ['all', 'own', 'assigned'] as const;
export const scopeSchema = z.enum(SCOPES);

export const permissionSchema = z.object({
  module: moduleSchema,
  action: actionSchema,
  scope: scopeSchema.default('all'),
});
export type Permission = z.infer<typeof permissionSchema>;

const id = z.uuid();

export const roleSchema = z.object({
  id,
  name: z.string(),
  isSystem: z.boolean(),
  version: z.number().int(),
  permissions: z.array(permissionSchema),
});
export type Role = z.infer<typeof roleSchema>;

export const createRoleRequestSchema = z.object({
  name: z.string().trim().min(1).max(60),
  permissions: z.array(permissionSchema).max(100),
});
export type CreateRoleRequest = z.input<typeof createRoleRequestSchema>;

export const updateRoleRequestSchema = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(60).optional(),
  /** Replaces the role's whole permission list. */
  permissions: z.array(permissionSchema).max(100).optional(),
});
export type UpdateRoleRequest = z.input<typeof updateRoleRequestSchema>;

export const memberSchema = z.object({
  membershipId: id,
  userId: id,
  fullName: z.string().nullable(),
  phone: z.string(),
  roleId: id,
  roleName: z.string(),
  isOwner: z.boolean(),
  canSeeMoney: z.boolean(),
  /** null = all locations of the business. */
  locationIds: z.array(id).nullable(),
  validUntil: z.string().nullable(),
  status: z.string(),
  mustChangePassword: z.boolean(),
  version: z.number().int(),
});
export type Member = z.infer<typeof memberSchema>;

export const inviteMemberRequestSchema = z.object({
  /** Ethiopian phone in any common form (0911…, +251911…); stored as E.164. */
  phone: z.string().trim().min(9).max(20),
  fullName: z.string().trim().min(1).max(120),
  roleId: id,
  canSeeMoney: z.boolean().optional(),
  locationIds: z.array(id).max(50).nullable().optional(),
  validUntil: z.iso.datetime({ offset: true }).nullable().optional(),
  contactId: id.nullable().optional(),
});
export type InviteMemberRequest = z.infer<typeof inviteMemberRequestSchema>;

export const inviteMemberResponseSchema = z.object({
  member: memberSchema,
  /** Shown once for the owner to pass on by hand; null when the person already had a login. */
  temporaryPassword: z.string().nullable(),
});
export type InviteMemberResponse = z.infer<typeof inviteMemberResponseSchema>;

export const resetPasswordResponseSchema = z.object({ temporaryPassword: z.string() });
export type ResetPasswordResponse = z.infer<typeof resetPasswordResponseSchema>;

export const updateMemberRequestSchema = z.object({
  version: z.number().int(),
  roleId: id.optional(),
  canSeeMoney: z.boolean().optional(),
  locationIds: z.array(id).max(50).nullable().optional(),
  validUntil: z.iso.datetime({ offset: true }).nullable().optional(),
});
export type UpdateMemberRequest = z.infer<typeof updateMemberRequestSchema>;
