import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { batchBlock, type BatchBlock } from '../approvals-batch.js';
import { overLimitsOf } from '../approvals-over-limits.js';
import type {
  ApprovalOutcome,
  ApprovalSummary,
  ApprovalsController,
  ApprovalsError,
  ResolveResult,
} from '../approvals-types.js';
import { reportFault } from '../fault.js';
import { RenderBoundary } from './boundary.js';
import { CardList } from './card-list.js';
import { errorText } from './error-message.js';
import { escapeInvisible } from './format-json.js';
import { FocusedRequest } from './focused-request.js';
import { createTranslate } from './labels.js';
import type { ApprovalsLabelKey, ApprovalsLabels, Translate } from './labels.js';
import { BatchBar } from './batch.js';
import { outcomeSentence } from './outcome-line.js';
import { requestTitle } from './request-title.js';
import { useNc, WithComponents } from './slots.js';
import type { ModuleComponents } from './slots.js';
import { isRefusal } from './withdraw.js';

export interface ApprovalsProps {
  /** What `useApprovals` returns (or any object of the same shape). */
  readonly controller: ApprovalsController;
  readonly className?: string;
  /** Replaces any of the component's strings. A value may hold `{name}` placeholders, as the default does. */
  readonly labels?: ApprovalsLabels;
  /** Called by "Sign in again" when the session has expired. Without it, that control refreshes the controller. */
  readonly onSignIn?: () => void;
  /**
   * Replaces any of the primitives the component renders, by role (`Button`, `Textarea`, `Checkbox`, `Alert`,
   * `Card`, `Tabs`), over any `NcProvider` around it. Shaped like `labels`: give only the roles to replace.
   */
  readonly components?: ModuleComponents;
}

/** How often the ages on the cards are recomputed. */
const CLOCK_MS = 30_000;

type View = 'mine' | 'others' | 'history';

/** How many outcomes of this session's approvals the live region keeps. */
const FOLLOWED_SHOWN = 3;

/** The outcome of a request approved here, once it is known. */
interface Followed {
  readonly id: string;
  /** What the request is, in words (`requestTitle`); empty when it was no longer to hand. */
  readonly title: string;
  readonly outcome: ApprovalOutcome;
}

/** Why the service would not withdraw a request, in words that name it. */
function refusalText(error: ApprovalsError, title: string, t: Translate): string {
  const values = { request: `\u2068${title}\u2069` };
  if (error.kind === 'forbidden') {
    return error.code === 'forbidden' ? t('withdrawForbidden', values) : errorText(error, t);
  }
  if (error.kind !== 'conflict') return errorText(error, t);
  if (error.code === 'already_resolved') return t('withdrawAnswered', values);
  if (error.code === 'obligation_consumed') return t('withdrawUsed', values);
  if (error.code === 'obligation_expired') return t('withdrawExpired', values);
  return errorText(error, t);
}

/** The live region: the count in words, then the message of the last action and the outcomes that followed. */
function Live({
  controller,
  t,
  message,
  followed,
}: {
  readonly controller: ApprovalsController;
  readonly t: Translate;
  readonly message: string;
  readonly followed: readonly Followed[];
}) {
  const count = controller.approvals.length;
  const countText =
    controller.status !== 'ready'
      ? ''
      : count === 0
        ? t('queueEmpty')
        : count === 1
          ? t('countOne')
          : t('countMany', { count });
  return (
    <div role="status" className="nc-live">
      <p>{countText}</p>
      <p>{message}</p>
      {followed.map(({ id, title, outcome }) => (
        <p key={id}>
          {title === ''
            ? outcomeSentence(outcome, t)
            : t('followedOutcome', {
                request: `\u2068${title}\u2069`,
                outcome: outcomeSentence(outcome, t),
              })}
        </p>
      ))}
    </div>
  );
}

/** A tab's label with its count: the list's length, and `+` when the list has more than its first page. */
function tabLabel(
  t: Translate,
  key: ApprovalsLabelKey,
  count: number | undefined,
  truncated: boolean
): ReactNode {
  if (count === undefined) return t(key);
  return (
    <>
      {t(key)}{' '}
      <span className="nc-tab-count">{t(truncated ? 'tabCountMore' : 'tabCount', { count })}</span>
    </>
  );
}

