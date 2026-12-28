import { describe, expect, it } from 'vitest';

import type { OtherPolicyView, PolicySubject } from '../permissions-types.js';
import { escapeInvisible } from './format-json.js';
import { availabilityText, callLimitText, spendingText } from './limit-sentences.js';
import { createPermissionsTranslate } from './permissions-labels.js';
import { subjectTextWith } from './permissions-parts.js';

const t = createPermissionsTranslate(undefined);
const named = subjectTextWith(t, (s) =>
  s.id === 'support' ? 'Support' : s.id === 'purchasing' ? 'Purchasing' : undefined
);
type Spending = Extract<OtherPolicyView, { kind: 'spending' }>;
const view = (over: Partial<Spending> = {}): Spending => ({
  kind: 'spending',
  amount: 5000,
  currency: 'USD',
  per: 'day',
  total: 'together',
  over: 'ask',
  timeZone: 'UTC',
  except: [],
  ...over,
});
const support: PolicySubject = { type: 'role', id: 'support' };

describe('a spending limit in words', () => {
  it('says the three examples of the design', () => {
    expect(spendingText(view(), { subjects: [support], targets: ['refunds'] }, t, named)).toBe(
      'Support (role support), together: $5,000 a day, tools refunds. A call over it needs approval. Periods follow UTC time.'
    );
    expect(
      spendingText(
        view({ amount: 500, total: 'each', over: 'deny' }),
        { subjects: [{ type: 'organization' }], targets: ['refunds'] },
        t,
        named
      )
    ).toBe(
      'Everyone, each: $500 a day, tools refunds. A call over it is refused. Periods follow UTC time.'
    );
    expect(
      spendingText(
        view({ amount: 20_000, per: 'month', over: 'deny' }),
        { subjects: [{ type: 'role', id: 'purchasing' }], targets: 'all' },
        t,
        named
      )
    ).toBe(
      'Purchasing (role purchasing), together: $20,000 a month, all tools that say how they spend. A call over it is refused. Periods follow UTC time.'
    );
  });

  const combos = (['day', 'month'] as const).flatMap((per) =>
    (['each', 'together'] as const).flatMap((total) =>
      (['deny', 'ask'] as const).map((over) => [per, total, over] as const)
    )
  );
  it.each(combos)('says %s, %s, over %s', (per, total, over) => {
    expect(
      spendingText(view({ per, total, over }), { subjects: [support], targets: 'all' }, t, named)
    ).toBe(
      `Support (role support), ${total}: $5,000 a ${per}, all tools that say how they spend. A call over it ${over === 'ask' ? 'needs approval' : 'is refused'}. Periods follow UTC time.`
    );
  });

  it('says who is left out, the zone, and a currency without decimals', () => {
    expect(
      spendingText(
        view({
          amount: 1000,
          currency: 'JPY',
          timeZone: 'America/New_York',
          except: [{ type: 'user', id: 'u1' }],
        }),
        { subjects: [{ type: 'role', id: 'everyone' }], targets: 'all' },
        t,
        named
      )
    ).toBe(
      'Everyone, together: ¥1,000 a day, all tools that say how they spend. A call over it needs approval. Periods follow America/New_York time. Not counted: user u1.'
    );
  });

  it('escapes what a service sent', () => {
    const override = String.fromCharCode(0x202e);
    const zeroWidth = String.fromCharCode(0x200b);
    const text = spendingText(
      view({ timeZone: `A${override}B`, except: [{ type: 'user', id: `x${zeroWidth}` }] }),
      { subjects: [{ type: 'user', id: `a${override}` }], targets: [`t${zeroWidth}`] },
      t,
      named
    );
    expect(text).not.toContain(override);
    expect(text).not.toContain(zeroWidth);
    expect(text).toContain(`Periods follow A${escapeInvisible(override)}B time.`);
    expect(text).toContain(`tools t${escapeInvisible(zeroWidth)}.`);
  });
});

describe('the other two kinds in words', () => {
  it('say a call limit as before', () => {
    expect(
      callLimitText(
        { kind: 'call_limit', calls: 1, per: 'hour', except: [] },
        { subjects: [{ type: 'organization' }, { type: 'role', id: 'everyone' }], targets: 'all' },
        t,
        named
      )
    ).toBe('Everyone: 1 call an hour, all tools');
  });

  it('say an availability policy as before', () => {
    expect(
      availabilityText(
        {
          kind: 'availability',
          actions: ['connect'],
          list: 'only',
          people: [{ role: 'support' }],
        },
        { targets: 'all' },
        t,
        named
      )
    ).toBe('Only Support (role support) may connect to a provider.');
  });
});
