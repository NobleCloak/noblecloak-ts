import { describe, expect, it } from 'vitest';

import { FeatureNotServedError } from './index.js';
import { GovernanceApi } from './governance-api.js';
import type { OpenerStatement } from './governance-api.js';

const META = { request_id: 'r1', deployment: 'hosted' };

function harness(features: readonly string[]) {
  const seen: string[] = [];
  const bodies: unknown[] = [];
  const api = new GovernanceApi({
    baseUrl: 'https://govern.test',
    getToken: () => 'tok',
    fetch: async (input) => {
      const request = input as Request;
      const url = new URL(request.url);
      seen.push(`${request.method} ${url.pathname}`);
      if (url.pathname === '/v1/capabilities')
        return Response.json({ data: { features }, meta: META });
      bodies.push((await request.clone().json()) as unknown);
      return Response.json({ data: {}, meta: META });
    },
  });
  return { api, seen, bodies };
}

const action = { tool_ref: 't', arg_digest: 'd' };
const opener: OpenerStatement = {
  view: { arguments: {}, default: 'withhold', withheld: [], masked: [] },
  evaluated: [],
};

const sends = {
  decide: (api: GovernanceApi, tags?: string[]) =>
    api.decide({ action, opener, ...(tags === undefined ? {} : { tags }) }),
  createApproval: (api: GovernanceApi, tags?: string[]) =>
    api.createApproval({
      action,
      continuation: { kind: 'webhook', delivery: 'pull' },
      opener,
      ...(tags === undefined ? {} : { tags }),
    }),
};

describe('an opener statement (contract rev 22)', () => {
  for (const [name, send] of Object.entries(sends)) {
    it(`${name} refuses it, sending only the capabilities read, without approvals.opener_view`, async () => {
      const { api, seen } = harness([]);
      const failure: unknown = await send(api).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(FeatureNotServedError);
      expect((failure as FeatureNotServedError).feature).toBe('approvals.opener_view');
      expect(seen).toEqual(['GET /v1/capabilities']);
    });

    it(`${name} sends it where the feature is listed`, async () => {
      const { api, bodies } = harness(['approvals.opener_view']);
      await send(api);
      expect(bodies).toEqual([expect.objectContaining({ opener })]);
    });

    it(`${name} needs both features for an opener statement with tags`, async () => {
      for (const [listed, missing] of [
        ['approvals.opener_view', 'approvals.tags'],
        ['approvals.tags', 'approvals.opener_view'],
      ] as const) {
        const { api, bodies } = harness([listed]);
        const failure: unknown = await send(api, ['eu']).catch((e: unknown) => e);
        expect((failure as FeatureNotServedError).feature).toBe(missing);
        expect(bodies).toEqual([]);
      }
    });
  }
});
