// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { overLimitsOf } from '../approvals-over-limits.js';
import { axe } from '../testing/axe.js';
import { call, inProcessFetch, startHarness } from '../testing/approvals-harness.js';
import type { Harness } from '../testing/approvals-harness.js';
import { at, queueRows, renderController } from '../testing/component-harness.js';
import { fakeController } from '../testing/fake-controller.js';
import { useApprovalRequest } from '../use-approval-request.js';
import { useApprovals } from '../use-approvals.js';
import { ApprovalRequest } from './ApprovalRequest.js';
import { Approvals } from './Approvals.js';
import { createTranslate } from './labels.js';
import { OverLimits } from './over-limits.js';

/** An approval over a spending limit, on the contract's mock and on rows of its shape. */
let h: Harness;
let seeded: string;
beforeAll(async () => {
  h = await startHarness();
  const list = (await (await call(h.baseUrl, h.tokens.admin, 'GET', '/v1/approvals')).json()) as {
    data: { id: string; over_limits?: unknown }[];
  };
  const found = list.data.find((a) => a.over_limits !== undefined);
  if (found === undefined) throw new Error('no seeded approval over a limit');
  seeded = found.id;
});
afterAll(async () => {
  await h.stop();
});
afterEach(cleanup);

function Request({ token }: { readonly token: string }) {
  const request = useApprovalRequest(seeded, {
    baseUrl: h.baseUrl,
    getToken: () => token,
    fetch: inProcessFetch(h.mock),
  });
  return <ApprovalRequest request={request} />;
}

const section = (): Promise<HTMLElement> =>
  waitFor(
    () => {
      const found = document.querySelector('.nc-over-limits');
      if (!(found instanceof HTMLElement)) throw new Error('not shown');
      return found;
    },
    { timeout: 10_000 }
  );

const before = (first: Element, second: Element): boolean =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

const entry = {
  policy: { id: 'pol_cap', name: 'Refund cap' },
  limit: { amount: 5000, currency: 'USD' },
  per: 'day' as const,
  total: 'together' as const,
  over_by: 120,
  resets_at: '2026-12-28T00:00:00.000Z',
};

describe('an approval over a spending limit', { timeout: 20_000 }, () => {
  it('says above the decision buttons which limit and by how much, to one who may decide', async () => {
    function Queue() {
      const controller = useApprovals({
        baseUrl: h.baseUrl,
        getToken: () => h.tokens.approver,
        fetch: inProcessFetch(h.mock),
      });
      return <Approvals controller={controller} />;
    }
    const { container } = render(<Queue />);
    const over = await section();
    expect(over.textContent).toContain('Refund cap: $5,000 a day, shared by everyone it covers.');
    expect(over.textContent).toContain('$120 over it.');
    expect(over.textContent).toContain('Resets');
    expect(over.textContent).toContain('Approving lets this one call through and counts it.');
    const approve = await screen.findByRole('button', { name: /^Approve/ }, { timeout: 10_000 });
    expect(before(over, approve)).toBe(true);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('says the limit and when it resets to the requester, and no amount over', async () => {
    render(<Request token={h.tokens.creator_user} />);
    const over = await section();
    expect(over.textContent).toContain('Refund cap: $5,000 a day');
    expect(over.textContent).toContain('Resets');
    expect(over.textContent).not.toContain('over it');
  });

  it('is said before the batch is confirmed', async () => {
    const user = userEvent.setup();
    renderController(
      fakeController({
        approvals: queueRows(1, { arguments_state: 'not_enabled', over_limits: [entry] }),
        approveMany: () => Promise.resolve({ ok: true, results: [] }),
      })
    );
    await user.click(at(screen.getAllByRole('checkbox'), 0));
    await user.click(screen.getByRole('button', { name: 'Approve selected (1)' }));
    const group = document.querySelector<HTMLElement>('.nc-batch [role="group"]');
    if (group === null) throw new Error('no confirmation');
    expect(group.textContent).toContain('Refund cap: $5,000 a day');
    expect(group.textContent).toContain('$120 over it.');
    const confirm = within(group).getAllByRole('button')[0];
    const over = group.querySelector('.nc-over-limits');
    expect(over !== null && confirm !== undefined && before(over, confirm)).toBe(true);
  });

  it('shows nothing without the member, and never reads an unreadable one as no limit', () => {
    const t = createTranslate(undefined);
    const show = (over: unknown) => {
      cleanup();
      return render(<OverLimits approval={{ state: 'pending', over_limits: over }} t={t} />)
        .container.textContent;
    };
    expect(overLimitsOf({})).toBeUndefined();
    expect(render(<OverLimits approval={{ state: 'pending' }} t={t} />).container.innerHTML).toBe(
      ''
    );
    for (const bad of [
      'soon',
      [],
      [{ ...entry, limit: { amount: '5', currency: 'USD' } }],
      [{ ...entry, per: 'week' }],
      [{ ...entry, total: 'pooled' }],
      [{ ...entry, over_by: -1 }],
      [{ ...entry, policy: { id: 'p' } }],
      [{ ...entry, resets_at: undefined }],
    ])
      expect(show(bad), JSON.stringify(bad)).toContain('a limit that this version cannot show');
    expect(show([entry, { per: 'day' }])).toContain('Refund cap');
    expect(show([entry, { per: 'day' }])).toContain('cannot show');
    expect(
      render(<OverLimits approval={{ state: 'consumed', over_limits: [entry] }} t={t} />).container
        .textContent
    ).not.toContain('Approving lets');
  });
});
