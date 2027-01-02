import { useEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';

import type {
  ApprovalSummary,
  ApprovalsConnection,
  ApprovalsController,
  ApprovalsError,
  ResolveResult,
} from '../approvals-types.js';
import { ApprovalCard } from './approval-card.js';
import type { ApprovalCardMode } from './approval-card.js';
import { RenderBoundary } from './boundary.js';
import { ErrorMessage } from './error-message.js';
import type { ApprovalsLabelKey, Translate } from './labels.js';
import { useNc } from './slots.js';

/** How far outside the view a card starts its read, so it is usually ready by the time it scrolls in. */
export const READ_MARGIN = '200px';
/** Without an `IntersectionObserver` (jsdom, a server render), the first this many cards are read. */
export const READ_WITHOUT_OBSERVER = 10;

const CONNECTION_LABEL: Readonly<Record<ApprovalsConnection, ApprovalsLabelKey>> = {
  connecting: 'connectionConnecting',
  live: 'connectionLive',
  polling: 'connectionPolling',
  offline: 'connectionOffline',
};

export interface CardListProps {
  readonly approvals: readonly ApprovalSummary[];
  readonly mode: ApprovalCardMode;
  readonly controller: ApprovalsController;
  readonly t: Translate;
  readonly now: number;
  readonly heading: string;
  readonly headingId: string;
  readonly headingRef?: Ref<HTMLHeadingElement>;
  /** Said when the list is read and holds nothing. Without it nothing is said (the queue says it in its live region). */
  readonly emptyKey?: ApprovalsLabelKey;
  readonly loading: boolean;
  readonly loadingKey: ApprovalsLabelKey;
  readonly error?: ApprovalsError | undefined;
  /** Shows the retry button; without `error`, only when `failed`. */
  readonly failed?: boolean;
  readonly onRetry: () => void;
  readonly retryKey: ApprovalsLabelKey;
  /** The list's connection, in words under the heading. */
  readonly connection?: ApprovalsConnection | undefined;
  /** Said when the list has more than it shows. */
  readonly truncatedKey?: ApprovalsLabelKey | undefined;
  /** The "show more" button, shown when there is more and this is given. */
  readonly more?: boolean;
  readonly moreKey?: ApprovalsLabelKey;
  readonly loadingMore?: boolean;
  readonly onLoadMore?: (() => void) | undefined;
  readonly onSignIn: () => void;
  readonly onResolved?: (id: string, decision: 'approved' | 'denied') => void;
  /** The list item of each card, by id, so the host can move focus to a card. */
  readonly itemRef?: (id: string, element: HTMLLIElement | null) => void;
  /** Rendered in a card's list item before the card (the checkbox of "Approve selected"). */
  readonly before?: (approval: ApprovalSummary) => ReactNode;
  /**
   * Given, the focused card (the controller's open detail) offers Close, which calls this. A list that has a Close of
   * its own beside it (the focused request above the tabs) leaves it out.
   */
  readonly onCloseFocused?: () => void;
  /** Opens the original of an undo, by its id. Without it the card names the original by id. */
  readonly onOpenOriginal?: (id: string) => void;
  /** As `ApprovalCardProps.onWithdraw`. */
  readonly onWithdraw?: (id: string, title: string) => (result: ResolveResult) => void;
  /** As `ApprovalCardProps.withdrawFailure`, by id. */
  readonly withdrawFailures?: ReadonlyMap<string, ApprovalsError>;
}

/**
 * Starts the read of each card as it nears the view and releases it as it leaves: one `IntersectionObserver` with a
 * 200px margin over the list items. Without one (jsdom, a server render) the first 10 cards are read. A controller
 * without `readCard` (one that predates cards) is read no card: its cards show the open detail instead. Also says
 * which cards have come into view, for what a card reads by itself.
 */
function useReadsInView(
  controller: ApprovalsController,
  approvals: readonly ApprovalSummary[]
): {
  readonly observe: (id: string, element: HTMLLIElement | null) => void;
  readonly seen: ReadonlySet<string>;
} {
  const items = useRef(new Map<string, HTMLLIElement>());
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  // The controller is read at call time, so a new controller object each render neither re-observes nor re-reads. A new
  // `readCard` does: it stands for a new store (`useApprovals` rebuilds it when its options change), which holds no
  // card yet, so the cards in view are read again.
  const current = useRef(controller);
  current.current = controller;
  // Kept for its identity only (an effect dependency); it is never called through this name.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const readCard = controller.readCard;
  const canRead = readCard !== undefined || controller.readOutcome !== undefined;
  const ids = approvals.map((approval) => approval.id);
  const key = ids.join('\n');

  useEffect(() => {
    if (!canRead) return undefined;
    const listed = key === '' ? [] : key.split('\n');
    const see = (found: readonly string[]): void => {
      setSeen((held) => (found.every((id) => held.has(id)) ? held : new Set([...held, ...found])));
    };
    if (typeof IntersectionObserver === 'undefined') {
      const first = listed.slice(0, READ_WITHOUT_OBSERVER);
      for (const id of first) current.current.readCard?.(id);
      see(first);
      return undefined;
    }
    const byElement = new Map<Element, string>();
    for (const id of listed) {
      const element = items.current.get(id);
      if (element !== undefined) byElement.set(element, id);
    }
    const inView = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = byElement.get(entry.target);
          if (id === undefined) continue;
          if (entry.isIntersecting) {
            inView.add(id);
            current.current.readCard?.(id);
            see([id]);
          } else if (inView.delete(id)) {
            current.current.releaseCard?.(id);
          }
        }
      },
      { rootMargin: READ_MARGIN }
    );
    for (const element of byElement.keys()) observer.observe(element);
    return () => {
      observer.disconnect();
      // The cards in view leave it with the list (another tab, a list that changed); a new observer reads them again.
      for (const id of inView) current.current.releaseCard?.(id);
    };
  }, [key, readCard, canRead]);

  const observe = (id: string, element: HTMLLIElement | null): void => {
    if (element === null) items.current.delete(id);
    else items.current.set(id, element);
  };
  return { observe, seen };
}