function noBatchKey(
  block: BatchBlock
): 'rowNoBatchReadable' | 'rowNoBatchWithheld' | 'rowNoBatchUnknown' | 'rowNoBatchUnmatched' {
  if (block === 'unmatched') return 'rowNoBatchUnmatched';
  if (block === 'readable') return 'rowNoBatchReadable';
  if (block === 'withheld') return 'rowNoBatchWithheld';
  return 'rowNoBatchUnknown';
}

/**
 * The approvals in three tabs of full-width cards: Waiting for me (cards that can be decided), Waiting on others
 * (the requests the caller made, shown only when the controller has `loadOthers`; with `withdraw`, each can be taken
 * back) and History (the recently decided, shown only when it has `loadRecent`; a used approval says how its call
 * went). Each card's content is read as it nears the view. It renders the controller's snapshot and calls its
 * actions; it keeps only the tab shown, the requests chosen for "Approve selected", those decided or withdrawn here,
 * the live-region message with the outcomes that followed, why a withdrawal was refused or did not get through, and a
 * clock for the ages. The outcomes and why a withdrawal did not happen are cleared when `readCard` changes (another store).
 * Structure only: the look comes from `styles.css` and the host's
 * custom properties. Render `<Approvals/>` on the client only: the ages come from the clock.
 */
export function Approvals({ components, ...props }: ApprovalsProps) {
  return (
    <WithComponents components={components}>
      <ApprovalsView {...props} />
    </WithComponents>
  );
}

function ApprovalsView({ className, ...props }: Omit<ApprovalsProps, 'components'>) {
  // Everything that reads a label or the controller renders inside the boundary, so a failure there leaves the host.
  return (
    <div className={['nc-root', 'nc-approvals', className].filter(Boolean).join(' ')}>
      <RenderBoundary>
        <ApprovalsBody {...props} />
      </RenderBoundary>
    </div>
  );
}

