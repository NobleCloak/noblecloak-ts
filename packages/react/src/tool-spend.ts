/**
 * How a call to a tool spends money (contract rev 23 `Tool.spend`), read strictly: a value with a member or a unit
 * this module does not know is `unreadable`, so it is never written back without it. Pure: no React.
 */

export interface ToolSpend {
  readonly amount: { readonly path: string; readonly unit: 'major' | 'minor' };
  readonly currency: { readonly path: string } | { readonly fixed: string };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const only = (value: Record<string, unknown>, members: readonly string[]): boolean =>
  Object.keys(value).every((key) => members.includes(key));

/** The path grammar of the contract's `SpendPath`. */
export const SPEND_PATH = /^(\.[A-Za-z_][A-Za-z0-9_-]*|\[[0-9]+\])+$/;

export function toolSpendOf(value: unknown): ToolSpend | 'unreadable' | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value) || !only(value, ['amount', 'currency'])) return 'unreadable';
  const { amount, currency } = value;
  if (!isRecord(amount) || !only(amount, ['path', 'unit'])) return 'unreadable';
  if (!isText(amount.path) || (amount.unit !== 'major' && amount.unit !== 'minor'))
    return 'unreadable';
  if (!isRecord(currency) || Object.keys(currency).length !== 1) return 'unreadable';
  const read = isText(currency.path)
    ? { path: currency.path }
    : isText(currency.fixed)
      ? { fixed: currency.fixed }
      : undefined;
  return read === undefined
    ? 'unreadable'
    : { amount: { path: amount.path, unit: amount.unit }, currency: read };
}
