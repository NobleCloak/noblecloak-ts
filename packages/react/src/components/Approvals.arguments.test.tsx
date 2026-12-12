// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import type { ApprovalDetailState, ApprovalSummary, JsonObject } from '../approvals-types.js';
import {
  MARKER,
  cardAt,
  cardsOf,
  queueRows,
  renderController,
  renderHost,
} from '../testing/component-harness.js';
import { axe } from '../testing/axe.js';
import { someoneWants } from '../testing/isolates.js';
import { approvalSummary, detailStates, fakeController } from '../testing/fake-controller.js';
import { Approvals } from './Approvals.js';

afterEach(cleanup);

/** The "tool that shows its arguments" of the brief: a loaded card read that holds them. */
function toolShowingArguments(args: JsonObject, id = 'apr_1'): ApprovalDetailState {
  return detailStates(id, { arguments: args }).loaded;
}

/** The "tool that does not show them": a loaded card read without. */
function toolHidingArguments(id = 'apr_1'): ApprovalDetailState {
  return detailStates(id).loaded;
}

/** The queue's first row, read as `state`. */
function renderCard(state: ApprovalDetailState) {
  return renderController(fakeController({ approvals: queueRows(1), details: cardsOf(state) }));
}

function pre(): HTMLElement {
  const node = document.querySelector('pre');
  if (node === null) throw new Error('no <pre> rendered');
  return node;
}

/** The card's fields: each key with its value as shown. */
function fields(): [string, string][] {
  return [...document.querySelectorAll('.nc-card-fields > div')].map((pair) => [
    pair.querySelector('dt')?.textContent ?? '',
    pair.querySelector('dd')?.textContent ?? '',
  ]);
}

/** "Read full message to approve": the full call in place of the cut fields. */
function readFull(scope: HTMLElement = document.body): void {
  fireEvent.click(within(scope).getByRole('button', { name: 'Read full message to approve' }));
}

