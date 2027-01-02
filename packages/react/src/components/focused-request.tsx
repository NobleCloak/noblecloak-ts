import type { ReactNode } from 'react';

import type { ApprovalDetailState, ApprovalsController } from '../approvals-types.js';
import { CardList } from './card-list.js';
import { RetryCountdown } from './detail.js';
import { ErrorMessage } from './error-message.js';
import { escapeInvisible } from './format-json.js';
import type { Translate } from './labels.js';
import { useNc } from './slots.js';

export interface FocusedRequestProps {
  /** The controller's open detail: the request opened by id that the tab shown does not list. */
  readonly detail: ApprovalDetailState;
  readonly controller: ApprovalsController;
  readonly t: Translate;
  readonly now: number;
  readonly headingId: string;
  readonly onSignIn: () => void;
  readonly onResolved: (id: string, decision: 'approved' | 'denied') => void;
  /** Opens the original of an undo (see `CardListProps.onOpenOriginal`). */
  readonly onOpenOriginal: (id: string) => void;
  /** Called by Close, after `closeDetail`, so focus can go somewhere that stays. */
  readonly onClosed: () => void;
}

/**
 * The request opened by id (`openDetail`: a host's deep link, or the original of an undo) that no tab shown lists,
 * above the tabs, in every state of its read. With an approval it is a card like any other, decided there. Without one, the card says what the read
 * gave, in the detail's own words: loading, gone, not allowed, unavailable or failed (with a retry that calls
 * `retryDetail`), or signed out (with the sign-in button). Close calls `closeDetail` in every state.
 */
export function FocusedRequest({
  detail,
  controller,
  t,
  now,
  headingId,
  onSignIn,
  onResolved,
  onOpenOriginal,
  onClosed,
}: FocusedRequestProps) {
  const { Button, Card } = useNc();
  const retry = (): void => {
    controller.retryDetail();
  };
  const close = (
    <Button
      type="button"
      variant="secondary"
      onClick={() => {
        controller.closeDetail();
        onClosed();
      }}
    >
      {t('focusedClose')}
    </Button>
  );

  if ('approval' in detail) {
    return (
      <div className="nc-focused">
        <CardList
          approvals={[detail.approval]}
          mode={detail.approval.state === 'pending' ? 'decide' : 'history'}
          controller={controller}
          t={t}
          now={now}
          heading={t('detailHeadingFallback')}
          headingId={headingId}
          loading={false}
          loadingKey="detailLoading"
          onRetry={retry}
          retryKey="detailRetryNow"
          onSignIn={onSignIn}
          onResolved={onResolved}
          onOpenOriginal={onOpenOriginal}
        />
        {close}
      </div>
    );
  }

  const requestId = (id: string | undefined): ReactNode =>
    id === undefined ? null : (
      <p className="nc-muted">{t('requestId', { requestId: escapeInvisible(id) })}</p>
    );
  let body: ReactNode;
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
    case 'forbidden':
      body = (
        <div role="alert">
          <p>{t('detailForbidden')}</p>
          {requestId(detail.error.requestId)}
        </div>
      );
      break;
    case 'unauthorized':
      body = <ErrorMessage error={detail.error} t={t} onSignIn={onSignIn} />;
      break;
    case 'unavailable':
      body = (
        <div>
          <p role="alert">{t('detailUnavailable')}</p>
          {detail.retryingInMs === undefined ? null : (
            <RetryCountdown retryingInMs={detail.retryingInMs} since={detail} t={t} />
          )}
          {requestId(detail.error.requestId)}
          <Button type="button" variant="secondary" onClick={retry}>
            {t('detailRetryNow')}
          </Button>
        </div>
      );
      break;
    case 'error':
      body = (
        <div>
          <ErrorMessage error={detail.error} t={t} onSignIn={onSignIn} />
          <Button type="button" variant="secondary" onClick={retry}>
            {t('detailRetryNow')}
          </Button>
        </div>
      );
      break;
  }

  return (
    <div className="nc-card-list nc-focused">
      <h2 id={headingId} tabIndex={-1}>
        {t('detailHeadingFallback')}
      </h2>
      <Card className="nc-approval-card" role="article" aria-labelledby={headingId}>
        {body}
      </Card>
      {close}
    </div>
  );
}