/**
 * One tab's list: its heading, the connection in words, the loading, error and empty states, a full-width card per
 * approval in the list's order, and "show more". Each card's content is read as it nears the view.
 */
export function CardList({
  approvals,
  mode,
  controller,
  t,
  now,
  heading,
  headingId,
  headingRef,
  emptyKey,
  loading,
  loadingKey,
  error,
  failed = false,
  onRetry,
  retryKey,
  connection,
  truncatedKey,
  more = false,
  moreKey,
  loadingMore = false,
  onLoadMore,
  onSignIn,
  onResolved,
  itemRef,
  before,
  onCloseFocused,
  onOpenOriginal,
  onWithdraw,
  withdrawFailures,
}: CardListProps) {
  const { Button } = useNc();
  const { observe, seen } = useReadsInView(controller, approvals);
  // A card expanded, its details shown or a decision started on it becomes the focused card: the controller's open
  // detail, which `ActAsMyself` and hosts read. The card already focused is not opened again (that would read it again).
  const focusedId = controller.detail?.id;
  const focus = (id: string): void => {
    if (focusedId !== id) controller.openDetail(id);
  };
  return (
    <div className="nc-card-list">
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {heading}
      </h2>
      {connection === undefined ? null : (
        <p className="nc-muted">{t(CONNECTION_LABEL[connection])}</p>
      )}
      {/* A failure the store is retrying (a capabilities 503 leaves the status at loading) shows too. */}
      {failed || error !== undefined ? (
        <div>
          {error === undefined ? null : <ErrorMessage error={error} t={t} onSignIn={onSignIn} />}
          <Button type="button" variant="secondary" onClick={onRetry}>
            {t(retryKey)}
          </Button>
        </div>
      ) : null}
      {loading && approvals.length === 0 ? <p aria-busy="true">{t(loadingKey)}</p> : null}
      {!loading &&
      !failed &&
      error === undefined &&
      approvals.length === 0 &&
      emptyKey !== undefined ? (
        <p>{t(emptyKey)}</p>
      ) : null}
      {approvals.length > 0 ? (
        <ul className="nc-cards" aria-labelledby={headingId}>
          {approvals.map((approval) => (
            <li
              key={approval.id}
              ref={(element) => {
                observe(approval.id, element);
                itemRef?.(approval.id, element);
              }}
            >
              {before?.(approval)}
              {/* A card that fails to render is contained: the other cards, the tabs and the host stay. */}
              <RenderBoundary>
                <ApprovalCard
                  approval={approval}
                  controller={controller}
                  t={t}
                  now={now}
                  mode={mode}
                  onFocus={focus}
                  onSignIn={onSignIn}
                  {...(onResolved === undefined ? {} : { onResolved })}
                  {...(onOpenOriginal === undefined ? {} : { onOpenOriginal })}
                  {...(onWithdraw === undefined ? {} : { onWithdraw })}
                  withdrawFailure={withdrawFailures?.get(approval.id)}
                  inView={seen.has(approval.id)}
                  {...(onCloseFocused === undefined || focusedId !== approval.id
                    ? {}
                    : { onClose: onCloseFocused })}
                />
              </RenderBoundary>
            </li>
          ))}
        </ul>
      ) : null}
      {truncatedKey === undefined ? null : <p>{t(truncatedKey)}</p>}
      {more && onLoadMore !== undefined && moreKey !== undefined ? (
        <Button type="button" variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
          {t(moreKey)}
        </Button>
      ) : null}
    </div>
  );
}
