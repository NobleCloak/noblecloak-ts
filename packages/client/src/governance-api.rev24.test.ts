import { describe, expect, it } from 'vitest';

import { FeatureNotServedError } from './index.js';
import { GovernanceApi } from './governance-api.js';
import type { CreateApprovalRequest } from './governance-api.js';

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

const undo: CreateApprovalRequest = {
  action: { tool_ref: 't', arguments: {} },
  continuation: { kind: 'webhook', delivery: 'pull' },
  undo_of: { approval_id: 'apr_1', requester_roles: ['finance'] },
};

describe('undo_of on the call that opens an approval (contract rev 24)', () => {
  it('is refused, sending only the capabilities read, without approvals.undo_of', async () => {
    const { api, seen } = harness(['approvals.opener_view', 'approvals.tags']);
    const failure: unknown = await api.createApproval(undo).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(FeatureNotServedError);
    expect((failure as FeatureNotServedError).feature).toBe('approvals.undo_of');
    expect(seen).toEqual(['GET /v1/capabilities']);
  });

  it('is sent as given where the feature is listed', async () => {
    const { api, bodies } = harness(['approvals.undo_of']);
    await api.createApproval(undo);
    expect(bodies).toEqual([undo]);
  });

  it('needs its own feature beside those of the other members', async () => {
    const { api, bodies } = harness(['approvals.undo_of']);
    const failure: unknown = await api
      .createApproval({ ...undo, tags: ['eu'] })
      .catch((e: unknown) => e);
    expect((failure as FeatureNotServedError).feature).toBe('approvals.tags');
    expect(bodies).toEqual([]);
  });

  it('reads no capabilities for a call without it', async () => {
    const { api, seen } = harness([]);
    await api.createApproval({ action: undo.action, continuation: undo.continuation });
    expect(seen).toEqual(['POST /v1/approvals']);
  });
});
