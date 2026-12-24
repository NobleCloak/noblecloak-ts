/**
 * The pure pieces of rev 16 the mock evaluates with: reading a fact through its binding, testing a condition, walking
 * a policy's rules, and the approver entries in force.
 */
import { describe, expect, it } from 'vitest';

import {
  AMBIGUOUS,
  approversInForce,
  conditionTruth,
  namedUsersOnly,
  readFact,
  readFacts,
  refusedCondition,
  walkRules,
} from './rules.js';
import type { Condition, FactBindings, Rule } from './rules.js';

const bindings = {
  amount: { path: '.amount', type: 'number' },
  currency: { path: '.currency', type: 'string' },
  urgent: { path: '.flags.urgent', type: 'boolean' },
  recipients: { path: '.to', type: 'count' },
  first: { path: '.lines[0].price', type: 'number' },
  dashed: { path: '.a-b', type: 'string' },
} as const satisfies FactBindings;

describe('readFact', () => {
  it('reads a value of the binding type along a path of members and indexes', () => {
    const args = {
      amount: 42,
      currency: 'EUR',
      flags: { urgent: false },
      to: ['a', 'b', 'c'],
      lines: [{ price: 9.5 }],
      'a-b': 'x',
    };
    expect(readFact(args, bindings.amount)).toEqual({ value: 42 });
    expect(readFact(args, bindings.currency)).toEqual({ value: 'EUR' });
    expect(readFact(args, bindings.urgent)).toEqual({ value: false });
    expect(readFact(args, bindings.recipients)).toEqual({ value: 3 });
    expect(readFact(args, bindings.first)).toEqual({ value: 9.5 });
    expect(readFact(args, bindings.dashed)).toEqual({ value: 'x' });
  });

  it('gives no value for a missing path, null, no arguments, or a path outside the subset', () => {
    expect(readFact({}, bindings.amount)).toBeUndefined();
    expect(readFact({ amount: null }, bindings.amount)).toBeUndefined();
    expect(readFact({ lines: [] }, bindings.first)).toBeUndefined();
    expect(readFact(undefined, bindings.amount)).toBeUndefined();
    expect(readFact({ amount: 1 }, { path: '..amount', type: 'number' })).toBeUndefined();
    // A member inherited from the prototype is not a member of the arguments.
    expect(readFact({}, { path: '.constructor', type: 'string' })).toBeUndefined();
  });

  it('is ambiguous for a value that is there and is of another type or not what the path goes through (rev 22)', () => {
    const other = { value: AMBIGUOUS };
    expect(readFact({ amount: '42' }, bindings.amount)).toEqual(other);
    expect(readFact({ amount: Number.NaN }, bindings.amount)).toEqual(other);
    expect(readFact({ to: 'a' }, bindings.recipients)).toEqual(other);
    expect(readFact({ flags: 'no' }, bindings.urgent)).toEqual(other);
    expect(readFact({ lines: { 0: { price: 1 } } }, bindings.first)).toEqual(other);
    expect(readFact([1], { path: '.amount', type: 'number' })).toEqual(other);
  });

  it('counts what `[*]` selects, and gives any other type a value only for exactly one (rev 22)', () => {
    const price = { path: '.lines[*].price', type: 'number' } as const;
    const count = { path: '.lines[*].price', type: 'count' } as const;
    expect(readFact({ lines: [{ price: 1 }, {}] }, price)).toEqual({ value: 1 });
    expect(readFact({ lines: [{ price: 1 }, { price: 'x' }] }, price)).toEqual({
      value: AMBIGUOUS,
    });
    expect(readFact({ lines: [{ price: 1 }, { price: 2 }, {}] }, count)).toEqual({ value: 2 });
    expect(readFact({ lines: [] }, price)).toBeUndefined();
    expect(readFact({ lines: [] }, count)).toBeUndefined();
    expect(readFact({ lines: 'none' }, count)).toEqual({ value: AMBIGUOUS });
  });

  it('makes every condition on an ambiguous fact unevaluable, `exists` included (rev 22)', () => {
    const facts = new Map([['price', AMBIGUOUS]] as const);
    for (const op of ['exists', 'eq', 'ne', 'gt'] as const)
      expect(conditionTruth({ fact: 'price', op, value: 1 }, facts), op).toBe('unevaluable');
  });

  it('reads every binding of a tool at once, leaving out the facts with no value, not one of another type', () => {
    const facts = readFacts({ amount: 5, currency: 7 }, bindings);
    expect([...facts.entries()]).toEqual([
      ['amount', 5],
      ['currency', AMBIGUOUS],
    ]);
    expect(readFacts(undefined, bindings).size).toBe(0);
    expect(readFacts({ amount: 5 }, undefined).size).toBe(0);
  });
});