function ApprovalsBody({
  controller,
  labels,
  onSignIn,
}: Omit<ApprovalsProps, 'components' | 'className'>) {
  const { Alert, Checkbox, Tabs } = useNc();
  const t = createTranslate(labels);
  const mineHeadingId = useId();
  const othersHeadingId = useId();
  const historyHeadingId = useId();
  const focusedHeadingId = useId();
  // The heading of the tab's panel shown (one panel is mounted at a time): where focus goes when nothing nearer stays.
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const items = useRef(new Map<string, HTMLLIElement>());
  // Seeded from the clock at first render; on a server the first ages can differ from the client's.
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState('');
  const [chosenView, setView] = useState<View>('mine');
  // The requests chosen for "Approve selected". Only the controller's own ids stay chosen.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  // The approvals decided here: their cards leave at once (the call is not shown again), whatever the controller still
  // holds, as the open detail did.
  const [decided, setDecided] = useState<ReadonlySet<string>>(() => new Set());
  const mine = controller.approvals.filter((approval) => !decided.has(approval.id));
  // The requests withdrawn here: their cards leave at once, whatever the controller still holds.
  const [withdrawn, setWithdrawn] = useState<ReadonlySet<string>>(() => new Set());
  const waiting = (controller.others?.approvals ?? []).filter(
    (approval) => !withdrawn.has(approval.id)
  );
  // Why the last withdrawal was refused. It is said above the cards, since the card it was asked from may leave. It
  // takes focus only if its tab is still shown when the answer lands.
  const [refusal, setRefusal] = useState<
    { readonly text: string; readonly focus: boolean } | undefined
  >(undefined);
  const refusalRef = useRef<HTMLDivElement>(null);
  // The failures that can be tried again, by id: kept here, so a card that was off the page still says it.
  const [failures, setFailures] = useState<ReadonlyMap<string, ApprovalsError>>(() => new Map());
  const noteFailure = (id: string, error: ApprovalsError | undefined): void => {
    setFailures((current) => {
      const next = new Map(current);
      if (error === undefined) next.delete(id);
      else next.set(id, error);
      return next;
    });
  };
  const [followed, setFollowed] = useState<readonly Followed[]>([]);
  // The follows still running: they end with the component.
  const follows = useRef(new Set<AbortController>());
  // A new `readCard` stands for a new store (`useApprovals` rebuilds it when its options change, to another
  // organisation's for one): the outcomes and why a withdrawal did not happen are cleared, and the last store's
  // withdrawal answers and outcomes still to come are dropped.
  // Kept for its identity only; it is never called through this name.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const readCard = controller.readCard;
  const [storeShown, setStoreShown] = useState(() => ({ readCard }));
  if (storeShown.readCard !== readCard) {
    setStoreShown({ readCard });
    setFollowed([]);
    setRefusal(undefined);
    setFailures(new Map());
  }
  // The original the person last asked to open from an undo's line: shown even where it was decided here. A new object
  // each time, so asking again for the same one renders again and moves focus again.
  const [asked, setAsked] = useState<{ readonly id: string } | undefined>(undefined);
  // Where focus is still to go after that. `from` is where focus was when the person asked, or where this component has
  // moved it since.
  const wanted = useRef<{ readonly id: string; from: Element | null } | undefined>(undefined);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const running = follows.current;
    return () => {
      mounted.current = false;
      for (const follow of running) follow.abort();
    };
  }, []);

  useEffect(() => {
    if (refusal?.focus === true) refusalRef.current?.focus();
  }, [refusal]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, CLOCK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);

  const hasOthers = controller.loadOthers !== undefined;
  const hasHistory = controller.loadRecent !== undefined;
  // A tab whose loader the controller no longer has falls back to Waiting for me.
  const view: View =
    (chosenView === 'others' && !hasOthers) || (chosenView === 'history' && !hasHistory)
      ? 'mine'
      : chosenView;

  // "Waiting on others" is absent until it is first loaded, and again after the controller's options change: while
  // its tab is shown and it is absent, it is asked for (once each time it goes missing).
  const othersMissing = controller.others === undefined;
  // The controller is read through a ref, so a new controller object alone does not ask again.
  const latest = useRef(controller);
  latest.current = controller;
  useEffect(() => {
    if (view === 'others' && othersMissing) void latest.current.loadOthers?.();
  }, [view, othersMissing]);

  // Focus goes to the original's card where one is on screen, and until then to the focused request's heading while the
  // original is read. Run after every render, since the read lands later. Once the person moves focus, or the read has
  // ended without a card to go to, it is left alone.
  useEffect(() => {
    const target = wanted.current;
    const root = panelHeadingRef.current?.closest('.nc-approvals');
    if (target === undefined || !root) return;
    const active = document.activeElement;
    // Focus also falls to the body when the element that held it is taken off the page, which is not the person's doing.
    const dropped =
      (active === null || active === document.body) && target.from?.isConnected !== true;
    if (active !== target.from && !dropped) {
      wanted.current = undefined;
      return;
    }
    const card = [...root.querySelectorAll<HTMLElement>('h3[data-nc-approval]')].find(
      (element) => element.dataset.ncApproval === target.id
    );
    if (card !== undefined) {
      card.focus();
      wanted.current = undefined;
      return;
    }
    const read = controller.detail;
    if (read?.id !== target.id) return;
    const heading = root.querySelector<HTMLElement>('.nc-focused h2');
    heading?.focus();
    target.from = heading;
    // A read that is out, or that is retried by itself, may still bring the card.
    const reading =
      read.status === 'loading' ||
      (read.status === 'unavailable' && read.retryingInMs !== undefined);
    if (!reading) wanted.current = undefined;
  });

  const itemRef = useCallback((id: string, element: HTMLLIElement | null) => {
    if (element === null) items.current.delete(id);
    else items.current.set(id, element);
  }, []);

  // The focused card in a tab's list offers Close, which ends the open detail; the card stays in its list.
  const closeFocused = (): void => {
    controller.closeDetail();
  };

  const openOriginal = (id: string): void => {
    wanted.current = { id, from: document.activeElement };
    setAsked({ id });
    controller.openDetail(id);
  };

  const signIn =
    onSignIn ??
    (() => {
      void controller.refresh();
    });

  // A request that left the queue, or that a refresh made not approvable from the queue (its call can be read, its state
  // is unknown or it is decided), leaves the choice, so "Approve selected" counts and confirms only what can be sent.
  const stillChosen = controller.approvals
    .filter((a) => chosen.has(a.id) && batchBlock(a) === undefined)
    .map((a) => a.id);
  const choosable = controller.approveMany !== undefined;

  // The view as it is when an answer lands, not when it was asked for.
  const viewNow = useRef(view);
  viewNow.current = view;

  /** Whether the store this render was made from is still the one shown. */
  const sameStore = (): boolean => latest.current.readCard === readCard;

  /** Taken as the request is sent, while its card and the ones after it are still listed. */
  const onWithdraw = (id: string, title: string): ((result: ResolveResult) => void) => {
    const index = waiting.findIndex((approval) => approval.id === id);
    const next = index === -1 ? undefined : waiting[index + 1];
    setRefusal(undefined);
    noteFailure(id, undefined);
    return (result) => {
      if (!mounted.current || !sameStore()) return;
      if (!result.ok) {
        // Anything else is said on the card, to be tried again.
        if (!isRefusal(result.error)) noteFailure(id, result.error);
        else {
          const state =
            result.error.kind === 'conflict' && result.error.current !== undefined
              ? ` ${t('errorCurrentState', { state: escapeInvisible(result.error.current.state) })}`
              : '';
          setRefusal({
            text: `${refusalText(result.error, title, t)}${state}`,
            focus: viewNow.current === 'others',
          });
        }
        return;
      }
      setMessage(t('resultWithdrawn'));
      setWithdrawn((current) => new Set(current).add(id));
      setAsked((current) => (current?.id === id ? undefined : current));
      if (latest.current.detail?.id === id) latest.current.closeDetail();
      // Focus goes to the next card's heading, or to the panel's heading after the last one.
      if (viewNow.current !== 'others') return;
      const heading =
        next === undefined ? null : items.current.get(next.id)?.querySelector<HTMLElement>('h3');
      (heading ?? panelHeadingRef.current)?.focus();
    };
  };

  /** After a yes: says how the call went, if that is known within the controller's 30 seconds. */
  const follow = (id: string, title: string): void => {
    const asked = latest.current;
    if (asked.followOutcome === undefined) return;
    const stop = new AbortController();
    follows.current.add(stop);
    asked
      .followOutcome(id, stop.signal)
      .then((outcome) => {
        if (!mounted.current || outcome === undefined || !sameStore()) return;
        setFollowed((current) =>
          [...current.filter((item) => item.id !== id), { id, title, outcome }].slice(
            -FOLLOWED_SHOWN
          )
        );
      })
      // The store never rejects; a host's own controller may.
      .catch(reportFault)
      .finally(() => {
        follows.current.delete(stop);
      });
  };

  const select = (next: View): void => {
    setView(next);
    setRefusal(undefined);
    if (next === 'history') void controller.loadRecent?.();
    // The first read of "waiting on others" is the effect's; pressing it again reads it again.
    if (next === 'others' && controller.others !== undefined) void controller.loadOthers?.();
  };

  const onResolved = (id: string, decision: 'approved' | 'denied'): void => {
    // A result that arrives after the whole component is gone touches nothing.
    if (!mounted.current) return;
    setMessage(t(decision === 'approved' ? 'resultApproved' : 'resultDenied'));
    if (decision === 'approved') {
      // The row as it was when the decision started: it has left the queue by now.
      const open = latest.current.detail;
      const row =
        mine.find((approval) => approval.id === id) ??
        (open?.id === id && 'approval' in open ? open.approval : undefined);
      follow(id, row === undefined ? '' : requestTitle(row, t));
    }
    setDecided((current) => new Set(current).add(id));
    setAsked((current) => (current?.id === id ? undefined : current));
    // The decided card was the open detail (a decision makes its card the focused one, as does a host's deep link):
    // it is closed. Read through the ref, since the decision started from an older render.
    if (latest.current.detail?.id === id) latest.current.closeDetail();
    // Focus goes to the next card's heading, or to the shown panel's heading after the last one, or after the card
    // above the tabs (which is in no panel).
    const index = mine.findIndex((approval) => approval.id === id);
    const next = index === -1 ? undefined : mine[index + 1];
    const heading =
      next === undefined ? null : items.current.get(next.id)?.querySelector<HTMLElement>('h3');
    (heading ?? panelHeadingRef.current)?.focus();
  };

  const beforeCard = (approval: ApprovalSummary): ReactNode => {
    if (!choosable) return null;
    const block = batchBlock(approval);
    const sending = controller.resolving.has(approval.id);
    return (
      <div className="nc-card-choose">
        {block === undefined ? (
          <label className="nc-choose">
            <Checkbox
              checked={stillChosen.includes(approval.id)}
              disabled={sending}
              onChange={(event) => {
                const on = event.currentTarget.checked;
                setChosen((current) => {
                  const nextChosen = new Set(current);
                  if (on) nextChosen.add(approval.id);
                  else nextChosen.delete(approval.id);
                  return nextChosen;
                });
              }}
            />
            <span className="nc-visually-hidden">
              {t('rowSelect', { tool: requestTitle(approval, t) })}
            </span>
          </label>
        ) : (
          // Said in words beside the card, so a person who cannot see that the box is missing still learns why.
          <span className="nc-muted">{t(noBatchKey(block))}</span>
        )}
        {sending ? <span className="nc-muted">{t('rowSending')}</span> : null}
      </div>
    );
  };

  const tabs = [
    {
      value: 'mine',
      label: tabLabel(
        t,
        'tabMine',
        // The cards the tab shows: a request decided here has left it before the controller's list catches up.
        controller.status === 'ready' ? mine.length : undefined,
        controller.truncated
      ),
    },
    ...(hasOthers
      ? [
          {
            value: 'others',
            label: tabLabel(
              t,
              'tabOthers',
              controller.others?.status === 'ready' ? waiting.length : undefined,
              controller.others?.truncated === true
            ),
          },
        ]
      : []),
    ...(hasHistory ? [{ value: 'history', label: t('tabHistory') }] : []),
  ];

  let panel: ReactNode;
  if (view === 'others') {
    const others = controller.others;
    const status = others?.status ?? 'loading';
    panel = (
      <CardList
        // Its own instance, as History has: which cards have come into view starts empty with each tab.
        key="others"
        approvals={waiting}
        mode="watch"
        itemRef={itemRef}
        onWithdraw={onWithdraw}
        withdrawFailures={failures}
        controller={controller}
        t={t}
        now={now}
        heading={t('othersHeading')}
        headingId={othersHeadingId}
        headingRef={panelHeadingRef}
        emptyKey="othersEmpty"
        loading={status === 'idle' || status === 'loading'}
        loadingKey="othersLoading"
        error={others?.error}
        failed={status === 'error'}
        onRetry={() => {
          void controller.loadOthers?.();
        }}
        retryKey="othersRetry"
        connection={others?.connection}
        truncatedKey={others?.truncated === true ? 'othersTruncated' : undefined}
        more={others?.truncated === true}
        moreKey="othersShowMore"
        onLoadMore={
          controller.loadMoreOthers === undefined
            ? undefined
            : () => {
                void controller.loadMoreOthers?.();
              }
        }
        onSignIn={signIn}
        onCloseFocused={closeFocused}
        onOpenOriginal={openOriginal}
      />
    );
  } else if (view === 'history') {
    const recent = controller.recent;
    const loading = recent === undefined || recent.status === 'idle' || recent.status === 'loading';
    panel = (
      <CardList
        key="history"
        approvals={recent?.approvals ?? []}
        mode="history"
        controller={controller}
        t={t}
        now={now}
        heading={t('recentHeading')}
        headingId={historyHeadingId}
        headingRef={panelHeadingRef}
        emptyKey="recentEmpty"
        loading={loading}
        loadingKey="recentLoading"
        error={recent?.status === 'error' ? recent.error : undefined}
        failed={recent?.status === 'error'}
        onRetry={() => {
          void controller.loadRecent?.();
        }}
        retryKey="recentRetry"
        more={recent?.more === true}
        moreKey="recentShowMore"
        loadingMore={recent?.loadingMore === true}
        onLoadMore={() => {
          void controller.loadMoreRecent?.();
        }}
        onSignIn={signIn}
        onCloseFocused={closeFocused}
        onOpenOriginal={openOriginal}
      />
    );
  } else {
    const { status } = controller;
    panel = (
      <>
        <CardList
          approvals={mine}
          mode="decide"
          controller={controller}
          t={t}
          now={now}
          heading={t('queueHeading')}
          headingId={mineHeadingId}
          headingRef={panelHeadingRef}
          loading={status === 'idle' || status === 'loading'}
          loadingKey="queueLoading"
          error={controller.error}
          failed={status === 'error'}
          onRetry={() => {
            void controller.refresh();
          }}
          retryKey="queueRetry"
          connection={controller.connection}
          truncatedKey={controller.truncated ? 'queueTruncated' : undefined}
          more={controller.truncated}
          moreKey="queueShowMore"
          onLoadMore={
            controller.loadMore === undefined
              ? undefined
              : () => {
                  void controller.loadMore?.();
                }
          }
          onSignIn={signIn}
          onResolved={onResolved}
          itemRef={itemRef}
          before={beforeCard}
          onCloseFocused={closeFocused}
          onOpenOriginal={openOriginal}
        />
        <BatchBar
          controller={controller}
          t={t}
          selected={stillChosen}
          overLimit={controller.approvals.filter(
            (a) => stillChosen.includes(a.id) && overLimitsOf(a) !== undefined
          )}
          digests={new Map(controller.approvals.map((a) => [a.id, a.action_digest]))}
          onDone={(text, approved) => {
            if (!mounted.current) return;
            setChosen(new Set());
            setMessage(text);
            // As many are followed as outcomes are kept. The rows are those of the press that sent the batch.
            for (const id of approved.slice(0, FOLLOWED_SHOWN)) {
              const row = controller.approvals.find((approval) => approval.id === id);
              follow(id, row === undefined ? '' : requestTitle(row, t));
            }
          }}
          onSignIn={signIn}
        />
      </>
    );
  }

  // The request opened by id (`openDetail`: a host's deep link, or the original of an undo) that the tab shown does not
  // list: it is shown above the tab in every state of its read, until it is closed or decided. One decided here comes
  // back only after the person has asked for it from an undo's line.
  const shown =
    view === 'others'
      ? waiting
      : view === 'history'
        ? controller.recent?.approvals
        : controller.approvals;
  const opened = controller.detail;
  // A card decided here has left Waiting for me, even while the controller still holds its row.
  const listed = (id: string): boolean =>
    (shown ?? []).some((approval) => approval.id === id) && !(view === 'mine' && decided.has(id));
  const focused =
    opened !== undefined &&
    (!decided.has(opened.id) || opened.id === asked?.id) &&
    (!withdrawn.has(opened.id) || opened.id === asked?.id) &&
    !listed(opened.id)
      ? opened
      : undefined;

  return (
    <>
      {focused === undefined ? null : (
        <FocusedRequest
          detail={focused}
          controller={controller}
          t={t}
          now={now}
          headingId={focusedHeadingId}
          onSignIn={signIn}
          onResolved={onResolved}
          onOpenOriginal={openOriginal}
          onClosed={() => {
            panelHeadingRef.current?.focus();
          }}
        />
      )}
      {tabs.length > 1 ? (
        <Tabs
          className="nc-tabs"
          label={t('queueHeading')}
          items={tabs}
          value={view}
          onValueChange={(next) => {
            select(next === 'others' ? 'others' : next === 'history' ? 'history' : 'mine');
          }}
          // Choosing History or Waiting on others again reads it again, as the module's own toggles did.
          onReselect={(again) => {
            if (again === 'history' || again === 'others') select(again);
          }}
        />
      ) : null}
      {refusal === undefined ? null : (
        <Alert variant="danger" role="alert" tabIndex={-1} ref={refusalRef} className="nc-error">
          <p>{refusal.text}</p>
        </Alert>
      )}
      {panel}
      {/* Outside the tab panels, so it stays on the page across tabs and a decision made on any tab is announced. */}
      <Live controller={controller} t={t} message={message} followed={followed} />
    </>
  );
}
