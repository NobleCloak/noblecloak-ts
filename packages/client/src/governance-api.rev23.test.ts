import { describe, expect, it } from 'vitest';

import { FeatureNotServedError } from './index.js';
import { GovernanceApi } from './governance-api.js';
import type { PolicyWrite } from './governance-api.js';

const META = { request_id: 'r1', deployment: 'hosted' };

function harness(features: readonly string[], page: Record<string, unknown> = { data: [] }) {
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
      if (request.method === 'POST') bodies.push((await request.clone().json()) as unknown);
      return Response.json({ meta: META, ...page });
    },
  });
  return { api, seen, bodies };
}

const availability: PolicyWrite = {
  kind: 'availability',
  subjects: [{ type: 'organization' }],
  config: { actions: ['connect'], only: [{ role: 'finance' }] },
};

const refusal = (sent: Promise<unknown>): Promise<unknown> => sent.catch((e: unknown) => e);

describe('policies (contract rev 23)', () => {
  it('asks for self policies only where policies.self_tightening is listed', async () => {
    const without = harness([]);
    const failure = await refusal(without.api.listPolicies({ authority: 'self' }));
    expect(failure).toBeInstanceOf(FeatureNotServedError);
    expect((failure as FeatureNotServedError).feature).toBe('policies.self_tightening');
    expect(without.seen).toEqual(['GET /v1/capabilities']);

    const listed = harness(['policies.self_tightening'], {
      data: [{ id: 'p1' }],
      meta: { ...META, next: 'c2' },
    });
    const answer = await listed.api.listPolicies({ authority: 'self', cursor: 'c1' });
    expect(answer).toEqual({ ok: true, data: { rows: [{ id: 'p1' }], next: 'c2' } });
    expect(listed.seen.at(-1)).toBe('GET /v1/policies?authority=self&cursor=c1');
  });

  it('lists the policies of the organisation with no feature read, and reads a page that is no list as unreadable', async () => {
    const plain = harness([]);
    expect(await plain.api.listPolicies()).toEqual({ ok: true, data: { rows: [], next: null } });
    expect(plain.seen).toEqual(['GET /v1/policies']);
    for (const page of [{ data: {} }, { data: [], meta: { next: 3 } }])
      expect(await refusal(harness([], page).api.listPolicies())).toMatchObject({
        code: 'unreachable',
      });
  });

  it('writes an availability policy only where policies.availability is listed', async () => {
    const without = harness(['policies.self_tightening']);
    const failure = await refusal(without.api.createPolicy(availability));
    expect((failure as FeatureNotServedError).feature).toBe('policies.availability');
    expect(without.bodies).toEqual([]);

    const listed = harness(['policies.availability'], { data: { id: 'p1' } });
    expect(await listed.api.createPolicy(availability)).toEqual({ ok: true, data: { id: 'p1' } });
    expect(listed.bodies).toEqual([availability]);
  });

  it('writes a call limit only where policies.call_limits is listed', async () => {
    const limit: PolicyWrite = {
      kind: 'call_limit',
      subjects: [{ type: 'organization' }],
      config: { calls: 500, per: 'minute' },
    };
    const without = harness(['policies.availability']);
    const failure = await refusal(without.api.createPolicy(limit));
    expect(failure).toBeInstanceOf(FeatureNotServedError);
    expect((failure as FeatureNotServedError).feature).toBe('policies.call_limits');
    expect(without.seen).toEqual(['GET /v1/capabilities']);
    expect(without.bodies).toEqual([]);

    const listed = harness(['policies.call_limits'], { data: { id: 'p1' } });
    expect(await listed.api.createPolicy(limit)).toEqual({ ok: true, data: { id: 'p1' } });
    expect(listed.bodies).toEqual([limit]);
  });

  it('writes a policy on calls with no feature read', async () => {
    const { api, seen } = harness([], { data: { id: 'p1' } });
    await api.createPolicy({
      kind: 'tool_invocation',
      subjects: [{ type: 'user', id: 'u1' }],
      config: { mode: 'ask' },
    });
    expect(seen).toEqual(['POST /v1/policies']);
  });
});
