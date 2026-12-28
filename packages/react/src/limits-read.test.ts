import { describe, expect, it } from 'vitest';

import {
  otherViewOf,
  policyCapabilitiesOf,
  policyOf,
  spendingUsageOf,
  toolOf,
} from './permissions-parse.js';

const base = {
  id: 'p',
  version: 1,
  source: 'authored',
  kind: 'spending',
  subjects: [{ type: 'role', id: 'support' }],
  targets: { tools: 'all' },
};
const viewOf = (over: object): unknown => {
  const policy = policyOf({ ...base, ...over });
  return policy === undefined ? undefined : otherViewOf(policy);
};
const full = {
  limit: { amount: 5000, currency: 'USD' },
  per: 'day',
  total: 'together',
};

describe('whom and what a limit covers', () => {
  it.each([
    ['a subject', { subjects: [{ type: 'role', id: 'support', unless: 'x' }] }],
    ['the targets', { targets: { tools: 'all', except: ['a'] } }],
  ])('is not read in part when %s holds a member it does not know', (_what, over) => {
    expect(viewOf({ config: full, ...over })).toEqual({ kind: 'opaque' });
    expect(viewOf({ kind: 'call_limit', config: { calls: 1, per: 'day' }, ...over })).toEqual({
      kind: 'opaque',
    });
  });

  it.each([
    ['another subject', 'opaque', [{ type: 'role', id: 'support' }]],
    ['two subjects', 'opaque', [{ type: 'organization' }, { type: 'role', id: 'a' }]],
    ['the organisation alone', 'availability', [{ type: 'organization' }]],
    ['an unknown member', 'opaque', [{ type: 'organization', unless: 'x' }]],
  ])('reads availability naming %s as %s', (_what, kind, subjects) => {
    const config = { actions: ['connect'], only: [{ role: 'finance' }] };
    expect(viewOf({ kind: 'availability', subjects, config })).toMatchObject({ kind });
  });
});

describe('an availability policy', () => {
  const availability = (actions: string[], over: object = {}): unknown =>
    viewOf({
      kind: 'availability',
      subjects: [{ type: 'organization' }],
      config: { actions, only: [{ role: 'finance' }] },
      ...over,
    });

  it('is opaque with an action it does not know', () => {
    expect(availability(['connect', 'share'])).toEqual({ kind: 'opaque' });
    expect(availability(['attach', 'share'])).toEqual({ kind: 'opaque' });
  });

  it('is opaque where it names tools and does not cover attaching, and reads where it does', () => {
    const named = { targets: { tools: ['mcp:stripe:create_refund'] } };
    expect(availability(['connect'], named)).toEqual({ kind: 'opaque' });
    expect(availability(['attach'], named)).toMatchObject({ kind: 'availability' });
    expect(availability(['connect'], { targets: undefined })).toMatchObject({
      kind: 'availability',
    });
  });
});

describe('a spending policy', () => {
  it('is read with what an absent member means', () => {
    expect(viewOf({ config: full })).toEqual({
      kind: 'spending',
      amount: 5000,
      currency: 'USD',
      per: 'day',
      total: 'together',
      over: 'deny',
      timeZone: 'UTC',
      except: [],
    });
    expect(
      viewOf({
        config: {
          ...full,
          per: 'month',
          total: 'each',
          over: 'ask',
          time_zone: 'America/New_York',
          except: [{ type: 'user', id: 'u' }],
        },
      })
    ).toMatchObject({
      per: 'month',
      total: 'each',
      over: 'ask',
      timeZone: 'America/New_York',
      except: [{ type: 'user', id: 'u' }],
    });
  });

  it.each([
    ['a member it does not know', { ...full, burst: 1 }],
    ['a member of the limit it does not know', { ...full, limit: { ...full.limit, per_call: 1 } }],
    [
      'a member of an exception it does not know',
      { ...full, except: [{ type: 'user', id: 'u', until: 'x' }] },
    ],
    ['no limit', { per: 'day', total: 'each' }],
    ['an amount of 0', { ...full, limit: { amount: 0, currency: 'USD' } }],
    ['an amount as text', { ...full, limit: { amount: '5', currency: 'USD' } }],
    ['a currency that is no code', { ...full, limit: { amount: 5, currency: 'usd' } }],
    ['a period it does not know', { ...full, per: 'week' }],
    ['no total', { limit: full.limit, per: 'day' }],
    ['a total it does not know', { ...full, total: 'pooled' }],
    ['an over it does not know', { ...full, over: 'warn' }],
    ['an empty time zone', { ...full, time_zone: '' }],
    ['an empty except', { ...full, except: [] }],
  ])('is opaque with %s', (_what, config) => {
    expect(viewOf({ config })).toEqual({ kind: 'opaque' });
  });

  it('is opaque where the service did not say which tools', () => {
    expect(viewOf({ targets: undefined, config: full })).toEqual({ kind: 'opaque' });
  });

  it('keeps a call limit opaque where an exception has a member it does not know', () => {
    expect(
      viewOf({
        kind: 'call_limit',
        config: { calls: 1, per: 'day', except: [{ type: 'user', id: 'u', x: 1 }] },
      })
    ).toEqual({ kind: 'opaque' });
  });
});

