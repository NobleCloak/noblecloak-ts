import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { batchBlock, type BatchBlock } from '../approvals-batch.js';
import { overLimitsOf } from '../approvals-over-limits.js';
import type { ApprovalSummary, ApprovalsController } from '../approvals-types.js';
import { RenderBoundary } from './boundary.js';
import { CardList } from './card-list.js';
import { FocusedRequest } from './focused-request.js';
import { createTranslate } from './labels.js';
import type { ApprovalsLabelKey, ApprovalsLabels, Translate } from './labels.js';
import { BatchBar } from './batch.js';
import { requestTitle } from './request-title.js';
import { useNc, WithComponents } from './slots.js';
import type { ModuleComponents } from './slots.js';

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

/** The live region: the count in words, then the message of the last action. */
function Live({
  controller,
  t,
  message,
}: {
  readonly controller: ApprovalsController;
  readonly t: Translate;
  readonly message: string;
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
 * (the requests the caller made, shown only when the controller has `loadOthers`) and History (the recently decided,
 * shown only when it has `loadRecent`). Each card's content is read as it nears the view. It renders the controller's
 * snapshot and calls its actions; it keeps only the tab shown, the requests chosen for "Approve selected", the
 * live-region message and a clock for the ages. Structure only: the look comes from `styles.css` and the host's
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
  const { Checkbox, Tabs } = useNc();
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

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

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

  const itemRef = useCallback((id: string, element: HTMLLIElement | null) => {
    if (element === null) items.current.delete(id);
    else items.current.set(id, element);
  }, []);

  // The focused card in a tab's list offers Close, which ends the open detail; the card stays in its list.
  const closeFocused = (): void => {
    controller.closeDetail();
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

  const select = (next: View): void => {
    setView(next);
    if (next === 'history') void controller.loadRecent?.();
    // The first read of "waiting on others" is the effect's; pressing it again reads it again.
    if (next === 'others' && controller.others !== undefined) void controller.loadOthers?.();
  };

  const onResolved = (id: string, decision: 'approved' | 'denied'): void => {
    // A result that arrives after the whole component is gone touches nothing.
    if (!mounted.current) return;
    setMessage(t(decision === 'approved' ? 'resultApproved' : 'resultDenied'));
    setDecided((current) => new Set(current).add(id));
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
              controller.others?.status === 'ready'
                ? controller.others.approvals.length
                : undefined,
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
        approvals={others?.approvals ?? []}
        mode="watch"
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
      />
    );
  } else if (view === 'history') {
    const recent = controller.recent;
    const loading = recent === undefined || recent.status === 'idle' || recent.status === 'loading';
    panel = (
      <CardList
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
        />
        <BatchBar
          controller={controller}
          t={t}
          selected={stillChosen}
          overLimit={controller.approvals.filter(
            (a) => stillChosen.includes(a.id) && overLimitsOf(a) !== undefined
          )}
          digests={new Map(controller.approvals.map((a) => [a.id, a.action_digest]))}
          onDone={(text) => {
            if (!mounted.current) return;
            setChosen(new Set());
            setMessage(text);
          }}
          onSignIn={signIn}
        />
      </>
    );
  }

  // The request a host opened by id (`openDetail`, a deep link) that the tab shown does not list: it is shown above the
  // tab in every state of its read, until it is closed or decided.
  const shown =
    view === 'others'
      ? controller.others?.approvals
      : view === 'history'
        ? controller.recent?.approvals
        : controller.approvals;
  const opened = controller.detail;
  const focused =
    opened !== undefined &&
    !decided.has(opened.id) &&
    !(shown ?? []).some((approval) => approval.id === opened.id)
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
      {panel}
      {/* Outside the tab panels, so it stays on the page across tabs and a decision made on any tab is announced. */}
      <Live controller={controller} t={t} message={message} />
    </>
  );
}
