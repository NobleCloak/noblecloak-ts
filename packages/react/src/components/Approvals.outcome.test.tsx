// @vitest-environment jsdom
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ApprovalDetailState,
  ApprovalOutcome,
  ApprovalSummary,
  ApprovalsController,
} from '../approvals-types.js';
import { at, cardsOf, queueRows, renderController } from '../testing/component-harness.js';
import { approvalSummary, detailStates, fakeController } from '../testing/fake-controller.js';
import { Approvals } from './Approvals.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const used = (id: string, over: Partial<ApprovalSummary> = {}): ApprovalSummary =>
  approvalSummary({ id, state: 'consumed', outcome_record_id: `rec_${id}`, ...over });

const RECORDED_AT = '2026-10-05T12:30:00Z';
const recorded = (result: 'succeeded' | 'failed' | 'unknown'): ApprovalOutcome => ({
  status: 'recorded',
  result,
  recordedAt: RECORDED_AT,
});

async function history(rows: readonly ApprovalSummary[], extra: Partial<ApprovalsController> = {}) {
  const user = userEvent.setup();
  const view = renderController(
    fakeController({
      recent: { status: 'ready', approvals: rows, more: false, loadingMore: false },
      loadRecent: () => Promise.resolve(),
      ...extra,
    })
  );
  await user.click(screen.getByRole('button', { name: 'History' }));
  return { user, view };
}

const line = (index: number): string => at(screen.getAllByRole('article'), index).textContent;

describe('how the call went, on a History card', () => {
  it('says each result with its time, that it was only made, and that it was not used yet', async () => {
    const answers: Record<string, ApprovalOutcome> = {
      a: recorded('succeeded'),
      b: recorded('failed'),
      c: recorded('unknown'),
      d: { status: 'made' },
    };
    await history(
      [
        used('a'),
        used('b'),
        used('c'),
        used('d'),
        approvalSummary({ id: 'e', state: 'approved' }),
        approvalSummary({ id: 'f', state: 'rejected' }),
      ],
      { readOutcome: (approval) => Promise.resolve(answers[approval.id] ?? { status: 'made' }) }
    );
    await waitFor(() => {
      expect(line(0)).toContain('The call was made and worked. Oct 5, 2026, 12:30 PM UTC');
    });
    expect(line(1)).toContain('The call was made and failed. Oct 5, 2026, 12:30 PM UTC');
    expect(line(2)).toContain('The call was made. It is not known whether it worked.');
    expect(line(3)).toContain('The call was made.');
    expect(line(3)).not.toContain('worked');
    expect(line(4)).toContain('Approved, not used yet.');
    expect(line(5)).not.toMatch(/call was made|not used yet/);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says the call was made, and no more, by a controller that reads no record', async () => {
    await history([used('a')]);
    expect(line(0)).toContain('The call was made.');
  });

  it('takes a use the card’s read saw where the list’s row is older', async () => {
    const row = approvalSummary({ id: 'a', state: 'approved' });
    const readOutcome = vi.fn(() => Promise.resolve(recorded('succeeded')));
    const read: ApprovalDetailState = { id: 'a', status: 'resolved', approval: used('a') };
    await history([row], { readOutcome, details: cardsOf(read) });
    await waitFor(() => {
      expect(line(0)).toContain('The call was made and worked.');
    });
    expect(line(0)).not.toContain('not used yet');
    expect(readOutcome).toHaveBeenCalledTimes(1);
  });

  it('reads no record for a use that names none', async () => {
    const readOutcome = vi.fn(() => Promise.resolve(recorded('succeeded')));
    await history([used('a', { outcome_record_id: null })], { readOutcome });
    expect(line(0)).toContain('The call was made.');
    expect(readOutcome).not.toHaveBeenCalled();
  });

  it('is not an error when a host’s controller rejects', async () => {
    const report = vi.fn();
    vi.stubGlobal('reportError', report);
    await history([used('a')], { readOutcome: () => Promise.reject(new Error('host bug')) });
    await waitFor(() => {
      expect(report).toHaveBeenCalled();
    });
    expect(line(0)).toContain('The call was made.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reads only the records of the cards that come into view, and each once', async () => {
    const observers: { callback: IntersectionObserverCallback; seen: Element[] }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        readonly held: (typeof observers)[number];
        constructor(callback: IntersectionObserverCallback) {
          this.held = { callback, seen: [] };
          observers.push(this.held);
        }
        observe(element: Element): void {
          this.held.seen.push(element);
        }
        disconnect(): void {
          this.held.seen.length = 0;
        }
      }
    );
    const readOutcome = vi.fn(() => Promise.resolve(recorded('succeeded')));
    const rows = Array.from({ length: 50 }, (_, index) => used(`apr_${String(index)}`));
    const { user } = await history(rows, { readOutcome, loadOthers: () => Promise.resolve() });
    expect(readOutcome).not.toHaveBeenCalled();
    const intersect = (indexes: readonly number[], isIntersecting: boolean): void => {
      const live = at(observers, observers.length - 1);
      act(() => {
        live.callback(
          indexes.map(
            (index) =>
              ({ target: at(live.seen, index), isIntersecting }) as IntersectionObserverEntry
          ),
          {} as IntersectionObserver
        );
      });
    };
    intersect([0, 1, 2], true);
    await waitFor(() => {
      expect(line(0)).toContain('worked');
    });
    expect(readOutcome).toHaveBeenCalledTimes(3);
    intersect([0], false);
    intersect([0], true);
    expect(readOutcome).toHaveBeenCalledTimes(3);
    expect(line(3)).not.toContain('worked');
    // Back from the other card tab, the cards seen before are read only as they come into view again.
    await user.click(screen.getByRole('button', { name: /^Waiting on others/ }));
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect(readOutcome).toHaveBeenCalledTimes(3);
    intersect([0], true);
    expect(readOutcome).toHaveBeenCalledTimes(4);
  });
});

