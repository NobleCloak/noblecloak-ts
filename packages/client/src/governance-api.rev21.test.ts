import { describe, expect, expectTypeOf, it } from 'vitest';

import { FeatureNotServedError } from './index.js';
import { GovernanceApi } from './governance-api.js';
import type { components } from './schema.js';

type Schemas = components['schemas'];

const META = { request_id: 'r1', deployment: 'hosted' };
const ok = (data: unknown, extra: Record<string, unknown> = {}): Response =>
  Response.json({ data, meta: { ...META, ...extra } });

interface Seen {
  readonly method: string;
  readonly url: URL;
  readonly body: unknown;
}

function harness(features: readonly string[], capabilitiesStatus = 200) {
  const seen: Seen[] = [];
  const api = new GovernanceApi({
    baseUrl: 'https://govern.test',
    getToken: () => 'tok',
    fetch: async (input) => {
      const request = input as Request;
      const text = await request.clone().text();
      const url = new URL(request.url);
      seen.push({
        method: request.method,
        url,
        body: text === '' ? undefined : (JSON.parse(text) as unknown),
      });
      if (url.pathname === '/v1/capabilities') {
        return capabilitiesStatus === 200
          ? ok({ features })
          : Response.json(
              { type: 'https://govern.test/problems/forbidden', status: capabilitiesStatus },
              { status: capabilitiesStatus }
            );
      }
      if (url.pathname === '/v1/approvals' && request.method === 'GET') return ok([]);
      return ok({});
    },
  });
  return { api, seen };
}

const action = { tool_ref: 't', arg_digest: 'd' };

describe('FeatureNotServedError (contract rev 21)', () => {
  it('refuses decide with tags on a deployment without approvals.tags, sending only the capabilities read', async () => {
    const { api, seen } = harness([]);
    const failure: unknown = await api.decide({ action, tags: ['eu'] }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(FeatureNotServedError);
    expect((failure as FeatureNotServedError).feature).toBe('approvals.tags');
    expect((failure as FeatureNotServedError).name).toBe('FeatureNotServedError');
    expect(seen.map((s) => `${s.method} ${s.url.pathname}`)).toEqual(['GET /v1/capabilities']);
  });

  it('sends tags in the decide body where approvals.tags is listed', async () => {
    const { api, seen } = harness(['approvals.tags']);
    await api.decide({ action, tags: ['eu'] });
    const post = seen.find((s) => s.method === 'POST');
    expect(post?.url.pathname).toBe('/v1/decisions');
    expect(post?.body).toMatchObject({ tags: ['eu'] });
  });

  it('refuses createApproval with tags on a deployment without the feature', async () => {
    const { api, seen } = harness([]);
    const failure: unknown = await api
      .createApproval({ action, continuation: { kind: 'webhook', delivery: 'pull' }, tags: ['eu'] })
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(FeatureNotServedError);
    expect(seen.every((s) => s.url.pathname === '/v1/capabilities')).toBe(true);
  });

  it('never reads capabilities for a call without tags, or with an empty tags array', async () => {
    const { api, seen } = harness([]);
    await api.decide({ action });
    await api.decide({ action, tags: [] });
    await api.listApprovals('pending');
    await api.listApprovals('pending', undefined, { tags: [] });
    expect(seen.some((s) => s.url.pathname === '/v1/capabilities')).toBe(false);
  });

  it('sends no tags member for an empty array, on decide and createApproval, and no tag parameter on the list', async () => {
    const { api, seen } = harness([]);
    await api.decide({ action, tags: [] });
    await api.createApproval({
      action,
      continuation: { kind: 'webhook', delivery: 'pull' },
      tags: [],
    });
    await api.listApprovals('pending', undefined, { tags: [] });
    const posts = seen.filter((s) => s.method === 'POST');
    expect(posts.map((s) => s.url.pathname)).toEqual(['/v1/decisions', '/v1/approvals']);
    for (const post of posts) {
      expect(Object.keys(post.body as object), post.url.pathname).not.toContain('tags');
    }
    const list = seen.find((s) => s.url.pathname === '/v1/approvals' && s.method === 'GET');
    expect(list?.url.searchParams.has('tag')).toBe(false);
  });

  it('sends tag=a,b on listApprovals where the feature is listed', async () => {
    const { api, seen } = harness(['approvals.tags']);
    await api.listApprovals('pending', undefined, { tags: ['a', 'b'] });
    const list = seen.find((s) => s.url.pathname === '/v1/approvals');
    expect(list?.url.searchParams.get('tag')).toBe('a,b');
    expect(list?.url.searchParams.get('created_by')).toBe('me');
  });

  it('refuses listApprovals with tags where the feature is not listed', async () => {
    const { api, seen } = harness([]);
    const failure: unknown = await api
      .listApprovals('pending', undefined, { tags: ['a'] })
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(FeatureNotServedError);
    expect(seen.map((s) => s.url.pathname)).toEqual(['/v1/capabilities']);
  });

  it('reads capabilities once across tagged calls', async () => {
    const { api, seen } = harness(['approvals.tags']);
    await api.decide({ action, tags: ['a'] });
    await api.listApprovals('pending', undefined, { tags: ['b'] });
    expect(seen.filter((s) => s.url.pathname === '/v1/capabilities')).toHaveLength(1);
  });

  it('does not cache an unreadable capabilities answer: the problem is returned and the next call reads again', async () => {
    const { api, seen } = harness([], 403);
    const answer = await api.decide({ action, tags: ['a'] });
    expect(answer.ok).toBe(false);
    await api.decide({ action, tags: ['a'] });
    expect(seen.filter((s) => s.url.pathname === '/v1/capabilities')).toHaveLength(2);
    expect(seen.some((s) => s.url.pathname === '/v1/decisions')).toBe(false);
  });

  it('types the rev 21 members', () => {
    expectTypeOf<Schemas['Approval']['tags']>().toEqualTypeOf<string[] | undefined>();
    expectTypeOf<Schemas['Approval']['tool_display_name']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<Schemas['NamedPrincipalRef']['email']>().toEqualTypeOf<string | undefined>();
  });
});
