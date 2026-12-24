import { describe, expect, it } from 'vitest';

import {
  applyViews,
  intersectShown,
  sameJson,
  secretPaths,
  showsMore,
  viewProblem,
  type ApprovalView,
} from './views.js';

const shown = (views: readonly ApprovalView[], args: Record<string, unknown>) =>
  applyViews(views, [], args);

describe('one view', () => {
  const args = {
    amount: 40,
    card: '4242424242424242',
    customer: { email: 'ann@example.com', name: 'Ann' },
    api_key: 'sk_live_1',
  };

  it('withholds what no field names, by default', () => {
    const out = shown([{ fields: [{ path: '.amount', level: 'show' }] }], args);
    expect(out.arguments).toEqual({ amount: 40 });
    expect(out.arguments_view).toEqual({
      default: 'withhold',
      withheld: [],
      masked: [],
      applied_by: 'deployment',
    });
  });

  it('redacts each uncovered top-level member and names nothing below it', () => {
    const out = shown(
      [{ default: 'redact', fields: [{ path: '.customer.email', level: 'show' }] }],
      args
    );
    expect(out.arguments).toEqual({
      amount: '[redacted]',
      card: '[redacted]',
      customer: { email: 'ann@example.com' },
      api_key: '[redacted]',
    });
  });

  it('masks and withholds by name, with the descriptions', () => {
    const out = shown(
      [
        {
          default: 'show',
          fields: [
            { path: '.card', level: 'mask', mask: { builtin: 'card_last4' }, description: 'Card' },
            { path: '.customer.email', level: 'mask', mask: { builtin: 'email_domain' } },
            { path: '.api_key', level: 'withhold', description: 'API key' },
          ],
        },
      ],
      args
    );
    expect(out.arguments).toEqual({
      amount: 40,
      card: '•••• 4242',
      customer: { email: '•••@example.com', name: 'Ann' },
    });
    expect(out.arguments_view).toMatchObject({
      withheld: [{ path: '.api_key', description: 'API key' }],
      masked: [
        { path: '.card', mask: 'card_last4', description: 'Card' },
        { path: '.customer.email', mask: 'email_domain' },
      ],
    });
  });

  it('applies `[*]` to every element, and the longest path decides', () => {
    const out = shown(
      [
        {
          fields: [
            { path: '.lines[*].sku', level: 'show' },
            { path: '.lines[*].note', level: 'mask', mask: { builtin: 'redact' } },
          ],
        },
      ],
      {
        lines: [
          { sku: 'a', note: 'x', cost: 1 },
          { sku: 'b', cost: 2 },
        ],
      }
    );
    expect(out.arguments).toEqual({ lines: [{ sku: 'a', note: '[redacted]' }, { sku: 'b' }] });
  });

  it('a pattern that does not match, and a value of the wrong kind, give [redacted]', () => {
    const view: ApprovalView = {
      fields: [
        { path: '.a', level: 'mask', mask: { pattern: '^(.{3}).*$', replace: '$1...' } },
        { path: '.b', level: 'mask', mask: { pattern: '^x', replace: 'y' } },
        { path: '.c', level: 'mask', mask: { builtin: 'email_domain' } },
        { path: '.d', level: 'mask', mask: { builtin: 'last4' } },
      ],
    };
    expect(shown([view], { a: 'abcdef', b: 'secret', c: { x: 1 }, d: '1234' }).arguments).toEqual({
      a: 'abc...',
      b: '[redacted]',
      c: '[redacted]',
      d: '[redacted]',
    });
  });

  it('a pattern replaces every match, each with its own groups', () => {
    const mask = { pattern: '(\\d)\\d{2}-\\d{2}-\\d{4}', replace: '$1**' };
    expect(
      shown([{ fields: [{ path: '.t', level: 'mask', mask }] }], {
        t: 'mine 123-45-6789, hers 987-65-4321.',
      }).arguments
    ).toEqual({ t: 'mine 1**, hers 9**.' });
  });

  it('pii_text scrubs addresses, social security, card and phone numbers in free text', () => {
    const out = shown(
      [{ fields: [{ path: '.t', level: 'mask', mask: { builtin: 'pii_text' } }] }],
      {
        t: 'mail bo@x.org, ssn 123-45-6789, card 4242 4242 4242 4242, call 415-555-0199',
      }
    );
    expect(out.arguments.t).not.toMatch(/bo@|123-45|4242 4242|555-0199/);
  });
});

