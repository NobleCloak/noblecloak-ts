/**
 * Spending limits (contract rev 23): the kind and a tool's `spend` are written only where
 * `policies.spending_limits` is listed, and a method reads what a limit has used.
 */
import { describe, expect, it } from 'vitest';

import { FeatureNotServedError } from './index.js';
import { GovernanceApi } from './governance-api.js';
import type { PolicySpending, PolicyWrite, ToolWrite } from './governance-api.js';

const META = { request_id: 'r1', deployment: 'hosted' };

function harness(features: readonly string[], answer: Record<string, unknown> = { data: {} }) {
  const seen: string[] = [];
  const bodies: unknown[] = [];
  const api = new GovernanceApi({
    baseUrl: 'https://govern.test',
    getToken: () => 'tok',
    fetch: async (input) => {
      const request = input as Request;
      const url = new URL(request.url);
      seen.push(`${request.method} ${url.pathname}${url.search}`);
      if (url.pathname === '/v1/capabilities')
        return Response.json({ data: { features }, meta: META });
      if (request.method !== 'GET') bodies.push((await request.clone().json()) as unknown);
      return Response.json({ meta: META, ...answer });
    },
  });
  return { api, seen, bodies };
}

const limit: PolicyWrite = {
  kind: 'spending',
  subjects: [{ type: 'organization' }],
  config: { limit: { amount: 5000, currency: 'USD' }, per: 'day', total: 'together' },
};
const spend = { amount: { path: '.amount', unit: 'minor' }, currency: { fixed: 'USD' } } as const;
const tool: ToolWrite = {
  tool_ref: 'ext:pay',
  transport: 'external',
  input_schema: { type: 'object' },
  side_effect_level: 'external',
  owner_kind: 'org',
  show_arguments_to_approvers: false,
};

const refusal = (sent: Promise<unknown>): Promise<unknown> => sent.catch((e: unknown) => e);

const notServed = async (sent: Promise<unknown>): Promise<void> => {
  const failure = await refusal(sent);
  expect(failure).toBeInstanceOf(FeatureNotServedError);
  expect((failure as FeatureNotServedError).feature).toBe('policies.spending_limits');
};

describe('spending limits (contract rev 23)', () => {
  it('writes a spending policy only where policies.spending_limits is listed', async () => {
    const without = harness(['policies.call_limits']);
    await notServed(without.api.createPolicy(limit));
    expect(without.seen).toEqual(['GET /v1/capabilities']);
    expect(without.bodies).toEqual([]);

    const listed = harness(['policies.spending_limits'], { data: { id: 'p1' } });
    expect(await listed.api.createPolicy(limit)).toEqual({ ok: true, data: { id: 'p1' } });
    expect(listed.bodies).toEqual([limit]);
  });

  it('registers and patches a tool with spend, null included, only where the feature is listed', async () => {
    const without = harness([]);
    await notServed(without.api.registerTool({ ...tool, spend }));
    await notServed(without.api.updateTool('t1', { spend }));
    await notServed(without.api.updateTool('t1', { spend: null }));
    expect(without.bodies).toEqual([]);
    expect(without.seen).toEqual(['GET /v1/capabilities']);

    const listed = harness(['policies.spending_limits'], { data: { id: 't1' } });
    expect(await listed.api.registerTool({ ...tool, spend })).toEqual({
      ok: true,
      data: { id: 't1' },
    });
    await listed.api.updateTool('t1', { spend: null });
    expect(listed.seen).toEqual(['GET /v1/capabilities', 'POST /v1/tools', 'PATCH /v1/tools/t1']);
    expect(listed.bodies).toEqual([{ ...tool, spend }, { spend: null }]);
  });

  it('writes a tool without spend with no feature read', async () => {
    const { api, seen } = harness([], { data: { id: 't1' } });
    await api.registerTool(tool);
    await api.updateTool('t1', { description: 'Pays.' });
    expect(seen).toEqual(['POST /v1/tools', 'PATCH /v1/tools/t1']);
  });

  it('reads what a limit has used, a page at a time, only where the feature is listed', async () => {
    const without = harness([]);
    await notServed(without.api.getPolicySpending('p1'));
    expect(without.seen).toEqual(['GET /v1/capabilities']);

    const data = { total: 'each', callers: [] };
    const listed = harness(['policies.spending_limits'], {
      data,
      meta: { ...META, next: 'c2' },
    });
    expect(await listed.api.getPolicySpending('p1', { cursor: 'c1' })).toEqual({
      ok: true,
      data: { ...data, next: 'c2' },
    });
    expect(listed.seen.at(-1)).toBe('GET /v1/policies/p1/spending?cursor=c1');
  });

  it('answers a together limit with no next page, and a cursor that is neither text nor null as unreadable', async () => {
    const one = harness(['policies.spending_limits'], { data: { total: 'together', spent: 1 } });
    expect(await one.api.getPolicySpending('p1')).toEqual({
      ok: true,
      data: { total: 'together', spent: 1, next: null },
    });
    for (const answer of [
      { data: { total: 'together', spent: 1 }, meta: { next: 3 } },
      { data: [] },
    ])
      expect(
        await refusal(harness(['policies.spending_limits'], answer).api.getPolicySpending('p1'))
      ).toMatchObject({ code: 'unreachable' });
  });

  it.each([
    ['no total', {}],
    ['a total it does not know', { total: 'all', spent: 1, callers: [] }],
    ['together with no spent', { total: 'together', callers: [] }],
    ['together with spent as text', { total: 'together', spent: '1' }],
    ['each with no callers', { total: 'each', spent: 1 }],
  ])('answers a spending read with %s as unreadable, never as nothing used', async (_, data) => {
    const { api } = harness(['policies.spending_limits'], { data });
    expect(await refusal(api.getPolicySpending('p1'))).toMatchObject({ code: 'unreachable' });
  });

  it('types spent and callers by the total', () => {
    const head = {
      period: { starts_at: '2026-12-27T00:00:00Z', resets_at: '2026-12-28T00:00:00Z' },
      limit: { amount: 5, currency: 'USD' },
      next: null,
    };
    const total = (read: PolicySpending): number =>
      read.total === 'together'
        ? read.spent
        : read.callers.reduce((sum, row) => sum + row.spent, 0);
    expect(total({ ...head, total: 'together', spent: 2 })).toBe(2);
    expect(total({ ...head, total: 'each', callers: [] })).toBe(0);
    // @ts-expect-error a together limit carries spent
    const without: PolicySpending = { ...head, total: 'together' };
    expect(without).toBeDefined();
  });
});
