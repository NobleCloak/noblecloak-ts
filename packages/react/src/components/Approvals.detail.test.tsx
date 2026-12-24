// @vitest-environment jsdom
/**
 * Every state of a card's read, as `<Approvals>` shows it on the card; and the parts of the open detail that have no
 * card equivalent (the retry countdown, the request id, Copy digest, the outcome facts, Close), pinned on `<Detail>`,
 * which `<ApprovalRequest>` still renders.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApprovalDetailState, ApprovalDetailStatus } from '../approvals-types.js';
import { MARKER, at, cardsOf, queueRows, renderController } from '../testing/component-harness.js';
import { axe } from '../testing/axe.js';
import { iso, someoneWants } from '../testing/isolates.js';
import { DETAIL_STATUSES, detailStates, fakeController } from '../testing/fake-controller.js';
import type { FakeController } from '../testing/fake-controller.js';
import { Detail } from './detail.js';
import { createTranslate } from './labels.js';
import type { ApprovalsLabels } from './labels.js';

afterEach(cleanup);

const ARGS = { amount: 4200, note: MARKER };

function controllerFor(status: ApprovalDetailStatus, withArguments = false): FakeController {
  const read = detailStates('apr_1', withArguments ? { arguments: ARGS } : {})[status];
  return fakeController({ approvals: queueRows(1), details: cardsOf(read) });
}

function decisionButtons(): HTMLButtonElement[] {
  return ['Approve', 'Deny'].flatMap((name) =>
    screen.queryAllByRole<HTMLButtonElement>('button', { name })
  );
}

const showDetails = (): void => {
  fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
};

describe('T40: every state of a card renders its text', () => {
  it('loading: a status with the loading text, no buttons to decide', () => {
    renderController(controllerFor('loading'));
    expect(screen.getByRole('status', { busy: true }).textContent).toBe(
      'Loading what it wants to do…'
    );
    expect(decisionButtons()).toEqual([]);
  });

  it('loaded with arguments: the arguments, and no claim that they are withheld', () => {
    renderController(controllerFor('loaded', true));
    expect(document.querySelector('.nc-card-fields')?.textContent).toContain(MARKER);
    expect(screen.queryByText(/not shown to you/)).toBeNull();
  });

  it('loaded without arguments: the digest-only wording on the card, and the whole digest in the raw approval', () => {
    renderController(controllerFor('loaded'));
    expect(
      screen.getByText(
        'The arguments of this call are not shown to you. You are approving the call as the agent sent it.'
      )
    ).toBeDefined();
    expect(screen.getByRole('article').textContent).not.toContain('a3f1c0de');
    showDetails();
    const raw = at([...document.querySelectorAll<HTMLElement>('.nc-raw')], 0);
    expect(within(raw).getByText('a3f1c0de'.repeat(8))).toBeDefined();
    expect(screen.queryByRole('heading', { name: /full call/ })).toBeNull();
  });

  it('refreshing: still shows the request and its call, and turns the actions off', () => {
    renderController(controllerFor('refreshing', true));
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(
      someoneWants('issue refund', 'ext:billing')
    );
    expect(document.body.textContent).toContain(MARKER);
    expect(decisionButtons().map((button) => button.disabled)).toEqual([true, true]);
  });

  it('resolved: what happened and who decided, by name, no actions', () => {
    const read = detailStates('apr_1', {
      approval: {
        approver: { id: 'user_ana', kind: 'user', display_name: 'Ana' },
        resolved_at: '2026-10-05T12:30:00Z',
        resolution_history: [
          {
            resolution: 'approved',
            by: { id: 'user_ana', kind: 'user', display_name: 'Ana' },
            at: '2026-10-05T12:30:00Z',
            reason: 'Checked',
          },
          {
            resolution: 'escalated-elsewhere',
            by: { id: 'user_bo', kind: 'user', display_name: 'Bo' },
            at: '2026-10-05T12:10:00Z',
          },
        ],
      },
    }).resolved;
    renderController(fakeController({ approvals: queueRows(1), details: cardsOf(read) }));
    expect(decisionButtons()).toEqual([]);
    expect(screen.getByText(/No arguments were returned for this request\./)).toBeDefined();
    showDetails();
    expect(screen.getByText(`approved by ${iso('Ana')}`, { exact: false })).toBeDefined();
    // An unknown resolution is shown verbatim and offers no action.
    expect(screen.getByText(`escalated-elsewhere by ${iso('Bo')}`, { exact: false })).toBeDefined();
    expect(screen.getByText('Checked')).toBeDefined();
    expect(decisionButtons()).toEqual([]);
  });

  it('not found: says the request is gone', () => {
    renderController(controllerFor('not_found'));
    expect(screen.getByText('This request is gone, or you can no longer see it.')).toBeDefined();
  });

  it('unavailable: says so, and Try again reads the card again', async () => {
    const user = userEvent.setup();
    const controller = controllerFor('unavailable');
    renderController(controller);
    expect(
      screen.getByText(
        'The service is temporarily unavailable. This request cannot be decided until it loads.'
      )
    ).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(controller.calls.filter((call) => call.method !== 'readCard')).toEqual([
      { method: 'retryCard', args: ['apr_1'] },
    ]);
  });

  it('forbidden: text about access', () => {
    renderController(controllerFor('forbidden'));
    expect(screen.getByText('You do not have access to this request.')).toBeDefined();
  });

  it('session expired: says so and offers Sign in again, which calls onSignIn when given', async () => {
    const user = userEvent.setup();
    let signedIn = 0;
    renderController(controllerFor('unauthorized'), {
      onSignIn: () => {
        signedIn += 1;
      },
    });
    expect(screen.getByText('Your session has expired.')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(signedIn).toBe(1);
  });

  it('session expired without onSignIn: Sign in again refreshes the controller', async () => {
    const user = userEvent.setup();
    const controller = controllerFor('unauthorized');
    renderController(controller);
    await user.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(controller.calls.filter((call) => call.method !== 'readCard')).toEqual([
      { method: 'refresh', args: [] },
    ]);
  });

  it('error: shows the error and a Try again that reads the card again', async () => {
    const user = userEvent.setup();
    const controller = controllerFor('error');
    renderController(controller);
    expect(screen.getByText('The network connection failed.')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(controller.calls.filter((call) => call.method !== 'readCard')).toEqual([
      { method: 'retryCard', args: ['apr_1'] },
    ]);
  });

  it('buttons are enabled only in loaded', () => {
    for (const status of DETAIL_STATUSES) {
      const { unmount } = renderController(controllerFor(status));
      const enabled = decisionButtons().filter((button) => !button.disabled);
      expect(enabled.length, status).toBe(status === 'loaded' ? 2 : 0);
      unmount();
    }
  });

  it('moves focus to the details heading when they open, and back to the toggle when they close', async () => {
    const user = userEvent.setup();
    renderController(
      fakeController({
        approvals: queueRows(2),
        details: cardsOf(detailStates('apr_1').loaded, detailStates('apr_2').loaded),
      })
    );
    const second = at(screen.getAllByRole('article'), 1);
    const toggle = within(second).getByRole('button', { name: 'Show details' });
    await user.click(toggle);
    expect(document.activeElement).toBe(within(second).getByRole('heading', { name: 'Details' }));
    await user.click(within(second).getByRole('button', { name: 'Hide details' }));
    expect(within(second).queryByRole('heading', { name: 'Details' })).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it('does not take focus for cards that are read when it mounts', () => {
    renderController(controllerFor('loaded'));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('T32: the buttons are disabled in every state but loaded, and while a resolve is in flight', () => {
  it.each(DETAIL_STATUSES.filter((status) => status !== 'loaded'))('%s', (status) => {
    renderController(controllerFor(status));
    for (const button of decisionButtons()) expect(button.disabled).toBe(true);
  });

  it('refreshing shows both buttons, both disabled', () => {
    renderController(controllerFor('refreshing'));
    expect(decisionButtons().map((button) => button.disabled)).toEqual([true, true]);
  });

  it('while the controller reports a resolve in flight for the card', () => {
    renderController(
      fakeController({
        approvals: queueRows(1),
        details: cardsOf(detailStates('apr_1').loaded),
        resolving: new Set(['apr_1']),
      })
    );
    expect(decisionButtons().map((button) => button.disabled)).toEqual([true, true]);
    expect(screen.getByText('Sending your decision…', { selector: 'p' })).toBeDefined();
  });

  it('a loaded card whose approval is no longer pending offers no decision', () => {
    const read = detailStates('apr_1', { approval: { state: 'consumed' } }).loaded;
    renderController(fakeController({ approvals: queueRows(1), details: cardsOf(read) }));
    expect(decisionButtons().map((button) => button.disabled)).toEqual([true, true]);
  });
});

describe('T34: an unavailable card never says the person is ineligible', () => {
  it('shows temporary unavailability, Approve and Deny off', () => {
    renderController(controllerFor('unavailable'));
    const text = document.body.textContent;
    expect(text).not.toMatch(/not eligible|ineligible/i);
    expect(text).toContain('temporarily unavailable');
    expect(decisionButtons().filter((button) => !button.disabled)).toEqual([]);
  });
});

describe('T36: forbidden shows text about access, not eligibility', () => {
  it('says access, never eligibility', () => {
    renderController(controllerFor('forbidden'));
    const text = document.body.textContent;
    expect(text).toContain('You do not have access to this request.');
    expect(text).not.toMatch(/eligib/i);
  });
});

describe('T21: accessibility of every card state', () => {
  it('covers every ApprovalDetailStatus the type has (a missing one also fails to compile)', () => {
    expect([...DETAIL_STATUSES].sort()).toEqual(Object.keys(detailStates('apr_1')).sort());
  });

  // One test per state, each with its own timeout: axe is slow on a loaded machine, and one failing state names itself.
  it.each(DETAIL_STATUSES)(
    'has no axe violations (colour contrast aside) in the %s state, with and without arguments',
    async (status) => {
      for (const withArguments of [false, true]) {
        const { container, unmount } = renderController(controllerFor(status, withArguments));
        expect((await axe(container)).violations, `${status} ${String(withArguments)}`).toEqual([]);
        unmount();
      }
    },
    20_000
  );

  it('names the reason box and every button', () => {
    renderController(controllerFor('loaded'));
    expect(screen.getByRole('textbox', { name: 'Reason (optional)' })).toBeDefined();
    for (const button of screen.getAllByRole('button')) {
      expect(button.textContent.trim().length).toBeGreaterThan(0);
    }
  });

  it('keyboard order: the tabs, then on the card the reason box, Approve, Deny, Show details', async () => {
    const user = userEvent.setup();
    renderController(controllerFor('loaded'));
    const order = [
      'Waiting for me',
      'Waiting on others',
      'Reason (optional)',
      'Approve',
      'Deny',
      'Show details',
    ];
    const names: string[] = [];
    for (let remaining = order.length; remaining > 0; remaining -= 1) {
      await user.tab();
      const active = document.activeElement;
      names.push(
        active instanceof HTMLTextAreaElement
          ? (active.labels[0]?.textContent ?? '')
          : (active?.textContent ?? '')
      );
    }
    expect(names.map((name, index) => name.includes(at(order, index)))).toEqual(
      order.map(() => true)
    );
  });
});

describe('adv-5: the words the page adds around values are labels', () => {
  it('the UTC suffix and the count summaries follow the labels prop', () => {
    let deep: unknown = [1, 2, 3];
    for (let level = 0; level < 10; level += 1) deep = { next: deep };
    // Padded past the card's fields, so the call is read in full.
    const read = detailStates('apr_1', { arguments: { deep, pad: 'p'.repeat(300) } }).loaded;
    renderController(fakeController({ approvals: queueRows(1), details: cardsOf(read) }), {
      labels: {
        timeUtc: '{time} (UTC)',
        jsonMoreMembers: '<{count} elementos>',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Read full message to approve' }));
    showDetails();
    const times = document.querySelectorAll('.nc-raw time');
    expect(times.length).toBeGreaterThan(0);
    for (const time of times) expect(time.textContent).toMatch(/\(UTC\)$/);
    expect(document.querySelector('pre.nc-json')?.textContent).toContain('<1 elementos>');
  });
});

/**
 * The open detail as `<Approvals>` composed it before cards, and as `<ApprovalRequest>` still does: the detail, a
 * Close that drops it, the reason kept here and a live region for the copy result. The parts below have no card
 * equivalent: a card shows no countdown, request id, Copy digest, outcome facts or Close.
 */
