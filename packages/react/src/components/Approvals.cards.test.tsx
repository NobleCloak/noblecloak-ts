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

  it('releases the cards in view when the list unmounts: on a tab switch and when the module goes', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(4),
      loadRecent: () => Promise.resolve(),
      recent: { status: 'ready', approvals: [], more: false, loadingMore: false },
    });
    const view = render(<Approvals controller={controller} />);
    const items = cards().map((card) => card.closest('li') as Element);
    act(() => {
      live().fire(items.slice(0, 2), true);
    });
    // A card that came and went is released once, when it left.
    act(() => {
      live().fire(items.slice(3, 4), true);
      live().fire(items.slice(3, 4), false);
    });
    expect(calledWith(controller, 'releaseCard')).toEqual(['apr_4']);
    // Waiting for me's list unmounts: the two cards still in view are released, and no other.
    await user.click(screen.getByRole('button', { name: 'History' }));
    expect(calledWith(controller, 'releaseCard')).toEqual(['apr_4', 'apr_1', 'apr_2']);
    // Back on Waiting for me, the new list reads what comes into view, and the module going releases it.
    await user.click(screen.getByRole('button', { name: /Waiting for me/ }));
    const again = cards().map((card) => card.closest('li') as Element);
    act(() => {
      live().fire(again.slice(2, 3), true);
    });
    view.unmount();
    expect(calledWith(controller, 'releaseCard')).toEqual(['apr_4', 'apr_1', 'apr_2', 'apr_3']);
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

  it('reads them again from a rebuilt store (a new readCard) that lists the same ids and holds no card', () => {
    const first = fakeController({ approvals: queueRows(3) });
    const view = render(<Approvals controller={first} />);
    expect(calledWith(first, 'readCard')).toEqual(['apr_1', 'apr_2', 'apr_3']);
    const rebuilt = fakeController({ approvals: queueRows(3) });
    view.rerender(<Approvals controller={rebuilt} />);
    expect(calledWith(rebuilt, 'readCard')).toEqual(['apr_1', 'apr_2', 'apr_3']);
    // The same controller rendered again reads nothing more.
    view.rerender(<Approvals controller={{ ...rebuilt }} />);
    expect(calledWith(rebuilt, 'readCard')).toEqual(['apr_1', 'apr_2', 'apr_3']);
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

  const openOn = (detail: ApprovalDetailState, extra: Partial<ApprovalsController> = {}) => {
    const controller = fakeController({ approvals: queueRows(1), detail, ...extra });
    render(<Approvals controller={controller} />);
    return controller;
  };
  const slot = (): HTMLElement => {
    const heading = screen.getByRole('heading', { level: 2, name: 'Request details' });
    const parent = heading.parentElement;
    if (parent === null) throw new Error('the heading has no parent');
    return parent;
  };

  it('says it is loading while the read is on its way', () => {
    openOn(detailStates('apr_link').loading);
    expect(within(slot()).getByRole('status').textContent).toBe('Loading the request…');
  });

  it('says a request that is gone is gone, and Close calls closeDetail and focuses the panel', async () => {
    const user = userEvent.setup();
    const controller = openOn(detailStates('apr_link').not_found);
    expect(slot().textContent).toContain('This request is gone, or you can no longer see it.');
    await user.click(screen.getByRole('button', { name: 'Close this request' }));
    expect(controller.calls.filter((call) => call.method === 'closeDetail')).toHaveLength(1);
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 2, name: 'Approval requests' })
    );
  });

  it('says one the person may not see is not theirs to see, with the request id', () => {
    const forbidden = detailStates('apr_link').forbidden;
    openOn({
      ...forbidden,
      error: { ...forbidden.error, requestId: 'req_42' },
    });
    const alert = within(slot()).getByRole('alert');
    expect(alert.textContent).toContain('You do not have access to this request.');
    expect(alert.textContent).toContain('req_42');
  });

  it('says a failed read failed, and Retry calls retryDetail', async () => {
    const user = userEvent.setup();
    const controller = openOn(detailStates('apr_link').error);
    expect(within(slot()).getByRole('alert')).toBeDefined();
    await user.click(within(slot()).getByRole('button', { name: 'Try again' }));
    expect(controller.calls.filter((call) => call.method === 'retryDetail')).toHaveLength(1);
    expect(controller.calls.filter((call) => call.method === 'retryCard')).toEqual([]);
  });

  it('says an unavailable service is unavailable, with Retry, and a signed-out person gets the sign-in button', async () => {
    const user = userEvent.setup();
    const controller = openOn(detailStates('apr_link').unavailable);
    expect(within(slot()).getByRole('alert').textContent).toBeTruthy();
    await user.click(within(slot()).getByRole('button', { name: 'Try again' }));
    expect(controller.calls.filter((call) => call.method === 'retryDetail')).toHaveLength(1);
    cleanup();
    const onSignIn = vi.fn();
    render(
      <Approvals
        controller={fakeController({
          approvals: queueRows(1),
          detail: detailStates('apr_link').unauthorized,
        })}
        onSignIn={onSignIn}
      />
    );
    await user.click(within(slot()).getByRole('button', { name: 'Sign in again' }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it('can be closed when it is a decided request, which has no decision to make', async () => {
    const user = userEvent.setup();
    const controller = openOn(detailStates('apr_link').resolved);
    expect(within(slot()).queryByRole('button', { name: 'Approve' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close this request' }));
    expect(controller.calls.filter((call) => call.method === 'closeDetail')).toHaveLength(1);
  });

  it('decided while History is shown, moves focus to the History heading', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map([['apr_1', detailStates('apr_1').loaded]]),
      detail: detailStates('apr_link').loaded,
      loadRecent: () => Promise.resolve(),
      recent: { status: 'ready', approvals: [], more: false, loadingMore: false },
    });
    render(<Approvals controller={controller} />);
    await user.click(screen.getByRole('button', { name: 'History' }));
    await user.click(within(slot()).getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 2, name: 'Recently decided requests' })
      );
    });
    // The decision is announced on History too: the live region is outside the tab panels.
    expect(document.querySelector('.nc-live')?.textContent).toContain(
      'Approved. The request has left your queue.'
    );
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

describe('the focused card is the open detail (design C.0)', () => {
  /** Nine fields: more than a card shows, so the card offers "Read full message to approve". */
  const nine: JsonObject = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [`f${String(i)}`, i])
  );

  it('"Read full message to approve" makes the card the open detail', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(2),
      details: new Map([
        ['apr_1', detailStates('apr_1').loaded],
        ['apr_2', detailStates('apr_2', { arguments: nine }).loaded],
      ]),
    });
    render(<Approvals controller={controller} />);
    await user.click(
      within(at(cards(), 1)).getByRole('button', { name: 'Read full message to approve' })
    );
    expect(calledWith(controller, 'openDetail')).toEqual(['apr_2']);
  });

  it('"Show details" makes the card the open detail; hiding them does not', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(2),
      details: new Map([
        ['apr_1', detailStates('apr_1').loaded],
        ['apr_2', detailStates('apr_2').loaded],
      ]),
    });
    render(<Approvals controller={controller} />);
    const second = at(cards(), 1);
    await user.click(within(second).getByRole('button', { name: 'Show details' }));
    await user.click(within(second).getByRole('button', { name: 'Hide details' }));
    expect(calledWith(controller, 'openDetail')).toEqual(['apr_2']);
  });

  it('a decision started on a card makes it the open detail before it is sent', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map([['apr_1', detailStates('apr_1').loaded]]),
    });
    render(<Approvals controller={controller} />);
    await user.click(within(at(cards(), 0)).getByRole('button', { name: 'Deny' }));
    const methods = controller.calls.map((call) => call.method);
    expect(methods.indexOf('openDetail')).toBeGreaterThanOrEqual(0);
    expect(methods.indexOf('openDetail')).toBeLessThan(methods.indexOf('deny'));
  });

  it('a "Waiting on others" card expanded or detailed is never the open detail, and Waiting for me then shows no focused request', async () => {
    const user = userEvent.setup();
    const watched = queueRows(1).map((row) => ({ ...row, id: 'apr_w' }));
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map([
        ['apr_1', detailStates('apr_1').loaded],
        ['apr_w', detailStates('apr_w', { arguments: nine }).loaded],
      ]),
      others: others({ approvals: watched }),
    });
    render(<Approvals controller={controller} />);
    await user.click(screen.getByRole('button', { name: /Waiting on others/ }));
    const card = at(cards(), 0);
    await user.click(within(card).getByRole('button', { name: 'Show all' }));
    await user.click(within(card).getByRole('button', { name: 'Show details' }));
    expect(calledWith(controller, 'openDetail')).toEqual([]);
    await user.click(screen.getByRole('button', { name: /Waiting for me/ }));
    expect(screen.queryByRole('button', { name: 'Close this request' })).toBeNull();
    expect(cards()).toHaveLength(1);
  });

  it("a History card's Show details is never the open detail", async () => {
    const user = userEvent.setup();
    const decided = detailStates('apr_h').resolved;
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map<string, ApprovalDetailState>([
        ['apr_1', detailStates('apr_1').loaded],
        ['apr_h', decided],
      ]),
      loadRecent: () => Promise.resolve(),
      recent: { status: 'ready', approvals: [decided.approval], more: false, loadingMore: false },
    });
    render(<Approvals controller={controller} />);
    await user.click(screen.getByRole('button', { name: 'History' }));
    await user.click(within(at(cards(), 0)).getByRole('button', { name: 'Show details' }));
    expect(calledWith(controller, 'openDetail')).toEqual([]);
  });

  it('the card that already is the open detail is not opened again', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map([['apr_1', detailStates('apr_1').loaded]]),
      detail: detailStates('apr_1').loaded,
    });
    render(<Approvals controller={controller} />);
    await user.click(within(at(cards(), 0)).getByRole('button', { name: 'Show details' }));
    expect(calledWith(controller, 'openDetail')).toEqual([]);
  });

  it('a listed card that is the open detail offers Close, which calls closeDetail and keeps the card', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(2),
      details: new Map([
        ['apr_1', detailStates('apr_1').loaded],
        ['apr_2', detailStates('apr_2').loaded],
      ]),
      detail: detailStates('apr_2').loaded,
    });
    render(<Approvals controller={controller} />);
    expect(within(at(cards(), 0)).queryByRole('button', { name: 'Close this request' })).toBeNull();
    const second = at(cards(), 1);
    await user.click(within(second).getByRole('button', { name: 'Close this request' }));
    expect(controller.calls.filter((call) => call.method === 'closeDetail')).toHaveLength(1);
    expect(second.isConnected).toBe(true);
    expect(document.activeElement).toBe(within(second).getByRole('heading', { level: 3 }));
    // One Close: the card is in the list, so no focused request is shown above the tabs.
    expect(screen.getAllByRole('button', { name: 'Close this request' })).toHaveLength(1);
  });
});

