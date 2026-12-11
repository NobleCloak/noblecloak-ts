/**
 * The mock's rev 21 approval tags (`approvals.tags`): caller tags on every representation, policy and rule tags merged
 * before them, the cap, the join and the conflict, validation, the `tag` filter of the list and the stream, AuthZEN's
 * `context.noblecloak.tags`, identity, and a deployment without the feature (`MockOptions.tags: false`).
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';
import { without } from './store.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;
const FEATURE = 'approvals.tags';
const ALLOW_TOOL = 'mcp:tracker:search';

const make = async (options: Partial<MockOptions> = {}) => {
  const mock: Mock = await createMock({ control: true, spec, ...options });
  const tokens = await mock.tokens();
  const call = async (
    token: string,
    method: string,
    path: string,
    body?: unknown
  ): Promise<{ status: number; body: Json }> => {
    const response = await mock.app.request(path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as Json };
  };
  const data = (answer: { body: Json }): Json => answer.body.data as Json;
  let n = 0;
  /** Registers an organisation-owned external tool that declares the fact `amount`; returns its reference. */
  const tool = async (): Promise<string> => {
    n += 1;
    const ref = `ext:rev21:${String(n)}`;
    const answer = await call(tokens.admin, 'POST', '/v1/tools', {
      tool_ref: ref,
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
      facts: { amount: { path: '.amount', type: 'number' } },
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    return ref;
  };
  const policy = (ref: string, config: Json): Json => ({
    kind: 'tool_invocation',
    subjects: [{ type: 'organization' }],
    targets: { tools: [ref] },
    config,
  });
  const publish = async (body: Json): Promise<string> => {
    const created = await call(tokens.admin, 'POST', '/v1/policies', body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = String(data(created).id);
    const published = await call(tokens.admin, 'POST', `/v1/policies/${id}/publish`);
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    return id;
  };
  const decide = (ref: string, args: Json, extra: Json = {}, token = tokens.creator_user) =>
    call(token, 'POST', '/v1/decisions', {
      action: { tool_ref: ref, arguments: args },
      continuation: { kind: 'langgraph', delivery: 'pull' },
      ...extra,
    });
  const create = (ref: string, args: Json, extra: Json = {}, token = tokens.creator_user) =>
    call(token, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: args },
      continuation: { kind: 'langgraph', delivery: 'pull' },
      ...extra,
    });
  const read = async (id: string, token = tokens.creator_user): Promise<Json> =>
    data(await call(token, 'GET', `/v1/approvals/${id}`));
  const list = async (query: string, token = tokens.creator_user): Promise<Json[]> => {
    const answer = await call(token, 'GET', `/v1/approvals${query}`);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer.body.data as Json[];
  };
  /**
   * Opens the stream at `query` as `token`, runs `act`, and returns every event delivered until the stream has been
   * quiet for 60 ms.
   */
  const events = async (
    query: string,
    act: () => Promise<unknown>,
    token = tokens.creator_user
  ): Promise<Json[]> => {
    const response = await mock.app.request(`/v1/approvals/stream${query}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    await act();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const next = await Promise.race([
          reader.read(),
          new Promise<'quiet'>((resolve) => {
            setTimeout(() => {
              resolve('quiet');
            }, 60);
          }),
        ]);
        if (next === 'quiet' || next.done) break;
        buffer += decoder.decode(next.value);
      }
    } finally {
      await reader.cancel();
    }
    return buffer
      .split('\n\n')
      .map((frame) => frame.split('\n').find((l) => l.startsWith('data: ')))
      .filter((line): line is string => line !== undefined)
      .map((line) => JSON.parse(line.slice(6)) as Json);
  };
  return {
    mock,
    tokens,
    call,
    data,
    tool,
    policy,
    publish,
    decide,
    create,
    read,
    list,
    events,
  };
};

const tagsOf = (approval: Json): unknown => approval.tags;

describe('the mock, rev 21: approval tags', () => {
  it('advertises approvals.tags wherever it serves approvals, and not with the option off', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const m = await make({ deployment });
      const caps = m.data(await m.call(m.tokens.creator_user, 'GET', '/v1/capabilities'));
      expect(caps.features, deployment).toContain(FEATURE);
    }
    const hosted = await make();
    const forms = configMembers(
      hosted.data(await hosted.call(hosted.tokens.admin, 'GET', '/v1/capabilities'))
    );
    expect(forms).toContain('tags');
    const off = await make({ tags: false });
    const caps = off.data(await off.call(off.tokens.creator_user, 'GET', '/v1/capabilities'));
    expect(caps.features).not.toContain(FEATURE);
    expect(configMembers(caps)).not.toContain('tags');
    const noApprovals = await make({ advertise: ['policies'] });
    const without = noApprovals.data(
      await noApprovals.call(noApprovals.tokens.creator_user, 'GET', '/v1/capabilities')
    );
    expect(without.features).not.toContain(FEATURE);
  });

  it("puts a caller's tags on the approval: the single read, the list row and the stream event", async () => {
    const m = await make();
    const ref = await m.tool();
    const opened = await m.create(ref, { n: 1 }, { tags: ['billing', 'eu'] });
    expect(opened.status).toBe(201);
    const id = String(m.data(opened).id);
    expect(tagsOf(await m.read(id))).toEqual(['billing', 'eu']);
    const row = (await m.list('')).find((r) => r.id === id);
    expect(row && tagsOf(row)).toEqual(['billing', 'eu']);
    const digest = String((await m.read(id)).action_digest);
    const delivered = await m.events('', () =>
      m.call(m.tokens.approver, 'POST', `/v1/approvals/${id}/approve`, {
        expected_action_digest: digest,
      })
    );
    const event = delivered.find((e) => e.id === id);
    expect(event && tagsOf(event)).toEqual(['billing', 'eu']);
  });

  it('gives every approval a tags array, empty when no one tagged it', async () => {
    const m = await make();
    const ref = await m.tool();
    const id = String(m.data(await m.create(ref, { n: 2 })).id);
    expect(tagsOf(await m.read(id))).toEqual([]);
  });

  it('merges policy tags, then the rule that decided, then the caller, each once', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(
      m.policy(ref, {
        mode: 'always_allow',
        tags: ['finance'],
        rules: [
          { when: [{ fact: 'amount', op: 'gt', value: 10 }], then: 'ask', tags: ['refunds'] },
        ],
      })
    );
    const answer = await m.decide(ref, { amount: 50 }, { tags: ['eu', 'finance'] });
    expect(m.data(answer).decision).toBe('step_up');
    const id = String((m.data(answer).approval as Json).id);
    expect(tagsOf(await m.read(id))).toEqual(['finance', 'refunds', 'eu']);
  });

  it('keeps the earliest 8 over the cap, so policy tags win and the call is not refused', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(m.policy(ref, { mode: 'ask', tags: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] }));
    const decided = await m.decide(ref, { n: 3 }, { tags: ['c1', 'c2', 'c3', 'c4'] });
    expect(decided.status).toBe(200);
    const id = String((m.data(decided).approval as Json).id);
    expect(tagsOf(await m.read(id))).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'c1', 'c2']);
    const other = await m.tool();
    await m.publish(m.policy(other, { mode: 'ask', tags: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] }));
    const created = await m.create(other, { n: 3 }, { tags: ['c1', 'c2', 'c3', 'c4'] });
    expect(created.status).toBe(201);
    expect(tagsOf(await m.read(String(m.data(created).id)))).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
      'p6',
      'c1',
      'c2',
    ]);
  });

  it('adds a join’s caller tags once, with one approval.updated, and a repeat changes nothing', async () => {
    const m = await make();
    const ref = await m.tool();
    const first = await m.decide(ref, { n: 4 }, { tags: ['early'] });
    const id = String((m.data(first).approval as Json).id);
    const joined = await m.events('', async () => {
      const again = await m.decide(ref, { n: 4 }, { tags: ['late'] });
      expect((m.data(again).approval as Json).created).toBe(false);
    });
    expect(joined.filter((e) => e.id === id)).toHaveLength(1);
    expect(tagsOf(await m.read(id))).toEqual(['early', 'late']);
    const repeated = await m.events('', () => m.decide(ref, { n: 4 }, { tags: ['late'] }));
    expect(repeated.filter((e) => e.id === id)).toHaveLength(0);
    expect(tagsOf(await m.read(id))).toEqual(['early', 'late']);
  });

  it('merges nothing on a continuation_conflict', async () => {
    const m = await make();
    const ref = await m.tool();
    const id = String(m.data(await m.create(ref, { n: 5 }, { tags: ['first'] })).id);
    const conflict = await m.call(m.tokens.creator_user, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: { n: 5 } },
      continuation: { kind: 'adk', delivery: 'pull' },
      tags: ['second'],
    });
    expect(conflict.status).toBe(409);
    expect(tagsOf(await m.read(id))).toEqual(['first']);
  });

  it('refuses invalid caller tags with 400 naming the member', async () => {
    const m = await make();
    const ref = await m.tool();
    const bad = await m.create(ref, { n: 6 }, { tags: ['Bad'] });
    expect(bad.status).toBe(400);
    expect(String(bad.body.type)).toMatch(/invalid_request$/);
    expect(String(bad.body.detail)).toContain('tags[0]');
    const third = await m.decide(ref, { n: 6 }, { tags: ['ok', 'fine', '-no'] });
    expect(third.status).toBe(400);
    expect(String(third.body.detail)).toContain('tags[2]');
    const nine = await m.create(
      ref,
      { n: 6 },
      { tags: Array.from({ length: 9 }, (_, i) => `t${String(i)}`) }
    );
    expect(nine.status).toBe(400);
    const notArray = await m.create(ref, { n: 6 }, { tags: 'billing' });
    expect(notArray.status).toBe(400);
    const batch = await m.call(m.tokens.creator_user, 'POST', '/v1/decisions/batch', {
      requests: [{ action: { tool_ref: ref, arguments: { n: 6 } }, tags: ['ok', 'NO'] }],
    });
    expect(batch.status).toBe(400);
    expect(String(batch.body.detail)).toContain('requests[0].tags[1]');
  });

  it('filters the list by any of the tags named, ANDed with state; no match is empty; a malformed filter is 400', async () => {
    const m = await make();
    const ref = await m.tool();
    const billing = String(m.data(await m.create(ref, { n: 7 }, { tags: ['billing'] })).id);
    const ops = String(m.data(await m.create(ref, { n: 8 }, { tags: ['ops', 'eu'] })).id);
    const plain = String(m.data(await m.create(ref, { n: 9 })).id);
    const either = (await m.list('?tag=billing,ops')).map((r) => r.id);
    expect(either).toContain(billing);
    expect(either).toContain(ops);
    expect(either).not.toContain(plain);
    expect(await m.list('?tag=zzz')).toEqual([]);
    expect((await m.list('?tag=eu&state=pending')).map((r) => r.id)).toEqual([ops]);
    expect(await m.list('?tag=eu&state=approved')).toEqual([]);
    for (const query of [
      '?tag=',
      '?tag=BAD',
      `?tag=${Array.from({ length: 9 }, (_, i) => `t${String(i)}`).join(',')}`,
      '?tag=a,,b',
    ]) {
      const answer = await m.call(m.tokens.creator_user, 'GET', `/v1/approvals${query}`);
      expect(answer.status, query).toBe(400);
      expect(String(answer.body.type), query).toMatch(/invalid_request$/);
    }
  });

  it('filters the stream by tag, and refuses a malformed one', async () => {
    const m = await make();
    const ref = await m.tool();
    const tagged = String(m.data(await m.create(ref, { n: 10 }, { tags: ['billing'] })).id);
    const plain = String(m.data(await m.create(ref, { n: 11 })).id);
    const delivered = await m.events('?tag=billing,ops', async () => {
      await m.call(m.tokens.creator_user, 'POST', `/v1/approvals/${tagged}/withdraw`);
      await m.call(m.tokens.creator_user, 'POST', `/v1/approvals/${plain}/withdraw`);
    });
    expect(delivered.map((e) => e.id)).toEqual([tagged]);
    const refused = await m.mock.app.request('/v1/approvals/stream?tag=', {
      headers: { authorization: `Bearer ${m.tokens.creator_user}` },
    });
    expect(refused.status).toBe(400);
  });

  it('opens an approval with the decision’s tags on a step_up, and stores nothing on an allow, single or batch', async () => {
    const m = await make();
    const ref = await m.tool();
    const stepped = await m.decide(ref, { n: 12 }, { tags: ['eu'] });
    expect(m.data(stepped).decision).toBe('step_up');
    expect(tagsOf(await m.read(String((m.data(stepped).approval as Json).id)))).toEqual(['eu']);
    const before = (await m.list('')).length;
    const allowed = await m.call(m.tokens.creator_user, 'POST', '/v1/decisions', {
      action: { tool_ref: ALLOW_TOOL, arguments: { q: 'x' } },
      tags: ['eu'],
    });
    expect(m.data(allowed).decision).toBe('allow');
    expect(m.data(allowed).approval).toBeUndefined();
    const batch = await m.call(m.tokens.creator_user, 'POST', '/v1/decisions/batch', {
      requests: [
        { action: { tool_ref: ALLOW_TOOL, arguments: { q: 'y' } }, tags: ['eu'] },
        { action: { tool_ref: ref, arguments: { n: 13 } }, tags: ['batch'] },
      ],
    });
    expect(batch.status).toBe(200);
    const [allow, step] = m.data(batch).decisions as Json[];
    expect(allow?.decision).toBe('allow');
    expect(step?.decision).toBe('step_up');
    expect(tagsOf(await m.read(String((step?.approval as Json).id)))).toEqual(['batch']);
    expect((await m.list('')).length).toBe(before + 1);
    expect(await m.list('?tag=eu')).toHaveLength(1);
  });

  it('reads AuthZEN context.noblecloak.tags on a step-up, and ignores it without the feature', async () => {
    const m = await make();
    const ref = await m.tool();
    const request = (args: Json, tags: unknown): Json => ({
      subject: { type: 'user', id: 'ignored' },
      action: { name: 'invoke' },
      resource: { type: 'tool', id: ref },
      context: { arguments: args, noblecloak: { tags } },
    });
    const answer = await m.call(
      m.tokens.creator_user,
      'POST',
      '/access/v1/evaluation',
      request({ n: 14 }, ['eu'])
    );
    expect(answer.status).toBe(200);
    const decision = (answer.body.context as Json).noblecloak as Json;
    expect(decision.decision).toBe('step_up');
    expect(tagsOf(await m.read(String((decision.approval as Json).id)))).toEqual(['eu']);
    const bad = await m.call(
      m.tokens.creator_user,
      'POST',
      '/access/v1/evaluation',
      request({ n: 15 }, ['Bad'])
    );
    expect(bad.status).toBe(400);
    expect(String(bad.body.detail)).toContain('context.noblecloak.tags[0]');

    const off = await make({ tags: false });
    const offRef = await off.tool();
    const offRequest = { ...request({ n: 14 }, ['eu']), resource: { type: 'tool', id: offRef } };
    const plain = await off.call(off.tokens.creator_user, 'POST', '/access/v1/evaluation', {
      ...offRequest,
      context: { arguments: { n: 14 } },
    });
    const tagged = await off.call(
      off.tokens.creator_user,
      'POST',
      '/access/v1/evaluation',
      offRequest
    );
    expect(tagged.status).toBe(200);
    const plainDecision = (plain.body.context as Json).noblecloak as Json;
    const taggedDecision = (tagged.body.context as Json).noblecloak as Json;
    expect(taggedDecision.decision).toBe(plainDecision.decision);
    expect(taggedDecision.action_digest).toBe(plainDecision.action_digest);
    expect((taggedDecision.approval as Json).id).toBe((plainDecision.approval as Json).id);
    expect(await off.read(String((taggedDecision.approval as Json).id))).not.toHaveProperty('tags');
  });

  it('keeps tags out of identity, the digest, the Resumption and the records', async () => {
    const resumption = async (tags: readonly string[] | undefined) => {
      const m = await make();
      const ref = 'ext:rev21:1';
      expect(await m.tool()).toBe(ref);
      const answer = await m.decide(ref, { n: 16 }, tags === undefined ? {} : { tags });
      const id = String((m.data(answer).approval as Json).id);
      const digest = String(m.data(answer).action_digest);
      // The same call with other tags joins the same approval.
      const joined = await m.decide(ref, { n: 16 }, { tags: ['other'] });
      expect((m.data(joined).approval as Json).id).toBe(id);
      expect(m.data(joined).action_digest).toBe(digest);
      const approved = await m.call(m.tokens.approver, 'POST', `/v1/approvals/${id}/approve`, {
        expected_action_digest: digest,
      });
      expect(approved.status).toBe(200);
      const read = m.data(
        await m.call(m.tokens.creator_user, 'GET', `/v1/approvals/${id}/resumption`)
      );
      const consumed = await m.call(m.tokens.creator_user, 'POST', `/v1/approvals/${id}/consume`, {
        resume_token: read.resume_token,
        action: { tool_ref: ref, arguments: { n: 16 } },
      });
      expect(consumed.status).toBe(200);
      const records = await m.call(m.tokens.admin, 'GET', '/v1/records');
      expect(JSON.stringify(records.body)).not.toContain('"tags"');
      const rest = without(
        read,
        'approval_id',
        'resolved_at',
        'expires_at',
        'signature',
        'resume_token'
      );
      return { digest, rest };
    };
    const tagged = await resumption(['billing', 'eu']);
    const untagged = await resumption(undefined);
    expect(tagged.digest).toBe(untagged.digest);
    expect(tagged.rest).toEqual(untagged.rest);
    expect(JSON.stringify(tagged.rest)).not.toContain('billing');
  });
});

/** `Capabilities.policy_forms.tool_invocation.config_members`. */
function configMembers(caps: Json): readonly string[] {
  const forms = caps.policy_forms as Json | undefined;
  return ((forms?.tool_invocation as Json | undefined)?.config_members ?? []) as string[];
}

describe('the mock, rev 21: a deployment without approvals.tags', () => {
  it('refuses a tags member and the tag parameter with 400, a policy tags member with 422, and sets no tags', async () => {
    const m = await make({ tags: false });
    const ref = await m.tool();
    const body = await m.create(ref, { n: 1 }, { tags: ['eu'] });
    expect(body.status).toBe(400);
    expect(String(body.body.type)).toMatch(/invalid_request$/);
    const decision = await m.decide(ref, { n: 1 }, { tags: [] });
    expect(decision.status).toBe(400);
    const batch = await m.call(m.tokens.creator_user, 'POST', '/v1/decisions/batch', {
      requests: [{ action: { tool_ref: ref, arguments: { n: 1 } }, tags: ['eu'] }],
    });
    expect(batch.status).toBe(400);
    for (const query of ['?tag=', '?tag=eu']) {
      const listed = await m.call(m.tokens.creator_user, 'GET', `/v1/approvals${query}`);
      expect(listed.status, query).toBe(400);
      const streamed = await m.mock.app.request(`/v1/approvals/stream${query}`, {
        headers: { authorization: `Bearer ${m.tokens.creator_user}` },
      });
      expect(streamed.status, query).toBe(400);
    }
    for (const [config, member] of [
      [{ mode: 'ask', tags: ['finance'] }, 'config.tags'],
      [
        {
          mode: 'ask',
          rules: [{ when: [{ fact: 'amount', op: 'gt', value: 1 }], then: 'ask', tags: ['r'] }],
        },
        'config.rules[0].tags',
      ],
    ] as const) {
      const written = await m.call(m.tokens.admin, 'POST', '/v1/policies', m.policy(ref, config));
      expect(written.status, member).toBe(422);
      expect(String(written.body.type)).toMatch(/unsupported_policy_form$/);
      expect(written.body.member).toBe(member);
    }
    const id = String(m.data(await m.create(ref, { n: 2 })).id);
    expect(await m.read(id)).not.toHaveProperty('tags');
    expect((await m.list('')).every((r) => !('tags' in r))).toBe(true);
  });
});

describe('the mock, rev 21: policy tags on the other kinds', () => {
  it('refuses tags on an approval_routing config as an unknown member (400)', async () => {
    const m = await make();
    const written = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'approval_routing',
      subjects: [{ type: 'organization' }],
      targets: { tools: 'all' },
      config: { org_admin_break_glass: true, tags: ['x'] },
    });
    expect(written.status).toBe(400);
    expect(String(written.body.type)).toMatch(/invalid_request$/);
  });
});
