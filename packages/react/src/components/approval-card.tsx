import { useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import type {
  ApprovalDetailState,
  ApprovalSummary,
  ApprovalsController,
  ApprovalsError,
  ResolveResult,
} from '../approvals-types.js';
import { malformed } from '../approvals-errors.js';
import { readProposal } from '../approvals-proposal.js';
import { Actions } from './actions.js';
import { callIsWhole, formatCall } from './call-view.js';
import { CardContent, cardView } from './card-content.js';
import { CardDetails } from './card-details.js';
import { FINAL_STATES } from './detail.js';
import { ErrorMessage, errorText } from './error-message.js';
import { clipText, formatAge } from './format.js';
import type { Translate } from './labels.js';
import { ProposalSection } from './proposal.js';
import { RawApproval } from './raw-approval.js';
import { OutcomeLine } from './outcome-line.js';
import { OverLimits } from './over-limits.js';
import { ViewNotes, hasArgumentsView } from './view-notes.js';
import { escapeInvisible } from './format-json.js';
import { principalName, requestTitle, requestVia } from './request-title.js';
import { Safe } from './safe.js';
import { useNc } from './slots.js';
import { UndoLine } from './undo-line.js';
import { Withdraw } from './withdraw.js';
import { levelWord } from './words.js';

/** `decide`: the person may approve or deny on the card. `watch` and `history`: the card shows, and decides nothing. */
export type ApprovalCardMode = 'decide' | 'watch' | 'history';

export interface ApprovalCardProps {
  /** The row as the list holds it. Its `action_digest` is compared with the card's read: a later one turns Approve off. */
  readonly approval: ApprovalSummary;
  readonly controller: ApprovalsController;
  readonly t: Translate;
  readonly now: number;
  readonly mode: ApprovalCardMode;
  /**
   * Called with the id when the person opens the card's full call, shows its details or starts a decision on it, so the
   * list can make it the focused card. Called in `decide` mode only. Without it, a controller that predates cards is
   * asked `openDetail` directly.
   */
  readonly onFocus?: (id: string) => void;
  /** Given, the card offers Close (it is the focused card), which calls this. */
  readonly onClose?: () => void;
  readonly onSignIn?: () => void;
  readonly onResolved?: (id: string, decision: 'approved' | 'denied') => void;
  /** Opens the original of an undo, by its id. Without it the original is named by its id. */
  readonly onOpenOriginal?: (id: string) => void;
  /**
   * Given, a pending `watch` card of a controller that has `withdraw` offers Withdraw. Called as the request is
   * sent, with the card's title; what it returns hears the answer.
   */
  readonly onWithdraw?: (id: string, title: string) => (result: ResolveResult) => void;
  /** Why this request's last withdrawal did not get through, where it can be tried again. */
  readonly withdrawFailure?: ApprovalsError | undefined;
  /** Whether the card has come into view: a History card reads its outcome record only then. */
  readonly inView?: boolean;
}

const noop = (): void => undefined;

/** How a decided request ended, and who decided it by name ("Someone" when unnamed): the History card says it. */
function outcomeText(approval: ApprovalSummary, t: Translate): string {
  const resolution = escapeInvisible(approval.resolution ?? approval.state);
  return approval.approver === undefined
    ? t('rowDecidedNobody', { resolution })
    : t('rowDecidedBy', { resolution, name: principalName(approval.approver, t) });
}

/**
 * The card's single read: its entry in `details`; failing that, the open detail when it is this approval. That is the
 * only read a controller that predates cards (no `readCard`) has, and the one a request opened from a link has before
 * its card's own read lands.
 */
function cardRead(controller: ApprovalsController, id: string): ApprovalDetailState | undefined {
  const own = controller.readCard === undefined ? undefined : controller.details?.get(id);
  if (own !== undefined) return own;
  return controller.detail?.id === id ? controller.detail : undefined;
}

/**
 * One approval as a summary card: the sentence as its heading, the exact tool reference under it, via, age and the
 * level as a pill, the call's content as fields, and, in `decide` mode, the reason, Approve and Deny. Approve is on
 * only when the card's read is `loaded` and pending, the whole call is on screen and its digest is the one the row
 * lists and the person has seen; `delete` and `admin` keep the confirm step of `Actions`. No id is shown.
 */
export function ApprovalCard({
  approval: row,
  controller,
  t,
  now,
  mode,
  onFocus,
  onClose,
  onSignIn = noop,
  onResolved = noop,
  onOpenOriginal,
  onWithdraw,
  withdrawFailure,
  inView = false,
}: ApprovalCardProps) {
  const { Alert, Button, Card } = useNc();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Only a card that can be decided takes focus. A "Waiting on others" or History card never becomes the open detail:
  // on another tab it would be shown as the focused request, with Approve and Deny, which it is not the person's to use.
  const focus = (): void => {
    if (mode === 'decide') onFocus?.(row.id);
  };
  const [reason, setReason] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const read = cardRead(controller, row.id);
  const readApproval = read !== undefined && 'approval' in read ? read.approval : undefined;
  const args = read !== undefined && 'arguments' in read ? read.arguments : undefined;
  const source = read !== undefined && 'argumentsSource' in read ? read.argumentsSource : undefined;
  const view = useMemo(
    () => cardView(args, source, expanded, showAll, t),
    [args, source, expanded, showAll, t]
  );
  // The digest the person has been looking at, as in the detail: a later read of the card means the request changed
  // under them, and Approve and Deny stay off until they acknowledge it.
  const [reviewedDigest, setReviewedDigest] = useState<string | undefined>(undefined);
  const currentDigest = readApproval?.action_digest;
  if (reviewedDigest === undefined && currentDigest !== undefined) setReviewedDigest(currentDigest);
  // The row moved past the card's read (a stream event, a re-list): the card is re-read; until then it is stale.
  const rowAhead = currentDigest !== undefined && row.action_digest !== currentDigest;
  const digestChanged =
    rowAhead ||
    (reviewedDigest !== undefined &&
      currentDigest !== undefined &&
      currentDigest !== reviewedDigest);

  const shown = readApproval ?? row;
  const title = requestTitle(shown, t);
  const via = requestVia(shown, t);
  const level = shown.side_effect_level;
  const deciding = mode === 'decide';
  // A list row and the card's read can be of different ages: a use seen by either has happened.
  const used = [readApproval, row].find((a) => a?.state === 'consumed');
  const called =
    used === undefined
      ? shown
      : {
          ...used,
          outcome_record_id: used.outcome_record_id ?? row.outcome_record_id ?? null,
        };
  // A retry asks again where the read shown came from: the card's own read, or the open detail it fell back to.
  const readIsCards =
    controller.readCard !== undefined && controller.details?.get(row.id) !== undefined;
  const retry = (): void => {
    if (readIsCards) controller.retryCard?.(row.id);
    else controller.retryDetail();
  };

  // A policy-set proposal is read from the call and the preview the card's read served; any other approval is not.
  const proposal = useMemo(
    () =>
      readApproval === undefined
        ? undefined
        : readProposal(readApproval.tool_ref, args, readApproval.preview),
    [readApproval, args]
  );
  // The summary of a proposal is shown only when its call could be shown whole: a repeated key, a call too large or
  // an inexact number would make the summary disagree with the call.
  const proposalWhole = useMemo(
    () => proposal?.status === 'ok' && callIsWhole(formatCall(args, true, t, source)),
    [proposal, args, source, t]
  );

  let body: ReactNode;
  switch (read?.status) {
    case undefined:
      // A controller that predates cards reads one approval at a time, as its open detail: a card that can be decided
      // asks for it. A watch or History card never opens the detail, so on such a controller it shows its header only.
      body =
        controller.readCard === undefined ? (
          !deciding ? null : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (onFocus === undefined) controller.openDetail(row.id);
                else onFocus(row.id);
              }}
            >
              {t('cardShowDetails')}
            </Button>
          )
        ) : (
          <p role="status" aria-busy="true">
            {t('cardLoadingContent')}
          </p>
        );
      break;
    case 'loading':
      body = (
        <p role="status" aria-busy="true">
          {t('cardLoadingContent')}
        </p>
      );
      break;
    case 'not_found':
      body = <p>{t('detailNotFound')}</p>;
      break;
    case 'forbidden':
      body = <p role="alert">{t('detailForbidden')}</p>;
      break;
    case 'unauthorized':
      body = <ErrorMessage error={read.error} t={t} onSignIn={onSignIn} />;
      break;
    case 'unavailable':
    case 'error':
      body = (
        <div>
          {read.status === 'unavailable' ? (
            <p role="alert">{t('detailUnavailable')}</p>
          ) : (
            <ErrorMessage error={read.error} t={t} onSignIn={onSignIn} />
          )}
          <Button type="button" variant="secondary" onClick={retry}>
            {t('detailRetryNow')}
          </Button>
        </div>
      );
      break;
    case 'refreshing':
    case 'loaded':
    case 'resolved': {
      const resolved = read.status === 'resolved';
      const phase = !resolved
        ? 'open'
        : FINAL_STATES.has(read.approval.state)
          ? 'final'
          : 'unreturned';
      // Approve and Deny replace the fields' button only once everything the call holds is on screen.
      const showActions = deciding && !resolved && (view.whole || expanded);
      body = (
        <>
          {/* The row moved past the read: the store re-reads the card by itself, so the card says it is updating. A
              "Waiting on others" card says so too, so it does not go stale silently; a History card is decided. */}
          {rowAhead && mode !== 'history' && !resolved ? (
            <p role="status" aria-busy="true">
              {t('cardUpdating')}
            </p>
          ) : null}
          {digestChanged && !rowAhead && deciding && !resolved ? (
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
          <CardContent
            args={args}
            argumentsSource={source}
            argumentsState={read.approval.arguments_state}
            viewed={hasArgumentsView(read.approval)}
            phase={phase}
            t={t}
            expanded={expanded}
            onExpand={() => {
              setExpanded(true);
              focus();
            }}
            showAll={showAll}
            onShowAll={() => {
              setShowAll(true);
            }}
            expandLabel={deciding ? 'cardReadFullToApprove' : 'callShowAll'}
          />
          <ViewNotes approval={read.approval} t={t} />
          <OverLimits approval={read.approval} t={t} />
          {showActions ? (
            <Actions
              controller={controller}
              approval={read.approval}
              title={title}
              offReason={
                read.status !== 'loaded'
                  ? undefined
                  : digestChanged
                    ? 'changed'
                    : !view.whole
                      ? 'call'
                      : undefined
              }
              enabled={read.status === 'loaded' && view.whole && !digestChanged}
              t={t}
              reason={reason}
              onReasonChange={setReason}
              onSignIn={onSignIn}
              onResolved={onResolved}
              onStart={focus}
            />
          ) : null}
          {proposal?.status === 'unreadable' ? (
            <Alert variant="danger" role="alert" className="nc-error">
              <p>{errorText(malformed(200, 'a policy set'), t)}</p>
              <p>{t('proposalUnreadable')}</p>
            </Alert>
          ) : null}
          <CardDetails approval={read.approval} t={t} now={now} onShow={focus}>
            {proposal?.status !== 'ok' ? null : proposalWhole ? (
              <ProposalSection proposal={proposal.proposal} t={t} />
            ) : (
              <p>{t('proposalCallNotWhole')}</p>
            )}
            <RawApproval approval={read.approval} t={t} />
          </CardDetails>
        </>
      );
      break;
    }
  }

  return (
    <Card className="nc-approval-card" role="article" aria-labelledby={headingId}>
      {/* Focus target: after a decision, `Approvals` moves focus to the next card's heading. */}
      <h3 id={headingId} ref={headingRef} tabIndex={-1} data-nc-approval={row.id}>
        <bdi>{title}</bdi>
      </h3>
      {/* The whole reference, so two tools that read alike (`issue_refund`, `issue-refund`) are told apart on the card
          that can be approved: the sentence puts both in the same words. A tool reference is not an id. */}
      <code className="nc-muted nc-row-ref">
        <Safe>{clipText(shown.tool_ref)}</Safe>
      </code>
      <p className="nc-muted nc-card-meta">
        {via === undefined ? null : (
          <>
            <bdi>{via}</bdi>
            {' · '}
          </>
        )}
        {formatAge(shown.created_at, now, t)}
        {' · '}
        <span className="nc-pill" data-level={level}>
          {t('pillLevel', { level: levelWord(level, t) })}
        </span>
      </p>
      <UndoLine approval={shown} t={t} onOpen={onOpenOriginal} />
      {mode === 'history' ? (
        <>
          <p className="nc-card-outcome">
            <bdi>{outcomeText(shown, t)}</bdi>
          </p>
          <OutcomeLine approval={called} controller={controller} t={t} inView={inView} />
        </>
      ) : null}
      {body}
      {mode === 'watch' &&
      controller.withdraw !== undefined &&
      onWithdraw !== undefined &&
      shown.state === 'pending' &&
      row.state === 'pending' ? (
        <Withdraw
          controller={controller}
          id={row.id}
          title={title}
          t={t}
          onSignIn={onSignIn}
          onSend={() => onWithdraw(row.id, title)}
          failure={withdrawFailure}
          // The buttons are off: the card's heading holds the focus while the request is out.
          onAway={() => {
            headingRef.current?.focus();
          }}
        />
      ) : null}
      {onClose === undefined ? null : (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            onClose();
            // The button leaves with the focus: the card's heading takes it.
            headingRef.current?.focus();
          }}
        >
          {t('focusedClose')}
        </Button>
      )}
    </Card>
  );
}
