// @vitest-environment jsdom
/**
 * `<Approvals>` as three tabs of full-width cards: Waiting for me (decide), Waiting on others (watch) and History.
 * A card's content is read when it scrolls into view (`IntersectionObserver`, `rootMargin: 200px`), released when it
 * leaves; without an observer the first 10 are read.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PROPOSE_POLICY_SET_TOOL } from '../approvals-proposal.js';
import type {
  ApprovalDetailState,
  ApprovalsController,
  AudienceState,
  JsonObject,
} from '../approvals-types.js';
import { axe } from '../testing/axe.js';
import { at, queueRows } from '../testing/component-harness.js';
import { approvalSummary, detailStates, fakeController } from '../testing/fake-controller.js';
import type { FakeController } from '../testing/fake-controller.js';
import { Approvals } from './Approvals.js';

afterEach(cleanup);

/** An `IntersectionObserver` the test drives: it records what is observed and calls back when told. */
class FakeObserver {
  static readonly instances: FakeObserver[] = [];
  readonly observed = new Set<Element>();
  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit | undefined
  ) {
    FakeObserver.instances.push(this);
  }
  observe(target: Element): void {
    this.observed.add(target);
  }
  unobserve(target: Element): void {
    this.observed.delete(target);
  }
  disconnect(): void {
    this.observed.clear();
  }
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  /** Reports each of `targets` as entering (or leaving) the view. */
  fire(targets: readonly Element[], isIntersecting: boolean): void {
    const entries = targets.map(
      (target) => ({ target, isIntersecting }) as unknown as IntersectionObserverEntry
    );
    this.callback(entries, this as unknown as IntersectionObserver);
  }
}

function live(): FakeObserver {
  const observer = FakeObserver.instances.at(-1);
  if (observer === undefined) throw new Error('no IntersectionObserver was made');
  return observer;
}

function cards(): HTMLElement[] {
  return screen.queryAllByRole('article');
}

function calledWith(controller: FakeController, method: string): unknown[] {
  return controller.calls.filter((call) => call.method === method).map((call) => call.args[0]);
}

function others(overrides: Partial<AudienceState> = {}): AudienceState {
  return {
    status: 'ready',
    approvals: [],
    truncated: false,
    connection: 'live',
    ...overrides,
  };
}

const tabNames = (): string[] =>
  within(screen.getByRole('group', { name: 'Approval requests' }))
    .getAllByRole('button')
    .map((button) => button.textContent);

