// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type {
  ApprovalDetailState,
  ApprovalRequestController,
  ApprovalSummary,
} from '../approvals-types.js';
import { cannedApproval, jsonResponse } from '../testing/approvals-harness.js';
import { canned } from '../testing/canned-api.js';
import {
  cardAt,
  cardsOf,
  queueRows,
  renderController,
  renderHost,
} from '../testing/component-harness.js';
import { detailStates, fakeController } from '../testing/fake-controller.js';
import { ApprovalRequest } from './ApprovalRequest.js';
import { Approvals } from './Approvals.js';

afterEach(cleanup);

const LINE = 'This request undoes another call.';
const OPEN = 'Open the original request';
const UNDO = { undo_of: { approval_id: 'apr_original' } };

/** The loaded read of `apr_1` with `extra` on its approval. */
function loaded(extra: Record<string, unknown>): ApprovalDetailState {
  const state = detailStates('apr_1', { arguments: { amount: 42 } }).loaded;
  return {
    ...state,
    approval: { ...(state as { approval: object }).approval, ...extra },
  } as ApprovalDetailState;
}

const request = (extra: Record<string, unknown>): ApprovalRequestController => ({
  ...loaded(extra),
  retry: () => undefined,
});

const text = (): string => document.body.textContent;

describe('a card of an approval that undoes another call (contract rev 24)', () => {
  const renderCard = (extra: Record<string, unknown>, rows = queueRows(1)) => {
    const controller = fakeController({ approvals: rows, details: cardsOf(loaded(extra)) });
    renderController(controller);
    return controller;
  };

  it('says so in one line and opens the original, showing the call as usual', () => {
    const controller = renderCard(UNDO);
    expect(screen.getByText(LINE)).toBeDefined();
    expect(text()).toContain('42');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    expect(controller.calls.filter((c) => c.method === 'openDetail')).toEqual([
      { method: 'openDetail', args: ['apr_original'] },
    ]);
  });

  it('says nothing of an undo on any other approval', () => {
    renderCard({});
    // The call is there, so the line is not missing only because the card failed to render.
    expect(text()).toContain('42');
    expect(screen.queryByText(LINE)).toBeNull();
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
  });

  it('says so from the row, before the card has read anything more', () => {
    renderController(fakeController({ approvals: queueRows(1, UNDO) }));
    expect(screen.getByText(LINE)).toBeDefined();
  });

  it('keeps the line and offers no button where the member cannot be read', () => {
    renderCard({ undo_of: {} });
    expect(screen.getByText(LINE)).toBeDefined();
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
  });

  it('moves focus to the original where the list shows it too', async () => {
    const rows = queueRows(2);
    const [undo, original] = rows;
    if (undo === undefined || original === undefined) throw new Error('two rows');
    renderController(
      fakeController({ approvals: [{ ...undo, undo_of: { approval_id: original.id } }, original] })
    );
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('data-nc-approval')).toBe(original.id);
    });
  });

  it('moves focus to the focused request while the original is still being read', async () => {
    renderController(
      fakeController({
        approvals: queueRows(1, UNDO),
        detail: { id: 'apr_original', status: 'loading' },
      })
    );
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    await waitFor(() => {
      expect(document.activeElement?.tagName).toBe('H2');
    });
    expect(document.activeElement?.closest('.nc-focused')).not.toBeNull();
  });

  /** An undo of `apr_original` in the queue, the original being read; `land` delivers the read. */
  const whileReading = () => {
    const on = (detail: ApprovalDetailState) =>
      fakeController({ approvals: queueRows(1, UNDO), detail });
    const view = renderController(on({ id: 'apr_original', status: 'loading' }));
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    // Another render while the read is still out, as a store's next snapshot would give.
    view.rerender(<Approvals controller={on({ id: 'apr_original', status: 'loading' })} />);
    const land = (): void => {
      const read = detailStates('apr_original', { arguments: {} }).loaded;
      view.rerender(<Approvals controller={on(read)} />);
    };
    return land;
  };

  it("moves focus on to the original's card once its read lands, and only then", () => {
    const land = whileReading();
    land();
    expect(document.activeElement?.getAttribute('data-nc-approval')).toBe('apr_original');
    (document.activeElement as HTMLElement).blur();
    land();
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone while the open request is not yet the original', () => {
    renderController(
      fakeController({
        approvals: queueRows(1, UNDO),
        detail: { id: 'apr_other', status: 'loading' },
      })
    );
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus where the person has put it since', () => {
    const land = whileReading();
    const tab = screen.getByRole('button', { name: /Waiting for me/ });
    tab.focus();
    land();
    expect(document.activeElement).toBe(tab);
  });

  /** An undo of `apr_original` in the queue, its button pressed; `show` renders again with another open detail. */
  const openedWith = (first: ApprovalDetailState) => {
    const on = (detail: ApprovalDetailState | undefined) =>
      fakeController({
        approvals: queueRows(1, UNDO),
        ...(detail === undefined ? {} : { detail }),
      });
    const view = renderController(on(first));
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    return (detail: ApprovalDetailState | undefined): void => {
      view.rerender(<Approvals controller={on(detail)} />);
    };
  };
  const states = detailStates('apr_original', { arguments: {} });

  it('does not take focus back once the person has left the heading for nothing in particular', () => {
    const show = openedWith(states.loading);
    // Pressing text that takes no focus leaves it on the body.
    (document.activeElement as HTMLElement).blur();
    show(states.loading);
    expect(document.activeElement).toBe(document.body);
    show(states.loaded);
    expect(document.activeElement).toBe(document.body);
  });

  it.each(['not_found', 'forbidden', 'unauthorized', 'error'] as const)(
    'is done with focus once the read ends in %s, with the heading focused',
    (status) => {
      const show = openedWith(states.loading);
      show(states[status]);
      expect(document.activeElement?.closest('.nc-focused')).not.toBeNull();
      expect(document.activeElement?.tagName).toBe('H2');
      // The host closes it and later opens the same request itself: nobody asked for focus this time.
      show(undefined);
      show(states.loading);
      expect(document.activeElement).toBe(document.body);
    }
  );

  it("moves focus on to the original's card where the read is retried by itself and then lands", () => {
    const show = openedWith(states.loading);
    show(states.unavailable);
    show(states.loaded);
    expect(document.activeElement?.getAttribute('data-nc-approval')).toBe('apr_original');
  });

  it('moves focus again when the same original is asked for again', () => {
    const [undo, original] = queueRows(2);
    if (undo === undefined || original === undefined) throw new Error('two rows');
    renderController(
      fakeController({ approvals: [{ ...undo, undo_of: { approval_id: original.id } }, original] })
    );
    const open = screen.getByRole('button', { name: OPEN });
    fireEvent.click(open);
    expect(document.activeElement?.getAttribute('data-nc-approval')).toBe(original.id);
    open.focus();
    fireEvent.click(open);
    expect(document.activeElement?.getAttribute('data-nc-approval')).toBe(original.id);
  });
});

