import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './health.ts';

describe('healthResponseSchema', () => {
  it('accepts the documented shape', () => {
    expect(healthResponseSchema.parse({ status: 'ok', db: 'ok', version: '0.1.0' })).toBeTruthy();
  });
  it('rejects unknown status values', () => {
    expect(() => healthResponseSchema.parse({ status: 'fine', db: 'ok', version: '0.1.0' })).toThrow();
  });
});
