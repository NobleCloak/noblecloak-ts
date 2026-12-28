/**
 * Rev 23: a pending card of an approval that is over a spending limit says so, a line for each, and offers to approve
 * only when every line is there whole and as the contract shapes it.
 */
import { describe, expect, it } from 'vitest';

import {
  minimal,
  options,
  OTHER_VIEWER,
  APPROVAL_ID,
  MESSAGE_ID,
} from './fixtures.test-support.js';
import { renderAdaptiveCard, renderBlockKit, toApprovalCard } from './index.js';
import { clickIntent } from './payload.js';
import { CARD_TEXT } from './text.js';
import type { Approval } from './model.js';

const limit = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  policy: { id: 'pol_refund_cap', name: 'Refund cap' },
  limit: { amount: 5000, currency: 'USD' },
  per: 'day',
  total: 'together',
  over_by: 120,
  resets_at: '2026-10-31T00:00:00Z',
  ...extra,
});
const read = (over_limits: unknown): Approval => minimal({ over_limits } as unknown as Approval);
const card = (over_limits: unknown) => toApprovalCard(read(over_limits), OTHER_VIEWER, options());

const LINE = "Over the limit 'Refund cap' by $120.00 ($5,000 a day, together)";

const renderers = {
  slack: (value: unknown) => {
    const { message, degraded } = renderBlockKit(card(value), { sentMessageId: MESSAGE_ID });
    return { text: JSON.stringify(message), degraded };
  },
  teams: (value: unknown) => {
    const { card: rendered, degraded } = renderAdaptiveCard(card(value), {
      sentMessageId: MESSAGE_ID,
    });
    return { text: JSON.stringify(rendered), degraded };
  },
};

/** Whether the message has a button that approves. */
const offersApprove = (text: string): boolean => /"(?:action_id|verb)":"approve"/.test(text);

const approve = (value: unknown) =>
  clickIntent(
    card(value),
    {
      v: 1,
      approval_id: APPROVAL_ID,
      sent_message_id: MESSAGE_ID,
      expected_action_digest: 'sha256:3f2a9c0d11',
    },
    'approve'
  );

describe('a pending card over a spending limit', () => {
  it('has a line for each limit and offers to approve', () => {
    const two = [
      limit(),
      limit({
        policy: { id: 'p2', name: 'Purchasing' },
        limit: { amount: 20000.5, currency: 'EUR' },
        per: 'month',
        total: 'each',
        over_by: 0.5,
      }),
    ];
    expect(card(two).notes).toEqual([
      LINE,
      "Over the limit 'Purchasing' by €0.50 (€20,000.50 a month, each)",
    ]);
    expect(card(two).approveWith).toBeUndefined();
    for (const [name, render] of Object.entries(renderers)) {
      const { text, degraded } = render(two);
      expect(offersApprove(text), name).toBe(true);
      expect(degraded, name).not.toContain('approve_withheld');
      expect(text, name).toContain('Purchasing');
    }
    expect(approve([limit()])).toBeDefined();
  });

  it.each([
    ['JPY', { amount: 100000, currency: 'JPY' }, 500, '¥500', '¥100,000'],
    ['KWD', { amount: 10.125, currency: 'KWD' }, 1.5, 'KWD 1.500', 'KWD 10.125'],
    ['whole dollars over', { amount: 500, currency: 'USD' }, 1000000, '$1,000,000.00', '$500'],
  ])('writes the money of %s with the decimals of the currency', (_, amount, over, by, of) => {
    const [line] = card([limit({ limit: amount, over_by: over })]).notes ?? [];
    expect(line?.replace(/\u00a0/g, ' ')).toBe(
      `Over the limit 'Refund cap' by ${by} (${of} a day, together)`
    );
  });

  it('keeps a name from passing for the words of the line, and escapes what is invisible', () => {
    const name = "Cap' by $1.00 \u202egnp\n<b>";
    const value = [limit({ policy: { id: 'p', name } })];
    expect(card(value).notes?.[0]).toBe(
      "Over the limit 'Cap\\' by $1.00 \u202egnp\n<b>' by $120.00 ($5,000 a day, together)"
    );
    for (const render of Object.values(renderers)) {
      const { text } = render(value);
      expect(text).not.toContain('\u202e');
      expect(text).toContain('u202E');
      expect(offersApprove(text)).toBe(true);
    }
  });

  it.each([
    '\u2018',
    '\u2019',
    '\u201b',
    '\u2032',
    '\u02bc',
    '\uff07',
    '\u00b4',
    '\u02b9',
    '\u02c8',
    '`',
  ])('keeps a name with %s, which reads as a closing quote, inside its quotes', (mark) => {
    const value = [limit({ policy: { id: 'p', name: `Cap${mark} by $1.00` } })];
    expect(card(value).notes?.[0]).toBe(
      `Over the limit 'Cap\\${mark} by $1.00' by $120.00 ($5,000 a day, together)`
    );
  });

  it('shows the lines where the organisation keeps the call out of chat', () => {
    const blocked = toApprovalCard(
      read([limit()]),
      OTHER_VIEWER,
      options({ blockCallInChat: true })
    );
    expect(blocked.notes).toContain(LINE);
  });

  it('says nothing of limits on an approval that is not pending, or has none', () => {
    const resolved = toApprovalCard(
      minimal({ state: 'approved', over_limits: [limit()] } as unknown as Approval),
      OTHER_VIEWER,
      options()
    );
    expect(resolved.notes).toBeUndefined();
    const none = toApprovalCard(minimal(), OTHER_VIEWER, options());
    expect(none.notes).toBeUndefined();
    expect(none.approveWith).toBeUndefined();
  });
});

