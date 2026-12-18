import { describe, expect, it } from 'vitest';
import { etDate, formatEthiopian, fromEthiopian, toEthiopian } from './ethiopian.ts';

describe('Ethiopian calendar', () => {
  it('converts known dates', () => {
    expect(etDate('2026-12-18')).toBe('2019-04-09'); // Tahsas 9, 2019
    expect(etDate('2026-12-15')).toBe('2019-04-06'); // API_Documentation.md §3 example
    expect(etDate('2026-09-11')).toBe('2019-01-01'); // Enkutatash (new year)
    expect(etDate('2023-09-12')).toBe('2016-01-01'); // new year after a leap year (2015)
    expect(etDate('2024-01-07')).toBe('2016-04-28'); // Genna
    expect(etDate('2025-01-07')).toBe('2017-04-29'); // Genna
    expect(etDate('1896-03-01')).toBe('1888-06-23'); // the battle of Adwa, Yekatit 23
  });

  it('has 6 Pagume days when the year % 4 is 3, else 5', () => {
    expect(toEthiopian('2027-09-11')).toEqual({ year: 2019, month: 13, day: 6 });
    expect(etDate('2027-09-12')).toBe('2020-01-01');
    expect(toEthiopian('2026-09-10')).toEqual({ year: 2018, month: 13, day: 5 });
  });

  it('round-trips every day for 10 years', () => {
    const start = Date.UTC(2020, 0, 1);
    for (let i = 0; i < 3653; i++) {
      const ymd = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
      expect(fromEthiopian(toEthiopian(ymd))).toBe(ymd);
    }
  });

  it('formats in English and Amharic', () => {
    expect(formatEthiopian('2026-12-18')).toBe('Tahsas 9, 2019');
    expect(formatEthiopian('2026-12-18', 'am')).toBe('ታኅሣሥ 9 ቀን 2019');
    expect(formatEthiopian('2026-12-18', 'en', { withYear: false })).toBe('Tahsas 9');
  });
});