describe('a listed card that shows the open detail because its own read is absent', () => {
  it('retries the detail, not the card read it does not have', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(1),
      detail: detailStates('apr_1').error,
    });
    render(<Approvals controller={controller} />);
    await user.click(within(at(cards(), 0)).getByRole('button', { name: 'Try again' }));
    expect(controller.calls.filter((call) => call.method === 'retryDetail')).toHaveLength(1);
    expect(controller.calls.filter((call) => call.method === 'retryCard')).toEqual([]);
  });

  it("retries the card's own read when it has one", async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(1),
      details: new Map([['apr_1', detailStates('apr_1').error]]),
    });
    render(<Approvals controller={controller} />);
    await user.click(within(at(cards(), 0)).getByRole('button', { name: 'Try again' }));
    expect(calledWith(controller, 'retryCard')).toEqual(['apr_1']);
    expect(controller.calls.filter((call) => call.method === 'retryDetail')).toEqual([]);
  });
});

describe('the Waiting for me badge', () => {
  it('counts the cards shown: one decided here leaves the count before the list catches up', async () => {
    const user = userEvent.setup();
    const rows = queueRows(2);
    render(
      <Approvals
        controller={fakeController({
          approvals: rows,
          details: new Map(rows.map((row) => [row.id, detailStates(row.id).loaded])),
          loadRecent: () => Promise.resolve(),
        })}
      />
    );
    expect(screen.getByRole('button', { name: /Waiting for me/ }).textContent).toBe(
      'Waiting for me 2'
    );
    await user.click(within(at(cards(), 0)).getByRole('button', { name: 'Approve' }));
    await screen.findByText('Approved. The request has left your queue.');
    expect(screen.getByRole('button', { name: /Waiting for me/ }).textContent).toBe(
      'Waiting for me 1'
    );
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