describe('three tabs', () => {
  it('are Waiting for me, Waiting on others and History, in that order, with a count on the first two', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(3),
      truncated: true,
      loadRecent: () => Promise.resolve(),
    });
    const view = render(<Approvals controller={controller} />);
    expect(tabNames()).toEqual(['Waiting for me 3+', 'Waiting on others', 'History']);
    expect(
      screen.getByRole('button', { name: /Waiting for me/ }).getAttribute('aria-pressed')
    ).toBe('true');
    await user.click(screen.getByRole('button', { name: /Waiting on others/ }));
    view.rerender(
      <Approvals
        controller={{
          ...controller,
          others: others({ approvals: queueRows(2), truncated: false }),
        }}
      />
    );
    expect(tabNames()).toEqual(['Waiting for me 3+', 'Waiting on others 2', 'History']);
  });

  it('Waiting on others calls loadOthers once and shows its approvals as cards that decide nothing', async () => {
    const user = userEvent.setup();
    const rows = [
      approvalSummary({ id: 'apr_o1', tool_ref: 'ext:crm:send_email' }),
      approvalSummary({ id: 'apr_o2', tool_ref: 'ext:crm:delete_contact' }),
    ];
    const controller = fakeController({
      approvals: queueRows(1),
      others: others({ approvals: rows }),
      details: new Map(
        rows.map((row) => [
          row.id,
          detailStates(row.id, { approval: row, arguments: { a: 1 } }).loaded,
        ])
      ),
    });
    render(<Approvals controller={controller} />);
    expect(calledWith(controller, 'loadOthers')).toEqual([]);
    await user.click(screen.getByRole('button', { name: /Waiting on others/ }));
    expect(controller.calls.filter((call) => call.method === 'loadOthers')).toHaveLength(1);
    const shown = cards();
    expect(shown).toHaveLength(2);
    expect(shown[0]?.textContent).toContain('ext:crm:send_email');
    expect(shown[1]?.textContent).toContain('ext:crm:delete_contact');
    // Watch mode: the content and the details, never a decision.
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Your decision' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Show details' })).toHaveLength(2);
    // Pressing the tab again reads the list again.
    await user.click(screen.getByRole('button', { name: /Waiting on others/ }));
    expect(controller.calls.filter((call) => call.method === 'loadOthers')).toHaveLength(2);
  });

  it('reads "waiting on others" again when the controller dropped it while its tab is shown', async () => {
    const user = userEvent.setup();
    const base = fakeController({ others: others({ approvals: queueRows(1) }) });
    const view = render(<Approvals controller={base} />);
    await user.click(screen.getByRole('button', { name: /Waiting on others/ }));
    expect(calledWith(base, 'loadOthers')).toHaveLength(1);
    // An options change (baseUrl, scope, enabled) leaves `others` undefined: the tab asks for it again.
    const dropped: ApprovalsController = { ...base };
    delete (dropped as { others?: AudienceState }).others;
    view.rerender(<Approvals controller={dropped} />);
    await waitFor(() => {
      expect(calledWith(base, 'loadOthers')).toHaveLength(2);
    });
    // Rendering again with it still missing does not ask again.
    view.rerender(<Approvals controller={{ ...dropped }} />);
    expect(calledWith(base, 'loadOthers')).toHaveLength(2);
  });

  it('History calls loadRecent and shows the decided requests as cards that decide nothing', async () => {
    const user = userEvent.setup();
    const loadRecent = vi.fn(() => Promise.resolve());
    const decided = approvalSummary({ id: 'apr_d1', state: 'consumed', resolution: 'approved' });
    render(
      <Approvals
        controller={fakeController({
          approvals: queueRows(1),
          loadRecent,
          recent: { status: 'ready', approvals: [decided], more: false, loadingMore: false },
        })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect(loadRecent).toHaveBeenCalledTimes(1);
    expect(cards()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('a controller without readCard or loadOthers shows two tabs, and Show details opens the detail', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(2),
      loadRecent: () => Promise.resolve(),
    });
    delete controller.readCard;
    delete controller.releaseCard;
    delete controller.loadOthers;
    render(<Approvals controller={controller} />);
    expect(tabNames()).toEqual(['Waiting for me 2', 'History']);
    const second = at(cards(), 1);
    await user.click(within(second).getByRole('button', { name: 'Show details' }));
    expect(calledWith(controller, 'openDetail')).toEqual(['apr_2']);
    expect(calledWith(controller, 'readCard')).toEqual([]);
  });

  it('the older controller shows the open detail on its card, and that card can be decided', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(2),
      detail: detailStates('apr_2', {
        approval: { tool_ref: 'ext:billing:tool_2' },
        arguments: { amount: 5 },
      }).loaded,
    });
    delete controller.readCard;
    render(<Approvals controller={controller} />);
    const second = at(cards(), 1);
    expect(second.querySelector('.nc-card-fields dd')?.textContent).toBe('5');
    await user.click(within(second).getByRole('button', { name: 'Approve' }));
    expect(calledWith(controller, 'approve')).toEqual(['apr_2']);
  });

  it('shows no tabs when the controller has neither History nor Waiting on others', () => {
    const controller = fakeController({ approvals: queueRows(1) });
    delete controller.loadOthers;
    render(<Approvals controller={controller} />);
    expect(screen.queryByRole('group', { name: 'Approval requests' })).toBeNull();
    expect(cards()).toHaveLength(1);
  });

  it('keeps "Approve selected" and the live region on Waiting for me', async () => {
    const user = userEvent.setup();
    render(
      <Approvals
        controller={fakeController({
          approvals: queueRows(2, { arguments_state: 'not_enabled' }),
          approveMany: () => Promise.resolve({ ok: true, results: [] }),
          others: others({ approvals: queueRows(1) }),
        })}
      />
    );
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(document.querySelector('.nc-live')?.textContent).toContain(
      '2 requests are waiting for you.'
    );
    await user.click(at(screen.getAllByRole('checkbox'), 0));
    expect(screen.getByRole('button', { name: 'Approve selected (1)' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: /Waiting on others/ }));
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Approve selected/ })).toBeNull();
  });
});

describe('reads in view', () => {
  const original = globalThis.IntersectionObserver;
  beforeEach(() => {
    FakeObserver.instances.length = 0;
    globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver;
    return () => {
      globalThis.IntersectionObserver = original;
    };
  });

  it('reads exactly the cards that enter the view, with a 200px margin, and releases those that leave', () => {
    const controller = fakeController({ approvals: queueRows(12) });
    render(<Approvals controller={controller} />);
    expect(calledWith(controller, 'readCard')).toEqual([]);
    const observer = live();
    expect(observer.options?.rootMargin).toBe('200px');
    expect(observer.observed.size).toBe(12);
    const items = cards().map((card) => card.closest('li') as Element);
    act(() => {
      observer.fire(items.slice(3, 6), true);
    });
    expect(calledWith(controller, 'readCard')).toEqual(['apr_4', 'apr_5', 'apr_6']);
    act(() => {
      observer.fire(items.slice(3, 4), false);
    });
    expect(calledWith(controller, 'releaseCard')).toEqual(['apr_4']);
  });

  it('observes nothing for an older controller, which has no card reads', () => {
    const controller = fakeController({ approvals: queueRows(3) });
    delete controller.readCard;
    render(<Approvals controller={controller} />);
    expect(FakeObserver.instances.every((observer) => observer.observed.size === 0)).toBe(true);
  });
});

describe('reads without an observer', () => {
  it('reads the first 10 cards', () => {
    expect(globalThis.IntersectionObserver).toBeUndefined();
    const controller = fakeController({ approvals: queueRows(12) });
    render(<Approvals controller={controller} />);
    expect(calledWith(controller, 'readCard')).toEqual(
      Array.from({ length: 10 }, (_, index) => `apr_${String(index + 1)}`)
    );
  });
});

