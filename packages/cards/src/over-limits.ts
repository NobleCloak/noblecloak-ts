/**
 * The lines about `approval.over_limits` (contract rev 23): the spending limits the call is over, as an approver is
 * told. A message offers to approve only when every entry is there as the contract shapes it, with how far over, on a
 * line short enough that no renderer cuts it.
 */
import { SLACK_LIMITS, TEAMS_LIMITS } from './limits.js';
import { markdownChar, renderText, slackChar } from './sanitize.js';
import { CARD_TEXT, fill } from './text.js';

/** At most this many limits get a line each; an approval over more is said to be, and approved in Approvals. */
const MAX_LIMITS = 10;

/** The currencies ISO 4217 does not give two decimals. */
const DECIMALS: Readonly<Record<string, number>> = {
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  CLF: 4,
  UYW: 4,
};

const PERIODS: Readonly<Record<string, string>> = { day: 'day', month: 'month' };
const TOTALS: Readonly<Record<string, string>> = { each: 'each', together: 'together' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** The most a limit is, as `SpendingAmount` bounds it. */
const MAX_AMOUNT = 1_000_000_000_000;

/** Whether `value` is a `date-time` of RFC 3339, which a `Timestamp` is. */
const isTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.test(value) &&
  !Number.isNaN(Date.parse(value));

/** Whether `value` is an amount above 0 with no more decimals than `digits`, read from its decimal text. */
function isAmount(value: unknown, digits: number): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
  const [, fraction = '', exponent = '0'] =
    /^\d+(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value)) ?? [];
  return Math.max(0, fraction.length - Number(exponent)) <= digits;
}

const money = (amount: number, currency: string, least: number, most: number): string =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: least,
    maximumFractionDigits: most,
  }).format(amount);

/**
 * A backslash, the apostrophe, and the characters that are drawn like one: U+2018, U+2019, U+201B, U+2032, U+02BC,
 * U+FF07, U+00B4, U+02B9, U+02C8 and the backtick.
 */
const CLOSES_A_QUOTE = /[\\'`\u2018\u2019\u201b\u2032\u02bc\uff07\u00b4\u02b9\u02c8]/g;

/** A name in single quotes, with a backslash before each character of it that `CLOSES_A_QUOTE` lists. */
const quoted = (name: string): string => `'${name.replace(CLOSES_A_QUOTE, '\\$&')}'`;

/** One entry as a line, and whether it says everything; undefined for one that cannot be read. */
function limitLine(entry: unknown): { readonly line: string; readonly whole: boolean } | undefined {
  if (!isRecord(entry) || !isRecord(entry.policy) || !isRecord(entry.limit)) return undefined;
  const { id, name } = entry.policy;
  const { amount, currency } = entry.limit;
  const { per, total, over_by: over, resets_at: resets } = entry;
  if (typeof id !== 'string' || !isText(name)) return undefined;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return undefined;
  const digits = Object.hasOwn(DECIMALS, currency) ? (DECIMALS[currency] ?? 2) : 2;
  const period = typeof per === 'string' && Object.hasOwn(PERIODS, per) ? PERIODS[per] : undefined;
  const shared =
    typeof total === 'string' && Object.hasOwn(TOTALS, total) ? TOTALS[total] : undefined;
  if (!isAmount(amount, digits) || amount > MAX_AMOUNT) return undefined;
  if (period === undefined || shared === undefined || !isTimestamp(resets)) return undefined;
  const values = {
    name: quoted(name),
    limit: money(amount, currency, Number.isInteger(amount) ? 0 : digits, digits),
    per: period,
    total: shared,
  };
  // A read that gives this reader no amount over still names the limit.
  if (over === undefined) return { line: fill(CARD_TEXT.overLimitNamed, values), whole: false };
  if (!isAmount(over, digits)) return undefined;
  return {
    line: fill(CARD_TEXT.overLimit, { ...values, over: money(over, currency, digits, digits) }),
    whole: true,
  };
}

/** Whether both renderers write `line` in full. */
const fits = (line: string): boolean =>
  renderText(line, Infinity, slackChar).length <= SLACK_LIMITS.historyLineChars &&
  renderText(line, Infinity, markdownChar).length <= TEAMS_LIMITS.historyLineChars;

/**
 * The lines of `over_limits`, and whether a message with them may offer to approve. None, and it may, where the member
 * is absent.
 */
export function overLimitLines(value: unknown): {
  readonly lines: readonly string[];
  readonly complete: boolean;
} {
  if (value === undefined) return { lines: [], complete: true };
  if (!Array.isArray(value) || value.length === 0)
    return { lines: [CARD_TEXT.overLimitsUnreadable], complete: false };
  const read = (value as unknown[]).map(limitLine);
  const readable = read.filter((entry) => entry !== undefined);
  const shown = readable.slice(0, MAX_LIMITS).map((entry) => entry.line);
  const rest = readable.length - shown.length;
  if (rest > 0) shown.push(fill(CARD_TEXT.viewFieldsMore, { count: String(rest) }));
  if (readable.length < read.length) shown.push(CARD_TEXT.overLimitsUnreadable);
  return {
    lines: shown,
    complete:
      rest <= 0 &&
      readable.length === read.length &&
      readable.every((entry) => entry.whole && fits(entry.line)),
  };
}
