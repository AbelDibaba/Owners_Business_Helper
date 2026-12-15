import { betterAuth } from 'better-auth';
import { admin, bearer, phoneNumber } from 'better-auth/plugins';
import { APIError } from 'better-auth/api';
import type pg from 'pg';
import { normalizeEthiopianPhone } from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { withUser } from './db.ts';

/**
 * Better Auth inside the API (Architecture.md §1 "Login and sessions"; API_Documentation.md §2).
 * - Phone + password sign-in; no self sign-up (the owner creates users).
 * - Sessions are sent as bearer tokens (set-auth-token header).
 * - One-time SMS codes are switched off until an SMS provider exists.
 * - Tables live in the auth schema with snake_case columns; ids are UUID v7.
 */
export function createAuth(opts: {
  authPool: pg.Pool;   // connects as the app_auth role (auth schema only)
  apiPool: pg.Pool;    // connects as the app_api role, used to clear mustChangePassword
  secret: string;
  baseURL: string;
  webOrigin: string;
}) {
  return betterAuth({
    appName: 'Owner Business Helper',
    database: opts.authPool,
    basePath: '/api/v1/auth',
    secret: opts.secret,
    baseURL: opts.baseURL,
    trustedOrigins: [opts.webOrigin],
    telemetry: { enabled: false },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 8 },
    advanced: { database: { generateId: () => uuidv7() } },
    user: {
      modelName: 'user',
      fields: { emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    session: {
      fields: {
        expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at',
        ipAddress: 'ip_address', userAgent: 'user_agent', userId: 'user_id',
      },
    },
    account: {
      fields: {
        accountId: 'account_id', providerId: 'provider_id', userId: 'user_id',
        accessToken: 'access_token', refreshToken: 'refresh_token', idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at', refreshTokenExpiresAt: 'refresh_token_expires_at',
        createdAt: 'created_at', updatedAt: 'updated_at',
      },
    },
    verification: {
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    databaseHooks: {
      account: {
        update: {
          // The user changed their own password: the temporary one is gone (API_Documentation.md §2).
          after: async (account, ctx) => {
            if (ctx?.path !== '/change-password') return;
            await withUser(opts.apiPool, String(account.userId), (db) =>
              db.query(`update profile set must_change_password = false, updated_by = id where id = $1`, [
                account.userId,
              ]),
            );
          },
        },
      },
    },
    plugins: [
      phoneNumber({
        sendOTP: async () => {
          throw new APIError('NOT_IMPLEMENTED', { message: 'SMS codes are not available yet' });
        },
        phoneNumberValidator: (value) => normalizeEthiopianPhone(value) === value,
        schema: { user: { fields: { phoneNumber: 'phone_number', phoneNumberVerified: 'phone_number_verified' } } },
      }),
      bearer(),
      admin({
        schema: {
          user: { fields: { banReason: 'ban_reason', banExpires: 'ban_expires' } },
          session: { fields: { impersonatedBy: 'impersonated_by' } },
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
