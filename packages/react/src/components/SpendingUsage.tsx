/**
 * What a published spending limit has used in its current period, and when that resets, in the limit's time zone. A
 * shared total is read when the row is shown; the callers of an `each` limit are read only when they are opened.
 * A reader the service refuses (403: it is an administrator's) is shown nothing.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { formatMoney } from '../money.js';
import type {
  PermissionsError,
  PoliciesController,
  PolicySubject,
  SpendingUsage as Usage,
} from '../permissions-types.js';
import { escapeInvisible } from './format-json.js';
import type { PermissionsTranslate } from './permissions-labels.js';
import { permissionsErrorText } from './permissions-parts.js';
import { useNc } from './slots.js';

/** An instant as that zone's clock shows it; a value or a zone the runtime cannot read is shown as sent. */
export function zonedTime(instant: string, timeZone: string): string {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return escapeInvisible(instant);
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(at);
  } catch {
    return escapeInvisible(instant);
  }
}

export function SpendingUsage({
  controller,
  policyId,
  total,
  timeZone,
  t,
  subjectText,
}: {
  readonly controller: PoliciesController;
  readonly policyId: string;
  readonly total: 'each' | 'together';
  readonly timeZone: string;
  readonly t: PermissionsTranslate;
  readonly subjectText: (subject: PolicySubject) => string;
}) {
  const { Button } = useNc();
  const [usage, setUsage] = useState<Usage | undefined>(undefined);
  const [failure, setFailure] = useState<PermissionsError | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const spendingUsage = controller.spendingUsage;
  /** Only the newest read is shown. */
  const reads = useRef(0);

  const load = useCallback(
    async (before?: Usage): Promise<void> => {
      reads.current += 1;
      const mine = reads.current;
      const result = await spendingUsage(policyId, before?.next);
      if (mine !== reads.current) return;
      if (!result.ok) {
        setFailure(result.error);
        return;
      }
      setFailure(undefined);
      setUsage(
        before === undefined
          ? result.usage
          : { ...result.usage, callers: [...before.callers, ...result.usage.callers] }
      );
    },
    [spendingUsage, policyId]
  );

  useEffect(() => {
    if (total === 'together') void load();
  }, [total, load]);

  if (failure?.kind === 'forbidden') return null;
  const zone = escapeInvisible(timeZone);
  const resets = (read: Usage): string =>
    t('usageResets', { time: zonedTime(read.resetsAt, timeZone), zone });
  return (
    <div className="nc-perm-usage">
      {total === 'each' ? (
        <Button
          type="button"
          variant="link"
          aria-expanded={open}
          onClick={() => {
            if (!open) void load();
            setOpen(!open);
          }}
        >
          {t(open ? 'usageHideCallers' : 'usageShowCallers')}
        </Button>
      ) : null}
      {failure === undefined ? null : (
        <>
          <p role="status">
            {t('usageFailed')} {permissionsErrorText(failure, t)}
          </p>
          <Button type="button" variant="secondary" onClick={() => void load()}>
            {t('usageRetry')}
          </Button>
        </>
      )}
      {usage?.total !== total ? null : total === 'together' ? (
        <p>
          {t('usageShared', {
            amount: formatMoney(usage.spent ?? 0, usage.limit.currency),
          })}{' '}
          {resets(usage)}
        </p>
      ) : open ? (
        <>
          <p>{resets(usage)}</p>
          {usage.callers.length === 0 ? (
            <p className="nc-muted">{t('usageNobody')}</p>
          ) : (
            <ul className="nc-perm-list">
              {usage.callers.map((row) => (
                <li key={`${row.caller.type}:${row.caller.id ?? ''}`}>
                  {t('usageCaller', {
                    caller: subjectText(row.caller),
                    amount: formatMoney(row.spent, usage.limit.currency),
                  })}
                </li>
              ))}
            </ul>
          )}
          {usage.next === undefined ? null : (
            <Button type="button" variant="secondary" onClick={() => void load(usage)}>
              {t('usageMore')}
            </Button>
          )}
        </>
      ) : null}
    </div>
  );
}
