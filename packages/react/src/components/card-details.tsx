import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { requirementsOf } from '../approvals-requirements.js';
import type { ApprovalSummary } from '../approvals-types.js';
import { MAX_REF_CHARS, formatAge } from './format.js';
import { escapeInvisible } from './format-json.js';
import type { Translate } from './labels.js';
import { Fact, Time, optionalPolicy } from './raw-approval.js';
import { principalName, refPartText, requestVia, toolParts } from './request-title.js';
import { useNc } from './slots.js';
import { levelWord } from './words.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** When an approval expires, relative to `now`: "in 55 min", or "expired 3 h ago" once past. An unreadable time is empty. */
function expiryText(iso: string, now: number, t: Translate): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const left = at - now;
  if (left <= 0) return t('detailsExpired', { age: formatAge(iso, now, t) });
  if (left < MINUTE) return t('detailsExpiresSoon');
  if (left < HOUR) return t('detailsExpiresMinutes', { count: Math.floor(left / MINUTE) });
  if (left < DAY) return t('detailsExpiresHours', { count: Math.floor(left / HOUR) });
  return t('detailsExpiresDays', { count: Math.floor(left / DAY) });
}

/** The exact tool reference, parts quoted when they are not plain, so look-alike tools read differently. */
function exactTool(toolRef: string, t: Translate): string {
  const parts = toolParts(toolRef);
  if (parts.tool === '') return t('rowToolUnknown');
  const tool = refPartText(parts.tool, MAX_REF_CHARS, { tool: true });
  return parts.source === undefined
    ? tool
    : t('toolWithSource', { tool, source: refPartText(parts.source, MAX_REF_CHARS) });
}

/**
 * Who may approve, in words and without ids: roles by their key, listed people by count (the service sends their
 * ids and no names), the organisation's administrators when a requirement lists nobody. `undefined` when the read
 * carries no requirement.
 */
function approversText(approval: ApprovalSummary, t: Translate): string | undefined {
  const requirements = requirementsOf(approval);
  if (requirements === undefined) return undefined;
  const roles = new Set<string>();
  const people = new Set<string>();
  let admins = false;
  for (const requirement of requirements) {
    if (requirement.approvers.length === 0) admins = true;
    for (const approver of requirement.approvers) {
      (approver.kind === 'role' ? roles : people).add(approver.id);
    }
  }
  const phrases = [
    ...[...roles].map((role) => t('detailsApproverRole', { role: escapeInvisible(role) })),
    ...(people.size === 0 ? [] : [t('detailsApproverPeople', { count: people.size })]),
    ...(admins ? [t('requirementAdmins')] : []),
  ];
  return phrases.join(', ');
}

function Row({ term, children }: { readonly term: string; readonly children: ReactNode }) {
  return <Fact term={term}>{children}</Fact>;
}

export interface CardDetailsProps {
  readonly approval: ApprovalSummary;
  readonly t: Translate;
  readonly now: number;
  /** Called when the person opens the details (not when they hide them). */
  readonly onShow?: () => void;
  /** Shown at the end of the opened details: the raw approval. */
  readonly children?: ReactNode;
}

/**
 * "Show details" under a card: why the approval is needed, who can approve it, what kind it is, the exact tool, who
 * asked, when it expires and what has happened to it, as plain language. No id appears here: principals are names
 * ("Someone" when unnamed), the policy is "A policy (version N)". Opening it moves focus to its heading; closing
 * it returns focus to the toggle.
 */
export function CardDetails({ approval, t, now, onShow, children }: CardDetailsProps) {
  const { Button } = useNc();
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const regionId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Focus moves only after the person acted, never on the first render.
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    (open ? headingRef : toggleRef).current?.focus();
  }, [open]);

  const policy = optionalPolicy(approval);
  const via = requestVia(approval, t);
  const approvers = approversText(approval, t);
  const waiting = approval.waiting_on;
  const history = approval.resolution_history ?? [];

  return (
    <div className="nc-card-details">
      <Button
        type="button"
        variant="secondary"
        ref={toggleRef}
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => {
          acted.current = true;
          if (!open) onShow?.();
          setOpen(!open);
        }}
      >
        {t(open ? 'cardHideDetails' : 'cardShowDetails')}
      </Button>
      <div
        id={regionId}
        hidden={!open}
        role={open ? 'region' : undefined}
        aria-labelledby={headingId}
      >
        {open ? (
          <>
            <h4 id={headingId} ref={headingRef} tabIndex={-1}>
              {t('detailsHeading')}
            </h4>
            <dl className="nc-facts">
              {policy === undefined ? null : (
                <Row term={t('detailsWhy')}>
                  <bdi>
                    {t('detailsPolicyUnnamed', {
                      version: escapeInvisible(String(policy.version)),
                    })}
                  </bdi>
                </Row>
              )}
              {approvers === undefined && waiting === undefined ? null : (
                <Row term={t('detailsWhoCanApprove')}>
                  {approvers === undefined ? null : <bdi>{approvers}</bdi>}
                  {waiting === undefined ? null : (
                    <p>
                      <bdi>
                        {waiting.principals === undefined || waiting.principals.length === 0
                          ? null
                          : `${waiting.principals.map((who) => principalName(who, t)).join(', ')}; `}
                        {t('detailsWaitingOnCount', { count: waiting.count })}
                      </bdi>
                    </p>
                  )}
                </Row>
              )}
              <Row term={t('detailsKind')}>{levelWord(approval.side_effect_level, t)}</Row>
              <Row term={t('detailsTool')}>
                <code>
                  <bdi>{exactTool(approval.tool_ref, t)}</bdi>
                </code>
              </Row>
              {approval.requester === undefined && via === undefined ? null : (
                <Row term={t('detailsRequestedBy')}>
                  <bdi>{principalName(approval.requester, t)}</bdi>
                  {via === undefined ? null : (
                    <>
                      {' '}
                      <bdi>{via}</bdi>
                    </>
                  )}
                </Row>
              )}
              {approval.expires_at === undefined || approval.expires_at === null ? null : (
                <Row term={t('detailsExpires')}>
                  <time dateTime={approval.expires_at}>
                    {expiryText(approval.expires_at, now, t)}
                  </time>
                </Row>
              )}
            </dl>
            {history.length === 0 ? null : (
              <section>
                <h5>{t('detailsHistory')}</h5>
                <ol>
                  {history.map((entry, index) => (
                    <li key={`${String(index)}-${entry.at}`}>
                      <bdi>
                        {t('historyEntry', {
                          resolution: escapeInvisible(entry.resolution),
                          by: principalName(entry.by, t),
                        })}
                      </bdi>{' '}
                      <Time value={entry.at} t={t} />
                      {entry.reason === undefined || entry.reason === '' ? null : (
                        <p>
                          <bdi>{escapeInvisible(entry.reason)}</bdi>
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {children}
          </>
        ) : null}
      </div>
    </div>
  );
}