describe('focus after a decision', () => {
  function loadedCards(count: number): ReadonlyMap<string, ApprovalDetailState> {
    return new Map(
      queueRows(count).map((row) => [
        row.id,
        detailStates(row.id, { approval: row, arguments: { a: 1 } }).loaded,
      ])
    );
  }

  it('goes to the next card heading', async () => {
    const user = userEvent.setup();
    render(
      <Approvals
        controller={fakeController({ approvals: queueRows(3), details: loadedCards(3) })}
      />
    );
    const [first, second] = [at(cards(), 0), at(cards(), 1)];
    await user.click(within(first).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Approved. The request has left your queue.')).toBeDefined();
    expect(document.activeElement).toBe(within(second).getByRole('heading', { level: 3 }));
  });

  it('goes to the panel heading after the last card', async () => {
    const user = userEvent.setup();
    render(
      <Approvals
        controller={fakeController({ approvals: queueRows(2), details: loadedCards(2) })}
      />
    );
    const last = at(cards(), 1);
    await user.click(within(last).getByRole('button', { name: 'Deny' }));
    expect(await screen.findByText('Denied. The request has left your queue.')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }));
  });
});

describe('a policy-set proposal on a card', () => {
  it('shows what approving it does when the details are opened', async () => {
    const user = userEvent.setup();
    const args = {
      agent: { id: 'agent_1', principal_id: 'sp_1' },
      tools: [],
      policies: [
        {
          role: 'baseline',
          rationale: 'Because.',
          assessment: { side_effect_level: 'write', blast_radius: 'one_record' },
          policy: {
            kind: 'tool_invocation',
            subjects: [{ type: 'agent', id: 'agent_real' }],
            targets: { tools: ['mcp:crm/main/send_email'] },
            config: { mode: 'ask' },
          },
        },
      ],
    } as unknown as JsonObject;
    const row = approvalSummary({ tool_ref: PROPOSE_POLICY_SET_TOOL, side_effect_level: 'admin' });
    render(
      <Approvals
        controller={fakeController({
          approvals: [row],
          details: new Map([
            [
              'apr_1',
              detailStates('apr_1', {
                approval: { ...row, preview: { simulations: [], loosening: [] } },
                arguments: args,
              }).loaded,
            ],
          ]),
        })}
      />
    );
    expect(screen.queryByRole('region', { name: 'What approving this does' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show details' }));
    const summary = screen.getByRole('region', { name: 'What approving this does' });
    expect(summary.textContent).toContain('agent_real');
  });
});

describe('a request opened from a link (openDetail) that no tab lists', () => {
  it('is shown as one card above the tabs, decided there, and gone once decided', async () => {
    const user = userEvent.setup();
    const linked = detailStates('apr_link', {
      approval: { tool_ref: 'ext:crm:export_contacts' },
    }).loaded;
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map([['apr_1', detailStates('apr_1').loaded]]),
      detail: linked,
    });
    render(<Approvals controller={controller} />);
    const list = screen.getByRole('list', { name: 'Request details' });
    const card = within(list).getByRole('article');
    expect(card.textContent).toContain('export contacts');
    // It comes before the tabs, so it is what is read first.
    const tabs = screen.getByRole('group', { name: 'Approval requests' });
    expect(list.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(within(card).getByRole('button', { name: 'Approve' }));
    await screen.findByText('Approved. The request has left your queue.');
    expect(controller.calls.filter((call) => call.method !== 'readCard')).toEqual([
      { method: 'approve', args: ['apr_link'] },
      { method: 'closeDetail', args: [] },
    ]);
    expect(screen.queryByRole('list', { name: 'Request details' })).toBeNull();
  });

  it('is not shown twice when the open request is already on the chosen tab', () => {
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map([['apr_1', detailStates('apr_1').loaded]]),
      detail: detailStates('apr_1').loaded,
    });
    render(<Approvals controller={controller} />);
    expect(screen.queryByRole('list', { name: 'Request details' })).toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });
});

describe('axe', () => {
  it('is clean on each tab', async () => {
    const user = userEvent.setup();
    const rows = queueRows(2);
    const controller = fakeController({
      approvals: rows,
      details: new Map(
        rows.map((row) => [
          row.id,
          detailStates(row.id, { approval: row, arguments: { a: 1 } }).loaded,
        ])
      ),
      approveMany: () => Promise.resolve({ ok: true, results: [] }),
      others: others({ approvals: [approvalSummary({ id: 'apr_o1' })] }),
      loadRecent: () => Promise.resolve(),
      recent: {
        status: 'ready',
        approvals: [approvalSummary({ id: 'apr_d1', state: 'consumed', resolution: 'approved' })],
        more: true,
        loadingMore: false,
      },
    });
    const { container } = render(<Approvals controller={controller} />);
    expect((await axe(container)).violations).toEqual([]);
    await user.click(screen.getByRole('button', { name: /Waiting on others/ }));
    expect((await axe(container)).violations).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect((await axe(container)).violations).toEqual([]);
  });
});
