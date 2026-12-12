// @vitest-environment jsdom
/**
 * Issues 33 and 34, on cards: a card says in words what is asked and by whom (the verified requester, the tool and
 * where it comes from), the digest and the ids are in its raw approval, the decision is one labelled group that says
 * why it is off, and a proposal's summary is in the card's details while its raw call is read in full on the card.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axeCore from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';

import { PROPOSE_POLICY_SET_TOOL } from '../approvals-proposal.js';
import type { ApprovalDetailState, ApprovalSummary, JsonObject } from '../approvals-types.js';
import { axe } from '../testing/axe.js';
import { someoneWants } from '../testing/isolates.js';
import { at, cardAt, cardsOf, queueRows, renderController } from '../testing/component-harness.js';
import { approvalSummary, detailStates, fakeController } from '../testing/fake-controller.js';
import { Approvals } from './Approvals.js';

afterEach(cleanup);

const I = String.fromCodePoint(0x2068);
const J = String.fromCodePoint(0x2069);
const PLANES = { id: 'sp_7d1e', kind: 'service' as const, display_name: 'Planes CRM' };

const policy = (config: unknown): unknown => ({
  role: 'baseline',
  rationale: 'Because.',
  assessment: { side_effect_level: 'write', blast_radius: 'one_record' },
  policy: {
    kind: 'tool_invocation',
    subjects: [{ type: 'role', id: 'everyone' }],
    targets: { tools: ['mcp:crm/main/send_email'] },
    config,
  },
});
const PROPOSAL = {
  agent: { id: 'agent_1', principal_id: 'sp_1' },
  tools: [],
  policies: [policy({ mode: 'ask' })],
} as unknown as JsonObject;
const PREVIEW = { simulations: [], loosening: [] };

const PROPOSAL_ROW = approvalSummary({
  tool_ref: PROPOSE_POLICY_SET_TOOL,
  side_effect_level: 'admin',
  requester: PLANES,
});

function proposalCard(args: JsonObject = PROPOSAL): ApprovalDetailState {
  return detailStates('apr_1', {
    arguments: args,
    approval: { ...PROPOSAL_ROW, preview: PREVIEW },
  }).loaded;
}

/** The proposal as a queue row and a read card. */
function renderProposal(args: JsonObject = PROPOSAL) {
  return renderController(
    fakeController({ approvals: [PROPOSAL_ROW], details: cardsOf(proposalCard(args)) })
  );
}

/** Presses the card's "Read full message to approve", which shows the full call in place of the fields. */
function readFull(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Read full message to approve' }));
}

function loadedCards(rows: readonly ApprovalSummary[]) {
  return cardsOf(
    ...rows.map((row) => detailStates(row.id, { approval: row, arguments: { a: 1 } }).loaded)
  );
}