describe('pii_text: a card number beside other digits', () => {
  const pii = (note: string) =>
    shown([{ fields: [{ path: '.note', level: 'mask', mask: { builtin: 'pii_text' } }] }], { note })
      .arguments.note as string;

  it.each([
    ['a security code', '4242 4242 4242 4242 123'],
    ['an expiry date', '4242424242424242 12/28'],
    ['both', '4242424242424242 123 0128'],
    ['digits before it', '99 4242 4242 4242 4242'],
    ['letters', 'card4242424242424242x'],
  ])('is hidden with %s', (_what, note) => {
    expect(pii(note).replace(/\D/g, '')).not.toContain('42424242');
  });

  it('keeps its last four alone, and leaves a number that holds no card number', () => {
    expect(pii('pay 4242424242424242 now')).toBe('pay •••• 4242 now');
    expect(pii('order 1111111111111')).toBe('order 1111111111111');
  });
});

describe('a secret under a keyword of its own', () => {
  const secret = { properties: { pin: { type: 'string', writeOnly: true } } };

  it.each([
    ['if', { if: secret }],
    ['dependencies', { dependencies: { a: secret, b: ['a'] } }],
  ])('is found under %s', (_keyword, schema) => {
    expect(secretPaths(schema)).toEqual([[{ key: 'pin' }]]);
  });

  it.each([
    ['$dynamicRef', { $dynamicRef: '#node' }],
    ['$recursiveRef', { $recursiveRef: '#' }],
    ['contentSchema', { type: 'string', contentSchema: secret }],
  ])('withholds the value whose schema has %s', (_keyword, schema) => {
    expect(secretPaths({ properties: { a: schema } })).toEqual([[{ key: 'a' }]]);
    expect(secretPaths({ properties: { a: { additionalProperties: { items: schema } } } })).toEqual(
      [[{ key: 'a' }]]
    );
  });
});

describe('composition', () => {
  const show: ApprovalView = { default: 'show' };

  it('takes the tighter of two views for each field', () => {
    const out = shown([show, { default: 'show', fields: [{ path: '.a', level: 'withhold' }] }], {
      a: 1,
      b: 2,
    });
    expect(out.arguments).toEqual({ b: 2 });
  });

  it('takes the tightest default', () => {
    expect(shown([show, { default: 'redact' }], { a: 1 }).arguments).toEqual({ a: '[redacted]' });
    expect(shown([{ default: 'redact' }, {}], { a: 1 }).arguments).toEqual({});
  });

  it('withholds a field two masks disagree on, redact counting as a mask', () => {
    const mask = (builtin: string): ApprovalView => ({
      default: 'show',
      fields: [{ path: '.a', level: 'mask', mask: { builtin } }],
    });
    for (const other of [mask('last4'), { default: 'redact' } as ApprovalView]) {
      const out = shown([mask('card_last4'), other], { a: '4242424242424242' });
      expect(out.arguments).toEqual({});
      expect(out.arguments_view.withheld).toEqual([{ path: '.a' }]);
      expect(out.arguments_view.masked).toEqual([]);
    }
  });
});