describe('the original of an undo, decided in the same session (contract rev 24)', () => {
  const rows = (): ApprovalSummary[] => {
    const [original, undo] = queueRows(2);
    if (original === undefined || undo === undefined) throw new Error('two rows');
    return [original, { ...undo, undo_of: { approval_id: original.id } }];
  };
  const focusedCard = (id: string): Element | null =>
    document.querySelector(`.nc-focused h3[data-nc-approval="${id}"]`);
  /** The pending read of `id`; with `original`, of an undo of it. */
  const readOf = (id: string, original?: string): ApprovalDetailState =>
    detailStates(id, {
      arguments: { amount: 42 },
      approval: original === undefined ? {} : { undo_of: { approval_id: original } },
    }).loaded;

  /** Renders the two rows, the second an undo of the first, and approves the first. */
  const approveThenOpen = async (): Promise<void> => {
    let approved = false;
    renderHost({
      approvals: rows(),
      detailFor: (id) => {
        if (id === 'apr_2') return readOf(id, 'apr_1');
        return approved ? detailStates(id, { arguments: {} }).resolved : readOf(id);
      },
    });
    const approve = within(cardAt(0)).getByRole('button', { name: 'Approve' });
    approved = true;
    fireEvent.click(approve);
    await waitFor(() => {
      expect(screen.queryByText('ext:billing:tool_1')).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
  };

  it('shows it again as the focused request, while the list still holds its row', async () => {
    await approveThenOpen();
    await waitFor(() => {
      expect(focusedCard('apr_1')).not.toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close this request' }));
    expect(focusedCard('apr_1')).toBeNull();
  });

  it('takes a request decided as the focused original off the page at once', async () => {
    // This controller keeps its open detail, so only the component can take the card off.
    renderController(
      fakeController({
        approvals: queueRows(1, { undo_of: { approval_id: 'apr_original' } }),
        detail: readOf('apr_original'),
      })
    );
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    const card = focusedCard('apr_original')?.closest<HTMLElement>('[role="article"]');
    if (card === null || card === undefined) throw new Error('the focused card');
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(document.querySelector('.nc-focused')).toBeNull();
    });
  });
});

describe('a request on its own that undoes another call (contract rev 24)', () => {
  it('says so, and names the original by id where the host gives no way to open it', () => {
    render(<ApprovalRequest request={request(UNDO)} />);
    expect(screen.getByText(LINE)).toBeDefined();
    expect(screen.getByText('Original request: apr_original')).toBeDefined();
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
    expect(text()).toContain('42');
  });

  it('calls the host to open the original where it gives one', () => {
    const opened: string[] = [];
    render(<ApprovalRequest request={request(UNDO)} onOpenApproval={(id) => opened.push(id)} />);
    fireEvent.click(screen.getByRole('button', { name: OPEN }));
    expect(opened).toEqual(['apr_original']);
    expect(text()).not.toContain('apr_original');
  });

  it('calls the host too where the component reads the request itself by id', async () => {
    const api = canned();
    api.read = (id) => jsonResponse({ data: cannedApproval(id, UNDO) });
    const opened: string[] = [];
    render(
      <ApprovalRequest
        id="apr_1"
        baseUrl="https://canned.test"
        getToken={() => 'tok'}
        fetch={api.fetch}
        onOpenApproval={(id) => opened.push(id)}
      />
    );
    fireEvent.click(await screen.findByRole('button', { name: OPEN }));
    expect(opened).toEqual(['apr_original']);
  });

  it('says nothing of an undo on any other approval', () => {
    render(<ApprovalRequest request={request({})} />);
    expect(text()).toContain('42');
    expect(screen.queryByText(LINE)).toBeNull();
    expect(text()).not.toContain('Original request');
  });

  it('takes the words from the labels', () => {
    render(<ApprovalRequest request={request(UNDO)} labels={{ undoOfLine: 'Reverses a call.' }} />);
    expect(screen.getByText('Reverses a call.')).toBeDefined();
    expect(screen.queryByText(LINE)).toBeNull();
  });
});
