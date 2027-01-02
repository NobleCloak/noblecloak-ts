import { useEffect, useRef, useState } from 'react';

import type { ApprovalsController, ApprovalsError, ResolveResult } from '../approvals-types.js';
import { reportFault } from '../fault.js';
import { ErrorMessage } from './error-message.js';
import type { Translate } from './labels.js';
import { useNc } from './slots.js';

/** Unicode isolates (U+2068, U+2069): they keep a name from the service from reordering the sentence around it. */
const ISOLATE_START = String.fromCodePoint(0x2068);
const ISOLATE_END = String.fromCodePoint(0x2069);

/**
 * True when the service answered that this withdrawal will not happen (answered, used, expired, not the caller's,
 * gone), as opposed to a failure after which it can be tried again.
 */
export function isRefusal(error: ApprovalsError): boolean {
  return error.kind === 'conflict' || error.kind === 'forbidden' || error.kind === 'not_found';
}

/** The error shown when `withdraw` throws instead of returning a result. */
const withdrawThrew = (cause: unknown): ApprovalsError => ({
  kind: 'unavailable',
  code: 'controller_threw',
  local: true,
  title: 'The withdrawal could not be sent',
  cause,
});

export interface WithdrawProps {
  readonly controller: ApprovalsController;
  readonly id: string;
  /** What the request is, in words (`requestTitle`, already escaped): the question names it. */
  readonly title: string;
  readonly t: Translate;
  readonly onSignIn: () => void;
  /** Called as the request is sent, before anything else can take the card away: it gives what hears the answer. */
  readonly onSend: () => (result: ResolveResult) => void;
  /** Called once the question has left the page and the request is out: the card takes the focus. */
  readonly onAway: () => void;
  /** Why the last withdrawal did not get through, where it can be tried again. The list holds it, as the card may leave. */
  readonly failure?: ApprovalsError | undefined;
}

/**
 * "Withdraw" on a card of the caller's own pending request: it asks once more, naming the request, then sends one
 * request. The answer is told to the list, which outlives the card: a refusal is said there, and any other failure
 * comes back as `failure`, said here, to be tried again.
 */
export function Withdraw({
  controller,
  id,
  title,
  t,
  onSignIn,
  onSend,
  onAway,
  failure,
}: WithdrawProps) {
  const { Button, ConfirmDialog } = useNc();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  // Set before the first await, so a second press that lands before the buttons are off sends nothing.
  const sending = useRef(false);
  const confirmed = useRef(false);
  const returnFocus = useRef(false);
  const withdrawRef = useRef<HTMLButtonElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Only a failure that lands while the card is on the page takes the focus: not one the card comes back with.
  const focused = useRef(failure);
  useEffect(() => {
    if (failure !== undefined && failure !== focused.current) errorRef.current?.focus();
    focused.current = failure;
  }, [failure]);

  useEffect(() => {
    if (!confirming && returnFocus.current) {
      returnFocus.current = false;
      withdrawRef.current?.focus();
    }
  }, [confirming]);

  const away = useRef(onAway);
  away.current = onAway;
  // Not before: a modal keeps everything behind it from taking focus, and the question is still on the page while the
  // press that sends is being handled.
  useEffect(() => {
    if (busy && !confirming) away.current();
  }, [busy, confirming]);

  const send = async (): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setConfirming(false);
    const answer = onSend();
    let result: ResolveResult;
    try {
      const sent = controller.withdraw?.(id);
      if (sent === undefined) return;
      result = await sent;
    } catch (thrown) {
      // A host's own controller may throw where the type promises a result. The page does not show the cause.
      reportFault(thrown);
      result = { ok: false, error: withdrawThrew(thrown) };
    } finally {
      sending.current = false;
    }
    // The answer is told whether or not the card is still on the page.
    try {
      answer(result);
    } catch (fault) {
      reportFault(fault);
    }
    if (mounted.current) setBusy(false);
  };

  return (
    <div className="nc-withdraw">
      {failure === undefined ? null : (
        <ErrorMessage
          ref={errorRef}
          error={failure}
          t={t}
          context="withdrawal"
          onSignIn={onSignIn}
        />
      )}
      {busy ? <p className="nc-muted">{t('withdrawSending')}</p> : null}
      <Button
        type="button"
        variant="secondary"
        ref={withdrawRef}
        disabled={busy}
        onClick={() => {
          setConfirming(true);
        }}
      >
        {t('withdraw')}
      </Button>
      {confirming ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (open) return;
            setConfirming(false);
            // Back to Withdraw after a Cancel or Escape, once the modal has left the page; a confirm has its own focus.
            returnFocus.current = !confirmed.current;
            confirmed.current = false;
          }}
          title={t('withdrawHeading')}
          description={t('withdrawQuestion', {
            request: `${ISOLATE_START}${title}${ISOLATE_END}`,
          })}
          confirmLabel={t('withdrawConfirm')}
          cancelLabel={t('withdrawCancel')}
          onConfirm={async () => {
            confirmed.current = true;
            await send();
          }}
        />
      ) : null}
    </div>
  );
}