describe('after a yes', () => {
  const loaded = (id: string): ApprovalDetailState => detailStates(id).loaded;
  const ROWS = queueRows(4);

  function approving(followOutcome: NonNullable<ApprovalsController['followOutcome']>) {
    const user = userEvent.setup();
    const view = renderController(
      fakeController({
        approvals: ROWS,
        details: cardsOf(...ROWS.map((row) => loaded(row.id))),
        followOutcome,
      })
    );
    const approve = async (): Promise<void> => {
      await user.click(at(screen.getAllByRole('button', { name: 'Approve' }), 0));
    };
    return { user, view, approve };
  }

  /** The module's live region (a card that is loading has a status of its own). */
  const status = (): string => document.querySelector('.nc-live')?.textContent ?? '';

  it('follows the message with the outcome, naming the request, when it comes', async () => {
    let answer: (outcome: ApprovalOutcome) => void = () => undefined;
    const followOutcome = vi.fn(
      () =>
        new Promise<ApprovalOutcome>((resolve) => {
          answer = resolve;
        })
    );
    const { approve } = approving(followOutcome);
    await approve();
    expect(followOutcome).toHaveBeenCalledWith(at(ROWS, 0).id, expect.any(AbortSignal));
    expect(status()).toContain('Approved. The request has left your queue.');
    expect(status()).not.toContain('call was made');
    await act(async () => {
      answer(recorded('failed'));
      await Promise.resolve();
    });
    expect(status()).toMatch(/Someone wants to .*tool 1.*”: The call was made and failed\./);
  });

  it('drops the outcomes, and those still to come, when the controller stands for another store', async () => {
    const answers: ((outcome: ApprovalOutcome) => void)[] = [];
    const { approve, view } = approving(
      () =>
        new Promise<ApprovalOutcome>((resolve) => {
          answers.push(resolve);
        })
    );
    await approve();
    await approve();
    const answer = async (index: number): Promise<void> => {
      await act(async () => {
        at(answers, index)({ status: 'made' });
        await Promise.resolve();
      });
    };
    await answer(0);
    expect(status()).toContain('tool 1');
    // `fakeController` gives each controller its own `readCard`, which is what a new store has.
    view.rerender(<Approvals controller={fakeController()} />);
    expect(status()).not.toContain('tool 1');
    await answer(1);
    expect(status()).not.toContain('call was made');
  });

  it('adds nothing when no outcome comes, or after a no', async () => {
    const followOutcome = vi.fn(() => Promise.resolve(undefined));
    const { user, approve } = approving(followOutcome);
    await approve();
    expect(status()).not.toContain('call was made');
    await user.click(at(screen.getAllByRole('button', { name: 'Deny' }), 0));
    expect(followOutcome).toHaveBeenCalledTimes(1);
  });

  it('follows up to three of the requests approved with "Approve selected", and no refused one', async () => {
    const user = userEvent.setup();
    const rows = queueRows(5);
    const followOutcome = vi.fn((id: string) =>
      Promise.resolve<ApprovalOutcome>(recorded(id === at(rows, 1).id ? 'failed' : 'succeeded'))
    );
    renderController(
      fakeController({
        approvals: rows.map((row) => ({ ...row, arguments_state: 'not_enabled' as const })),
        followOutcome,
        approveMany: (ids) =>
          Promise.resolve({
            ok: true,
            results: ids.map((id, index) =>
              index === 0
                ? { id, ok: false, error: { kind: 'conflict', code: 'x', title: 'No' } }
                : { id, ok: true, approval: at(rows, index) }
            ),
          }),
      })
    );
    for (const box of screen.getAllByRole('checkbox')) await user.click(box);
    await user.click(screen.getByRole('button', { name: /^Approve selected/ }));
    await user.click(screen.getByRole('button', { name: 'Confirm approving 5' }));
    await waitFor(() => {
      expect(status()).toContain('tool 4');
    });
    expect(followOutcome.mock.calls.map(([id]) => id)).toEqual(
      rows.slice(1, 4).map((row) => row.id)
    );
    expect(status()).toMatch(/tool 2.*”: The call was made and failed\./);
    expect(status()).not.toContain('tool 1');
  });

  it('keeps the outcomes of the last three', async () => {
    const { approve } = approving(() => Promise.resolve({ status: 'made' }));
    for (let n = 0; n < 4; n += 1) await approve();
    await waitFor(() => {
      expect(status()).toContain('tool 4');
    });
    expect(status()).not.toContain('tool 1');
    expect(status().match(/The call was made\./g)).toHaveLength(3);
  });

  it('stops following when the component goes, and reports a controller that rejects', async () => {
    const signals: AbortSignal[] = [];
    const { approve, view } = approving((_id, signal) => {
      if (signal !== undefined) signals.push(signal);
      return new Promise(() => undefined);
    });
    await approve();
    view.unmount();
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    cleanup();

    const report = vi.fn();
    vi.stubGlobal('reportError', report);
    const again = approving(() => Promise.reject(new Error('host bug')));
    await again.approve();
    await waitFor(() => {
      expect(report).toHaveBeenCalled();
    });
    expect(within(document.body).queryByRole('alert')).toBeNull();
  });
});