describe('conditionTruth', () => {
  const facts = new Map<string, string | number | boolean>([
    ['amount', 300],
    ['currency', 'EUR'],
    ['urgent', true],
  ]);
  const truth = (condition: Condition): string => conditionTruth(condition, facts);

  it('tests each operator', () => {
    expect(truth({ fact: 'currency', op: 'eq', value: 'EUR' })).toBe('true');
    expect(truth({ fact: 'currency', op: 'eq', value: 'USD' })).toBe('false');
    expect(truth({ fact: 'amount', op: 'eq', value: '300' })).toBe('false');
    expect(truth({ fact: 'currency', op: 'ne', value: 'USD' })).toBe('true');
    expect(truth({ fact: 'urgent', op: 'ne', value: true })).toBe('false');
    expect(truth({ fact: 'currency', op: 'in', value: ['USD', 'EUR'] })).toBe('true');
    expect(truth({ fact: 'currency', op: 'in', value: ['USD'] })).toBe('false');
    expect(truth({ fact: 'currency', op: 'not_in', value: ['USD'] })).toBe('true');
    expect(truth({ fact: 'currency', op: 'not_in', value: ['EUR'] })).toBe('false');
    expect(truth({ fact: 'amount', op: 'gt', value: 299 })).toBe('true');
    expect(truth({ fact: 'amount', op: 'gt', value: 300 })).toBe('false');
    expect(truth({ fact: 'amount', op: 'gte', value: 300 })).toBe('true');
    expect(truth({ fact: 'amount', op: 'lt', value: 300 })).toBe('false');
    expect(truth({ fact: 'amount', op: 'lte', value: 300 })).toBe('true');
    expect(truth({ fact: 'amount', op: 'exists' })).toBe('true');
  });

  it('is unevaluable for a fact with no value, except under exists, where it is false', () => {
    expect(truth({ fact: 'environment', op: 'eq', value: 'production' })).toBe('unevaluable');
    expect(truth({ fact: 'environment', op: 'ne', value: 'production' })).toBe('unevaluable');
    expect(truth({ fact: 'environment', op: 'in', value: ['production'] })).toBe('unevaluable');
    expect(truth({ fact: 'environment', op: 'exists' })).toBe('false');
  });

  it('is unevaluable for a comparison of a value that is not a number', () => {
    expect(truth({ fact: 'currency', op: 'gt', value: 1 })).toBe('unevaluable');
    expect(truth({ fact: 'amount', op: 'gt', value: '1' })).toBe('unevaluable');
  });
});