describe('a card says what is asked and by whom', () => {
  it('names the verified requester, the tool and its source, keeps the reference, and shows no id or digest', () => {
    const rows = [
      approvalSummary({ tool_ref: PROPOSE_POLICY_SET_TOOL, requester: PLANES }),
      approvalSummary({
        id: 'apr_2',
        tool_ref: 'ext:billing:issue_refund',
        requester: { id: 'user_ann', kind: 'user', display_name: 'Ann' },
        agent: { id: 'agent_9', name: 'Refund bot' },
      }),
    ];
    renderController(fakeController({ approvals: rows, details: loadedCards(rows) }));
    const setup = at(screen.getAllByRole('article'), 0);
    const refund = at(screen.getAllByRole('article'), 1);
    expect(setup.textContent).toContain(`Policy setup from ${I}Planes CRM${J}`);
    expect(refund.textContent).toContain(
      `${I}Ann${J} wants to ${I}issue refund${J} using ${I}ext:billing${J}`
    );
    // The agent is the caller's hint: secondary, and never the asker.
    expect(refund.textContent).toContain(`via ${I}Refund bot${J}`);
    expect(refund.textContent).not.toContain(`${I}Refund bot${J} wants`);
    expect(refund.textContent).toContain('ext:billing:issue_refund');
    for (const card of [setup, refund]) {
      // What to do is on the card itself: the decision, with no row to open first.
      expect(within(card).getByRole('button', { name: 'Approve' })).toBeDefined();
      // The ids and the digest are only in the raw approval, under "Show details".
      expect(card.textContent).not.toMatch(/sp_7d1e|user_ann|agent_9|Digest|a3f1c0de/);
    }
  });

  it('keeps tools that read alike apart in what can be approved from the list', () => {
    const refs = [
      'ext:billing:issue_refund',
      'ext:billing:issue-refund',
      'tool:sandbox:issue_refund',
    ];
    renderController(
      fakeController({
        approvals: refs.map((tool_ref, index) =>
          approvalSummary({
            id: `apr_${String(index)}`,
            tool_ref,
            requester: { id: 'user_ann', kind: 'user', display_name: 'Ann' },
          })
        ),
      })
    );
    const cards = screen.getAllByRole('article');
    const names = cards.map((card) => card.textContent);
    expect(new Set(names).size).toBe(refs.length);
    refs.forEach((ref, index) => {
      expect(names[index]).toContain(ref);
    });
  });

  it('names the sentence, not the raw reference, on the checkbox of a card', () => {
    renderController(
      fakeController({
        approvals: queueRows(1, { arguments_state: 'not_enabled' }),
        approveMany: () => Promise.resolve({ ok: true, results: [] }),
      })
    );
    expect(
      screen.getByRole('checkbox', {
        name: `Select: ${someoneWants('tool 1', 'ext:billing')}`,
      })
    ).toBeDefined();
  });

  it('puts the note on why a request is not in the batch with its card, not in a column beside the list', () => {
    renderController(
      fakeController({
        approvals: queueRows(1, { arguments_state: 'shown' }),
        approveMany: () => Promise.resolve({ ok: true, results: [] }),
      })
    );
    const item = screen.getByRole('article').closest('li') as HTMLElement;
    expect(item.textContent).toContain('Open this request to read its call before approving.');
    expect(document.querySelector('.nc-no-choose')).toBeNull();
  });

  it('has no axe violations', async () => {
    const { container } = renderController(fakeController({ approvals: queueRows(2) }));
    expect((await axe(container)).violations).toEqual([]);
  });
});

