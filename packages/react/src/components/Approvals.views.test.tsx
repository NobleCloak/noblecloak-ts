// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { readProposal } from '../approvals-proposal.js';
import type {
  ApprovalDetailState,
  ApprovalRequestController,
  JsonObject,
} from '../approvals-types.js';
import { cardsOf, queueRows, renderController } from '../testing/component-harness.js';
import { detailStates, fakeController } from '../testing/fake-controller.js';
import { ApprovalRequest } from './ApprovalRequest.js';

afterEach(cleanup);

/** A card whose loaded read holds `args` and the members rev 22 adds to the approval. */
function renderCard(args: JsonObject | undefined, extra: Record<string, unknown>) {
  const loaded = detailStates('apr_1', args === undefined ? {} : { arguments: args }).loaded;
  const state = {
    ...loaded,
    approval: { ...(loaded as { approval: object }).approval, ...extra },
  } as ApprovalDetailState;
  return renderController(fakeController({ approvals: queueRows(1), details: cardsOf(state) }));
}

const text = (): string => document.body.textContent;

const view = (over: Record<string, unknown> = {}): { arguments_view: Record<string, unknown> } => ({
  arguments_view: {
    default: 'withhold',
    withheld: [{ path: '.api_key', description: 'API key' }, { path: '.pin' }],
    masked: [{ path: '.card', mask: 'card_last4', description: 'Card refunded to' }],
    applied_by: 'deployment',
    ...over,
  },
});

describe('a card under an argument view (rev 22)', () => {
  it('shows masked values as sent, their descriptions, and how many fields are withheld', () => {
    renderCard({ card: '•••• 4242' }, view());
    expect(text()).toContain('•••• 4242');
    expect(text()).toContain('.card: Card refunded to');
    expect(text()).toContain('2 fields withheld');
    expect(text()).toContain('.api_key: API key');
    expect(text()).toContain('.pin');
    expect(text()).toContain('Fields the policy does not name are withheld.');
  });

  it('counts one withheld field in the singular, and says how uncovered fields show under redact', () => {
    renderCard({ a: '[redacted]' }, view({ default: 'redact', withheld: [{ path: '.pin' }] }));
    expect(text()).toContain('1 field withheld');
    expect(text()).toContain('Fields the policy does not name show as [redacted].');
  });

  it('says when the requester’s system applied the view', () => {
    renderCard({ a: 1 }, view({ applied_by: 'opener', default: 'show', withheld: [] }));
    expect(text()).toContain('before this service received them');
    expect(text()).not.toContain('fields withheld');
    expect(text()).not.toContain('does not name');
  });

  it('does not call a view with nothing shown a call with no arguments', () => {
    renderCard({}, view());
    expect(text()).not.toContain('This call has no arguments.');
    expect(text()).toContain('2 fields withheld');
  });

  it('says nothing of a view where the read carries none', () => {
    renderCard({}, {});
    expect(text()).toContain('This call has no arguments.');
    expect(text()).not.toContain('hidden or masked');
  });

  it('says that a view it cannot read hid something, and never that the call has no arguments', () => {
    renderCard({}, { arguments_view: { withheld: 'all' } });
    expect(text()).toContain('could not be read');
    expect(text()).not.toContain('This call has no arguments.');
  });

  it('warns that a requester who could not be matched may be the approver, and only then', () => {
    renderCard({ a: 1 }, { requester_match: 'none' });
    expect(text()).toContain('could not be matched to a member');
    cleanup();
    for (const requester_match of ['member', 'email']) {
      renderCard({ a: 1 }, { requester_match });
      expect(text(), requester_match).not.toContain('could not be matched');
      cleanup();
    }
  });
});

describe('a finished request that kept its arguments (rev 23)', () => {
  const finished = (extra: Record<string, unknown>) => {
    const { resolved } = detailStates('apr_1', { arguments: { card: '•••• 4242' } });
    const approval = 'approval' in resolved ? resolved.approval : {};
    const request = {
      ...resolved,
      approval: { ...approval, ...extra, state: 'consumed' },
      retry: () => undefined,
    } as ApprovalRequestController;
    return render(<ApprovalRequest request={request} />);
  };

  it('heads a viewed call by what the request showed, and a whole one as before', () => {
    finished(view());
    expect(text()).toContain('What this request showed of the call');
    expect(text()).not.toContain('is allowed to show it');
    cleanup();
    finished({});
    expect(text()).toContain('The full call, as returned for this request');
  });

  it('does not tell a reader to check before approving what nobody can answer any more', () => {
    finished({ requester_match: 'none' });
    expect(text()).toContain('•••• 4242');
    expect(text()).not.toContain('could not be matched');
  });
});

describe('the views of a proposal preview (rev 22)', () => {
  const read = (views: unknown) =>
    readProposal('tool:noblecloak:propose-policy-set', undefined, { loosening: [], views });

  it('reads each entry, and calls a preview it cannot read unreadable', () => {
    expect(
      read([
        { tool_ref: 'mcp:a:b', view: {}, shows_more: true },
        { tool_ref: 'mcp:a:c', view: {}, shows_more: false, subject: { type: 'role', id: 'x' } },
      ])
    ).toMatchObject({
      status: 'ok',
      proposal: {
        preview: {
          views: [
            { subject: undefined, toolRef: 'mcp:a:b', showsMore: true },
            { subject: { kind: 'role', key: 'x' }, toolRef: 'mcp:a:c', showsMore: false },
          ],
        },
      },
    });
    expect(
      read([{ tool_ref: 'mcp:a:b', view: {}, shows_more: true, subject: { type: 'service' } }])
        .status
    ).toBe('unreadable');
    expect(read([{ tool_ref: 'mcp:a:b', view: {} }]).status).toBe('unreadable');
    expect(read('all').status).toBe('unreadable');
  });
});
