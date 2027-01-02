/**
 * The outcome record of a used approval, as the modules read it: the record's result and time, and nothing else of
 * it. A record's summary and error can hold values of the call, so neither is taken. No React.
 */
import type { ActionOutcome, ActionOutcomeResult } from './action-status-types.js';

const RESULTS: ReadonlySet<string> = new Set(['succeeded', 'failed', 'unknown']);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The part of a record the modules read: `undefined` when the value is not a record for `recordId` and
 * `approvalId`, and `no_outcome` when it states no outcome.
 */
export function recordedOf(
  value: unknown,
  recordId: string,
  approvalId: string
): Extract<ActionOutcome, { status: 'recorded' | 'unavailable' }> | undefined {
  const body = isObject(value) && isObject(value.data) ? value.data : value;
  if (!isObject(body) || body.id !== recordId || typeof body.ts !== 'string') return undefined;
  // A record that names another approval is not this approval's outcome.
  if (body.approval_id !== undefined && body.approval_id !== approvalId) return undefined;
  // A record with no `outcome` (optional on a Record) states nothing: not an `unknown` result, which is a stated one.
  if (body.outcome === undefined) return { status: 'unavailable', reason: 'no_outcome', recordId };
  if (!isObject(body.outcome)) return undefined;
  const status = body.outcome.status;
  if (typeof status !== 'string' || !RESULTS.has(status)) return undefined;
  return {
    status: 'recorded',
    recordId,
    result: status as ActionOutcomeResult,
    recordedAt: body.ts,
  };
}
