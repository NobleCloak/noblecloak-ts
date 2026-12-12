// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  ApprovalDetailState,
  ApprovalSummary,
  ApprovalsController,
  JsonObject,
} from '../approvals-types.js';
import { axe } from '../testing/axe.js';
import { approvalSummary, detailStates, fakeController } from '../testing/fake-controller.js';
import type { FakeController } from '../testing/fake-controller.js';
import { ApprovalCard } from './approval-card.js';
import type { ApprovalCardMode } from './approval-card.js';
import { cardIsWhole, FIELD_CLIP, FIELD_MAX, numbersExact } from './card-content.js';
import { createTranslate, DEFAULT_LABELS } from './labels.js';

afterEach(cleanup);

const t = createTranslate(undefined);
const NOW = Date.parse('2026-10-05T12:05:00Z');
const OTHER_DIGEST = 'b'.repeat(64);

interface CardSetup {
  readonly row?: Partial<ApprovalSummary>;
  /** The card's read approval; defaults to the row. */
  readonly read?: Partial<ApprovalSummary>;
  readonly args?: JsonObject;
  readonly status?: ApprovalDetailState['status'];
  readonly argumentsSource?: string;
  readonly mode?: ApprovalCardMode;
  readonly controller?: Partial<ApprovalsController>;
}

function cardState(setup: CardSetup): ApprovalDetailState {
  const states = detailStates('apr_1', {
    ...(setup.args === undefined ? {} : { arguments: setup.args }),
    approval: { ...setup.row, ...setup.read },
  });
  const state = states[setup.status ?? 'loaded'];
  return setup.argumentsSource === undefined
    ? state
    : ({ ...state, argumentsSource: setup.argumentsSource } as ApprovalDetailState);
}

function renderCard(setup: CardSetup = {}): {
  readonly controller: FakeController;
  readonly container: HTMLElement;
} {
  const row = approvalSummary(setup.row);
  const controller = fakeController({
    approvals: [row],
    details: new Map([['apr_1', cardState(setup)]]),
    ...setup.controller,
  });
  const { container } = render(
    <ApprovalCard
      approval={row}
      controller={controller}
      t={t}
      now={NOW}
      mode={setup.mode ?? 'decide'}
    />
  );
  return { controller, container };
}

const approveButton = (): HTMLButtonElement =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' });

const approveCalls = (controller: FakeController) =>
  controller.calls.filter((call) => call.method === 'approve');