describe('what the module reads of the limit features', () => {
  const caps = (features: string[], extra: object = {}): unknown =>
    policyCapabilitiesOf({ data: { features, ...extra } });

  it('reads each feature and the built-in ceiling', () => {
    expect(
      caps(
        [
          'policies',
          'policies.call_limits',
          'policies.spending_limits',
          'policies.availability',
          'tools.built_in',
        ],
        { limits: { call_ceiling: { calls: 300, per: 'minute' } } }
      )
    ).toMatchObject({
      callLimits: true,
      spendingLimits: true,
      availability: true,
      builtInTools: true,
      callCeiling: { calls: 300, per: 'minute' },
    });
  });

  it('says nothing of a feature that is not listed, and reads no ceiling without call limits', () => {
    const read = caps(['policies'], { limits: { call_ceiling: { calls: 300, per: 'minute' } } });
    for (const member of [
      'callLimits',
      'spendingLimits',
      'availability',
      'builtInTools',
      'callCeiling',
    ])
      expect(read).not.toHaveProperty(member);
    expect(caps(['policies', 'policies.call_limits'])).not.toHaveProperty('callCeiling');
    expect(
      caps(['policies', 'policies.call_limits'], {
        limits: { call_ceiling: { calls: 0, per: 'minute' } },
      })
    ).not.toHaveProperty('callCeiling');
  });
});

describe('a tool as the limit screens read it', () => {
  const tool = { id: 't', tool_ref: 'mcp:s:pay' };
  const spend = { amount: { path: '.amount', unit: 'minor' }, currency: { fixed: 'USD' } };

  it('carries how it spends, that it is missing it, and that it is built in', () => {
    expect(toolOf({ ...tool, spend, built_in: true })).toMatchObject({ spend, builtIn: true });
    expect(toolOf({ ...tool, spend_missing: true })).toMatchObject({ spendMissing: true });
    const plain = toolOf(tool);
    for (const member of ['spend', 'spendMissing', 'builtIn', 'spendUnreadable'])
      expect(plain).not.toHaveProperty(member);
  });

  it.each([
    ['a member it does not know', { ...spend, fee: 1 }],
    ['a unit it does not know', { ...spend, amount: { path: '.a', unit: 'milli' } }],
    ['both a path and a fixed currency', { ...spend, currency: { path: '.c', fixed: 'USD' } }],
    ['no currency', { amount: spend.amount }],
  ])('keeps a spend with %s flagged and unread', (_what, sent) => {
    const read = toolOf({ ...tool, spend: sent });
    expect(read).toMatchObject({ spendUnreadable: true });
    expect(read).not.toHaveProperty('spend');
  });
});

describe('what a limit has used', () => {
  const period = { starts_at: '2026-12-27T05:00:00Z', resets_at: '2026-12-28T05:00:00Z' };
  const limit = { amount: 5000, currency: 'USD' };

  it('reads a shared total', () => {
    expect(
      spendingUsageOf({
        data: { period, limit, total: 'together', spent: 3200 },
        meta: { next: null },
      })
    ).toEqual({ resetsAt: period.resets_at, limit, total: 'together', spent: 3200, callers: [] });
  });

  it('reads a page of callers', () => {
    const callers = [{ caller: { type: 'user', id: 'u' }, spent: 12.5 }];
    expect(
      spendingUsageOf({ data: { period, limit, total: 'each', callers }, meta: { next: '1' } })
    ).toEqual({
      resetsAt: period.resets_at,
      limit,
      total: 'each',
      callers: [{ caller: { type: 'user', id: 'u' }, spent: 12.5 }],
      next: '1',
    });
  });

  it.each([
    ['no reset', { limit, total: 'together', spent: 1 }],
    ['a shared total with no sum', { period, limit, total: 'together' }],
    ['callers missing', { period, limit, total: 'each' }],
    ['a caller with no id', { period, limit, total: 'each', callers: [{ caller: {}, spent: 1 }] }],
  ])('is unreadable with %s', (_what, data) => {
    expect(spendingUsageOf({ data, meta: {} })).toBeUndefined();
  });
});
