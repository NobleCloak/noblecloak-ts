/**
 * Which spending limits a request's call would pass, shown above the decision buttons: the limit, by how much where
 * the reader is told, and when it resets.
 */
import { overLimitsOf } from '../approvals-over-limits.js';
import { formatMoney } from '../money.js';
import { escapeInvisible } from './format-json.js';
import type { Translate } from './labels.js';
import { Time } from './raw-approval.js';

export function OverLimits({
  approval,
  t,
}: {
  readonly approval: { readonly state: string; readonly over_limits?: unknown };
  readonly t: Translate;
}) {
  const over = overLimitsOf(approval);
  if (over === undefined) return null;
  return (
    <section className="nc-over-limits">
      <h4>{t('overLimitHeading')}</h4>
      <ul>
        {over.limits.map((limit) => (
          <li key={limit.policyId}>
            <p>
              <bdi>
                {t(limit.total === 'each' ? 'overLimitEach' : 'overLimitTogether', {
                  name: escapeInvisible(limit.name),
                  amount: formatMoney(limit.amount, limit.currency),
                  period: t(limit.per === 'day' ? 'overLimitDay' : 'overLimitMonth'),
                })}
              </bdi>
            </p>
            {limit.overBy === undefined ? null : (
              <p>{t('overLimitBy', { amount: formatMoney(limit.overBy, limit.currency) })}</p>
            )}
            <p className="nc-muted">
              {t('overLimitResets')} <Time value={limit.resetsAt} t={t} />
            </p>
          </li>
        ))}
      </ul>
      {over.unread === 0 ? null : <p role="alert">{t('overLimitUnread')}</p>}
      {approval.state === 'pending' ? <p>{t('overLimitApproving')}</p> : null}
    </section>
  );
}