describe('what always hides', () => {
  const schema = {
    type: 'object',
    $defs: { auth: { properties: { token: { type: 'string', format: 'password' } } } },
    properties: {
      pin: { type: 'string', writeOnly: true },
      auth: { $ref: '#/$defs/auth' },
      rows: { type: 'array', items: { properties: { secret: { writeOnly: true } } } },
    },
  };

  it('finds writeOnly and password fields through $ref and items, and withholds them', () => {
    const secrets = secretPaths(schema);
    const out = applyViews([{ default: 'show' }], secrets, {
      pin: '1',
      auth: { token: 't', user: 'u' },
      rows: [{ secret: 's', id: 1 }],
    });
    expect(out.arguments).toEqual({ auth: { user: 'u' }, rows: [{ id: 1 }] });
    expect(out.arguments_view.withheld).toEqual([
      { path: '.pin' },
      { path: '.auth.token' },
      { path: '.rows[*].secret' },
    ]);
  });

  const secret = { type: 'string', writeOnly: true };
  const hiddenBy = (inputSchema: unknown, args: Record<string, unknown>) =>
    applyViews([{ default: 'show' }], secretPaths(inputSchema), args);

  it('follows an escaped local reference, and a list of item schemas by position', () => {
    const out = hiddenBy(
      {
        $defs: { 'a/b~c': secret, 'd/e': { type: 'string' } },
        properties: {
          ref: { $ref: '#/$defs/a~1b~0c' },
          open: { $ref: '#/$defs/d~1e' },
          pair: { prefixItems: [{ type: 'string' }, secret] },
          tuple: { items: [secret, { type: 'string' }] },
        },
      },
      { ref: 's', open: 'o', pair: ['p', 's'], tuple: ['s', 't'] }
    );
    expect(out.arguments).toEqual({ open: 'o', pair: ['p'], tuple: ['t'] });
  });

  it('withholds the enclosing value of a secret no path can name', () => {
    for (const keyword of [
      { additionalProperties: secret },
      { patternProperties: { '^k': secret } },
      { unevaluatedProperties: secret },
      { contains: secret },
      { unevaluatedItems: secret },
      { additionalItems: secret },
      { $ref: 'https://example.com/other' },
      { $ref: '#/$defs/missing' },
    ]) {
      const out = hiddenBy({ properties: { m: keyword } }, { m: { k: 's' }, n: 1 });
      expect(out.arguments, JSON.stringify(keyword)).toEqual({ n: 1 });
      expect(out.arguments_view.withheld).toEqual([{ path: '.m' }]);
    }
    for (const keyword of [{ then: secret }, { dependentSchemas: { x: secret } }])
      expect(hiddenBy({ properties: { m: keyword } }, { m: 's', n: 1 }).arguments).toEqual({
        n: 1,
      });
  });

  it('withholds where a recursive schema re-enters itself, when it holds a secret', () => {
    const node = { properties: { token: secret, child: { $ref: '#/$defs/node' } } };
    const out = hiddenBy(
      { $defs: { node }, $ref: '#/$defs/node' },
      { token: 't', child: { token: 'deeper' }, n: 1 }
    );
    expect(out.arguments).toEqual({ n: 1 });
    const plain = { properties: { child: { $ref: '#' }, a: { type: 'string' } } };
    expect(hiddenBy(plain, { child: { a: 'x' } }).arguments).toEqual({ child: { a: 'x' } });
  });

  it('lists the enclosing value of a secret whose name no path can write', () => {
    const named = { properties: { 'api.key': secret } };
    const nested = hiddenBy({ properties: { m: named } }, { m: { 'api.key': 'sk', x: 1 }, n: 2 });
    expect(nested.arguments).toEqual({ n: 2 });
    expect(nested.arguments_view.withheld).toEqual([{ path: '.m' }]);
  });

  // Nothing in `withheld` can stand for these, so `default` is what tells a reader something is hidden.
  it('withholds every argument, and says so by its default, where no path can stand for the secret', () => {
    for (const inputSchema of [
      { additionalProperties: secret },
      { $ref: '#anchor' },
      { properties: { 'api.key': secret } },
      { properties: { 'api.key': { properties: { token: secret } } } },
    ]) {
      for (const fallback of ['show', 'redact'] as const) {
        const out = applyViews([{ default: fallback }], secretPaths(inputSchema), {
          'api.key': 'sk',
          x: 1,
        });
        expect(out.arguments).toEqual({});
        expect(out.arguments_view).toMatchObject({ default: 'withhold', withheld: [] });
      }
    }
  });

  it('hides whole a value a hiding path cannot go through, and keeps null', () => {
    const view: ApprovalView = {
      default: 'show',
      fields: [
        { path: '.a.secret', level: 'withhold' },
        { path: '.card.number', level: 'mask', mask: { builtin: 'last4' } },
        { path: '.rows[*].secret', level: 'withhold' },
        { path: '.none.secret', level: 'withhold' },
      ],
    };
    const out = applyViews([view], [], {
      a: [{ secret: 'S' }],
      card: '4111111111111111',
      rows: { secret: 'S' },
      none: null,
    });
    expect(out.arguments).toEqual({ none: null });
    const behindSchema = applyViews([{ default: 'show' }], secretPaths(schema), {
      auth: [{ token: 'hunter2' }],
    });
    expect(behindSchema.arguments).toEqual({});
  });

  it('keeps the name of a top-level value it hides whole under redact', () => {
    const out = shown([{ default: 'redact', fields: [{ path: '.a.secret', level: 'withhold' }] }], {
      a: 'S',
    });
    expect(out.arguments).toEqual({ a: '[redacted]' });
  });
});