function DetailHost({
  detail,
  labels,
  onClose,
}: {
  readonly detail: ApprovalDetailState;
  readonly labels?: ApprovalsLabels;
  readonly onClose?: () => void;
}) {
  const t = createTranslate(labels);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const controller = fakeController({ approvals: queueRows(1), detail });
  return (
    <div className="nc-root nc-approvals">
      <Detail
        detail={detail}
        controller={controller}
        decide={controller}
        t={t}
        headingId="detail-heading"
        headingRef={headingRef}
        {...(onClose === undefined ? {} : { onClose })}
        reason={reason}
        onReasonChange={setReason}
        onSignIn={() => undefined}
        onCopyResult={(copied) => {
          setMessage(t(copied ? 'callCopied' : 'callCopyFailed'));
        }}
        onResolved={() => undefined}
      />
      <div role="status">{message}</div>
    </div>
  );
}

describe('the open detail (<Detail>, as <ApprovalRequest> renders it)', () => {
  it('under an argument view: says what was hidden, warns of the requester, and does not call the call full', () => {
    const detail = detailStates('apr_1', {
      arguments: ARGS,
      approval: {
        requester_match: 'none',
        arguments_view: {
          default: 'withhold',
          withheld: [{ path: '.api_key' }],
          masked: [],
          applied_by: 'deployment',
        },
      },
    }).loaded;
    render(<DetailHost detail={detail} />);
    const shown = document.body.textContent;
    expect(shown).toContain('could not be matched to a member');
    expect(shown).toContain('1 field withheld');
    expect(shown).toContain('.api_key');
    expect(shown).toContain('The call, as this request is allowed to show it');
    expect(shown).not.toContain('The full call, as returned for this request');
    expect(shown).not.toContain('Show the full call');
  });

  it('unavailable: the countdown and the request id, and Try again calls retryDetail', async () => {
    const user = userEvent.setup();
    const retried: string[] = [];
    const detail = detailStates('apr_1').unavailable;
    render(
      <Detail
        detail={detail}
        controller={{
          retryDetail: () => {
            retried.push('retryDetail');
          },
        }}
        t={createTranslate(undefined)}
        headingId="h"
        headingRef={{ current: null }}
        reason=""
        onReasonChange={() => undefined}
        onSignIn={() => undefined}
        onCopyResult={() => undefined}
        onResolved={() => undefined}
      />
    );
    expect(screen.getByText('Trying again in 2 seconds.')).toBeDefined();
    expect(screen.getByText('Request ID: req_fake')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retried).toEqual(['retryDetail']);
  });

  it('unavailable: the countdown counts down each second and ends at "Trying again now…"', () => {
    vi.useFakeTimers();
    try {
      render(<DetailHost detail={{ ...detailStates('apr_1').unavailable, retryingInMs: 3000 }} />);
      expect(screen.getByText('Trying again in 3 seconds.')).toBeDefined();
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText('Trying again in 1 seconds.')).toBeDefined();
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.getByText('Trying again now…')).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('forbidden: the request id', () => {
    render(<DetailHost detail={detailStates('apr_1').forbidden} />);
    expect(screen.getByText('You do not have access to this request.')).toBeDefined();
    expect(screen.getByText('Request ID: req_fake')).toBeDefined();
  });

  it('resolved: the outcome and who decided, as facts', () => {
    const detail = detailStates('apr_1', {
      approval: {
        approver: { id: 'user_ana', kind: 'user' },
        resolved_at: '2026-10-05T12:30:00Z',
      },
    }).resolved;
    render(<DetailHost detail={detail} />);
    expect(screen.getByText('Outcome').nextElementSibling?.textContent).toBe('approved');
    expect(screen.getByText('Decided by').nextElementSibling?.textContent).toBe('user_ana');
    expect(decisionButtons()).toEqual([]);
  });

  it('keyboard order: Copy digest, the reason box, Approve, Deny, Close', async () => {
    const user = userEvent.setup();
    render(<DetailHost detail={detailStates('apr_1').loaded} onClose={() => undefined} />);
    const order = ['Copy digest', 'Reason (optional)', 'Approve', 'Deny', 'Close'];
    const names: string[] = [];
    for (let remaining = order.length; remaining > 0; remaining -= 1) {
      await user.tab();
      const active = document.activeElement;
      names.push(
        active instanceof HTMLTextAreaElement
          ? (active.labels[0]?.textContent ?? '')
          : (active?.textContent ?? '')
      );
    }
    expect(names.map((name, index) => name.includes(at(order, index)))).toEqual(
      order.map(() => true)
    );
  });

  describe('Copy digest', () => {
    function stubClipboard(writeText: () => Promise<void>): void {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    }

    it('says so in the live region when the digest was copied', async () => {
      const user = userEvent.setup();
      const writeText = vi.fn(() => Promise.resolve());
      render(<DetailHost detail={detailStates('apr_1').loaded} />);
      stubClipboard(writeText);
      await user.click(screen.getByRole('button', { name: 'Copy digest' }));
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(await screen.findByText('Digest copied.')).toBeDefined();
    });

    it('says so when the clipboard refuses, and the digest stays on the page', async () => {
      const user = userEvent.setup();
      render(<DetailHost detail={detailStates('apr_1').loaded} />);
      stubClipboard(() => Promise.reject(new Error('denied')));
      await user.click(screen.getByRole('button', { name: 'Copy digest' }));
      expect(
        await screen.findByText('The digest could not be copied. Select it and copy it by hand.')
      ).toBeDefined();
      expect(screen.queryByText('Digest copied.')).toBeNull();
      expect(document.querySelector('.nc-digest')?.textContent).not.toBe('');
    });

    it('says so when the browser has no clipboard', async () => {
      const user = userEvent.setup();
      render(<DetailHost detail={detailStates('apr_1').loaded} />);
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      await user.click(screen.getByRole('button', { name: 'Copy digest' }));
      expect(
        await screen.findByText('The digest could not be copied. Select it and copy it by hand.')
      ).toBeDefined();
    });
  });
});
