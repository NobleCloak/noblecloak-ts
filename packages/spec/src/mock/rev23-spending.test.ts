/**
 * The mock's spending limits (rev 23) in more cases than the scenarios reach: the seeded limits and what they have
 * used, the periods of a time zone, what starts a total again, the seeded approval that is over a limit and who is told
 * by how much, the seeded tools, and a mock started without either feature.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';
import { periodOf, spendingOf, totalBasis } from './spending.js';
import { eventsDuring } from './stream.test-support.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;

const make = async (options: Partial<MockOptions> = {}) => {
  const mock: Mock = await createMock({ control: true, spec, ...options });
  const tokens = await mock.tokens();
  const call = async (
    token: string,
    method: string,
    path: string,
    body?: unknown
  ): Promise<{ status: number; data: Json; body: Json }> => {
    const response = await mock.app.request(path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const parsed = (text === '' ? {} : JSON.parse(text)) as Json;
    return { status: response.status, body: parsed, data: parsed.data as Json };
  };
  const listed = async (token: string, path: string): Promise<Json[]> =>
    (await call(token, 'GET', path)).body.data as Json[];
  return { mock, tokens, call, listed };
};

const limit = (amount: number, extra: Json = {}, currency = 'USD'): Json => ({
  limit: { amount, currency },
  per: 'day',
  total: 'together',
  ...extra,
});
const spendingPolicy = (config: Json, targets: Json = { tools: 'all' }): Json => ({
  kind: 'spending',
  subjects: [{ type: 'organization' }],
  targets,
  config,
});
const SPEND = { amount: { path: '.amount', unit: 'minor' }, currency: { fixed: 'USD' } };

describe('a spending configuration the schema cannot refuse', () => {
  it.each([
    ['10.001 USD', limit(10.001), 'config.limit.amount'],
    ['0.5 JPY', limit(0.5, {}, 'JPY'), 'config.limit.amount'],
    ['0.1 + 0.2 USD', limit(0.1 + 0.2), 'config.limit.amount'],
    ['0.0001 KWD', limit(0.0001, {}, 'KWD'), 'config.limit.amount'],
    ['a currency ISO 4217 does not have', limit(5, {}, 'ZZZ'), 'config.limit.currency'],
    ['an unknown time zone', limit(5, { time_zone: 'Mars/Olympus' }), 'config.time_zone'],
    ['an offset as a time zone', limit(5, { time_zone: '+05:00' }), 'config.time_zone'],
  ])('is 400 for %s, naming %s', async (_, config, member) => {
    const { tokens, call } = await make();
    const answer = await call(tokens.admin, 'POST', '/v1/policies', spendingPolicy(config));
    expect([answer.status, answer.body.member]).toEqual([400, member]);
  });

  it.each([
    ['0.001 KWD', limit(0.001, {}, 'KWD')],
    ['500 JPY', limit(500, {}, 'JPY')],
    ['a zone', limit(5, { time_zone: 'America/New_York' })],
  ])('takes %s', async (_, config) => {
    const { tokens, call } = await make();
    const answer = await call(tokens.admin, 'POST', '/v1/policies', spendingPolicy(config));
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  });
});

describe('the period of a limit', () => {
  const at = (iso: string) => new Date(iso);
  const day = (iso: string, zone: string) => periodOf(at(iso), 'day', zone);

  it('is the calendar day of the zone, a minute before midnight and a minute after', () => {
    expect(day('2026-07-01T03:59:00Z', 'America/New_York')).toEqual({
      starts_at: '2026-06-30T04:00:00.000Z',
      resets_at: '2026-07-01T04:00:00.000Z',
    });
    expect(day('2026-07-01T04:01:00Z', 'America/New_York')).toEqual({
      starts_at: '2026-07-01T04:00:00.000Z',
      resets_at: '2026-07-02T04:00:00.000Z',
    });
  });

  it('is 23 and 25 hours long on the days the clocks change', () => {
    const hours = (iso: string): number => {
      const { starts_at: from, resets_at: to } = day(iso, 'America/New_York');
      return (Date.parse(to) - Date.parse(from)) / 3_600_000;
    };
    expect(hours('2026-03-08T12:00:00Z')).toBe(23);
    expect(hours('2026-11-01T12:00:00Z')).toBe(25);
  });

  it('begins at local midnight where the clocks change between that and midnight in UTC', () => {
    // Sydney moved from +10 to +11 at 2 am on 4 October 2026, which was 16:00 UTC the day before.
    expect(day('2026-10-04T00:00:00Z', 'Australia/Sydney')).toEqual({
      starts_at: '2026-10-03T14:00:00.000Z',
      resets_at: '2026-10-04T13:00:00.000Z',
    });
  });

  it('begins when the clocks arrive where they skip midnight', () => {
    // Santiago went from 24:00 on 5 September 2026 to 01:00 on the 6th, at 04:00 UTC.
    const before = day('2026-09-06T03:30:00Z', 'America/Santiago');
    expect(before).toEqual({
      starts_at: '2026-09-05T04:00:00.000Z',
      resets_at: '2026-09-06T04:00:00.000Z',
    });
    expect(day('2026-09-06T04:00:00Z', 'America/Santiago').starts_at).toBe(before.resets_at);
    // Havana went from 00:00 on 8 March 2026 to 01:00, at 05:00 UTC.
    expect(day('2026-03-08T04:30:00Z', 'America/Havana').resets_at).toBe(
      '2026-03-08T05:00:00.000Z'
    );
  });

  it('begins at the first midnight where the clocks come round to it twice', () => {
    // Havana went from 01:00 on 1 November 2026 back to 00:00, at 05:00 UTC.
    expect(day('2026-11-01T12:00:00Z', 'America/Havana').starts_at).toBe(
      '2026-11-01T04:00:00.000Z'
    );
  });

  it('begins at a midnight that follows the hour before it twice', () => {
    // Santiago went from 24:00 on 4 April 2026 back to 23:00, at 03:00 UTC.
    expect(day('2026-04-05T12:00:00Z', 'America/Santiago').starts_at).toBe(
      '2026-04-05T04:00:00.000Z'
    );
  });

  it('is the calendar month of the zone, into the next year too', () => {
    expect(periodOf(at('2026-12-15T00:00:00Z'), 'month', 'UTC')).toEqual({
      starts_at: '2026-12-01T00:00:00.000Z',
      resets_at: '2027-01-01T00:00:00.000Z',
    });
    expect(periodOf(at('2026-07-01T03:00:00Z'), 'month', 'America/New_York').starts_at).toBe(
      '2026-06-01T04:00:00.000Z'
    );
  });
});

describe('what a limit has used', () => {
  const now = new Date('2026-07-01T12:00:00Z');
  const config = limit(500, { total: 'each' });
  const held = {
    basis: totalBasis(config),
    startsAt: '2026-07-01T00:00:00.000Z',
    callers: [
      { caller: { type: 'service', id: 's' }, minor: 4_550 },
      { caller: { type: 'user', id: 'u' }, minor: 12_000 },
    ],
  };

  it('lists an each limit highest first, in whole units', () => {
    expect(spendingOf(config, held, now).callers).toEqual([
      { caller: { type: 'user', id: 'u' }, spent: 120 },
      { caller: { type: 'service', id: 's' }, spent: 45.5 },
    ]);
  });

  it('is nothing for an earlier period or another basis', () => {
    expect(
      spendingOf(config, { ...held, startsAt: '2026-06-30T00:00:00.000Z' }, now).callers
    ).toEqual([]);
    for (const changed of [
      limit(500, { total: 'together' }),
      limit(500, { total: 'each', per: 'month' }),
      limit(500, { total: 'each', time_zone: 'Europe/Paris' }),
      limit(500, { total: 'each' }, 'EUR'),
    ])
      expect(totalBasis(changed)).not.toBe(totalBasis(config));
    expect(totalBasis(limit(900, { total: 'each', over: 'ask', time_zone: 'UTC' }))).toBe(
      totalBasis(config)
    );
  });
});

describe('the seeded limits', () => {
  const spending = '/v1/policies/pol_refund_cap/spending';

  it('have spent against them, and are read in pages', async () => {
    const { tokens, call } = await make();
    const together = await call(tokens.admin, 'GET', spending);
    expect(together.data).toMatchObject({
      limit: { amount: 5000, currency: 'USD' },
      total: 'together',
      spent: 3200,
    });
    const first = await call(tokens.admin, 'GET', '/v1/policies/pol_daily_each/spending?limit=1');
    expect(first.data.callers).toEqual([
      { caller: { type: 'user', id: 'user_member' }, spent: 120 },
    ]);
    const next = (first.body.meta as Json).next as string;
    const second = await call(
      tokens.admin,
      'GET',
      `/v1/policies/pol_daily_each/spending?limit=1&cursor=${next}`
    );
    expect(second.data.callers).toEqual([
      { caller: { type: 'service', id: 'svc_adapter' }, spent: 45.5 },
    ]);
    expect((second.body.meta as Json).next).toBeNull();
  });

  it('keep their total through an edit that changes none of what it is counted by, and start again otherwise', async () => {
    const { tokens, call } = await make();
    const republish = async (config: Json): Promise<unknown> => {
      const put = await call(tokens.admin, 'PUT', '/v1/policies/pol_refund_cap', {
        ...spendingPolicy(config),
        subjects: [{ type: 'role', id: 'support' }],
      });
      expect(put.status, JSON.stringify(put.body)).toBe(200);
      await call(tokens.admin, 'POST', '/v1/policies/pol_refund_cap/publish');
      return (await call(tokens.admin, 'GET', spending)).data.spent;
    };
    expect(await republish(limit(9000, { over: 'deny' }))).toBe(3200);
    expect(await republish(limit(9000, { per: 'month' }))).toBe(0);
    // Back to the first basis: the total it had was left behind.
    expect(await republish(limit(9000))).toBe(0);
  });

  it('are gone from the read once retired', async () => {
    const { tokens, call } = await make();
    await call(tokens.admin, 'POST', '/v1/policies/pol_refund_cap/retire');
    expect((await call(tokens.admin, 'GET', spending)).status).toBe(404);
  });
});

describe('the seeded approval over a limit', () => {
  const over = async (listed: (t: string, p: string) => Promise<Json[]>, token: string) =>
    (await listed(token, '/v1/approvals?state=pending&limit=100')).find(
      (row) => row.over_limits !== undefined
    );

  it('names the limit on the single read and the list to every reader', async () => {
    const { tokens, call, listed } = await make();
    const row = await over(listed, tokens.member);
    expect(row?.tool_ref).toBe('mcp:stripe:create_refund');
    const one = await call(tokens.member, 'GET', `/v1/approvals/${String(row?.id)}`);
    for (const read of [row, one.data])
      expect(read?.over_limits).toMatchObject([
        {
          policy: { id: 'pol_refund_cap', name: 'Refund cap' },
          limit: { amount: 5000, currency: 'USD' },
          per: 'day',
          total: 'together',
        },
      ]);
  });

  it('has room under every seeded limit that would refuse it outright', async () => {
    const { tokens, call, listed } = await make();
    const [cap] = (await over(listed, tokens.admin))?.over_limits as {
      limit: { amount: number };
      over_by: number;
    }[];
    const used = async (id: string): Promise<Json> =>
      (await call(tokens.admin, 'GET', `/v1/policies/${id}/spending`)).data;
    // What the call would spend: what the cap has room for, and how far over it the call is.
    const amount =
      (cap?.limit.amount ?? 0) +
      (cap?.over_by ?? 0) -
      ((await used('pol_refund_cap')).spent as number);
    expect(amount).toBe(1920);
    const refusing = (await listed(tokens.admin, '/v1/policies?kind=spending')).filter(
      (p) => (p.config as Json).over !== 'ask'
    );
    expect(refusing.map((p) => p.id)).toEqual(['pol_daily_each']);
    for (const policy of refusing) {
      const spending = await used(String(policy.id));
      const own = (spending.callers as { caller: { id: string }; spent: number }[]).find(
        (row) => row.caller.id === 'user_creator'
      );
      expect((spending.limit as { amount: number }).amount - (own?.spent ?? 0)).toBeGreaterThan(
        amount
      );
    }
  });

  it('says how far over to an administrator and an eligible approver, and to nobody else', async () => {
    const { tokens, call, listed } = await make();
    const id = String((await over(listed, tokens.admin))?.id);
    const told = async (token: string): Promise<unknown[]> => {
      const one = await call(token, 'GET', `/v1/approvals/${id}`);
      const row = await over(listed, token);
      return [one.data, row].map((read) => (read?.over_limits as Json[])[0]?.over_by);
    };
    expect(await told(tokens.admin)).toEqual([120, 120]);
    expect(await told(tokens.approver)).toEqual([120, 120]);
    expect(await told(tokens.creator_user)).toEqual([undefined, undefined]);
    expect(await told(tokens.member)).toEqual([undefined, undefined]);
    // The approver's user, with a token that may not resolve.
    expect(await told(tokens.approver_token_without_resolve_scope)).toEqual([undefined, undefined]);
    // The requester on the approver surface may resolve it, so is told.
    expect(await told(tokens.approver_surface_token)).toEqual([120, 120]);
  });

  it('says how far over on the stream to nobody who is not told on a read', async () => {
    const { mock, tokens, call, listed } = await make();
    const id = String((await over(listed, tokens.admin))?.id);
    const digest = (await call(tokens.approver, 'GET', `/v1/approvals/${id}`)).data.action_digest;
    let events: Json[] = [];
    const heard = await eventsDuring(mock, tokens.creator_user, async () => {
      events = await eventsDuring(mock, tokens.member, () =>
        call(tokens.approver, 'POST', `/v1/approvals/${id}/approve`, {
          expected_action_digest: digest,
        })
      );
    });
    for (const stream of [heard, events]) {
      const event = stream.find((e) => e.id === id);
      expect(event?.over_limits).toMatchObject([{ policy: { name: 'Refund cap' } }]);
      expect((event?.over_limits as Json[])[0]).not.toHaveProperty('over_by');
    }
  });

  it('says how far over to nobody but an administrator once it is resolved', async () => {
    const { tokens, call, listed } = await make();
    const id = String((await over(listed, tokens.admin))?.id);
    const digest = (await call(tokens.approver, 'GET', `/v1/approvals/${id}`)).data.action_digest;
    const approved = await call(tokens.approver, 'POST', `/v1/approvals/${id}/approve`, {
      expected_action_digest: digest,
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    const read = async (token: string): Promise<unknown> =>
      ((await call(token, 'GET', `/v1/approvals/${id}`)).data.over_limits as Json[])[0]?.over_by;
    expect(await read(tokens.approver)).toBeUndefined();
    expect(await read(tokens.admin)).toBe(120);
  });
});

describe('the tools the mock provides', () => {
  const refs = (rows: Json[]): unknown[] => rows.map((row) => row.tool_ref);

  it('lists the built-in one only with include=built_in, and marks the payment tool that says nothing', async () => {
    const { tokens, call, listed } = await make();
    const plain = await listed(tokens.admin, '/v1/tools?limit=200');
    expect(refs(plain)).not.toContain('mcp:stripe:create_refund');
    expect(plain.find((t) => t.tool_ref === 'mcp:payments:send_payout')).toMatchObject({
      spend_missing: true,
    });
    const built = (await listed(tokens.admin, '/v1/tools?include=built_in&limit=200')).find(
      (t) => t.tool_ref === 'mcp:stripe:create_refund'
    );
    expect(built).toMatchObject({
      built_in: true,
      spend: { amount: { path: '.amount', unit: 'minor' } },
    });
    expect(built).not.toHaveProperty('spend_missing');
    expect(built).not.toHaveProperty('moves_money');
    expect((await call(tokens.admin, 'GET', '/v1/tools?include=all')).status).toBe(400);
    const patched = await call(tokens.admin, 'PATCH', `/v1/tools/${String(built?.id)}`, {
      spend: null,
    });
    expect(patched.status).toBe(403);
  });

  it('brings spend_missing back where spend is removed from a tool known to move money', async () => {
    const { tokens, call, listed } = await make();
    const payout = (await listed(tokens.admin, '/v1/tools?limit=200')).find(
      (t) => t.tool_ref === 'mcp:payments:send_payout'
    );
    const path = `/v1/tools/${String(payout?.id)}`;
    const set = await call(tokens.admin, 'PATCH', path, { spend: SPEND });
    expect(set.data).not.toHaveProperty('spend_missing');
    const removed = await call(tokens.admin, 'PATCH', path, { spend: null });
    expect(removed.data).toMatchObject({ spend_missing: true });
  });

  it('refuses a fixed currency ISO 4217 does not have', async () => {
    const { tokens, call } = await make();
    const answer = await call(tokens.admin, 'POST', '/v1/tools', {
      tool_ref: 'ext:rev23:zzz',
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'external',
      spend: { ...SPEND, currency: { fixed: 'ZZZ' } },
    });
    expect([answer.status, answer.body.member]).toEqual([400, 'spend.currency.fixed']);
  });

  it('refuses a tool of a policy-set proposal that carries spend', async () => {
    const { tokens, call } = await make();
    const answer = await call(tokens.creator_user, 'POST', '/v1/approvals', {
      action: {
        tool_ref: 'tool:noblecloak:propose-policy-set',
        arguments: {
          tools: [
            {
              tool_ref: 'ext:rev23:refund',
              transport: 'external',
              input_schema: { type: 'object' },
              side_effect_level: 'external',
              owner_kind: 'org',
              spend: SPEND,
            },
          ],
          policies: [
            {
              role: 'baseline',
              rationale: 'Refunds ask.',
              assessment: {
                side_effect_level: 'external',
                blast_radius: 'one_record',
                reversible: false,
                external_party: true,
                financial: true,
              },
              policy: {
                kind: 'tool_invocation',
                subjects: [{ type: 'role', id: 'everyone' }],
                targets: { tools: ['ext:rev23:refund'] },
                config: { mode: 'ask' },
              },
            },
          ],
        },
      },
      continuation: { kind: 'mcp_held', delivery: 'held' },
    });
    expect([answer.status, answer.body.member]).toEqual([422, 'action.arguments.tools[0].spend']);
  });
});

describe('a mock without spending limits and built-in tools', () => {
  it('seeds none of it, refuses the kind and spend, and serves no read', async () => {
    const { tokens, call, listed } = await make({ spendingLimits: false, builtInTools: false });
    const features = (await call(tokens.admin, 'GET', '/v1/capabilities')).data.features;
    expect(features).not.toContain('policies.spending_limits');
    expect(features).not.toContain('tools.built_in');
    const tools = await listed(tokens.admin, '/v1/tools?include=built_in&limit=200');
    expect(tools.filter((t) => t.built_in !== undefined || t.spend !== undefined)).toEqual([]);
    expect(tools.map((t) => t.tool_ref)).not.toContain('mcp:payments:send_payout');
    expect(await listed(tokens.admin, '/v1/policies?kind=spending')).toEqual([]);
    expect(
      (await listed(tokens.admin, '/v1/approvals?limit=100')).filter((a) => a.over_limits)
    ).toEqual([]);
    const written = await call(tokens.admin, 'POST', '/v1/policies', spendingPolicy(limit(5)));
    expect([written.status, written.body.member]).toEqual([422, 'kind']);
    const tool = await call(tokens.admin, 'POST', '/v1/tools', {
      tool_ref: 'ext:rev23:without',
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'external',
      spend: SPEND,
    });
    expect([tool.status, tool.body.member]).toEqual([422, 'spend']);
    expect((await call(tokens.admin, 'GET', '/v1/policies/pol_refund_cap/spending')).status).toBe(
      404
    );
  });

  it('serves built-in tools without their spend where only spending limits are off', async () => {
    const { tokens, listed } = await make({ spendingLimits: false });
    const built = (await listed(tokens.admin, '/v1/tools?include=built_in&limit=200')).find(
      (t) => t.built_in === true
    );
    expect(built).toBeDefined();
    expect(built).not.toHaveProperty('spend');
    expect(built).not.toHaveProperty('spend_missing');
  });
});
