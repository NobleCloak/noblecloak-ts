/**
 * Spending limits (rev 23) as far as the mock serves them: the period a limit is in, the checks a `spending`
 * configuration passes beyond its schema, and what the seeded limits have used. The mock carries no call, so nothing
 * it serves ever adds to a total.
 */
import { currencyDecimals, fitsCurrency, isCurrencyCode } from '../spec/currency.js';
import type { Obj } from './store.js';

/** Whether `name` is an IANA time zone this runtime knows. An offset such as `+05:00` is no name. */
export function isTimeZone(name: string): boolean {
  if (/^[+-]/.test(name)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The member of a `spending` configuration a write is refused for beyond its schema, and why. */
export function spendingConfigProblem(
  config: Obj,
  checks: { readonly decimals: boolean; readonly currency: boolean; readonly timeZone: boolean }
): { readonly member: string; readonly why: string } | undefined {
  const { amount, currency } = (config.limit ?? {}) as { amount?: unknown; currency?: unknown };
  if (checks.currency && typeof currency === 'string' && !isCurrencyCode(currency))
    return { member: 'config.limit.currency', why: `${currency} is no ISO 4217 currency code.` };
  if (
    checks.decimals &&
    typeof amount === 'number' &&
    typeof currency === 'string' &&
    !fitsCurrency(amount, currency)
  )
    return {
      member: 'config.limit.amount',
      why: `${currency} has ${String(currencyDecimals(currency))} decimals.`,
    };
  const zone = config.time_zone;
  if (checks.timeZone && typeof zone === 'string' && !isTimeZone(zone))
    return { member: 'config.time_zone', why: `${zone} is no IANA time zone.` };
  return undefined;
}

/** The offset of `timeZone` from UTC at the instant `at`, in milliseconds. */
function offsetAt(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return (
    Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) -
    Math.floor(at / 1000) * 1000
  );
}

/** The calendar day of `timeZone` that holds `at`. */
function localDay(at: number, timeZone: string): { year: number; month: number; day: number } {
  const local = new Date(at + offsetAt(at, timeZone));
  return { year: local.getUTCFullYear(), month: local.getUTCMonth(), day: local.getUTCDate() };
}

const DAY_MS = 86_400_000;

/**
 * The instant a day begins in `timeZone`: its local midnight, the first of two where the clocks come round to it
 * twice, or the instant they skip to where they skip it. `month` is 0-based, and a day or month past its end rolls
 * over.
 */
function startOfDay(year: number, month: number, day: number, timeZone: string): number {
  const asUtc = Date.UTC(year, month, day);
  const date = new Date(asUtc);
  // Midnight by the offset in force a day before and by the one a day after, which differ where the clocks change.
  const guesses = [-DAY_MS, DAY_MS]
    .map((away) => asUtc - offsetAt(asUtc + away, timeZone))
    .sort((a, b) => a - b) as [number, number];
  // The earlier one that is on the day asked for. Where midnight is skipped that is the one by the old offset.
  const onTheDay = (at: number): boolean => localDay(at, timeZone).day === date.getUTCDate();
  return guesses.find(onTheDay) ?? guesses[1];
}

/** The calendar day or month of `timeZone` that holds `now`. */
export function periodOf(
  now: Date,
  per: 'day' | 'month',
  timeZone: string
): { starts_at: string; resets_at: string } {
  const { year, month, day } = localDay(now.getTime(), timeZone);
  const [from, to] =
    per === 'day'
      ? [startOfDay(year, month, day, timeZone), startOfDay(year, month, day + 1, timeZone)]
      : [startOfDay(year, month, 1, timeZone), startOfDay(year, month + 1, 1, timeZone)];
  return { starts_at: new Date(from).toISOString(), resets_at: new Date(to).toISOString() };
}

/** What a `spending` configuration counts by: a change of any of these starts a new total. */
export function totalBasis(config: Obj): string {
  const limit = (config.limit ?? {}) as { currency?: unknown };
  return [limit.currency, config.per, config.time_zone ?? 'UTC', config.total].join('|');
}

/** What one caller has used of a limit, in minor units. */
export interface CallerSpending {
  readonly caller: { readonly type: string; readonly id: string };
  readonly minor: number;
}

/** What the callers of one limit have used in one period. */
export interface LimitSpending {
  readonly basis: string;
  readonly startsAt: string;
  readonly callers: readonly CallerSpending[];
}

/**
 * `GET /v1/policies/{id}/spending` for a limit with `config`, from what is held for it: nothing when that is of another
 * basis or an earlier period. `callers` is every caller that has used some, highest first; the route pages them.
 */
export function spendingOf(config: Obj, held: LimitSpending | undefined, now: Date): Obj {
  const limit = config.limit as { amount: number; currency: string };
  const zone = (config.time_zone ?? 'UTC') as string;
  const period = periodOf(now, config.per as 'day' | 'month', zone);
  const current =
    held?.basis === totalBasis(config) && held.startsAt === period.starts_at ? held.callers : [];
  const scale = 10 ** currencyDecimals(limit.currency);
  const head = { period, limit, total: config.total };
  return config.total === 'together'
    ? { ...head, spent: current.reduce((sum, row) => sum + row.minor, 0) / scale }
    : {
        ...head,
        callers: [...current]
          .sort((a, b) => b.minor - a.minor)
          .map((row) => ({ caller: row.caller, spent: row.minor / scale })),
      };
}