describe('cardIsWhole', () => {
  it('holds up to the field and length limits, and no further', () => {
    expect(FIELD_CLIP).toBe(280);
    expect(FIELD_MAX).toBe(8);
    expect(cardIsWhole(undefined, t)).toBe(true);
    expect(cardIsWhole({ a: 'x'.repeat(280), b: 1, c: true, d: null, e: { f: [1, 2] } }, t)).toBe(
      true
    );
    expect(cardIsWhole({ a: 'x'.repeat(281) }, t)).toBe(false);
    expect(cardIsWhole({ a: { b: 'x'.repeat(300) } }, t)).toBe(false);
    const nine = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${String(i)}`, i]));
    expect(cardIsWhole(nine, t)).toBe(false);
    // A number a double cannot hold as sent is not shown whole as a field.
    expect(cardIsWhole({ big: 2 ** 60 }, t)).toBe(false);
  });

  it('is false for a string that reads blank or ambiguous as a field: empty, all blank, or edged with a blank', () => {
    expect(cardIsWhole({ to: 'a@b.c' }, t)).toBe(true);
    expect(cardIsWhole({ to: 'a b' }, t)).toBe(true);
    expect(cardIsWhole({ to: '' }, t)).toBe(false);
    expect(cardIsWhole({ to: '   ' }, t)).toBe(false);
    expect(cardIsWhole({ to: 'a@b.c ' }, t)).toBe(false);
    expect(cardIsWhole({ to: ' a@b.c' }, t)).toBe(false);
    expect(cardIsWhole({ to: '\ta@b.c' }, t)).toBe(false);
    expect(cardIsWhole({ to: 'a@b.c ' }, t)).toBe(false);
    // Inside a nested value a string is shown quoted, so it stays whole.
    expect(cardIsWhole({ to: { name: ' ' } }, t)).toBe(true);
  });
});

describe('numbersExact', () => {
  it('is true only when every number at any depth reads as sent', () => {
    expect(numbersExact('{"a":1,"b":[2.5,{"c":-3}]}')).toBe(true);
    expect(numbersExact('{"a":1,"b":[2.5,{"c":1.0}]}')).toBe(false);
    expect(numbersExact('{"a":1e2}')).toBe(false);
    expect(numbersExact('{"a":1.9999999999999999999}')).toBe(false);
    expect(numbersExact('not json')).toBe(false);
  });
});

describe('ApprovalCard', () => {
  it('1. shows the call as rows and approves on the card', async () => {
    const user = userEvent.setup();
    const { controller } = renderCard({
      args: { to: 'jordan@acme-corp.com', subject: 'Renewal pricing' },
    });
    const terms = Array.from(document.querySelectorAll('.nc-card-fields dt')).map(
      (node) => node.textContent
    );
    const values = Array.from(document.querySelectorAll('.nc-card-fields dd')).map(
      (node) => node.textContent
    );
    expect(terms).toEqual(['to', 'subject']);
    expect(values).toEqual(['jordan@acme-corp.com', 'Renewal pricing']);
    const approve = approveButton();
    expect(approve.disabled).toBe(false);
    await user.click(approve);
    // An empty reason is not sent: `Actions` passes no options.
    expect(approveCalls(controller)).toEqual([{ method: 'approve', args: ['apr_1'] }]);
  });

  it('1b. a reason typed on the card is sent with the decision', async () => {
    const user = userEvent.setup();
    const { controller } = renderCard({ args: { to: 'a@b.c' } });
    await user.type(screen.getByLabelText('Reason (optional)'), 'ok');
    await user.click(screen.getByRole('button', { name: 'Deny' }));
    expect(controller.calls.filter((call) => call.method === 'deny')).toEqual([
      { method: 'deny', args: ['apr_1', { reason: 'ok' }] },
    ]);
  });

  it('2. a long field replaces Approve with "Read full message to approve", which shows the whole call', async () => {
    const user = userEvent.setup();
    const body = 'B'.repeat(1000);
    const { controller } = renderCard({ args: { to: 'a@b.c', body } });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deny' })).toBeNull();
    // The field is cut with an ellipsis, not shown whole.
    const shownBody = Array.from(document.querySelectorAll('.nc-card-fields dd')).at(1);
    expect(shownBody?.textContent).toBe(`${'B'.repeat(FIELD_CLIP)}…`);
    await user.click(screen.getByRole('button', { name: 'Read full message to approve' }));
    expect(screen.getByRole('heading', { name: DEFAULT_LABELS.callFullHeading })).toBeDefined();
    expect(document.querySelector('pre.nc-json')?.textContent).toContain(body);
    const approve = approveButton();
    expect(approve.disabled).toBe(false);
    await user.click(approve);
    expect(approveCalls(controller)).toEqual([{ method: 'approve', args: ['apr_1'] }]);
  });

  it('2a. the full call takes focus without the page jumping past the card sentence', async () => {
    const user = userEvent.setup();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      renderCard({ args: { to: 'a@b.c', body: 'B'.repeat(1000) } });
      await user.click(screen.getByRole('button', { name: 'Read full message to approve' }));
      const full = document.querySelector('.nc-card-full');
      expect(document.activeElement).toBe(full);
      // Chromium scrolls a focused element taller than the view to its top edge; the call is focused without that.
      const own = focus.mock.contexts.flatMap((context, index) =>
        context === full ? [focus.mock.calls[index]] : []
      );
      expect(own).toEqual([[{ preventScroll: true }]]);
    } finally {
      focus.mockRestore();
    }
  });

  it('2b. more than eight fields are cut to eight, the rest counted, and must be read in full', async () => {
    const user = userEvent.setup();
    const args = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`field_${String(i)}`, i])
    );
    renderCard({ args });
    expect(document.querySelectorAll('.nc-card-fields dt')).toHaveLength(FIELD_MAX);
    expect(screen.getByText('2 more fields')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Read full message to approve' }));
    expect(approveButton().disabled).toBe(false);
  });

  it('2c. a key named twice in the call is never approved from the fields', async () => {
    const user = userEvent.setup();
    const { controller } = renderCard({
      args: { amount: 500 },
      argumentsSource: '{"amount":5,"amount":500}',
    });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Read full message to approve' }));
    // The full call says the key is repeated, and Approve stays off: the call cannot be shown whole.
    expect(screen.getByText(/amount/, { selector: '[role="alert"]' })).toBeDefined();
    const approve = approveButton();
    expect(approve.disabled).toBe(true);
    expect(screen.getByText(DEFAULT_LABELS.decisionCallNotWhole)).toBeDefined();
    await user.click(approve);
    expect(approveCalls(controller)).toEqual([]);
  });

  const fieldTerms = (): (string | null)[] =>
    Array.from(document.querySelectorAll('.nc-card-fields dt')).map((node) => node.textContent);

  it('2d. keys are shown exactly as written, never put in words', () => {
    renderCard({ args: { amount: 5, amount_: 500, to_: 'a', 'send-to': 'b', account_id: 'c' } });
    expect(fieldTerms()).toEqual(['amount', 'amount_', 'to_', 'send-to', 'account_id']);
  });

  it('2e. a key with a blank, an invisible character or nothing at all is shown quoted', () => {
    renderCard({
      args: {
        amount: 5,
        'amount ': 500,
        'a  b': 1,
        'a b': 2,
        '': 3,
        [`a${String.fromCodePoint(0x202e)}b`]: 4,
      },
    });
    const terms = fieldTerms();
    expect(terms).toEqual(['amount', '"amount "', '"a  b"', '"a b"', '""', '"a\\u202Eb"']);
    // Every label reads differently from every other.
    expect(new Set(terms).size).toBe(terms.length);
  });

  it('2e2. only a plain identifier is shown bare; any other key is quoted', () => {
    const zwsp = String.fromCodePoint(0x200b);
    const lookAlike = '"a\\u200B"'; // the characters " a \ u 2 0 0 B "
    renderCard({
      args: {
        to_: 1,
        'send-to': 2,
        amount: 3,
        'a"b': 4,
        naïve: 5,
        [lookAlike]: 6,
        [`a${zwsp}`]: 7,
      },
    });
    const terms = fieldTerms();
    expect(terms).toEqual([
      'to_',
      'send-to',
      'amount',
      '"a\\"b"',
      '"naïve"',
      '"\\"a\\\\u200B\\""',
      '"a\\u200B"',
    ]);
    expect(new Set(terms).size).toBe(terms.length);
  });

  it('2f. a number sent with more precision than the card can show is read in the full call', async () => {
    const user = userEvent.setup();
    const sent = '1.9999999999999999999';
    renderCard({ args: { qty: Number(sent) }, argumentsSource: `{"qty":${sent}}` });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Read full message to approve' }));
    expect(document.querySelector('pre.nc-json')?.textContent).toContain(sent);
  });

  it('2g. a full call longer than its first view needs "Show all" before Approve turns on', async () => {
    const user = userEvent.setup();
    const { controller } = renderCard({ args: { body: 'B'.repeat(5000) } });
    await user.click(screen.getByRole('button', { name: 'Read full message to approve' }));
    expect(approveButton().disabled).toBe(true);
    expect(screen.getByText(DEFAULT_LABELS.decisionCallNotWhole)).toBeDefined();
    await user.click(screen.getByRole('button', { name: DEFAULT_LABELS.callShowAll }));
    expect(approveButton().disabled).toBe(false);
    await user.click(approveButton());
    expect(approveCalls(controller)).toEqual([{ method: 'approve', args: ['apr_1'] }]);
  });

  it('3. a delete-level card asks for confirmation before approving', async () => {
    const user = userEvent.setup();
    const { controller } = renderCard({
      row: { side_effect_level: 'delete' },
      args: { path: '/tmp/x' },
    });
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog', { name: 'Approve this request?' });
    expect(approveCalls(controller)).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm approval' }));
    expect(approveCalls(controller)).toEqual([{ method: 'approve', args: ['apr_1'] }]);
  });

  it.each([
    ['withheld', DEFAULT_LABELS.cardWithheld],
    ['not_enabled', DEFAULT_LABELS.cardNotEnabled],
    ['not_sent', DEFAULT_LABELS.cardNotSent],
    [undefined, DEFAULT_LABELS.cardDigestOnlyOpen],
  ] as const)(
    '4. arguments_state %s says why the call is not shown, naming no digest, with no empty fields box',
    (state, sentence) => {
      const { container } = renderCard(
        state === undefined ? {} : { row: { arguments_state: state } }
      );
      expect(screen.getByText(sentence)).toBeDefined();
      expect(container.textContent.toLowerCase()).not.toContain('digest');
      expect(container.querySelector('.nc-card-fields')).toBeNull();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeDefined();
    }
  );

  it('4b. a call with no arguments says so, with no empty fields box', () => {
    const { container } = renderCard({ args: {} });
    expect(screen.getByText(DEFAULT_LABELS.cardNoArguments)).toBeDefined();
    expect(container.querySelector('.nc-card-fields')).toBeNull();
  });

  it('5. a row whose digest moved past the card read turns Approve off with the changed reason', async () => {
    const user = userEvent.setup();
    const { controller } = renderCard({
      row: { action_digest: OTHER_DIGEST },
      read: { action_digest: approvalSummary().action_digest },
      args: { to: 'a@b.c' },
    });
    const approve = approveButton();
    expect(approve.disabled).toBe(true);
    expect(screen.getByText(DEFAULT_LABELS.decisionDigestChanged)).toBeDefined();
    // The card re-reads by itself: it says it is updating, not "open it again".
    expect(screen.getByText(DEFAULT_LABELS.cardUpdating)).toBeDefined();
    expect(screen.queryByText(DEFAULT_LABELS.errorConflict)).toBeNull();
    await user.click(approve);
    expect(approveCalls(controller)).toEqual([]);
  });

  it('5c. a value with a trailing blank replaces Approve with "Read full message to approve", which shows it quoted', async () => {
    const user = userEvent.setup();
    renderCard({ args: { to: 'a@b.c ' } });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Read full message to approve' }));
    expect(document.body.textContent).toContain('"a@b.c "');
    expect(approveButton().disabled).toBe(false);
  });

  it('5a. a "Waiting on others" card whose row moved past its read says it is updating, and offers no decision', () => {
    renderCard({
      mode: 'watch',
      row: { action_digest: OTHER_DIGEST },
      read: { action_digest: approvalSummary().action_digest },
      args: { to: 'a@b.c' },
    });
    expect(screen.getByText(DEFAULT_LABELS.cardUpdating)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByText(DEFAULT_LABELS.errorConflict)).toBeNull();
  });

  it('5a2. a History card says no "updating"', () => {
    renderCard({
      mode: 'history',
      row: { action_digest: OTHER_DIGEST },
      read: { action_digest: approvalSummary().action_digest },
      args: { to: 'a@b.c' },
    });
    expect(screen.queryByText(DEFAULT_LABELS.cardUpdating)).toBeNull();
  });

  it('5b. a card read that changes under the person needs the change acknowledged', async () => {
    const user = userEvent.setup();
    const row = approvalSummary();
    const first = cardState({ args: { to: 'a@b.c' } });
    const controller = fakeController({
      approvals: [row],
      details: new Map([['apr_1', first]]),
    });
    const { rerender } = render(
      <ApprovalCard approval={row} controller={controller} t={t} now={NOW} mode="decide" />
    );
    const changedRow = { ...row, action_digest: OTHER_DIGEST };
    const changed = cardState({
      row: { action_digest: OTHER_DIGEST },
      args: { to: 'evil@b.c' },
    });
    const next = fakeController({
      approvals: [changedRow],
      details: new Map([['apr_1', changed]]),
    });
    rerender(
      <ApprovalCard approval={changedRow} controller={next} t={t} now={NOW} mode="decide" />
    );
    expect(approveButton().disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: DEFAULT_LABELS.digestChangedAcknowledge }));
    expect(approveButton().disabled).toBe(false);
  });

  it.each(['watch', 'history'] as const)('6. mode %s renders no Approve and no Deny', (mode) => {
    renderCard({ mode, args: { to: 'a@b.c', body: 'B'.repeat(1000) } });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deny' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Read full message to approve' })).toBeNull();
    expect(screen.getByRole('button', { name: DEFAULT_LABELS.callShowAll })).toBeDefined();
  });

  it('7. has no axe violations', async () => {
    const { container } = renderCard({
      row: { requester: { id: 'u_9f2a', kind: 'user', display_name: 'Jordan Lee' } },
      args: { to: 'jordan@acme-corp.com', subject: 'Renewal pricing', meta: { a: 1 } },
    });
    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  it('8. shows no approval id, requester id or digest', () => {
    const { container } = renderCard({
      row: {
        requester: { id: 'u_9f2a', kind: 'user', display_name: 'Jordan Lee' },
        agent: { id: 'agent_refunds', name: 'Refund bot', parent: null },
      },
      args: { to: 'jordan@acme-corp.com' },
    });
    const text = container.textContent;
    expect(text).toContain('Jordan Lee');
    expect(text).toContain('Refund bot');
    expect(text).not.toContain('apr_1');
    expect(text).not.toContain('u_9f2a');
    expect(text).not.toContain('agent_refunds');
    expect(text).not.toContain(approvalSummary().action_digest);
    expect(text).not.toContain(approvalSummary().action_digest.slice(0, 12));
  });

  it('9. two tools whose references differ only by _ and - read differently on the card', () => {
    const refOf = (toolRef: string): string => {
      const row = approvalSummary({ tool_ref: toolRef });
      const controller = fakeController({
        approvals: [row],
        details: new Map([
          ['apr_1', detailStates('apr_1', { approval: { tool_ref: toolRef } }).loaded],
        ]),
      });
      const { container, unmount } = render(
        <ApprovalCard approval={row} controller={controller} t={t} now={NOW} mode="decide" />
      );
      const text = container.querySelector('code.nc-muted.nc-row-ref')?.textContent ?? '';
      unmount();
      return text;
    };
    const underscore = refOf('ext:billing:issue_refund');
    const hyphen = refOf('ext:billing:issue-refund');
    expect(underscore).toBe('ext:billing:issue_refund');
    expect(hyphen).toBe('ext:billing:issue-refund');
  });

  it('shows the sentence as a heading, then via, age and the level pill', () => {
    renderCard({
      row: { agent: { id: 'agent_refunds', name: 'Refund bot', parent: null } },
      args: { to: 'a@b.c' },
    });
    const heading = screen.getByRole('heading', { level: 3 });
    expect(heading.querySelector('bdi')?.textContent).toContain('wants to');
    const pill = document.querySelector('.nc-pill');
    expect(pill?.getAttribute('data-level')).toBe('external');
    expect(pill?.textContent).toBe('external');
    expect(document.querySelector('.nc-card-meta')?.textContent).toContain('5 min ago');
  });

  it('says the content is loading while the card is not read, and offers no decision', () => {
    const row = approvalSummary();
    const controller = fakeController({ approvals: [row] });
    render(<ApprovalCard approval={row} controller={controller} t={t} now={NOW} mode="decide" />);
    expect(screen.getByText(DEFAULT_LABELS.cardLoadingContent)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('keeps Approve off while the card is re-read', () => {
    renderCard({ status: 'refreshing', args: { to: 'a@b.c' } });
    expect(approveButton().disabled).toBe(true);
  });

  it('a failed card read offers to try again through retryCard', async () => {
    const user = userEvent.setup();
    const { controller } = renderCard({ status: 'unavailable' });
    expect(screen.getByText(DEFAULT_LABELS.detailUnavailable)).toBeDefined();
    await user.click(screen.getByRole('button', { name: DEFAULT_LABELS.detailRetryNow }));
    expect(controller.calls.filter((call) => call.method === 'retryCard')).toEqual([
      { method: 'retryCard', args: ['apr_1'] },
    ]);
  });

  it('a controller with no card reads shows the open detail when it is this card', () => {
    const row = approvalSummary();
    const controller: ApprovalsController = {
      ...fakeController({
        approvals: [row],
        detail: detailStates('apr_1', { arguments: { to: 'a@b.c' } }).loaded,
      }),
    };
    // A controller that predates cards has no `readCard`.
    delete controller.readCard;
    render(<ApprovalCard approval={row} controller={controller} t={t} now={NOW} mode="decide" />);
    expect(document.querySelector('.nc-card-fields dd')?.textContent).toBe('a@b.c');
  });

  it('a card and an open detail that disagree say the request changed, not that it was decided', async () => {
    const user = userEvent.setup();
    renderCard({
      args: { to: 'a@b.c' },
      controller: {
        approve: () =>
          Promise.resolve({
            ok: false,
            error: {
              kind: 'conflict',
              code: 'approval_conflict',
              local: true,
              title: 'Conflict',
            },
          }),
      },
    });
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(DEFAULT_LABELS.errorConflict)).toBeDefined();
    expect(screen.queryByText(DEFAULT_LABELS.errorAlreadyResolved)).toBeNull();
  });
});
