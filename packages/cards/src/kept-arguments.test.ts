import { describe, expect, it } from 'vitest';

import { renderAdaptiveCard } from './adaptive-card.js';
import { renderBlockKit } from './block-kit.js';
import {
  APPROVALS_URL,
  MESSAGE_ID,
  OTHER_VIEWER,
  full,
  options,
  priyaResolved,
} from './fixtures.test-support.js';
import { toApprovalCard } from './model.js';
import type { Approval, ApprovalCard, ApprovalCardOptions } from './model.js';

/** Contract rev 23: the read of a finished approval may carry what the approval showed. */
const view = {
  default: 'withhold',
  withheld: [{ path: '.api_key', description: 'API key' }],
  masked: [{ path: '.card', mask: 'card_last4' }],
  applied_by: 'deployment',
};

const finished = (
  extra: Record<string, unknown> = {},
  over: Partial<ApprovalCardOptions> = {}
): ApprovalCard =>
  toApprovalCard(
    {
      ...full(priyaResolved('consumed', 'approved')),
      arguments: { card: '•••• 4242' },
      arguments_view: view,
      ...extra,
    } as Approval,
    OTHER_VIEWER,
    options(over)
  );

const slack = (card: ApprovalCard) => renderBlockKit(card, { sentMessageId: MESSAGE_ID });
const teams = (card: ApprovalCard) => renderAdaptiveCard(card, { sentMessageId: MESSAGE_ID });
const texts = (card: ApprovalCard): string[] => [
  JSON.stringify(slack(card).message),
  JSON.stringify(teams(card).card),
];
const count = (text: string, part: string): number => text.split(part).length - 1;

describe('the card of a finished approval that kept its arguments', () => {
  it('shows them on both surfaces with what was hidden, and claims no reader', () => {
    for (const out of texts(finished())) {
      expect(out).toContain('What this request showed of the call:');
      expect(out).toContain('•••• 4242');
      expect(out).toContain('Masked: .card');
      expect(out).toContain('1 field withheld: .api');
      expect(out).not.toContain('the call is not shown');
      expect(out).not.toMatch(/\b(saw|seen|viewed)\b/iu);
    }
  });

  it('links to Approvals once, beside the call, and has no action and no input', () => {
    for (const out of texts(finished())) {
      expect(count(out, APPROVALS_URL)).toBe(1);
      expect(out).not.toMatch(/"type":"(actions|input|Action\.Execute|Input\.Text)"/u);
    }
    expect(teams(finished()).card).not.toHaveProperty('actions');
    expect(slack(finished()).degraded).toEqual([]);
    expect(teams(finished()).degraded).toEqual([]);
  });

  it('keeps the link when the kept call is too large to print', () => {
    const items = Array.from({ length: 400 }, (_, i) => `item ${String(i)} ${'x'.repeat(40)}`);
    const big = finished({ arguments: { a: items, b: items, c: items } });
    for (const made of [slack(big), teams(big)]) expect(made.degraded).toContain('call_too_large');
    for (const out of texts(big)) {
      expect(count(out, APPROVALS_URL)).toBe(1);
      expect(out).not.toContain('What this request showed of the call:');
    }
  });

  it('keeps them out of chat, with the notes about them, when the organisation does', () => {
    const card = finished({}, { blockCallInChat: true });
    expect(card.notes).toBeUndefined();
    for (const out of texts(card)) {
      expect(out).not.toContain('4242');
      expect(out).toContain('the call is not shown here');
    }
  });

  it('says nothing meant for someone about to answer', () => {
    const card = finished({
      requester_match: 'none',
      preview: { views: [{ tool_ref: 'mcp:a:b', shows_more: true }] },
    });
    for (const out of texts(card)) {
      expect(out).not.toContain('could not be matched');
      expect(out).not.toContain('than today');
    }
  });

  it('still reads an unmet requirement as not met, not as pending', () => {
    const card = finished({
      state: 'rejected',
      resolution: 'rejected',
      requirements: [{ id: 'r1', approvers: [{ role: 'legal' }], needed: 1, met: false }],
    });
    for (const out of texts(card)) expect(out).toContain('legal: not met');
  });
});