describe('a proposal card', () => {
  it('is headed by the sentence, and keeps the ids and the tool in its raw approval', () => {
    renderProposal();
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(
      `Policy setup from ${I}Planes CRM${J}`
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    const raw = document.querySelector('.nc-raw')?.textContent ?? '';
    expect(raw).toContain(PROPOSE_POLICY_SET_TOOL);
    expect(raw).toContain('Planes CRM (sp_7d1e)');
  });

  it('shows the summary of a proposal in its details, and the call itself on the card', () => {
    renderProposal();
    // This call fits the card's fields, so it is on the card as fields, whole.
    const call = document.querySelector('.nc-card-fields');
    expect([...(call?.querySelectorAll('dt') ?? [])].map((dt) => dt.textContent)).toEqual([
      'agent',
      'tools',
      'policies',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    const summary = screen.getByRole('region', { name: 'What approving this does' });
    expect(cardAt(0).contains(summary)).toBe(true);
    // The details follow the call on the card.
    expect(
      (call as Node).compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows what the summary does not read: a policy with rules and approvers is in the full call', () => {
    const args = {
      ...PROPOSAL,
      policies: [
        policy({
          mode: 'ask',
          rules: [{ when: 'amount > 1000000', then: 'always_allow' }],
          approvers: [{ type: 'user', id: 'user_unknown_approver' }],
          exclude: ['requester'],
        }),
      ],
    } as unknown as JsonObject;
    renderProposal(args);
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    // The summary lists the mode and nothing of the rest: a reader of the summary alone would not know of it.
    const summary = screen.getByRole('region', { name: 'What approving this does' });
    expect(summary.textContent).not.toContain('user_unknown_approver');
    expect(summary.textContent).not.toContain('1000000');
    readFull();
    const call = document.querySelector('.nc-card-full pre');
    expect(call?.textContent).toContain('user_unknown_approver');
    expect(call?.textContent).toContain('amount > 1000000');
  });

  it('keeps the call where it was, with focus on it, after "Show all"', () => {
    const cut = { ...PROPOSAL, note: 'x'.repeat(5000) } as unknown as JsonObject;
    renderProposal(cut);
    readFull();
    const full = document.querySelector('.nc-card-full');
    const before = full?.querySelector('pre');
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    // The same wrapper and the same element: nothing was re-parented, so nothing was remounted.
    expect(document.querySelector('.nc-card-full')).toBe(full);
    expect(full?.querySelector('pre')).toBe(before);
    expect(full?.querySelector('pre')?.textContent).toContain('xxxxxxxxxx');
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: 'The full call, as returned for this request' })
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(false);
  });

  it('says why the buttons are off beside them: a call not shown in full', () => {
    const cut = { ...PROPOSAL, note: 'x'.repeat(5000) } as unknown as JsonObject;
    renderProposal(cut);
    readFull();
    expect(
      within(screen.getByRole('group', { name: 'Your decision' })).getByText(
        'The call above is not shown in full, so it cannot be approved or denied here.'
      )
    ).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(true);
  });

  it('says why the buttons are off beside them: the request changed', () => {
    const states = detailStates('apr_1', {});
    const view = render(
      <Approvals
        controller={fakeController({ approvals: queueRows(1), details: cardsOf(states.loaded) })}
      />
    );
    const digest = 'b7e2'.repeat(16);
    const changed = detailStates('apr_1', { approval: { action_digest: digest } });
    view.rerender(
      <Approvals
        controller={fakeController({
          approvals: queueRows(1, { action_digest: digest }),
          details: cardsOf(changed.loaded),
        })}
      />
    );
    expect(
      within(screen.getByRole('group', { name: 'Your decision' })).getByText(
        'This request changed. Confirm above that you have read the change to approve or deny it.'
      )
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'I have read the changed request' }));
    expect(screen.queryByText(/This request changed\. Confirm above/)).toBeNull();
  });

  it('shows a call that is not a proposal as fields, with no proposal summary in its details', () => {
    renderController(
      fakeController({
        approvals: queueRows(1),
        details: cardsOf(detailStates('apr_1', { arguments: { amount: 1 } }).loaded),
      })
    );
    expect(document.querySelector('details.nc-call-fold')).toBeNull();
    expect(document.querySelector('.nc-card-fields dd')?.textContent).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.queryByRole('region', { name: 'What approving this does' })).toBeNull();
  });

  it('keeps the reason box, Approve and Deny together in one labelled group, after the call', () => {
    renderProposal();
    const group = screen.getByRole('group', { name: 'Your decision' });
    expect(group.classList.contains('nc-actions')).toBe(true);
    expect(within(group).getByRole('textbox', { name: 'Reason (optional)' })).toBeDefined();
    expect(within(group).getByRole('button', { name: 'Approve' })).toBeDefined();
    expect(within(group).getByRole('button', { name: 'Deny' })).toBeDefined();
    expect(within(group).queryByText(/not shown in full/)).toBeNull();
    const call = document.querySelector('.nc-card-fields') as Node;
    expect(call.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has no axe violations with the call and the details open, and with the confirm dialog open', async () => {
    const { container } = renderProposal();
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect((await axe(container)).violations).toEqual([]);
    // The details stay open while the dialog opens.
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog', { name: 'Approve this request?' });
    expect(screen.getByRole('region', { name: 'Details' })).toBeDefined();
    // The dialog itself, with every rule.
    expect((await axe(dialog)).violations).toEqual([]);
    // The page with the dialog open, with every rule but heading-order: the dialog's title (the theme's h2) comes
    // before the details' h4 in the document, which that best-practice rule reports. The dialog is modal, so the page
    // behind it is inert while it is open and the two headings are never read in one sequence.
    const page = await axeCore.run(container, {
      rules: { 'color-contrast': { enabled: false }, 'heading-order': { enabled: false } },
    });
    expect(page.violations).toEqual([]);
  });
});
