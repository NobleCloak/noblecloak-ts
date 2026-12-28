/**
 * The spending limits an approval's call would pass (contract rev 23 `Approval.over_limits`), read for display. Pure.
 * A deployment without spending limits never sets the member. A member that is there is never read as "over nothing":
 * an entry that cannot be read in full is counted in `unread`.
 */
export interface OverLimit {
  readonly policyId: string;
  readonly name: string;
  readonly amount: number;
  readonly currency: string;
  readonly per: 'day' | 'month';
  readonly total: 'each' | 'together';
  /** By how much the call would pass the limit; given only to an administrator or a reader who may resolve now. */
  readonly overBy?: number;
  readonly resetsAt: string;
}

export interface OverLimits {
  readonly limits: readonly OverLimit[];
  /** How many entries could not be read; 1 where the member is not a list of entries at all. */
  readonly unread: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

function overLimitOf(value: unknown): OverLimit | undefined {
  if (!isRecord(value) || !isRecord(value.policy) || !isRecord(value.limit)) return undefined;
  const { policy, limit, per, total, over_by: overBy, resets_at: resetsAt } = value;
  if (!isText(policy.id) || !isText(policy.name)) return undefined;
  if (!isAmount(limit.amount) || !isText(limit.currency)) return undefined;
  if (per !== 'day' && per !== 'month') return undefined;
  if (total !== 'each' && total !== 'together') return undefined;
  if (overBy !== undefined && !isAmount(overBy)) return undefined;
  if (!isText(resetsAt)) return undefined;
  return {
    policyId: policy.id,
    name: policy.name,
    amount: limit.amount,
    currency: limit.currency,
    per,
    total,
    ...(overBy === undefined ? {} : { overBy }),
    resetsAt,
  };
}

/** The limits an approval is over, or `undefined` where it carries no `over_limits`. */
export function overLimitsOf(approval: object): OverLimits | undefined {
  const wire = (approval as { over_limits?: unknown }).over_limits;
  if (wire === undefined) return undefined;
  if (!Array.isArray(wire) || wire.length === 0) return { limits: [], unread: 1 };
  const limits: OverLimit[] = [];
  for (const entry of wire as unknown[]) {
    const read = overLimitOf(entry);
    if (read !== undefined) limits.push(read);
  }
  return { limits, unread: wire.length - limits.length };
}