describe('T17: a card renders the arguments', () => {
  it('a tool that shows arguments gets them as fields, whole, and Approve with no step before it', () => {
    renderCard(toolShowingArguments({ amount: 12, currency: 'USD' }));
    expect(fields()).toEqual([
      ['amount', '12'],
      ['currency', 'USD'],
    ]);
    expect(screen.queryByRole('button', { name: 'Read full message to approve' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(false);
  });

  it('a tool that shows arguments gets the full-call wording and the arguments when read in full', () => {
    renderCard(toolShowingArguments({ amount: 12, currency: 'USD', note: 'x'.repeat(300) }));
    readFull();
    expect(
      screen.getByRole('heading', { name: 'The full call, as returned for this request' })
    ).toBeDefined();
    expect(pre().textContent).toBe(
      `{\n  "amount": 12,\n  "currency": "USD",\n  "note": "${'x'.repeat(300)}"\n}`
    );
  });

  it('a tool that does not gets the digest-only wording and no arguments', () => {
    renderCard(toolHidingArguments());
    expect(screen.getByText(/The arguments of this call are not shown to you\./)).toBeDefined();
    expect(document.querySelector('pre')).toBeNull();
    expect(document.querySelector('.nc-card-fields')).toBeNull();
  });

  it('renders <img onerror>, markdown, links and HTML as inert text, as fields and in the full call', () => {
    const args = {
      html: '<img src=x onerror="window.__pwned = true">',
      script: '<script>window.__pwned = true</script>',
      md: '# heading\n[link](https://example.test) **bold**',
      url: 'https://example.test/path',
      long: 'y'.repeat(300),
    };
    renderCard(toolShowingArguments(args));
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('a')).toBeNull();
    expect(fields()).toContainEqual(['html', '<img src=x onerror="window.__pwned = true">']);
    expect(fields()).toContainEqual(['md', '# heading\n[link](https://example.test) **bold**']);
    readFull();
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('a')).toBeNull();
    expect(pre().children).toHaveLength(0);
    expect(pre().textContent).toContain('<img src=x onerror=\\"window.__pwned = true\\">');
    expect(pre().textContent).toContain('[link](https://example.test) **bold**');
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
  });

  it('cuts a 10 000 character string, says how much is cut, and Show all raises the cut', async () => {
    const user = userEvent.setup();
    renderCard(toolShowingArguments({ s: 'x'.repeat(10_000) }));
    readFull();
    expect(pre().textContent).toHaveLength(4000);
    const more = screen.getByText(/more characters/);
    expect(more.textContent).toMatch(/^\d+ more characters/);
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(pre().textContent.length).toBeGreaterThan(10_000);
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
    expect(screen.queryByText(/characters not shown/)).toBeNull();
  });

  it('Show all renders a 150 000 character string whole, with no ceiling at 100 000', async () => {
    const user = userEvent.setup();
    renderCard(toolShowingArguments({ s: 'x'.repeat(150_000) }));
    readFull();
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(pre().textContent.length).toBeGreaterThan(150_000);
    expect(screen.queryByText(/not shown/)).toBeNull();
  });

  it('shows depth 12 as a count beyond depth 8 in the full call', () => {
    // Too long for the card's fields, so it is read through the full call.
    let nested: JsonObject = { deepest: MARKER, pad: 'p'.repeat(300) };
    for (let level = 0; level < 12; level += 1) nested = { next: nested };
    renderCard(toolShowingArguments(nested));
    readFull();
    expect(pre().textContent).toContain('{… 1 members}');
    expect(pre().textContent).not.toContain(MARKER);
  });

  it('shows bidirectional and zero-width characters as escapes', () => {
    renderCard(toolShowingArguments({ s: 'pay‮evil​done⁦' }));
    const text = document.querySelector('.nc-card-fields')?.textContent ?? '';
    expect(text).toContain('pay\\u202Eevil\\u200Bdone\\u2066');
    for (const code of [0x202e, 0x200b, 0x2066]) {
      expect(text).not.toContain(String.fromCodePoint(code));
    }
  });

  it('an unknown extra member changes nothing', () => {
    const plain = detailStates('apr_1', { arguments: { a: 1 } }).loaded;
    const { container, unmount } = renderCard(plain);
    // `useId` ids differ from one render to the next; the rest of the markup must be identical.
    const markup = (html: string): string => html.replace(/_r_\w+_/g, 'id');
    const before = markup(container.innerHTML);
    unmount();
    const extra = {
      ...plain,
      approval: {
        ...plain.approval,
        rev5_only_member: { note: MARKER },
        continuation: { note: MARKER },
        outcome_record_id: MARKER,
      },
    } as unknown as ApprovalDetailState;
    const again = renderCard(extra);
    expect(markup(again.container.innerHTML)).toBe(before);
    expect(document.body.textContent).not.toContain(MARKER);
  });

  it('renders an approval whose policy is absent', () => {
    const summary = approvalSummary({ id: 'apr_1' });
    delete summary.policy;
    renderController(
      fakeController({
        approvals: [summary],
        details: cardsOf({ id: 'apr_1', status: 'loaded', approval: summary }),
      })
    );
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(
      someoneWants('issue refund', 'ext:billing')
    );
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.queryByText('Why it needs approval')).toBeNull();
    expect(screen.queryByText('Policy')).toBeNull();
  });

  it('shows the policy when it is present, in words in the details and by id in the raw approval', () => {
    renderCard(toolHidingArguments());
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.getByText('Why it needs approval').nextElementSibling?.textContent).toBe(
      'A policy (version 1)'
    );
    expect(screen.getByText('Policy').nextElementSibling?.textContent).toBe(
      'policy_default (Version 1)'
    );
  });

  it.each(['consumed', 'rejected', 'expired', 'withdrawn'] as const)(
    'a resolved card of a final state (%s) is digest-only and says so in words',
    (state) => {
      // The harness builds `resolved` with state `approved`; the state under test is set here.
      const base = detailStates('apr_1').resolved;
      if (!('approval' in base)) throw new Error('resolved detail has no approval');
      renderCard({ ...base, approval: { ...base.approval, state, resolution: state } });
      expect(screen.getByText(/The arguments of this call are not shown\./)).toBeDefined();
      expect(document.querySelector('pre')).toBeNull();
    }
  );

  it('a resolved approved card without arguments does not claim digest-only', () => {
    renderCard(detailStates('apr_1').resolved);
    expect(screen.getByText(/No arguments were returned for this request\./)).toBeDefined();
    expect(screen.queryByText(/are not shown/)).toBeNull();
    expect(document.querySelector('pre')).toBeNull();
  });

  it('a resolved approved card that still holds arguments shows them', () => {
    renderCard(detailStates('apr_1', { arguments: { a: 1 } }).resolved);
    expect(fields()).toEqual([['a', '1']]);
  });

  it('has no axe violations with a long, hostile call open', async () => {
    const { container } = renderCard(
      toolShowingArguments({ s: 'x'.repeat(10_000), h: '<img onerror=x>' })
    );
    expect((await axe(container)).violations).toEqual([]);
    readFull();
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe('T33: no arguments remain in the DOM once the card is gone', () => {
  const marked = (id: string): ApprovalDetailState => toolShowingArguments({ note: MARKER }, id);

  it('while the card is read the marker is shown (so the other checks mean something)', () => {
    renderCard(marked('apr_1'));
    expect(document.body.textContent).toContain(MARKER);
  });

  it('after the card leaves the list', () => {
    const view = render(
      <Approvals
        controller={fakeController({ approvals: queueRows(1), details: cardsOf(marked('apr_1')) })}
      />
    );
    expect(document.body.textContent).toContain(MARKER);
    view.rerender(
      <Approvals
        controller={fakeController({ approvals: [], details: cardsOf(marked('apr_1')) })}
      />
    );
    expect(document.body.textContent).not.toContain(MARKER);
  });

  it('only on its own card: another card shows none of it', () => {
    renderHost({
      approvals: queueRows(2),
      detailFor: (id) => (id === 'apr_1' ? marked(id) : toolHidingArguments(id)),
    });
    expect(cardAt(0).textContent).toContain(MARKER);
    expect(cardAt(1).textContent).not.toContain(MARKER);
  });

  it('after a successful resolve, even when the controller still holds the card', async () => {
    const user = userEvent.setup();
    const host = renderHost({ approvals: queueRows(1), detailFor: marked });
    expect(document.body.textContent).toContain(MARKER);
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    // The decision makes the card the focused one (`openDetail`), and closes it once decided.
    expect(host.calls.map((call) => call.method)).toEqual([
      'readCard',
      'openDetail',
      'approve',
      'closeDetail',
    ]);
    expect(document.body.textContent).toContain('Approved. The request has left your queue.');
    expect(document.body.textContent).not.toContain(MARKER);
  });

  it('after a successful resolve, when the controller keeps holding the card and the open detail', async () => {
    const user = userEvent.setup();
    const controller = fakeController({
      approvals: queueRows(1),
      details: cardsOf(marked('apr_1')),
      detail: marked('apr_1'),
    });
    renderController(controller);
    expect(document.body.textContent).toContain(MARKER);
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('Approved. The request has left your queue.');
    expect(controller.calls.map((call) => call.method)).toEqual([
      'readCard',
      'approve',
      'closeDetail',
    ]);
    expect(document.body.textContent).not.toContain(MARKER);
  });

  it('after the component unmounts', () => {
    const { unmount } = renderCard(marked('apr_1'));
    unmount();
    expect(document.body.textContent).not.toContain(MARKER);
    expect(document.body.querySelector('.nc-root')).toBeNull();
  });

  it('the Show all state of one card is not another card’s', async () => {
    const user = userEvent.setup();
    renderHost({
      approvals: queueRows(2),
      detailFor: (id) => toolShowingArguments({ s: 'x'.repeat(10_000) }, id),
    });
    readFull(cardAt(0));
    await user.click(within(cardAt(0)).getByRole('button', { name: 'Show all' }));
    readFull(cardAt(1));
    expect(cardAt(1).querySelector('pre')?.textContent).toHaveLength(4000);
  });
});

describe('T37: the DOM shows no arguments the controller did not return in the card read', () => {
  it('ignores arguments carried by a queue row', () => {
    const row = { ...approvalSummary(), arguments: { note: MARKER } } as unknown as ApprovalSummary;
    renderController(fakeController({ approvals: [row] }));
    expect(document.body.textContent).not.toContain(MARKER);
  });

  it('ignores arguments carried inside the read approval rather than in the read', () => {
    const approval = {
      ...approvalSummary(),
      arguments: { note: MARKER },
    } as unknown as ApprovalSummary;
    renderController(
      fakeController({
        approvals: [approval],
        details: cardsOf({ id: 'apr_1', status: 'loaded', approval }),
      })
    );
    expect(document.body.textContent).not.toContain(MARKER);
    expect(screen.getByText(/not shown to you/)).toBeDefined();
  });

  it('ignores arguments carried by the current approval of a conflict error', async () => {
    const user = userEvent.setup();
    const current = {
      ...approvalSummary(),
      state: 'approved',
      arguments: { note: MARKER },
    } as unknown as ApprovalSummary;
    renderHost({
      approvals: queueRows(1),
      detailFor: (id) => toolHidingArguments(id),
      overrides: {
        approve: () =>
          Promise.resolve({
            ok: false,
            error: { kind: 'conflict', code: 'already_resolved', title: 'Conflict', current },
          }),
      },
    });
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Its state now: approved.')).toBeDefined();
    expect(document.body.textContent).not.toContain(MARKER);
  });
});

function approveButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' });
}

/** `levels` deep, the marker at the bottom; `pad` characters beside it make it too long for the card's fields. */
function deepArguments(levels: number, pad = 0): JsonObject {
  let nested: JsonObject =
    pad === 0 ? { deepest: MARKER } : { deepest: MARKER, pad: 'p'.repeat(pad) };
  for (let level = 1; level < levels; level += 1) nested = { next: nested };
  return nested;
}

describe('c1-3 nothing is omitted while Approve is enabled', () => {
  it('a 9-level-deep call that fits the fields shows all of it there, with Approve on', () => {
    renderCard(toolShowingArguments(deepArguments(9)));
    expect(document.querySelector('.nc-card-fields')?.textContent).toContain(MARKER);
    expect(approveButton().disabled).toBe(false);
  });

  it('a 9-level-deep call too long for the fields shows no Approve on the card, and disables it in the full call until Show all', async () => {
    const user = userEvent.setup();
    renderCard(toolShowingArguments(deepArguments(9, 300)));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    readFull();
    expect(pre().textContent).not.toContain(MARKER);
    expect(approveButton().disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Deny' }).disabled).toBe(true);
    expect(screen.getByText(/nested parts are shown only as counts/)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(pre().textContent).toContain(MARKER);
    expect(approveButton().disabled).toBe(false);
  });

  it('an 8-level-deep call shows everything and Approve is enabled at once', () => {
    renderCard(toolShowingArguments(deepArguments(8)));
    expect(document.querySelector('.nc-card-fields')?.textContent).toContain(MARKER);
    expect(approveButton().disabled).toBe(false);
  });

  it('a call longer than 100 000 characters disables Approve until Show all, then shows all of it', async () => {
    const user = userEvent.setup();
    renderCard(toolShowingArguments({ s: 'x'.repeat(150_000), tail: MARKER }));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    readFull();
    expect(approveButton().disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(pre().textContent).toContain(MARKER);
    expect(approveButton().disabled).toBe(false);
  });

  it('a call over 2 MiB is too large to display: nothing is printed and the actions stay disabled', () => {
    renderCard(toolShowingArguments({ s: 'x'.repeat(2 * 1024 * 1024 + 1) }));
    readFull();
    expect(screen.getByText(/too large to display/)).toBeDefined();
    expect(document.querySelector('pre')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
    expect(approveButton().disabled).toBe(true);
  });
});

describe('c2-3 a call that cannot be shown as sent keeps the actions off', () => {
  it('a key named twice is announced and Approve stays disabled', () => {
    const loaded = detailStates('apr_1', { arguments: { a: 2 } }).loaded;
    renderCard({ ...loaded, argumentsSource: '{"a":1,"a":2}' });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    readFull();
    expect(screen.getByText(/names the key "a" more than once/)).toBeDefined();
    expect(approveButton().disabled).toBe(true);
  });

  it('numbers this browser cannot show exactly are counted and Approve stays disabled', () => {
    // No source to read from: the parsed value is judged, and 2^64 is past what a double holds exactly.
    renderCard(toolShowingArguments({ n: 18446744073709551616 }));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    readFull();
    expect(screen.getByText(/1 numbers in this call cannot be shown exactly/)).toBeDefined();
    expect(approveButton().disabled).toBe(true);
  });
});