describe('refusals at write', () => {
  const problem = (view: unknown, schema: unknown = {}) => viewProblem(view, schema)?.member;
  const field = (extra: Record<string, unknown>) => ({
    fields: [{ path: '.a', level: 'mask', ...extra }],
  });

  it('names the member of each', () => {
    expect(problem(field({ mask: { builtin: 'nope' } }))).toBe('fields[0].mask.builtin');
    for (const pattern of ['(', 'a(?=b)', '(a)\\1', 'x'.repeat(257)])
      expect(problem(field({ mask: { pattern, replace: '' } })), pattern).toBe(
        'fields[0].mask.pattern'
      );
    expect(problem(field({ mask: { pattern: '(a)', replace: '$2' } }))).toBe(
      'fields[0].mask.replace'
    );
    expect(problem(field({}))).toBe('fields[0].mask');
    expect(problem(field({ level: 'show', mask: { builtin: 'redact' } }))).toBe('fields[0].mask');
    expect(problem({ fields: [{ path: 'a', level: 'show' }] })).toBe('fields[0].path');
    expect(
      problem({
        fields: [
          { path: '.a', level: 'show' },
          { path: '.a', level: 'show' },
        ],
      })
    ).toBe('fields[1].path');
    expect(
      problem({
        fields: Array.from({ length: 65 }, (_, i) => ({ path: `.a${String(i)}`, level: 'show' })),
      })
    ).toBe('fields');
    expect(problem(field({ level: 'withhold', description: 'd'.repeat(201) }))).toBe(
      'fields[0].description'
    );
    const secret = { properties: { a: { writeOnly: true } } };
    expect(problem({ fields: [{ path: '.a', level: 'show' }] }, secret)).toBe('fields[0].level');
    expect(problem({ fields: [{ path: '.a', level: 'withhold' }] }, secret)).toBeUndefined();
  });

  it('takes a view within every bound', () => {
    expect(
      problem({
        default: 'redact',
        fields: [{ path: '.a[*].b', level: 'mask', mask: { pattern: '(a)', replace: '$1' } }],
      })
    ).toBeUndefined();
  });
});

describe('whether a proposed view shows more', () => {
  const amount: ApprovalView = { fields: [{ path: '.amount', level: 'show' }] };

  it('is true when something hidden today would be seen, whole or masked', () => {
    expect(showsMore(amount, [{ default: 'withhold' }])).toBe(true);
    expect(showsMore({ default: 'show' }, [amount])).toBe(true);
    expect(
      showsMore({ fields: [{ path: '.a', level: 'mask', mask: { builtin: 'last4' } }] }, [{}])
    ).toBe(true);
  });

  it('is false when it shows nothing the views in force hide', () => {
    expect(showsMore(amount, [{ default: 'show' }])).toBe(false);
    expect(showsMore({ default: 'redact' }, [{ default: 'withhold' }])).toBe(false);
    expect(showsMore(amount, [amount])).toBe(false);
  });
});

describe('sameJson', () => {
  it('ignores the order of members and nothing else', () => {
    expect(sameJson({ a: 1, b: [{ c: null, d: 'x' }] }, { b: [{ d: 'x', c: null }], a: 1 })).toBe(
      true
    );
    for (const [a, b] of [
      [
        [1, 2],
        [2, 1],
      ],
      [[1], [1, 2]],
      [{ a: 1 }, { a: 2 }],
      [{ a: 1 }, { b: 1 }],
      [{ a: 1 }, { a: 1, b: 1 }],
      [[], {}],
      [null, {}],
    ])
      expect(sameJson(a, b), JSON.stringify([a, b])).toBe(false);
  });
});

describe('a join of two opener views', () => {
  it('keeps only what both show, and redacts a value they disagree on', () => {
    expect(intersectShown({ a: 1, b: 'xx', c: { d: 1 } }, { b: 'yy', c: { d: 1, e: 2 } })).toEqual({
      b: '[redacted]',
      c: { d: 1 },
    });
  });
});