describe('a card withholds approve', () => {
  const withheld = (value: unknown): void => {
    expect(card(value).approveWith).toBe('never');
    expect(approve(value)).toBeUndefined();
    for (const [name, render] of Object.entries(renderers)) {
      const { text, degraded } = render(value);
      expect(offersApprove(text), name).toBe(false);
      expect(degraded, name).toContain('approve_withheld');
      expect(text, name).toContain('"deny"');
      // The reason given is the limits, not a call the message may well show in full.
      expect(text, name).toContain(CARD_TEXT.approveWithheldLimits);
      expect(text, name).not.toContain(CARD_TEXT.approveWithheld);
    }
  };

  it('where the read does not say by how much, and still names the limit', () => {
    const value = [limit({ over_by: undefined })];
    withheld(value);
    expect(card(value).notes).toEqual(["Over the limit 'Refund cap' ($5,000 a day, together)"]);
  });

  it.each([
    ['not a list', { limits: 1 }],
    ['an empty list', []],
    ['null', null],
    ['an entry that is no object', ['x']],
    ['no policy', [limit({ policy: undefined })]],
    ['a policy with no name', [limit({ policy: { id: 'p' } })]],
    ['an empty name', [limit({ policy: { id: 'p', name: '' } })]],
    ['no limit', [limit({ limit: undefined })]],
    ['an amount as text', [limit({ limit: { amount: '5', currency: 'USD' } })]],
    ['an amount of zero', [limit({ limit: { amount: 0, currency: 'USD' } })]],
    ['too many decimals', [limit({ limit: { amount: 5.001, currency: 'USD' } })]],
    ['a currency that is no code', [limit({ limit: { amount: 5, currency: 'usd' } })]],
    ['per week', [limit({ per: 'week' })]],
    ['an unknown total', [limit({ total: 'all' })]],
    ['over by nothing', [limit({ over_by: 0 })]],
    ['over by less than a cent', [limit({ over_by: 0.001 })]],
    ['over by text', [limit({ over_by: '120' })]],
    ['no reset', [limit({ resets_at: undefined })]],
    ['a policy with no id', [limit({ policy: { name: 'Refund cap' } })]],
    ['an amount over the most', [limit({ limit: { amount: 1000000000001, currency: 'USD' } })]],
    ['a reset that is no time', [limit({ resets_at: 'tomorrow' })]],
    ['a reset that is a date alone', [limit({ resets_at: '2026-10-31' })]],
    ['a reset in a month there is not', [limit({ resets_at: '2026-13-01T00:00:00Z' })]],
    ['one entry of two that is not', [limit(), limit({ per: 'week' })]],
  ])('for %s, and says that it cannot be read', (_, value) => {
    withheld(value);
    expect(card(value).notes).toContain(CARD_TEXT.overLimitsUnreadable);
  });

  it('for a name too long for a line, which would be cut', () => {
    const long = [limit({ policy: { id: 'p', name: 'a'.repeat(260) } })];
    withheld(long);
    // Escapes make a line longer than its characters: a name of invisible ones.
    withheld([limit({ policy: { id: 'p', name: '\u202e'.repeat(50) } })]);
    // And a name of characters a platform writes as more than one.
    withheld([limit({ policy: { id: 'p', name: '&'.repeat(60) } })]);
    // Characters only Teams escapes: the line fits Slack and not Teams.
    withheld([limit({ policy: { id: 'p', name: '_'.repeat(150) } })]);
  });

  it('for more limits than a card names', () => {
    const many = Array.from({ length: 11 }, (_, i) =>
      limit({ policy: { id: `p${String(i)}`, name: `Cap ${String(i)}` } })
    );
    withheld(many);
    expect(card(many).notes).toHaveLength(11);
    expect(card(many).notes?.at(-1)).toBe('and 1 more');
  });
});
