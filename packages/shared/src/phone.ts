/**
 * Ethiopian phone numbers are stored in international (E.164) form, e.g. +251911234567
 * (Database_Design.md: profile.phone; CHECK in the core tables migration).
 * People type them in many ways; this turns the common ones into that form.
 * Returns null when the input is not a valid Ethiopian mobile or landline number.
 */
export function normalizeEthiopianPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  let national: string;
  if (/^\+251\d{9}$/.test(digits)) national = digits.slice(4);
  else if (/^00251\d{9}$/.test(digits)) national = digits.slice(5);
  else if (/^251\d{9}$/.test(digits)) national = digits.slice(3);
  else if (/^0\d{9}$/.test(digits)) national = digits.slice(1);
  else if (/^[1-9]\d{8}$/.test(digits)) national = digits;
  else return null;
  // Mobile numbers start with 9 (Ethio telecom) or 7 (Safaricom Ethiopia); landlines with 1–5.
  if (!/^[1-57-9]/.test(national)) return null;
  return `+251${national}`;
}
