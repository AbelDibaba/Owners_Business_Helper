import { describe, expect, it } from 'vitest';
import { normalizeEthiopianPhone } from './phone.ts';

describe('normalizeEthiopianPhone', () => {
  it.each([
    ['0911234567', '+251911234567'],
    ['911234567', '+251911234567'],
    ['+251911234567', '+251911234567'],
    ['251911234567', '+251911234567'],
    ['00251911234567', '+251911234567'],
    ['091 123 4567', '+251911234567'],
    ['0711234567', '+251711234567'],
    ['0461234567', '+251461234567'],
  ])('turns %s into %s', (input, expected) => {
    expect(normalizeEthiopianPhone(input)).toBe(expected);
  });

  it.each(['', '12345', '+1 202 555 0100', '0611234567', '09112345678', 'phone'])('rejects %s', (input) => {
    expect(normalizeEthiopianPhone(input)).toBeNull();
  });
});
