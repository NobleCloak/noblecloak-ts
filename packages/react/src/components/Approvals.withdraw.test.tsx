// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ApprovalSummary,
  ApprovalsController,
  ApprovalsError,
  ResolveResult,
} from '../approvals-types.js';
import { at, queueRows, renderController } from '../testing/component-harness.js';
import { detailStates, fakeController } from '../testing/fake-controller.js';
import { Approvals } from './Approvals.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const others = (
  approvals: readonly ApprovalSummary[]
): NonNullable<ApprovalsController['others']> => ({
  status: 'ready',
  approvals,
  truncated: false,
  connection: 'live',
});

const ok = (approval: ApprovalSummary): ResolveResult => ({
  ok: true,
  approval: { ...approval, state: 'withdrawn' },
});

const conflict = (code: string, state: ApprovalSummary['state']): ResolveResult => ({
  ok: false,
  error: {
    kind: 'conflict',
    code,
    status: 409,
    title: 'Conflict',
    current: { ...at(queueRows(1), 0), state },
  },
});

const ROWS = queueRows(3);

/** Renders three requests of the caller's and goes to their tab. */
async function waitingTab(extra: Partial<ApprovalsController>) {
  const user = userEvent.setup();
  const view = renderController(fakeController({ others: others(ROWS), ...extra }));
  await user.click(screen.getByRole('button', { name: /^Waiting on others/ }));
  return { user, view };
}

const card = (index: number): HTMLElement => at(screen.getAllByRole('article'), index);
/** The module's live region (a card that is loading has a status of its own). */
const said = (): string => document.querySelector('.nc-live')?.textContent ?? '';
const withdrawOf = (index: number): HTMLElement =>
  within(card(index)).getByRole('button', { name: 'Withdraw' });

describe('Withdraw is offered', () => {
  it('on every card of Waiting on others, and on no card of another tab', async () => {
    const user = userEvent.setup();
    renderController(
      fakeController({
        approvals: queueRows(2),
        others: others(ROWS),
        recent: { status: 'ready', approvals: ROWS, more: false, loadingMore: false },
        loadRecent: () => Promise.resolve(),
        withdraw: () => Promise.resolve(conflict('already_resolved', 'rejected')),
      })
    );
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Waiting on others/ }));
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(3);
  });

  it('not at all by a controller without withdraw', async () => {
    await waitingTab({});
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });

  it('not on a card whose read says the request is no longer pending', async () => {
    const row = at(ROWS, 0);
    await waitingTab({
      withdraw: () => Promise.resolve(ok(row)),
      details: new Map([
        [row.id, { id: row.id, status: 'resolved', approval: { ...row, state: 'rejected' } }],
      ]),
    });
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(2);
  });
});

