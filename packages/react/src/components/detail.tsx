import { useEffect, useMemo, useState } from 'react';
import type { ReactNode, Ref } from 'react';

import type {
  ApprovalDetailState,
  ApprovalSummary,
  ApprovalsController,
} from '../approvals-types.js';
import { malformed } from '../approvals-errors.js';
import { readProposal } from '../approvals-proposal.js';
import { requirementsOf } from '../approvals-requirements.js';
import type { ApprovalRequirementView } from '../approvals-requirements.js';
import { Actions } from './actions.js';
import { CallView, callIsWhole, formatCall } from './call-view.js';
import { ErrorMessage, errorText } from './error-message.js';
import type { Translate } from './labels.js';
import { escapeInvisible } from './format-json.js';
import { ProposalSection } from './proposal.js';
import { Fact, Facts, Time } from './raw-approval.js';
import { OverLimits } from './over-limits.js';
import { ViewNotes, hasArgumentsView } from './view-notes.js';
import { requestTitle } from './request-title.js';
import { Safe } from './safe.js';
import { useNc } from './slots.js';
import { UndoLine } from './undo-line.js';
import { principalText } from './words.js';

export interface DetailProps {
  readonly detail: ApprovalDetailState;
  /** What the detail itself calls: the retry of a failed read. */
  readonly controller: Pick<ApprovalsController, 'retryDetail'>;
  /**
   * What decides the request. Without it the detail is read-only: no Approve, no Deny. `<Approvals />` passes
   * its controller; `<ApprovalRequest />` passes none.
   */
  readonly decide?: Pick<ApprovalsController, 'approve' | 'deny' | 'resolving'>;
  readonly t: Translate;
  readonly headingId: string;
  readonly headingRef: Ref<HTMLHeadingElement>;
  /** Without it the detail shows no Close button (a request shown on its own page has nothing to close back to). */
  readonly onClose?: () => void;
  readonly reason: string;
  readonly onReasonChange: (reason: string) => void;
  readonly onSignIn: () => void;
  readonly onCopyResult: (copied: boolean) => void;
  readonly onResolved: (id: string, decision: 'approved' | 'denied') => void;
  /** Opens another approval: the original of an undo. Without it that one is named by its id. */
  readonly onOpenApproval?: ((id: string) => void) | undefined;
}

/**
 * States in which an approval is spent. Its detail shows the arguments the service kept (contract rev 23), and without
 * any it is digest-only. `approved` is not one: the call may still run.
 */
export const FINAL_STATES: ReadonlySet<string> = new Set([
  'consumed',
  'rejected',
  'expired',
  'withdrawn',
]);

/**
 * The seconds until the store retries. The store reports `retryingInMs` once, when it enters the state, so
 * the deadline is taken then and the text counts down from it each second, to "Trying again now…" at zero.
 * `since` is the detail object: a fresh one (a new retry) restarts the count.
 */
export function RetryCountdown({
  retryingInMs,
  since,
  t,
}: {
  readonly retryingInMs: number;
  readonly since: ApprovalDetailState;
  readonly t: Translate;
}) {
  const [deadline, setDeadline] = useState(() => Date.now() + retryingInMs);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setDeadline(Date.now() + retryingInMs);
    setNow(Date.now());
  }, [retryingInMs, since]);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return <p>{seconds === 0 ? t('detailRetryingNow') : t('detailRetryCountdown', { seconds })}</p>;
}

/**
 * The requirements of the approval, one item each. Absent when the read carries none that can be read. A requirement
 * that is not met reads "Pending" while the approval is open and "Not met" once it is consumed, rejected, expired or
 * withdrawn.
 */
