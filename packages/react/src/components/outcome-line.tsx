import { useEffect, useRef, useState } from 'react';

import type { ApprovalOutcome, ApprovalSummary, ApprovalsController } from '../approvals-types.js';
import { reportFault } from '../fault.js';
import type { ApprovalsLabelKey, Translate } from './labels.js';
import { Time } from './raw-approval.js';

const RESULT_LABEL: Readonly<Record<'succeeded' | 'failed' | 'unknown', ApprovalsLabelKey>> = {
  succeeded: 'callSucceeded',
  failed: 'callFailed',
  unknown: 'callUnknown',
};

const MADE: ApprovalOutcome = { status: 'made' };

/** How a call went, as a sentence. */
export function outcomeSentence(outcome: ApprovalOutcome, t: Translate): string {
  if (outcome.status === 'made') return t('callMade');
  // A result this version does not know (a host's own controller may give one) claims no more than the call.
  return t(Object.hasOwn(RESULT_LABEL, outcome.result) ? RESULT_LABEL[outcome.result] : 'callMade');
}

export interface OutcomeLineProps {
  /** The approval in the newest state known: `approved` or `consumed`; any other says nothing. */
  readonly approval: ApprovalSummary;
  readonly controller: ApprovalsController;
  readonly t: Translate;
  /** Whether the card has come into view: the record is read then, and not before. */
  readonly inView: boolean;
}

/**
 * How the call went, on a History card: not used yet, or made, with the result and time of the record the approval
 * names once it is read. A record that cannot be read leaves "the call was made", never an error.
 */
export function OutcomeLine({ approval, controller, t, inView }: OutcomeLineProps) {
  const recordId = approval.state === 'consumed' ? (approval.outcome_record_id ?? '') : '';
  const [read, setRead] = useState<{ readonly recordId: string; outcome: ApprovalOutcome }>();
  // Read at call time, so a new controller object or approval object does not read the record again.
  const latest = useRef({ controller, approval });
  latest.current = { controller, approval };
  const canRead = controller.readOutcome !== undefined;

  useEffect(() => {
    if (!inView || !canRead || recordId === '') return undefined;
    let current = true;
    const { controller: asked, approval: used } = latest.current;
    asked.readOutcome?.(used).then(
      (outcome) => {
        if (current) setRead({ recordId, outcome });
      },
      // The store never rejects; a host's own controller may.
      (fault: unknown) => {
        reportFault(fault);
      }
    );
    return () => {
      current = false;
    };
  }, [inView, canRead, recordId]);

  if (approval.state === 'approved') return <p className="nc-card-outcome">{t('callNotUsed')}</p>;
  if (approval.state !== 'consumed') return null;
  const outcome = read?.recordId === recordId ? read.outcome : MADE;
  return (
    <p className="nc-card-outcome">
      {outcomeSentence(outcome, t)}
      {outcome.status === 'recorded' ? (
        <>
          {' '}
          <Time value={outcome.recordedAt} t={t} />
        </>
      ) : null}
    </p>
  );
}
