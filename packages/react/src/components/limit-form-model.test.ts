import { describe, expect, it } from 'vitest';

import { otherViewOf, policyOf } from '../permissions-parse.js';
import type { OtherPoliciesState, PolicyInfo } from '../permissions-types.js';
import {
  buildLimit,
  ceilingReplacedBy,
  coveringLimits,
  fieldsOf,
  isTimeZoneName,
  newFields,
} from './limit-form-model.js';

const policy = (over: Record<string, unknown>): PolicyInfo => {
  const read = policyOf({
    id: 'p',
    version: 1,
    source: 'authored',
    kind: 'spending',
    state: 'published',
    subjects: [{ type: 'role', id: 'support' }],
    targets: { tools: ['a'] },
    config: { limit: { amount: 5, currency: 'USD' }, per: 'day', total: 'each' },
    ...over,
  });
  if (read === undefined) throw new Error('not a policy');
  return read;
};
const listed = (...policies: PolicyInfo[]): OtherPoliciesState => ({
  status: 'ready',
  policies: policies.map((p) => ({ policy: p, view: otherViewOf(p) })),
});
const write = {
  kind: 'spending',
  subjects: [{ type: 'role', id: 'support' }],
  targets: ['a'],
  config: { limit: { amount: 1, currency: 'USD' } },
} as const;

describe('the limits that replace the built-in ceiling for everyone', () => {
  const org = (over: Record<string, unknown> = {}): PolicyInfo =>
    policy({
      kind: 'call_limit',
      subjects: [{ type: 'organization' }],
      targets: { tools: 'all' },
      config: { calls: 500, per: 'minute' },
      ...over,
    });
  const excepting = (subject: object) => ({
    config: { calls: 500, per: 'minute', except: [subject] },
  });
  const ids = (over: Record<string, unknown> = {}): string[] =>
    ceilingReplacedBy(listed(org(over))).map((p) => p.id);

  it.each([
    ['the organisation', {}],
    ['the role everyone', { subjects: [{ type: 'role', id: 'everyone' }] }],
    ['the organisation but one caller', excepting({ type: 'user', id: 'u' })],
  ])('holds a published one by the minute on all tools for %s', (_what, over) => {
    expect(ids(over)).toEqual(['p']);
  });

  it.each([
    ['a draft', { state: 'draft' }],
    ['an hourly one', { config: { calls: 500, per: 'hour' } }],
    ['one on named tools', { targets: { tools: ['a'] } }],
    ['one for a role', { subjects: [{ type: 'role', id: 'support' }] }],
    ['one that excepts everyone', excepting({ type: 'role', id: 'everyone' })],
    [
      'a spending limit',
      {
        kind: 'spending',
        config: { limit: { amount: 5, currency: 'USD' }, per: 'day', total: 'each' },
      },
    ],
  ])('leaves out %s', (_what, over) => {
    expect(ids(over)).toEqual([]);
  });
});

describe('the published limits that cover the same callers and tools', () => {
  const ids = (others: OtherPoliciesState, over: object = {}, self?: string): string[] =>
    coveringLimits({ ...write, ...over }, others, self).map((p) => p.id);

  it('holds one that shares a subject and a tool', () => {
    expect(ids(listed(policy({})))).toEqual(['p']);
  });

  it.each([
    ['itself', {}, {}, 'p'],
    ['a draft', { state: 'draft' }, {}, undefined],
    ['another kind', { kind: 'call_limit', config: { calls: 1, per: 'day' } }, {}, undefined],
    ['a rule of one person', { authority: 'self' }, {}, undefined],
    [
      'another currency',
      { config: { limit: { amount: 5, currency: 'EUR' }, per: 'day', total: 'each' } },
      {},
      undefined,
    ],
    ['other callers', { subjects: [{ type: 'user', id: 'support' }] }, {}, undefined],
    ['other tools', { targets: { tools: ['b'] } }, {}, undefined],
  ])('leaves out %s', (_what, over, writeOver, self) => {
    expect(ids(listed(policy(over)), writeOver, self)).toEqual([]);
  });

  it('counts the organisation and the role everyone as covering everyone, and all tools as all', () => {
    for (const subjects of [[{ type: 'organization' }], [{ type: 'role', id: 'everyone' }]]) {
      expect(ids(listed(policy({ subjects })))).toEqual(['p']);
      expect(ids(listed(policy({})), { subjects })).toEqual(['p']);
    }
    expect(ids(listed(policy({ targets: { tools: 'all' } })))).toEqual(['p']);
    expect(ids(listed(policy({ targets: { tools: ['b'] } })), { targets: 'all' })).toEqual(['p']);
  });

  it('keeps one in the same kind whose configuration it cannot read', () => {
    expect(ids(listed(policy({ config: { later: true } })))).toEqual(['p']);
  });
});

