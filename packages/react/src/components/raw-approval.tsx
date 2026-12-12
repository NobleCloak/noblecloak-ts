import type { ReactNode } from 'react';

import type { ApprovalSummary } from '../approvals-types.js';
import { formatTime } from './format.js';
import { escapeInvisible } from './format-json.js';
import type { Translate } from './labels.js';
import { Safe } from './safe.js';
import { levelWord, obligationWord, principalText } from './words.js';

export function Fact({ term, children }: { readonly term: string; readonly children: ReactNode }) {
  return (
    <div className="nc-fact">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * `policy` read as optional, so a row without one renders. Remove this helper and read `approval.policy`
 * directly once the generated client types make `policy` optional.
 */
export function optionalPolicy(
  approval: Omit<ApprovalSummary, 'policy'> & { readonly policy?: ApprovalSummary['policy'] }
): ApprovalSummary['policy'] | undefined {
  return approval.policy;
}

export function Time({ value, t }: { readonly value: string; readonly t: Translate }) {
  return <time dateTime={value}>{formatTime(value, t)}</time>;
}

/** What an approval says about itself, as text. It never reads `arguments`, `continuation` or `outcome_record_id`. */
export function Facts({
  approval,
  t,
}: {
  readonly approval: ApprovalSummary;
  readonly t: Translate;
}) {
  const { agent, run, waiting_on: waitingOn } = approval;
  const policy = optionalPolicy(approval);
  return (
    <dl className="nc-facts">
      <Fact term={t('factTool')}>
        <Safe>{approval.tool_ref}</Safe>
      </Fact>
      <Fact term={t('factLevel')}>{levelWord(approval.side_effect_level, t)}</Fact>
      <Fact term={t('factKind')}>{obligationWord(approval.obligation_kind, t)}</Fact>
      {approval.requester === undefined ? null : (
        <Fact term={t('factRequester')}>
          <Safe>{principalText(approval.requester)}</Safe>
        </Fact>
      )}
      {waitingOn === undefined ? null : (
        <Fact term={t('factWaitingOn')}>
          {String(waitingOn.count)}
          {waitingOn.principals === undefined || waitingOn.principals.length === 0 ? null : (
            <>
              {': '}
              <Safe>{waitingOn.principals.map(principalText).join(', ')}</Safe>
            </>
          )}
        </Fact>
      )}
      {agent === undefined ? null : (
        <Fact term={t('factAgent')}>
          <Safe>
            {principalText({
              id: agent.id,
              ...(agent.name === undefined ? {} : { display_name: agent.name }),
            })}
          </Safe>
          {agent.parent === undefined || agent.parent === null ? null : (
            <>
              {' ('}
              <bdi>{t('factAgentParent', { parent: escapeInvisible(agent.parent) })}</bdi>
              {')'}
            </>
          )}
        </Fact>
      )}
      {run === undefined ? null : (
        <Fact term={t('factRun')}>
          <Safe>{run.id}</Safe> (<bdi>{t('factRunKind', { kind: escapeInvisible(run.kind) })}</bdi>)
        </Fact>
      )}
      <Fact term={t('factScope')}>
        <Safe>{approval.scope_id}</Safe>
      </Fact>
      {policy === undefined ? null : (
        <Fact term={t('factPolicy')}>
          <Safe>{policy.id}</Safe> (
          <bdi>{t('factPolicyVersion', { version: escapeInvisible(String(policy.version)) })}</bdi>)
        </Fact>
      )}
      {approval.continuation_kind === undefined ? null : (
        <Fact term={t('factContinuation')}>
          <Safe>{approval.continuation_kind}</Safe>
        </Fact>
      )}
      <Fact term={t('factCreated')}>
        <Time value={approval.created_at} t={t} />
      </Fact>
      {approval.expires_at === undefined || approval.expires_at === null ? null : (
        <Fact term={t('factExpires')}>
          <Time value={approval.expires_at} t={t} />
        </Fact>
      )}
    </dl>
  );
}

/**
 * The raw approval, collapsed under "Show the raw approval": today's facts, with the ids, the scope, the run, the
 * policy, the continuation and the digest-bearing fields. The only place a card shows an id.
 */
export function RawApproval({
  approval,
  t,
}: {
  readonly approval: ApprovalSummary;
  readonly t: Translate;
}) {
  return (
    <details className="nc-raw">
      <summary>{t('rawShow')}</summary>
      <dl className="nc-facts">
        <Fact term={t('rawApprovalId')}>
          <Safe>{approval.id}</Safe>
        </Fact>
        <Fact term={t('rawDigest')}>
          <Safe>{approval.action_digest}</Safe>
        </Fact>
      </dl>
      <Facts approval={approval} t={t} />
    </details>
  );
}