describe('withdrawing', () => {
  it('asks once more with the title, and Cancel sends nothing and returns focus', async () => {
    const withdraw = vi.fn(() => Promise.resolve(ok(at(ROWS, 0))));
    const { user } = await waitingTab({ withdraw });
    const title = within(card(0)).getByRole('heading', { level: 3 }).textContent;
    withdrawOf(0).focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Withdraw this request?' });
    expect(dialog.textContent).toContain(`Do you want to withdraw “\u2068${title}\u2069”?`);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(withdrawOf(0));
    expect(withdraw).not.toHaveBeenCalled();
  });

  it('by keyboard, takes the card away, says nobody is asked and focuses the next card', async () => {
    const withdraw = vi.fn(() => Promise.resolve(ok(at(ROWS, 1))));
    const { user } = await waitingTab({ withdraw });
    const next = within(card(2)).getByRole('heading', { level: 3 });
    withdrawOf(1).focus();
    await user.keyboard('{Enter}');
    const confirm = screen.getByRole('button', { name: 'Withdraw request' });
    confirm.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(2);
    });
    expect(withdraw).toHaveBeenCalledExactlyOnceWith(at(ROWS, 1).id);
    expect(said()).toContain('Withdrawn. Nobody is asked any more.');
    expect(document.activeElement).toBe(next);
    // The tab counts what it shows.
    expect(screen.getByRole('button', { name: 'Waiting on others 2' })).toBeDefined();
  });

  it('focuses the heading after the last card', async () => {
    const withdraw = (): Promise<ResolveResult> => Promise.resolve(ok(at(ROWS, 2)));
    const { user } = await waitingTab({ withdraw });
    await user.click(withdrawOf(2));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(2);
    });
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 2, name: /waiting on others/i })
    );
  });

  it('closes the open detail of the card it withdrew, and does not bring the request back above', async () => {
    const id = at(ROWS, 0).id;
    const closeDetail = vi.fn();
    // The fake keeps holding the detail: a controller may not have let go of it yet.
    const { user } = await waitingTab({
      withdraw: () => Promise.resolve(ok(at(ROWS, 0))),
      detail: detailStates(id).loaded,
      closeDetail,
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => {
      expect(said()).toContain('Withdrawn.');
    });
    expect(closeDetail).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('leaves focus where it is when the answer lands after the person changed tab', async () => {
    let answer: (result: ResolveResult) => void = () => undefined;
    const { user } = await waitingTab({
      recent: { status: 'ready', approvals: [], more: false, loadingMore: false },
      loadRecent: () => Promise.resolve(),
      withdraw: () =>
        new Promise<ResolveResult>((resolve) => {
          answer = resolve;
        }),
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    const history = screen.getByRole('button', { name: 'History' });
    await user.click(history);
    await act(async () => {
      answer(ok(at(ROWS, 0)));
      await Promise.resolve();
    });
    expect(said()).toContain('Withdrawn.');
    expect(document.activeElement).toBe(history);
  });

  it('says a refusal that lands after the person changed tab, without taking focus', async () => {
    let answer: (result: ResolveResult) => void = () => undefined;
    const { user } = await waitingTab({
      withdraw: () =>
        new Promise<ResolveResult>((resolve) => {
          answer = resolve;
        }),
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    const mine = screen.getByRole('button', { name: /^Waiting for me/ });
    await user.click(mine);
    await act(async () => {
      answer(conflict('already_resolved', 'rejected'));
      await Promise.resolve();
    });
    expect(screen.getByRole('alert').textContent).toContain('someone has already answered it');
    expect(document.activeElement).toBe(mine);
  });

  it('sends one request for two quick clicks, and says it is on its way', async () => {
    let answer: (result: ResolveResult) => void = () => undefined;
    const withdraw = vi.fn(
      () =>
        new Promise<ResolveResult>((resolve) => {
          answer = resolve;
        })
    );
    const { user } = await waitingTab({ withdraw });
    await user.click(withdrawOf(0));
    const confirm = screen.getByRole('button', { name: 'Withdraw request' });
    act(() => {
      confirm.click();
      confirm.click();
    });
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(card(0).textContent).toContain('Withdrawing your request…');
    expect((withdrawOf(0) as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(within(card(0)).getByRole('heading', { level: 3 }));
    await act(async () => {
      answer(ok(at(ROWS, 0)));
      await Promise.resolve();
    });
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('moves focus to the card only once the question has left the page', async () => {
    const { user } = await waitingTab({
      withdraw: () => new Promise<ResolveResult>(() => undefined),
    });
    const heading = within(card(0)).getByRole('heading', { level: 3 });
    // A browser ignores a focus call while a modal is open; jsdom has no modality, so the page is asked at that moment.
    const questionOpen: boolean[] = [];
    heading.addEventListener('focus', () => {
      questionOpen.push(screen.queryByRole('dialog') !== null);
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    expect(questionOpen).toEqual([false]);
    expect(document.activeElement).toBe(heading);
  });

  it.each([
    ['already_resolved', 'rejected', 'someone has already answered it.'],
    ['obligation_consumed', 'consumed', 'the approval has already been used.'],
    ['obligation_expired', 'expired', 'it ran out of time.'],
  ] as const)('says why on %s, above the cards', async (code, state, words) => {
    const { user } = await waitingTab({
      withdraw: () => Promise.resolve(conflict(code, state)),
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(`was not withdrawn: ${words}`);
    expect(alert.textContent).toContain(`Its state now: ${state}.`);
    expect(alert.textContent).toContain('Someone wants to');
    expect(document.activeElement).toBe(alert);
    // The list says what it holds: the card is still there until the list drops it.
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(said()).not.toContain('Withdrawn.');
    // Another tab takes the notice away.
    await user.click(screen.getByRole('button', { name: /^Waiting for me/ }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the notice when the card has left the list by the time the answer lands', async () => {
    let answer: (result: ResolveResult) => void = () => undefined;
    const withdraw = (): Promise<ResolveResult> =>
      new Promise<ResolveResult>((resolve) => {
        answer = resolve;
      });
    // One `readCard` across both: a new snapshot of the same store.
    const readCard = (): void => undefined;
    const { user, view } = await waitingTab({ withdraw, readCard });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    view.rerender(
      <Approvals
        controller={fakeController({ others: others(ROWS.slice(1)), withdraw, readCard })}
      />
    );
    await act(async () => {
      answer(conflict('already_resolved', 'approved'));
      await Promise.resolve();
    });
    expect(screen.getByRole('alert').textContent).toContain('someone has already answered it');
  });

  it.each([
    ['a refusal', conflict('already_resolved', 'approved')],
    ['a success', ok(at(ROWS, 0))],
    [
      'a failure',
      { ok: false, error: { kind: 'network', code: 'network', title: 'No network', local: true } },
    ],
  ] satisfies [string, ResolveResult][])(
    'says nothing of %s that lands after the controller stands for another store',
    async (_, result) => {
      let answer: (result: ResolveResult) => void = () => undefined;
      const withdraw = (): Promise<ResolveResult> =>
        new Promise<ResolveResult>((resolve) => {
          answer = resolve;
        });
      const { user, view } = await waitingTab({ withdraw });
      await user.click(withdrawOf(0));
      await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
      // `fakeController` gives each controller its own `readCard`, which is what a new store has.
      view.rerender(<Approvals controller={fakeController({ others: others(ROWS), withdraw })} />);
      await act(async () => {
        answer(result);
        await Promise.resolve();
      });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(said()).not.toContain('Withdrawn.');
      expect(screen.getAllByRole('article')).toHaveLength(3);
    }
  );

  it.each([
    ['a refusal', conflict('already_resolved', 'approved')],
    [
      'a failure',
      { ok: false, error: { kind: 'network', code: 'network', title: 'No network', local: true } },
    ],
  ] satisfies [string, ResolveResult][])(
    'drops %s it was saying when the controller stands for another store',
    async (_, result) => {
      const withdraw = (): Promise<ResolveResult> => Promise.resolve(result);
      const { user, view } = await waitingTab({ withdraw });
      await user.click(withdrawOf(0));
      await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
      await screen.findByRole('alert');
      view.rerender(<Approvals controller={fakeController({ others: others(ROWS), withdraw })} />);
      expect(screen.queryByRole('alert')).toBeNull();
    }
  );

  it.each([
    ['forbidden', 'forbidden', 'only the one who asked can withdraw it'],
    ['forbidden', 'insufficient_scope', 'You do not have access to this request.'],
    ['not_found', 'not_found', 'This request is gone, or you can no longer see it.'],
    ['conflict', 'something_new', 'This request changed while you were looking at it.'],
  ] as const)('says why on a %s refusal (%s)', async (kind, code, words) => {
    const error = { kind, code, status: 403, title: 'No' } as ApprovalsError;
    const { user } = await waitingTab({
      withdraw: () => Promise.resolve({ ok: false, error }),
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    expect((await screen.findByRole('alert')).textContent).toContain(words);
  });

  it('keeps the card on a network failure, and tries again when asked', async () => {
    const failure: ResolveResult = {
      ok: false,
      error: { kind: 'network', code: 'network', title: 'No network', local: true },
    };
    const withdraw = vi
      .fn<(id: string) => Promise<ResolveResult>>()
      .mockResolvedValueOnce(failure)
      .mockResolvedValueOnce(ok(at(ROWS, 0)));
    const { user } = await waitingTab({ withdraw });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    const alert = await within(card(0)).findByRole('alert');
    expect(alert.textContent).toContain('The network connection failed.');
    expect(document.activeElement).toBe(alert);
    expect(screen.getAllByRole('article')).toHaveLength(3);
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => {
      expect(screen.getAllByRole('article')).toHaveLength(2);
    });
    expect(withdraw).toHaveBeenCalledTimes(2);
  });

  it('still says a failure that landed after the person left the tab, without taking focus', async () => {
    let answer: (result: ResolveResult) => void = () => undefined;
    const { user } = await waitingTab({
      withdraw: () =>
        new Promise<ResolveResult>((resolve) => {
          answer = resolve;
        }),
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    await user.click(screen.getByRole('button', { name: /^Waiting for me/ }));
    await act(async () => {
      answer({
        ok: false,
        error: { kind: 'network', code: 'network', title: 'No network', local: true },
      });
      await Promise.resolve();
    });
    const back = screen.getByRole('button', { name: /^Waiting on others/ });
    await user.click(back);
    expect(within(card(0)).getByRole('alert').textContent).toContain('network connection failed');
    expect(document.activeElement).toBe(back);
    // Sending again takes the failure away.
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    expect(within(card(0)).queryByRole('alert')).toBeNull();
  });

  it('says a host controller’s throw is a failure, reports it, and keeps the card', async () => {
    const report = vi.fn();
    vi.stubGlobal('reportError', report);
    const cause = new Error('host bug');
    const { user } = await waitingTab({
      withdraw: () => Promise.reject(cause),
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    expect((await within(card(0)).findByRole('alert')).textContent).toContain('unavailable');
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(report).toHaveBeenCalledExactlyOnceWith(cause);
  });

  it.each([
    [undefined, 'may not have been withdrawn. Try again in a moment.'],
    [7000, 'Try again in 7 seconds.'],
  ])('does not say an unavailable service is being tried again (wait %s)', async (wait, words) => {
    const error: ApprovalsError = {
      kind: 'unavailable',
      code: 'service_unavailable',
      status: 503,
      title: 'Unavailable',
      ...(wait === undefined ? {} : { retryAfterMs: wait }),
    };
    const { user } = await waitingTab({
      withdraw: () => Promise.resolve({ ok: false, error }),
    });
    await user.click(withdrawOf(0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    const alert = await within(card(0)).findByRole('alert');
    expect(alert.textContent).toContain(words);
    expect(alert.textContent).not.toContain('Trying again');
  });

  it('uses the host’s words', async () => {
    const user = userEvent.setup();
    render(
      <Approvals
        controller={fakeController({
          others: others(ROWS),
          withdraw: () => Promise.resolve(ok(at(ROWS, 0))),
        })}
        labels={{ withdraw: 'Take back', resultWithdrawn: 'Taken back.' }}
      />
    );
    await user.click(screen.getByRole('button', { name: /^Waiting on others/ }));
    await user.click(at(screen.getAllByRole('button', { name: 'Take back' }), 0));
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    await waitFor(() => {
      expect(said()).toContain('Taken back.');
    });
  });
});
