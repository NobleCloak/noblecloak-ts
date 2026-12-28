/**
 * Amounts of money as the limit screens read and write them. An amount is in whole units of its currency (`5000` is
 * $5,000), with no more decimals than ISO 4217 gives that currency. The decimals are stated here rather than asked of
 * the runtime's `Intl`, whose figures differ from ISO's for some currencies. Pure: no React.
 */

const NONE = 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' ');
const THREE = 'BHD IQD JOD KWD LYD OMR TND'.split(' ');
const FOUR = 'CLF UYW'.split(' ');

/** How many decimals ISO 4217 gives `currency`. */
export const currencyDecimals = (currency: string): number =>
  NONE.includes(currency) ? 0 : THREE.includes(currency) ? 3 : FOUR.includes(currency) ? 4 : 2;

/** The most the contract takes as an amount. */
export const MAX_AMOUNT = 1_000_000_000_000;

/** `$5,000`, `¥1,000`, `$12.50`. A code the runtime cannot format is written beside the number. */
export function formatMoney(amount: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const digits = Number.isInteger(amount) ? 0 : decimals;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: decimals,
    }).format(amount);
  } catch {
    return `${String(amount)} ${currency}`;
  }
}

export type AmountProblem = 'format' | 'decimals' | 'zero' | 'large';

/**
 * An amount as typed, as the number it says, or what is wrong with it. Only digits with an optional `.` and more
 * digits are read: a comma, a symbol, a space, a sign or an exponent is refused and never read as some other number.
 */
export function parseAmount(
  text: string,
  currency: string
):
  | { readonly ok: true; readonly amount: number }
  | { readonly ok: false; readonly problem: AmountProblem } {
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(text);
  if (match === null) return { ok: false, problem: 'format' };
  const fraction = match[2] ?? '';
  if (fraction.length > currencyDecimals(currency)) return { ok: false, problem: 'decimals' };
  const amount = Number(text);
  if (amount > MAX_AMOUNT) return { ok: false, problem: 'large' };
  if (amount <= 0) return { ok: false, problem: 'zero' };
  // A number holds about 16 digits: one that would be sent as other digits than were typed is refused.
  const typed = fraction.replace(/0+$/, '');
  if (String(amount) !== (typed === '' ? String(match[1]) : `${String(match[1])}.${typed}`))
    return { ok: false, problem: 'large' };
  return { ok: true, amount };
}