describe('what the fields say', () => {
  const calls = newFields('call_limit', { subjects: [{ type: 'organization' }] });

  it.each(['', '0', '1.5', '1,000', ' 5', '1000001'])('refuses %j calls', (text) => {
    const built = buildLimit({ ...calls, calls: text });
    expect(built.problems.calls).toBe('limitProblemCalls');
    expect(built.built).toBeUndefined();
  });

  it('omits an empty name and except', () => {
    expect(buildLimit({ ...calls, calls: '1000000' }).built?.write).toEqual({
      kind: 'call_limit',
      subjects: [{ type: 'organization' }],
      targets: 'all',
      config: { calls: 1_000_000, per: 'minute' },
    });
  });

  it('asks for a caller, a tool and a time zone the runtime knows', () => {
    const fields = newFields('spending', {
      toolsMode: 'named',
      total: 'each',
      amount: '1',
      currency: 'USD',
      timeZone: '+05:00',
    });
    expect(buildLimit(fields).problems).toEqual({
      subjects: 'limitProblemSubjects',
      tools: 'limitProblemTools',
      timeZone: 'limitProblemTimeZone',
    });
    expect(isTimeZoneName('Mars/Olympus')).toBe(false);
    expect(isTimeZoneName('Europe/Paris')).toBe(true);
  });

  it.each([
    [
      'spending',
      {
        limit: { amount: 5, currency: 'USD' },
        per: 'day',
        total: 'each',
        over: 'deny',
        time_zone: 'UTC',
        except: [{ type: 'user', id: 'user_a' }],
      },
    ],
    ['call_limit', { calls: 7, per: 'day', except: [{ type: 'service', id: 'sp_a' }] }],
  ])('writes a %s back with its period and its exceptions', (kind, config) => {
    const read = policy({ kind, config });
    const view = otherViewOf(read);
    if (view.kind !== 'spending' && view.kind !== 'call_limit') throw new Error('not read');
    expect(buildLimit(fieldsOf(read, view)).built?.write.config).toEqual(read.config);
  });

  it.each([
    [100.4, 'JPY'],
    [99.6, 'JPY'],
    [9.999, 'USD'],
  ])('does not read a limit of %s %s, which the form would save as another', (amount, currency) => {
    const read = policy({
      config: { limit: { amount, currency }, per: 'day', total: 'each' },
    });
    expect(otherViewOf(read)).toEqual({ kind: 'opaque' });
  });

  it('shows a policy read as the fields that write it again', () => {
    const read = policy({
      name: 'Cap',
      config: {
        limit: { amount: 0.5, currency: 'KWD' },
        per: 'month',
        total: 'together',
        over: 'ask',
        time_zone: 'Europe/Paris',
      },
    });
    const view = otherViewOf(read);
    if (view.kind !== 'spending') throw new Error('not read');
    expect(buildLimit(fieldsOf(read, view)).built?.write).toEqual({
      kind: 'spending',
      name: 'Cap',
      subjects: [{ type: 'role', id: 'support' }],
      targets: ['a'],
      config: read.config,
    });
  });
});