describe('walkRules', () => {
  const rules: Rule[] = [
    { when: [{ fact: 'amount', op: 'gt', value: 5000 }], then: 'deny' },
    { when: [{ fact: 'amount', op: 'lte', value: 50 }], then: 'always_allow' },
    {
      when: [{ fact: 'amount', op: 'lte', value: 500 }],
      then: 'ask',
      approvers: [{ role: 'team_lead' }],
    },
  ];
  const facts = (amount?: number): Map<string, number> =>
    new Map(amount === undefined ? [] : [['amount', amount]]);

  it('gives the first rule that matches, and mode when none does', () => {
    expect(walkRules({ mode: 'ask', rules }, facts(6000))).toEqual({
      result: 'deny',
      rule: { index: 0, then: 'deny' },
    });
    expect(walkRules({ mode: 'ask', rules }, facts(20))).toEqual({
      result: 'always_allow',
      rule: { index: 1, then: 'always_allow' },
    });
    expect(walkRules({ mode: 'ask', rules }, facts(300))).toEqual({
      result: 'ask',
      rule: { index: 2, then: 'ask' },
      approvers: [{ role: 'team_lead' }],
      needed: 1,
    });
    expect(walkRules({ mode: 'escalate', rules }, facts(1000))).toEqual({ result: 'escalate' });
    expect(walkRules({ mode: 'deny' }, facts(1))).toEqual({ result: 'deny' });
  });

  it('stops at a rule with an unevaluable condition and asks, naming the facts with no value', () => {
    expect(walkRules({ mode: 'always_allow', rules }, facts())).toEqual({
      result: 'ask',
      missing_facts: ['amount'],
      approvers: [],
      needed: 1,
    });
  });

  it("routes a stopped walk to the stopping ask rule's approvers, else to none, never to the policy's", () => {
    const asking: Rule[] = [
      {
        when: [{ fact: 'amount', op: 'gt', value: 1000 }],
        then: 'ask',
        approvers: [{ role: 'cfo' }],
      },
    ];
    expect(walkRules({ mode: 'ask', rules: asking }, facts())).toEqual({
      result: 'ask',
      missing_facts: ['amount'],
      approvers: [{ role: 'cfo' }],
      needed: 1,
    });
    const bare: Rule[] = [{ when: [{ fact: 'amount', op: 'gt', value: 1000 }], then: 'ask' }];
    expect(walkRules({ mode: 'ask', rules: bare }, facts())).toMatchObject({ approvers: [] });
  });

  it("takes the count from the rule whose approvers it uses (1 without one), never from the policy's, and 1 for the administrators", () => {
    const withCount: Rule = {
      when: [{ fact: 'amount', op: 'gt', value: 1000 }],
      then: 'ask',
      approvers: [{ role: 'cfo' }],
      approvals_needed: 3,
    };
    const withApprovers: Rule = {
      when: [{ fact: 'amount', op: 'gt', value: 100 }],
      then: 'ask',
      approvers: [{ role: 'lead' }],
    };
    const withNeither: Rule = { when: [{ fact: 'amount', op: 'gt', value: 10 }], then: 'ask' };
    const counted: Rule[] = [withCount, withApprovers, withNeither];
    const config = { mode: 'ask', rules: counted };
    expect(walkRules(config, facts(5000))).toMatchObject({
      approvers: [{ role: 'cfo' }],
      needed: 3,
    });
    expect(walkRules(config, facts(500))).toMatchObject({
      approvers: [{ role: 'lead' }],
      needed: 1,
    });
    // A matching ask rule with neither approvers nor a count leaves both to the policy.
    const result = walkRules(config, facts(50));
    expect(result.approvers).toBeUndefined();
    expect(result.needed).toBeUndefined();
    // A count without the rule's own approvers is never used: both stay the policy's, and a stopped walk that falls
    // back to the administrators gives 1.
    const countOnly: Rule = { ...withNeither, approvals_needed: 2 };
    const counted2 = walkRules({ mode: 'ask', rules: [countOnly] }, facts(50));
    expect(counted2.approvers).toBeUndefined();
    expect(counted2.needed).toBeUndefined();
    expect(walkRules({ mode: 'ask', rules: [countOnly] }, facts())).toMatchObject({
      approvers: [],
      needed: 1,
    });
    // A stopped walk takes the stopping rule's count when its approvers are used, else 1.
    expect(walkRules({ mode: 'ask', rules: [withCount] }, facts())).toMatchObject({
      approvers: [{ role: 'cfo' }],
      needed: 3,
    });
    expect(walkRules({ mode: 'ask', rules: [withNeither] }, facts())).toMatchObject({
      approvers: [],
      needed: 1,
    });
  });

  it('counts the distinct users of a list of named users only', () => {
    expect(namedUsersOnly([{ user: 'a' }, { user: 'b' }, { user: 'a' }])).toBe(2);
    expect(namedUsersOnly([{ user: 'a' }, { role: 'cfo' }])).toBeUndefined();
    expect(
      namedUsersOnly([{ user: 'a', when: [{ fact: 'amount', op: 'gt', value: 1 }] }])
    ).toBeUndefined();
    expect(namedUsersOnly([])).toBeUndefined();
    expect(namedUsersOnly(undefined)).toBeUndefined();
  });

  it('skips a rule with a false condition whatever its other conditions, before one it cannot evaluate', () => {
    const mixed: Rule[] = [
      {
        when: [
          { fact: 'amount', op: 'gt', value: 100 },
          { fact: 'currency', op: 'eq', value: 'EUR' },
        ],
        then: 'deny',
      },
      { when: [{ fact: 'amount', op: 'lte', value: 100 }], then: 'always_allow' },
      { when: [{ fact: 'region', op: 'eq', value: 'eu' }], then: 'deny' },
    ];
    // amount 50: the first rule is false (whatever currency is), the second matches.
    expect(walkRules({ mode: 'ask', rules: mixed }, facts(50))).toEqual({
      result: 'always_allow',
      rule: { index: 1, then: 'always_allow' },
    });
    // amount 500: the first rule cannot be evaluated (no currency), so the walk stops there and asks.
    expect(walkRules({ mode: 'ask', rules: mixed }, facts(500))).toEqual({
      result: 'ask',
      missing_facts: ['currency'],
      approvers: [],
      needed: 1,
    });
  });

  it('names each missing fact once, in the order the rule names them', () => {
    const rule: Rule = {
      when: [
        { fact: 'region', op: 'eq', value: 'eu' },
        { fact: 'tier', op: 'in', value: [1] },
        { fact: 'region', op: 'ne', value: 'us' },
      ],
      then: 'deny',
    };
    expect(walkRules({ mode: 'ask', rules: [rule] }, facts(1))).toEqual({
      result: 'ask',
      missing_facts: ['region', 'tier'],
      approvers: [],
      needed: 1,
    });
  });
});

