// Ethiopian calendar (Architecture.md "Ethiopian calendar": a small shared date module; dates are
// stored as Gregorian and the Ethiopian date is shown next to them). No library: the conversion goes
// through the Julian day number. Ethiopian years have 12 months of 30 days and a 13th month, Pagume,
// of 5 days (6 in the year before a Gregorian leap year, i.e. when year % 4 === 3).

const ETHIOPIAN_EPOCH = 1723856; // Julian day number of Meskerem 1, year 1 (Amete Mihret) minus one cycle offset

export type EthiopianDate = { year: number; month: number; day: number };

export const ETHIOPIAN_MONTHS = {
  en: ['Meskerem', 'Tikimt', 'Hidar', 'Tahsas', 'Tir', 'Yekatit', 'Megabit', 'Miyazya', 'Ginbot', 'Sene', 'Hamle', 'Nehase', 'Pagume'],
  am: ['መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜን'],
} as const;

const parseYmd = (ymd: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) throw new Error(`Not a yyyy-mm-dd date: ${ymd}`);
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
};

/** Julian day number of a Gregorian date. */
function gregorianToJdn(y: number, m: number, d: number) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}

function jdnToGregorian(jdn: number) {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return {
    y: 100 * b + d - 4800 + Math.floor(m / 10),
    m: m + 3 - 12 * Math.floor(m / 10),
    d: e - Math.floor((153 * m + 2) / 5) + 1,
  };
}

/** The Ethiopian date of a Gregorian `yyyy-mm-dd` day. */
export function toEthiopian(ymd: string): EthiopianDate {
  const { y, m, d } = parseYmd(ymd);
  const jdn = gregorianToJdn(y, m, d);
  const r = (jdn - ETHIOPIAN_EPOCH) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  return {
    year: 4 * Math.floor((jdn - ETHIOPIAN_EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460),
    month: Math.floor(n / 30) + 1,
    day: (n % 30) + 1,
  };
}

/** The Gregorian `yyyy-mm-dd` day of an Ethiopian date. */
export function fromEthiopian({ year, month, day }: EthiopianDate): string {
  const jdn = ETHIOPIAN_EPOCH + 365 + 365 * (year - 1) + Math.floor(year / 4) + 30 * month + day - 31;
  const g = jdnToGregorian(jdn);
  return `${g.y}-${String(g.m).padStart(2, '0')}-${String(g.d).padStart(2, '0')}`;
}

/** `etDate` as the API gives it: the Ethiopian date as `yyyy-mm-dd` (e.g. 2019-04-09). */
export const etDate = (ymd: string) => {
  const e = toEthiopian(ymd);
  return `${e.year}-${String(e.month).padStart(2, '0')}-${String(e.day).padStart(2, '0')}`;
};

/** "Tahsas 9, 2019" in English, "ታኅሣሥ 9 ቀን 2019" in Amharic; `withYear: false` leaves the year out. */
export function formatEthiopian(ymd: string, lang: 'en' | 'am' = 'en', opts: { withYear?: boolean } = {}) {
  const e = toEthiopian(ymd);
  const month = ETHIOPIAN_MONTHS[lang][e.month - 1];
  const withYear = opts.withYear ?? true;
  if (lang === 'am') return withYear ? `${month} ${e.day} ቀን ${e.year}` : `${month} ${e.day}`;
  return withYear ? `${month} ${e.day}, ${e.year}` : `${month} ${e.day}`;
}
