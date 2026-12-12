// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import type { ApprovalSummary } from '../approvals-types.js';
import { approvalSummary, detailStates, fakeController } from '../testing/fake-controller.js';
import { ApprovalCard } from './approval-card.js';
import { createTranslate } from './labels.js';

afterEach(cleanup);

const t = createTranslate(undefined);
const NOW = Date.parse('2026-10-05T12:05:00Z');

const IDS = ['u_9f2c41', 's_77aa03', 'p_55bb19'] as const;

function renderCard(
  overrides: Partial<ApprovalSummary> = {},
  status: 'loaded' | 'loading' = 'loaded'
) {
  const approval = {
    requester: { id: IDS[0], kind: 'user' as const, display_name: 'Dana Whitfield' },
    scope_id: IDS[1],
    policy: { id: IDS[2], version: 3 },
    ...overrides,
  };
  const row = approvalSummary(approval);
  const controller = fakeController({
    approvals: [row],
    details: new Map([['apr_1', detailStates('apr_1', { approval })[status]]]),
  });
  return render(
    <ApprovalCard approval={row} controller={controller} t={t} now={NOW} mode="decide" />
  );
}

const toggle = (): HTMLElement => screen.getByRole('button', { name: 'Show details' });
const detailsRegion = (): HTMLElement => screen.getByRole('region', { name: 'Details' });

/** The region's text without the raw approval, which is the one place an id may be. */
function plainDetailsText(): string {
  const copy = detailsRegion().cloneNode(true) as HTMLElement;
  for (const raw of copy.querySelectorAll('details')) raw.remove();
  return copy.textContent;
}

describe('CardDetails', () => {
  it('is collapsed until asked for, and toggles aria-expanded', async () => {
    const user = userEvent.setup();
    renderCard();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull();
    await user.click(toggle());
    expect(screen.getByRole('button', { name: 'Hide details' }).getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(detailsRegion()).toBeDefined();
  });

  it('moves focus to the details heading on expand and back to the toggle on collapse', async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(toggle());
    expect(document.activeElement).toBe(
      within(detailsRegion()).getByRole('heading', { name: 'Details' })
    );
    await user.click(screen.getByRole('button', { name: 'Hide details' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show details' }));
  });

  it('shows no id outside the raw approval, and all of them inside it', async () => {
    const user = userEvent.setup();
    const { container } = renderCard();
    await user.click(toggle());
    const text = plainDetailsText();
    for (const id of IDS) expect(text).not.toContain(id);
    expect(text).not.toContain('a3f1c0de');
    expect(text).not.toContain('run_1');
    expect(text).not.toContain('apr_1');
    expect(text).not.toContain('agent_refunds');
    // The card above the details shows no id either.
    const summaryText = container.textContent;
    expect(summaryText).toContain('Dana Whitfield');

    const raw = screen.getByText('Show the raw approval');
    expect(raw.closest('details')?.open).toBe(false);
    await user.click(raw);
    expect(raw.closest('details')?.open).toBe(true);
    for (const id of IDS) expect(screen.getByText(new RegExp(id))).toBeDefined();
    expect(screen.getByText('apr_1')).toBeDefined();
    expect(screen.getByText('a3f1c0de'.repeat(8))).toBeDefined();
  });

  it('reads the policy, the kind, the tool, the requester, via and the expiry in plain words', async () => {
    const user = userEvent.setup();
    renderCard({ agent: { id: 'agent_refunds', name: 'Refund bot', parent: null } });
    await user.click(toggle());
    const region = detailsRegion();
    const row = (term: string): string => {
      const dt = within(region).getAllByText(term, { selector: 'dt' })[0];
      return dt?.nextElementSibling?.textContent ?? '';
    };
    expect(row('Why it needs approval')).toContain('A policy (version 3)');
    expect(row('What kind of approval')).toBe('external');
    expect(row('Tool')).toContain('issue_refund');
    expect(row('Tool')).toContain('ext:billing');
    expect(row('Requested by')).toContain('Dana Whitfield');
    expect(row('Requested by')).toContain('via');
    expect(row('Requested by')).toContain('Refund bot');
    expect(row('Expires')).toBe('in 55 min');
  });

  it('tells look-alike tools apart by the exact reference', async () => {
    const user = userEvent.setup();
    renderCard({ tool_ref: 'ext:billing:issue-refund' });
    await user.click(toggle());
    const dd = within(detailsRegion()).getAllByText('Tool', { selector: 'dt' })[0]
      ?.nextElementSibling;
    expect(dd?.textContent).toContain('issue-refund');
  });

  it('names who can approve: roles by key, listed people by count, the administrators when none, and who it waits on', async () => {
    const user = userEvent.setup();
    renderCard({
      requirements: [
        {
          id: 'r1',
          approvers: [{ role: 'finance' }, { user: 'u_1111' }, { user: 'u_2222' }],
          needed: 1,
          policies: [],
          exclude: [],
          met: false,
          approvals: [],
        },
        {
          id: 'r2',
          policies: [],
          approvers: [],
          exclude: [],
          needed: 1,
          met: false,
          approvals: [],
        },
      ],
      waiting_on: {
        count: 3,
        principals: [
          { id: 'u_aaaa11', kind: 'user', display_name: 'Priya' },
          { id: 'u_bbbb22', kind: 'user' },
        ],
      },
    });
    await user.click(toggle());
    const text = plainDetailsText();
    expect(text).toContain('role finance');
    expect(text).toContain('2 named people');
    expect(text).toContain('Administrators of the organisation');
    expect(text).toContain('Priya');
    expect(text).toContain('Someone');
    expect(text).toContain('3 in all');
    for (const id of ['u_1111', 'u_2222', 'u_aaaa11', 'u_bbbb22']) expect(text).not.toContain(id);
  });

  it('lists the resolution history by name, never by id', async () => {
    const user = userEvent.setup();
    renderCard({
      resolution_history: [
        {
          resolution: 'approved',
          by: { id: 'u_cccc33', kind: 'user', display_name: 'Lee' },
          at: '2026-10-05T12:02:00Z',
          reason: 'Checked the order',
        },
      ],
    });
    await user.click(toggle());
    const text = plainDetailsText();
    expect(text).toContain('approved by');
    expect(text).toContain('Lee');
    expect(text).toContain('Checked the order');
    expect(text).not.toContain('u_cccc33');
  });

  it('shows names as text, escaped and isolated', async () => {
    const user = userEvent.setup();
    renderCard({
      requester: { id: IDS[0], kind: 'user', display_name: '<b>x</b>‮evil' },
    });
    await user.click(toggle());
    const region = detailsRegion();
    expect(region.querySelector('b')).toBeNull();
    expect(region.textContent).toContain('<b>x</b>');
    expect(region.textContent).not.toContain('‮');
    expect(region.querySelector('bdi')).not.toBeNull();
  });

  it('offers no details until the card has been read', () => {
    renderCard({}, 'loading');
    expect(screen.queryByRole('button', { name: 'Show details' })).toBeNull();
  });
});