describe('approversInForce', () => {
  it('keeps the entries whose when holds, dropping false and unevaluable ones, and drops when', () => {
    const facts = new Map<string, string>([['environment', 'production']]);
    expect(
      approversInForce(
        [
          { role: 'finance' },
          { user: 'u1', when: [{ fact: 'environment', op: 'eq', value: 'production' }] },
          { user: 'u2', when: [{ fact: 'environment', op: 'eq', value: 'staging' }] },
          { role: 'ops', when: [{ fact: 'region', op: 'eq', value: 'eu' }] },
        ],
        facts
      )
    ).toEqual([{ role: 'finance' }, { user: 'u1' }]);
    expect(approversInForce(undefined, facts)).toEqual([]);
  });

  it('keeps an entry listed twice once, whether or not its when differs', () => {
    const facts = new Map<string, string>([['environment', 'production']]);
    expect(
      approversInForce(
        [
          { role: 'finance' },
          { user: 'u1' },
          { role: 'finance', when: [{ fact: 'environment', op: 'eq', value: 'production' }] },
          { user: 'u1' },
        ],
        facts
      )
    ).toEqual([{ role: 'finance' }, { user: 'u1' }]);
  });
});

describe('refusedCondition', () => {
  const declared = { amount: 'number', currency: 'string', recipients: 'count' } as const;

  it('names a condition whose fact a tool does not declare, or that compares a fact that is not numeric', () => {
    expect(refusedCondition({ fact: 'amount', op: 'gt', value: 1 }, [declared])).toBeUndefined();
    expect(
      refusedCondition({ fact: 'recipients', op: 'lte', value: 1 }, [declared])
    ).toBeUndefined();
    expect(
      refusedCondition({ fact: 'currency', op: 'eq', value: 'EUR' }, [declared])
    ).toBeUndefined();
    expect(refusedCondition({ fact: 'region', op: 'eq', value: 'eu' }, [declared])).toMatch(
      /declares no fact region/
    );
    expect(refusedCondition({ fact: 'currency', op: 'gt', value: 1 }, [declared])).toMatch(
      /neither a number nor a count/
    );
    // Every targeted tool must declare it.
    expect(
      refusedCondition({ fact: 'amount', op: 'gt', value: 1 }, [declared, { currency: 'string' }])
    ).toMatch(/declares no fact amount/);
  });
});