function Requirements({
  approval,
  t,
}: {
  readonly approval: ApprovalSummary;
  readonly t: Translate;
}) {
  const requirements = requirementsOf(approval);
  if (requirements === undefined) return null;
  const met = requirements.filter((requirement) => requirement.met).length;
  return (
    <section className="nc-requirements">
      <h4>{t('requirementsHeading')}</h4>
      <p>{t('requirementsMet', { met, total: requirements.length })}</p>
      <ul>
        {requirements.map((requirement) => (
          <li key={requirement.id}>
            <strong>
              {requirement.met
                ? t('requirementMet')
                : FINAL_STATES.has(approval.state)
                  ? t('requirementNotMet')
                  : t('requirementPending')}
            </strong>{' '}
            <bdi>{approversText(requirement, t)}</bdi>
            {requirement.needed > 1 ? (
              <> ({t('requirementNeeded', { count: requirement.needed })})</>
            ) : null}
            {requirement.eligibleCount === undefined ? null : (
              <> ({t('requirementEligible', { count: requirement.eligibleCount })})</>
            )}
            {requirement.excludesRequester ? <p>{t('requirementExcludesRequester')}</p> : null}
            {requirement.approvals.map((entry, index) => (
              <p key={`${String(index)}-${entry.at}`}>
                <bdi>
                  {t(
                    requirement.met
                      ? entry.basis === 'break_glass'
                        ? 'requirementMetByBreakGlass'
                        : 'requirementMetBy'
                      : entry.basis === 'break_glass'
                        ? 'requirementApprovedByBreakGlass'
                        : 'requirementApprovedBy',
                    {
                      by: escapeInvisible(principalText(entry.by)),
                    }
                  )}
                </bdi>
                {entry.at === '' ? null : (
                  <>
                    {' '}
                    <Time value={entry.at} t={t} />
                  </>
                )}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Who may satisfy a requirement: its approver entries, or the organisation's administrators when it has none. */
function approversText(requirement: ApprovalRequirementView, t: Translate): string {
  const who =
    requirement.approvers.length === 0
      ? t('requirementAdmins')
      : requirement.approvers
          .map((approver) =>
            t(approver.kind === 'role' ? 'requirementRoleApprover' : 'requirementUserApprover', {
              id: escapeInvisible(approver.id),
            })
          )
          .join(', ');
  return t('requirementWho', { approvers: who });
}

function History({ approval, t }: { readonly approval: ApprovalSummary; readonly t: Translate }) {
  const history = approval.resolution_history;
  if (history === undefined || history.length === 0) return null;
  return (
    <section>
      <h4>{t('historyHeading')}</h4>
      <ol>
        {history.map((entry, index) => (
          <li key={`${String(index)}-${entry.at}`}>
            <bdi>
              {t('historyEntry', {
                resolution: escapeInvisible(entry.resolution),
                by: escapeInvisible(principalText(entry.by)),
              })}
            </bdi>{' '}
            <Time value={entry.at} t={t} />
            {entry.reason === undefined || entry.reason === '' ? null : (
              <p>
                <Safe>{entry.reason}</Safe>
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Outcome({ approval, t }: { readonly approval: ApprovalSummary; readonly t: Translate }) {
  return (
    <dl className="nc-facts">
      <Fact term={t('factState')}>
        <Safe>{approval.state}</Safe>
      </Fact>
      <Fact term={t('factOutcome')}>
        <Safe>{approval.resolution ?? approval.state}</Safe>
      </Fact>
      {approval.approver === undefined ? null : (
        <Fact term={t('factDecidedBy')}>
          <Safe>{principalText(approval.approver)}</Safe>
        </Fact>
      )}
      {approval.resolved_at === undefined || approval.resolved_at === null ? null : (
        <Fact term={t('factDecidedAt')}>
          <Time value={approval.resolved_at} t={t} />
        </Fact>
      )}
    </dl>
  );
}

/** The open detail: a heading that takes focus, then the content for the detail's status. */
export function Detail({
  detail,
  controller,
  decide,
  t,
  headingId,
  headingRef,
  onClose,
  reason,
  onReasonChange,
  onSignIn,
  onCopyResult,
  onResolved,
  onOpenApproval,
}: DetailProps) {
  const { Alert, Button, Card } = useNc();
  const approval = 'approval' in detail ? detail.approval : undefined;
  // Local view state, one per open detail (`Approvals` keys this component by the id). Whether the whole call
  // is on screen is decided here, so the call it shows and the actions it enables read the same result.
  const [showAll, setShowAll] = useState(false);
  const detailArguments = 'arguments' in detail ? detail.arguments : undefined;
  const argumentsSource = 'argumentsSource' in detail ? detail.argumentsSource : undefined;
  const shown = useMemo(
    () => formatCall(detailArguments, showAll, t, argumentsSource),
    [detailArguments, argumentsSource, showAll, t]
  );
  // Whether the call could be shown whole at all (Show all pressed): a cut first view does not make the summary
  // disagree with the call, but a repeated key, a too-large or an inexact call does, whatever is pressed.
  const callCanBeWhole = useMemo(
    () => callIsWhole(showAll ? shown : formatCall(detailArguments, true, t, argumentsSource)),
    [detailArguments, argumentsSource, showAll, shown, t]
  );
  // A policy-set proposal is read from the call and the preview the single read served; any other approval is not.
  const proposal = useMemo(
    () =>
      approval === undefined
        ? undefined
        : readProposal(approval.tool_ref, detailArguments, approval.preview),
    [approval, detailArguments]
  );
  // The digest the person has been looking at. A later digest means the request changed under them: they are
  // told, and Approve and Deny stay off until they acknowledge it, so no decision rides on a glance at the old one.
  const [reviewedDigest, setReviewedDigest] = useState<string | undefined>(undefined);
  const currentDigest = approval?.action_digest;
  if (reviewedDigest === undefined && currentDigest !== undefined) setReviewedDigest(currentDigest);
  const digestChanged =
    reviewedDigest !== undefined && currentDigest !== undefined && currentDigest !== reviewedDigest;
  const heading = approval === undefined ? t('detailHeadingFallback') : requestTitle(approval, t);
  // A policy-set proposal's call can be collapsed under its summary, but it is open: the summary reads only some
  // members of the call (a policy's rules, approvers and exclusions, its kind, a rationale and anything a later
  // revision adds are not in it), so nothing is hidden unless the approver closes it. The wrapper is there for
  // every state of the call (whole, cut, repeated key), so pressing "Show all" does not move the call to another
  // parent and lose the focus with it.
  const foldCall = proposal?.status === 'ok' && detailArguments !== undefined;

  let body: ReactNode = null;
  switch (detail.status) {
    case 'loading':
      body = (
        <p role="status" aria-busy="true">
          {t('detailLoading')}
        </p>
      );
      break;
    case 'not_found':
      body = <p>{t('detailNotFound')}</p>;
      break;
    case 'unavailable':
      body = (
        <div>
          <p role="alert">{t('detailUnavailable')}</p>
          {detail.retryingInMs === undefined ? null : (
            <RetryCountdown retryingInMs={detail.retryingInMs} since={detail} t={t} />
          )}
          {detail.error.requestId === undefined ? null : (
            <p className="nc-muted">
              {t('requestId', { requestId: escapeInvisible(detail.error.requestId) })}
            </p>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              controller.retryDetail();
            }}
          >
            {t('detailRetryNow')}
          </Button>
        </div>
      );
      break;
    case 'forbidden':
      body = (
        <div role="alert">
          <p>{t('detailForbidden')}</p>
          {detail.error.requestId === undefined ? null : (
            <p className="nc-muted">
              {t('requestId', { requestId: escapeInvisible(detail.error.requestId) })}
            </p>
          )}
        </div>
      );
      break;
    case 'unauthorized':
      body = <ErrorMessage error={detail.error} t={t} onSignIn={onSignIn} />;
      break;
    case 'error':
      body = (
        <div>
          <ErrorMessage error={detail.error} t={t} onSignIn={onSignIn} />
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              controller.retryDetail();
            }}
          >
            {t('detailRetryNow')}
          </Button>
        </div>
      );
      break;
    case 'refreshing':
    case 'loaded':
    case 'resolved': {
      const resolved = detail.status === 'resolved';
      const phase = !resolved
        ? 'open'
        : FINAL_STATES.has(detail.approval.state)
          ? 'final'
          : 'unreturned';
      const callView = (
        <CallView
          arguments={detail.arguments}
          shown={shown}
          showAll={showAll}
          onShowAll={() => {
            setShowAll(true);
          }}
          digest={detail.approval.action_digest}
          phase={phase}
          {...(detail.approval.arguments_state === undefined
            ? {}
            : { argumentsState: detail.approval.arguments_state })}
          viewed={hasArgumentsView(detail.approval)}
          t={t}
          onCopyResult={onCopyResult}
        />
      );
      body = (
        <>
          {detail.status === 'refreshing' ? (
            <p role="status" aria-busy="true">
              {t('detailRefreshing')}
            </p>
          ) : null}
          {digestChanged && !resolved ? (
            <Alert variant="danger" role="alert" className="nc-error">
              <p>{t('errorConflict')}</p>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setReviewedDigest(currentDigest);
                }}
              >
                {t('digestChangedAcknowledge')}
              </Button>
            </Alert>
          ) : null}
          {proposal?.status === 'ok' && callCanBeWhole ? (
            <ProposalSection proposal={proposal.proposal} t={t} />
          ) : null}
          {proposal?.status === 'ok' && !callCanBeWhole ? <p>{t('proposalCallNotWhole')}</p> : null}
          {proposal?.status === 'unreadable' ? (
            <Alert variant="danger" role="alert" className="nc-error">
              <p>{errorText(malformed(200, 'a policy set'), t)}</p>
              <p>{t('proposalUnreadable')}</p>
            </Alert>
          ) : null}
          <Facts approval={detail.approval} t={t} />
          {resolved ? <Outcome approval={detail.approval} t={t} /> : null}
          {foldCall ? (
            <details className="nc-call-fold" open>
              <summary>
                {t(hasArgumentsView(detail.approval) ? 'callViewHeading' : 'callFullToggle')}
              </summary>
              {callView}
            </details>
          ) : (
            callView
          )}
          <ViewNotes approval={detail.approval} t={t} />
          <OverLimits approval={detail.approval} t={t} />
          <Requirements approval={detail.approval} t={t} />
          <History approval={detail.approval} t={t} />
          {resolved || decide === undefined ? null : (
            <Actions
              controller={decide}
              approval={detail.approval}
              title={requestTitle(detail.approval, t)}
              offReason={
                detail.status !== 'loaded'
                  ? undefined
                  : digestChanged
                    ? 'changed'
                    : !callIsWhole(shown)
                      ? 'call'
                      : undefined
              }
              enabled={detail.status === 'loaded' && callIsWhole(shown) && !digestChanged}
              t={t}
              reason={reason}
              onReasonChange={onReasonChange}
              onSignIn={onSignIn}
              onResolved={onResolved}
            />
          )}
        </>
      );
      break;
    }
  }

  return (
    <Card role="region" className="nc-detail" aria-labelledby={headingId}>
      <h3 id={headingId} ref={headingRef} tabIndex={-1}>
        <bdi>{heading}</bdi>
      </h3>
      {approval === undefined ? null : (
        <UndoLine approval={approval} t={t} onOpen={onOpenApproval} />
      )}
      {body}
      {onClose === undefined ? null : (
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('detailClose')}
        </Button>
      )}
    </Card>
  );
}
