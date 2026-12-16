import { randomInt } from 'node:crypto';
import type pg from 'pg';
import type { Auth } from './auth.ts';

/**
 * Creates a person who can log in: the Better Auth user (phone + password) and the matching
 * profile row, with the same id (Database_Design.md "profile"). Used by the dev seed now and by
 * member invites in Week 2. Runs with the worker pool: creating profiles is an admin operation.
 */
export async function createUserWithProfile(
  auth: Auth,
  workerPool: pg.Pool,
  input: { fullName: string; phone: string; password: string; mustChangePassword: boolean; createdBy?: string },
): Promise<string> {
  // Better Auth needs an email on every user; phone-only users get an internal placeholder address.
  const placeholderEmail = `${input.phone.replace('+', '')}@phone.users.invalid`;
  const { user } = await auth.api.createUser({
    body: { email: placeholderEmail, password: input.password, name: input.fullName },
  });
  // createUser ignores plugin fields, so the phone number (the login name) is set right after.
  // It counts as verified: the owner entered it and hands the password over in person.
  const ctx = await auth.$context;
  await ctx.internalAdapter.updateUser(user.id, { phoneNumber: input.phone, phoneNumberVerified: true });
  await workerPool.query(
    `insert into profile (id, full_name, phone, must_change_password, created_by, updated_by)
     values ($1, $2, $3, $4, $5, $5)`,
    [user.id, input.fullName, input.phone, input.mustChangePassword, input.createdBy ?? null],
  );
  return user.id;
}

// Letters and digits that are hard to confuse when read aloud or copied by hand (no 0/o, 1/l/i).
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A temporary password such as "h7kq-m3xz-9tdp": 12 random characters in three groups. */
export function generateTemporaryPassword(): string {
  const group = () => Array.from({ length: 4 }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

/**
 * Gives a user a new owner-issued temporary password (API_Documentation.md §5 reset-password):
 * signs them out everywhere and makes them choose their own password at the next sign-in.
 */
export async function resetToTemporaryPassword(auth: Auth, workerPool: pg.Pool, userId: string, resetBy: string) {
  const temporaryPassword = generateTemporaryPassword();
  const ctx = await auth.$context;
  await ctx.internalAdapter.updatePassword(userId, await ctx.password.hash(temporaryPassword));
  await ctx.internalAdapter.deleteUserSessions(userId);
  await workerPool.query(
    `update profile set must_change_password = true, updated_by = $2 where id = $1`, [userId, resetBy]);
  return temporaryPassword;
}
