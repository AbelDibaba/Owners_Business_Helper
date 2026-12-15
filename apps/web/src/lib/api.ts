import { meResponseSchema, type MeResponse } from '@obh/shared';

// The session token from sign-in (Better Auth bearer plugin, API_Documentation.md §2).
const TOKEN_KEY = 'obh.session';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
const setToken = (token: string) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body) headers.set('content-type', 'application/json');
  const res = await fetch(`/api/v1${path}`, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // API errors use { error: { code, message } }; Better Auth uses { code, message }.
    const err = body.error ?? body;
    if (res.status === 401 && path !== '/auth/sign-in/phone-number') clearToken();
    throw new ApiError(res.status, err.code ?? 'UNKNOWN', err.message ?? res.statusText);
  }
  return res;
}

export async function signIn(phoneNumber: string, password: string): Promise<void> {
  const res = await call('/auth/sign-in/phone-number', {
    method: 'POST',
    body: JSON.stringify({ phoneNumber, password }),
  });
  const token = res.headers.get('set-auth-token');
  if (!token) throw new ApiError(500, 'NO_TOKEN', 'Sign-in returned no session');
  setToken(token);
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const res = await call('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword, revokeOtherSessions: true }),
  });
  // Revoking other sessions issues a new session for this device.
  const token = res.headers.get('set-auth-token') ?? (await res.json().catch(() => ({}))).token;
  if (token) setToken(token);
}

export async function signOut(): Promise<void> {
  try {
    await call('/auth/sign-out', { method: 'POST', body: '{}' });
  } finally {
    clearToken();
  }
}

export async function fetchMe(): Promise<MeResponse> {
  const res = await call('/me');
  return meResponseSchema.parse(await res.json());
}
