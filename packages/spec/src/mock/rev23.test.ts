/**
 * The mock's rev 23 behaviour in more cases than the scenarios reach: that a self policy never loosens a call for any
 * set of policies, what a person learns of a tool they cannot see, a stated member link that names nobody, how an
 * availability policy reads its lists, and what a mock started as a rev 22 deployment refuses.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';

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
  let n = 0;
  const tool = async (extra: Json = {}, token = tokens.admin): Promise<string> => {
    n += 1;
    const ref = `ext:rev23:${String(n)}`;
    const made = await call(token, 'POST', '/v1/tools', {
      tool_ref: ref,
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
      ...extra,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return ref;
  };
  /** Writes and publishes a policy as `token`, and answers its id. */
  const publish = async (token: string, body: Json): Promise<string> => {
    const made = await call(token, 'POST', '/v1/policies', body);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = String(made.data.id);
    const published = await call(token, 'POST', `/v1/policies/${id}/publish`);
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    return id;
  };
  const onTool = (ref: string, subject: Json, config: Json): Json => ({
    kind: 'tool_invocation',
    subjects: [subject],
    targets: { tools: [ref] },
    config,
  });
  const decide = (token: string, ref: string, args: Json = { n: 1 }) =>
    call(token, 'POST', '/v1/decisions', {
      action: { tool_ref: ref, arguments: args },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
  const control = (body: Json) =>
    mock.app.request('/__mock/control', { method: 'POST', body: JSON.stringify(body) });
  return { mock, tokens, call, tool, publish, onTool, decide, control };
};

const ME = { type: 'user', id: 'user_member' };
const EVERYONE = { type: 'role', id: 'everyone' };
const TIGHTNESS: Readonly<Record<string, number>> = { deny: 0, step_up: 1, allow: 2 };

describe('a self policy', () => {
  it('never loosens a decision and never takes a requirement away, whatever the organisation says', async () => {
    const facts = { n: { path: '.n', type: 'number' } };
    const rule = (then: string, extra: Json = {}): Json => ({
      when: [{ fact: 'n', op: 'gt', value: 0 }],
      then,
      ...extra,
    });
    const approvers = [{ role: 'finance' }];
    // `approvers` on each makes the mock compose the policies, as `tags` alone would not.
    const organisation: readonly (Json | undefined)[] = [
      undefined,
      { mode: 'always_allow', approvers },
      { mode: 'ask', approvers },
      { mode: 'deny', approvers },
      { mode: 'always_allow', rules: [rule('ask', { approvers })] },
      { mode: 'deny', rules: [rule('always_allow')] },
    ];
    const own: readonly Json[] = [
      ...['always_allow', 'ask', 'deny'].map((mode) => ({ mode })),
      ...['always_allow', 'ask', 'deny'].map((then) => ({
        mode: 'always_allow',
        rules: [rule(then)],
      })),
      { mode: 'deny', rules: [rule('always_allow')] },
    ];
    const m = await make();
    let tightened = 0;
    for (const held of organisation)
      for (const mine of own)
        for (const args of [{ n: 1 }, {}]) {
          const ref = await m.tool({ facts });
          if (held !== undefined) await m.publish(m.tokens.admin, m.onTool(ref, EVERYONE, held));
          const read = async (answer: { data: Json }): Promise<Json[]> => {
            const handle = answer.data.approval as Json | undefined;
            if (handle === undefined) return [];
            const { data } = await m.call(
              m.tokens.admin,
              'GET',
              `/v1/approvals/${String(handle.id)}`
            );
            return (data.requirements as Json[] | undefined) ?? [];
          };
          // Another member's call is what this one would get without the self policy.
          const without = await m.decide(m.tokens.creator_user, ref, args);
          const before = await read(without);
          await m.publish(m.tokens.member, m.onTool(ref, ME, mine));
          const withIt = await m.decide(m.tokens.member, ref, args);
          const after = await read(withIt);
          const at = JSON.stringify({ held, mine, args });
          const was = TIGHTNESS[String(without.data.decision)] ?? NaN;
          const is = TIGHTNESS[String(withIt.data.decision)] ?? NaN;
          expect(is, at).toBeLessThanOrEqual(was);
          if (is < was) tightened += 1;
          else expect(withIt.data.policy, at).toEqual(without.data.policy);
          if (is === 1 && was === 1)
            expect(
              after.map((r) => r.approvers),
              at
            ).toEqual(before.map((r) => r.approvers));
        }
    expect(tightened).toBeGreaterThan(10);
  });

  it('applies on every door: a batch, AuthZEN and POST /v1/approvals', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(
      m.tokens.admin,
      m.onTool(ref, EVERYONE, { mode: 'always_allow', approvers: [{ role: 'x' }] })
    );
    const id = await m.publish(m.tokens.member, m.onTool(ref, ME, { mode: 'ask' }));
    const batch = await m.call(m.tokens.member, 'POST', '/v1/decisions/batch', {
      requests: [{ action: { tool_ref: ref, arguments: { n: 1 } } }],
    });
    expect(batch.data.decisions).toMatchObject([{ decision: 'step_up', policy: { id } }]);
    const authzen = await m.call(m.tokens.member, 'POST', '/access/v1/evaluation', {
      subject: { type: 'user', id: 'user_member' },
      action: { name: 'invoke' },
      resource: { type: 'tool', id: ref },
      context: { arguments: { n: 2 } },
    });
    expect(authzen.body.decision).toBe(false);
    const opened = await m.call(m.tokens.member, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: { n: 3 } },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    const read = await m.call(m.tokens.admin, 'GET', `/v1/approvals/${String(opened.data.id)}`);
    expect(read.data.requirements).toMatchObject([{ approvers: [], policies: [{ id }] }]);
  });

  it('that alone asks takes the views and tags of the matching policies of the organisation, and of no other', async () => {
    const m = await make();
    const shown = async (settingOn: boolean, viewed: boolean): Promise<Json> => {
      const ref = await m.tool({ show_arguments_to_approvers: settingOn });
      await m.publish(
        m.tokens.admin,
        m.onTool(ref, EVERYONE, {
          mode: 'always_allow',
          // So that the mock composes the policy where it has no view, as `tags` alone would not.
          approvers: [{ role: 'finance' }],
          tags: ['matched'],
          ...(viewed
            ? { approval_view: { default: 'show', fields: [{ path: '.a', level: 'withhold' }] } }
            : {}),
        })
      );
      // The person holds no such role, so its view and its tags are not for this call.
      await m.publish(
        m.tokens.admin,
        m.onTool(
          ref,
          { type: 'role', id: 'finance' },
          {
            mode: 'always_allow',
            tags: ['unmatched'],
            approval_view: { default: 'withhold', fields: [] },
          }
        )
      );
      const id = await m.publish(m.tokens.member, m.onTool(ref, ME, { mode: 'ask' }));
      const asked = await m.call(m.tokens.member, 'POST', '/v1/approvals', {
        action: { tool_ref: ref, arguments: { a: 1, b: 2 } },
        continuation: { kind: 'langgraph', delivery: 'pull' },
      });
      const { data } = await m.call(
        m.tokens.admin,
        'GET',
        `/v1/approvals/${String(asked.data.id)}`
      );
      expect(data.requirements).toMatchObject([{ approvers: [], policies: [{ id }] }]);
      expect(data.tags).toEqual(['matched']);
      return data;
    };
    // The self policy gives no view: with the setting off, a view of its own would withhold `b` too.
    for (const settingOn of [true, false])
      expect((await shown(settingOn, true)).arguments, String(settingOn)).toEqual({ b: 2 });
    // With no view among them the tool's setting alone decides.
    const all = await shown(true, false);
    expect(all.arguments).toEqual({ a: 1, b: 2 });
    expect(all).not.toHaveProperty('arguments_view');
    expect((await shown(false, false)).arguments_state).toBe('not_enabled');
  });

  it('is in a simulation as its person, and in no other', async () => {
    const m = await make();
    const ref = await m.tool();
    const organisation = await m.publish(
      m.tokens.admin,
      m.onTool(ref, EVERYONE, { mode: 'always_allow' })
    );
    const id = await m.publish(m.tokens.member, m.onTool(ref, ME, { mode: 'deny' }));
    const simulate = async (subject: Json) =>
      (
        await m.call(m.tokens.admin, 'POST', `/v1/policies/${organisation}/simulate`, {
          action: { tool_ref: ref, arguments: {} },
          subject,
        })
      ).data;
    const mine = await simulate(ME);
    expect(mine.decision).toBe('deny');
    expect((mine.considered as Json).policies).toMatchObject([
      { id: organisation, contributed: false },
      { id, authority: 'self', contributed: true },
    ]);
    for (const subject of [
      EVERYONE,
      { type: 'user', id: 'user_creator' },
      { type: 'role', id: 'finance' },
    ]) {
      const other = await simulate(subject);
      expect(other.decision, JSON.stringify(subject)).toBe('allow');
      expect(JSON.stringify(other.considered)).not.toContain(id);
    }
  });

  it('is not what an administrator writes, even for themselves alone', async () => {
    const m = await make();
    const ref = await m.tool();
    const made = await m.call(
      m.tokens.admin,
      'POST',
      '/v1/policies',
      m.onTool(ref, { type: 'user', id: 'user_admin' }, { mode: 'ask', exclude: ['requester'] })
    );
    expect(made.status).toBe(201);
    expect(made.data.authority).toBe('organization');
  });

  it('makes authority one more member to drop from a policy that is read and written back', async () => {
    const m = await make();
    const id = await m.publish(m.tokens.admin, m.onTool(await m.tool(), EVERYONE, { mode: 'ask' }));
    const { data } = await m.call(m.tokens.admin, 'GET', `/v1/policies/${id}`);
    const written = Object.keys(
      ((spec.components as Json).schemas as Record<string, Json>).PolicyWrite?.properties as Json
    );
    const kept = Object.fromEntries(Object.entries(data).filter(([key]) => written.includes(key)));
    expect(data.authority).toBe('organization');
    const put = (body: Json) => m.call(m.tokens.admin, 'PUT', `/v1/policies/${id}`, body);
    const refused = await put({ ...kept, authority: data.authority });
    expect(refused.status).toBe(400);
    expect(String(refused.body.type)).toMatch(/invalid_request$/);
    expect((await put(kept)).status).toBe(200);
  });

  it('says of a tool its person cannot see what it says of one that is not there', async () => {
    const m = await make();
    const facts = { amount: { path: '.amount', type: 'string' } };
    const hidden = await m.tool({ owner_kind: 'principal', facts }, m.tokens.creator_user);
    const config = {
      mode: 'always_allow',
      rules: [{ when: [{ fact: 'amount', op: 'gt', value: 1 }], then: 'ask' }],
    };
    const seen: unknown[] = [];
    for (const ref of [hidden, 'ext:rev23:nowhere']) {
      const made = await m.call(m.tokens.member, 'POST', '/v1/policies', m.onTool(ref, ME, config));
      const read = await m.call(m.tokens.member, 'GET', `/v1/policies/${String(made.data.id)}`);
      expect(read.data.unenforced_targets, ref).toEqual([ref]);
      seen.push([made.status, read.status, Object.keys(read.data)]);
    }
    expect(seen[0]).toEqual(seen[1]);
    // The rule compares a text fact, which is refused only where the tool can be seen.
    const visible = await m.tool({ facts });
    const refused = await m.call(
      m.tokens.member,
      'POST',
      '/v1/policies',
      m.onTool(visible, ME, config)
    );
    expect(refused.status).toBe(400);
  });

  it('is written by no external person', async () => {
    const m = await make();
    const ref = await m.tool();
    const refused = await m.call(
      m.tokens.external_person,
      'POST',
      '/v1/policies',
      m.onTool(ref, { type: 'user', id: 'user_at_the_edge' }, { mode: 'deny' })
    );
    expect(refused.status).toBe(403);
  });
});

describe('what a finished approval keeps', () => {
  it('is masked once, not again on every read', async () => {
    const m = await make();
    const ref = await m.tool();
    const mask = { pattern: '^(.)', replace: '*$1' };
    await m.publish(
      m.tokens.admin,
      m.onTool(ref, EVERYONE, {
        mode: 'ask',
        approval_view: { fields: [{ path: '.a', level: 'mask', mask }] },
      })
    );
    const asked = await m.decide(m.tokens.creator, ref, { a: 'xyz' });
    const id = String((asked.data.approval as Json).id);
    const read = async () => (await m.call(m.tokens.admin, 'GET', `/v1/approvals/${id}`)).data;
    const open = await read();
    await m.call(m.tokens.creator, 'POST', `/v1/approvals/${id}/withdraw`);
    const final = await read();
    expect(open.arguments).toEqual({ a: '*xyz' });
    expect(final.arguments).toEqual(open.arguments);
    expect(final.arguments_view).toEqual(open.arguments_view);
    expect(final.action_digest).toBe(open.action_digest);
    // The original is nowhere in what the mock holds of it.
    expect(m.mock.state.obligations.get(id)?.arguments).toBeUndefined();
  });

  it('is kept by one past its time that nobody had read when the setting was turned off', async () => {
    const m = await make({ expireAfterMs: 1000 });
    const made = await m.call(m.tokens.admin, 'POST', '/v1/tools', {
      tool_ref: 'ext:rev23:late',
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
      show_arguments_to_approvers: true,
    });
    const past = await m.decide(m.tokens.creator, 'ext:rev23:late', { n: 1 });
    m.mock.state.clockOffsetMs = 2000;
    const open = await m.decide(m.tokens.creator, 'ext:rev23:late', { n: 2 });
    await m.call(m.tokens.admin, 'PATCH', `/v1/tools/${String(made.data.id)}`, {
      show_arguments_to_approvers: false,
    });
    const read = async (answer: { data: Json }) =>
      (
        await m.call(
          m.tokens.approver,
          'GET',
          `/v1/approvals/${String((answer.data.approval as Json).id)}`
        )
      ).data;
    expect(await read(past)).toMatchObject({ state: 'expired', arguments: { n: 1 } });
    expect(await read(open)).toMatchObject({ state: 'pending', arguments_state: 'not_enabled' });
  });

  it('is kept of a policy-set proposal too', async () => {
    const m = await make();
    const ref = await m.tool();
    const args = {
      policies: [
        {
          role: 'baseline',
          rationale: 'Because.',
          assessment: {
            side_effect_level: 'write',
            blast_radius: 'one_record',
            reversible: true,
            external_party: false,
            financial: false,
          },
          policy: m.onTool(ref, EVERYONE, { mode: 'ask' }),
        },
      ],
    };
    const opened = await m.call(m.tokens.creator_user, 'POST', '/v1/approvals', {
      action: { tool_ref: 'tool:noblecloak:propose-policy-set', arguments: args },
      continuation: { kind: 'mcp_held', delivery: 'held' },
    });
    const at = `/v1/approvals/${String(opened.data.id)}`;
    const { action_digest: digest } = (await m.call(m.tokens.admin, 'GET', at)).data;
    await m.call(m.tokens.admin, 'POST', `${at}/approve`, { expected_action_digest: digest });
    expect((await m.call(m.tokens.admin, 'GET', at)).data).toMatchObject({
      state: 'consumed',
      arguments: args,
      arguments_state: 'shown',
    });
  });
});

describe('a person known only through their caller', () => {
  const external = async (m: Awaited<ReturnType<typeof make>>, member?: string): Promise<string> =>
    m.mock.issuer.mint({
      sub: 'user_linked',
      org: 'org_mock',
      aud: m.tokens.audience,
      exp: Math.floor(Date.now() / 1000) + 3600,
      principal_kind: 'user',
      scope: 'approvals:resolve',
      external: member === undefined ? {} : { member },
    });

  it('is marked where it is named, matched to the member its caller states, who may not approve for it', async () => {
    const m = await make();
    const ref = await m.tool({ show_arguments_to_approvers: true });
    // The mock knows a member once it has called.
    await m.call(m.tokens.approver, 'GET', '/v1/capabilities');
    for (const [member, match] of [
      ['user_approver', 'member'],
      ['user_nobody', 'none'],
      [undefined, 'none'],
    ] as const) {
      const token = await external(m, member);
      const asked = await m.decide(token, ref, { member: member ?? null });
      const id = String((asked.data.approval as Json).id);
      const read = (await m.call(m.tokens.admin, 'GET', `/v1/approvals/${id}`)).data;
      expect(read.requester, String(member)).toMatchObject({ kind: 'user', external: true });
      expect(read.requester_match, String(member)).toBe(match);
      expect((await m.call(token, 'GET', `/v1/approvals/${id}`)).data).not.toHaveProperty(
        'requester_match'
      );
      const answered = await m.call(m.tokens.approver, 'POST', `/v1/approvals/${id}/approve`, {
        expected_action_digest: read.action_digest,
      });
      expect(answered.status, String(member)).toBe(member === 'user_approver' ? 403 : 200);
    }
  });

  it('is given no email of a member its own approval names, while a member who reads it is', async () => {
    const m = await make();
    const ref = await m.tool();
    const token = await external(m);
    const asked = await m.decide(token, ref);
    const at = `/v1/approvals/${String((asked.data.approval as Json).id)}`;
    const read = async (as: string) => (await m.call(as, 'GET', at)).data;
    // The directory knows the approver once it has called, so waiting_on may name it.
    const { action_digest: digest } = await read(m.tokens.approver);
    const waiting = (await read(token)).waiting_on as Json;
    expect((waiting.principals as Json[]).map((p) => p.id)).toContain('user_approver');
    expect(JSON.stringify(waiting)).not.toContain('@');
    await m.call(m.tokens.approver, 'POST', `${at}/approve`, { expected_action_digest: digest });
    const own = await read(token);
    expect(own.approver).toMatchObject({ id: 'user_approver', kind: 'user' });
    expect(JSON.stringify(own)).not.toContain('user_approver@');
    expect((await read(m.tokens.admin)).approver).toMatchObject({
      email: 'user_approver@example.test',
    });
  });

  it('acts in its records as an external user, resolves nothing and is in no directory', async () => {
    const m = await make();
    const ref = await m.tool();
    const token = await external(m);
    const record = await m.call(token, 'POST', '/v1/records', { tool_ref: ref, decision: 'allow' });
    expect(record.data.actor).toEqual({ id: 'user_linked', kind: 'user', external: true });
    const asked = await m.decide(m.tokens.creator, ref);
    const answered = await m.call(
      token,
      'POST',
      `/v1/approvals/${String((asked.data.approval as Json).id)}/approve`,
      { expected_action_digest: asked.data.action_digest }
    );
    expect(answered.status).toBe(403);
    const listed = await m.call(m.tokens.admin, 'GET', '/v1/principals');
    expect(JSON.stringify(listed.data)).not.toContain('user_linked');
  });
});

describe('approval_unused', () => {
  it('is on a record only for a reader who sees the approval', async () => {
    const m = await make();
    const ref = await m.tool();
    const asked = await m.decide(m.tokens.creator, ref);
    const id = String((asked.data.approval as Json).id);
    const made = await m.call(m.tokens.creator, 'POST', '/v1/records', {
      tool_ref: ref,
      decision: 'step_up',
      approval_id: id,
    });
    await m.call(m.tokens.creator, 'POST', `/v1/approvals/${id}/withdraw`);
    const at = `/v1/records/${String(made.data.id)}`;
    expect((await m.call(m.tokens.admin, 'GET', at)).data.approval_unused).toBe(true);
    expect((await m.call(m.tokens.creator, 'GET', at)).data.approval_unused).toBe(true);
    expect((await m.call(m.tokens.other_service, 'GET', at)).data).not.toHaveProperty(
      'approval_unused'
    );
  });
});

describe('an availability policy', () => {
  const restrict = (m: Awaited<ReturnType<typeof make>>, config: Json) =>
    m.publish(m.tokens.admin, {
      kind: 'availability',
      subjects: [{ type: 'organization' }],
      config: { actions: ['connect'], ...config },
    });
  let n = 0;
  const register = (m: Awaited<ReturnType<typeof make>>, token: string) => {
    n += 1;
    return m.call(token, 'POST', '/v1/connections', {
      name: 'c',
      url: `https://rev23-${String(n)}.test/mcp`,
      transport: 'mcp',
    });
  };

  it('with no providers covers every one, and reads everyone, a role and a user in either list', async () => {
    for (const [config, admin, member] of [
      [{ only: [{ role: 'everyone' }] }, 201, 201],
      [{ except: [{ role: 'everyone' }] }, 403, 403],
      [{ only: [{ role: 'policy_admin' }] }, 201, 403],
      [{ except: [{ role: 'policy_admin' }] }, 403, 201],
      [{ only: [{ user: 'user_member' }] }, 403, 201],
      [{ except: [{ user: 'user_member' }, { role: 'policy_admin' }] }, 403, 403],
    ] as const) {
      const m = await make();
      await restrict(m, config);
      expect((await register(m, m.tokens.admin)).status, JSON.stringify(config)).toBe(admin);
      expect((await register(m, m.tokens.member)).status, JSON.stringify(config)).toBe(member);
    }
  });

  it('of attach alone says nothing of connecting, and a draft or a retired one says nothing at all', async () => {
    const m = await make();
    await restrict(m, { actions: ['attach'], only: [{ role: 'nobody' }] });
    expect((await register(m, m.tokens.member)).status).toBe(201);
    const draft = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'availability',
      subjects: [{ type: 'organization' }],
      config: { actions: ['connect'], only: [{ role: 'nobody' }] },
    });
    expect((await register(m, m.tokens.member)).status).toBe(201);
    await m.call(m.tokens.admin, 'POST', `/v1/policies/${String(draft.data.id)}/publish`);
    expect((await register(m, m.tokens.member)).status).toBe(403);
    await m.call(m.tokens.admin, 'POST', `/v1/policies/${String(draft.data.id)}/retire`);
    expect((await register(m, m.tokens.member)).status).toBe(201);
  });

  it('holds its own organisation alone', async () => {
    const m = await make();
    await restrict(m, { only: [{ role: 'nobody' }] });
    expect((await register(m, m.tokens.other_org)).status).toBe(201);
  });

  it('is 503 only where a role decides: a user it names is let, and one another policy refuses is refused', async () => {
    const m = await make();
    await restrict(m, { only: [{ role: 'finance' }, { user: 'user_member' }] });
    await m.control({ role_lookup_down: true });
    expect((await register(m, m.tokens.member)).status).toBe(201);
    const unknown = await register(m, m.tokens.creator_user);
    expect(unknown.status).toBe(503);
    expect(unknown.body).toMatchObject({ reason: 'role_lookup', retry_after_seconds: 5 });
    await restrict(m, { except: [{ user: 'user_creator' }] });
    expect((await register(m, m.tokens.creator_user)).status).toBe(403);
    await m.control({ reset: true });
    await m.control({ role_lookup_down: false });
    expect((await register(m, m.tokens.creator_user)).status).toBe(403);
  });
});

describe('a mock started as a rev 22 deployment', () => {
  const rev22 = {
    argumentsKept: false,
    selfTightening: false,
    availability: false,
    rev23Members: false,
  } as const;

  it('takes none of the new forms and sets none of the new members', async () => {
    const m = await make(rev22);
    const ref = await m.tool();
    const mine = await m.call(
      m.tokens.member,
      'POST',
      '/v1/policies',
      m.onTool(ref, ME, { mode: 'deny' })
    );
    expect(mine.status).toBe(403);
    const asked = await m.call(m.tokens.member, 'GET', '/v1/policies?authority=self');
    expect(asked.status).toBe(400);
    const kind = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'availability',
      subjects: [{ type: 'organization' }],
      config: { actions: ['connect'], only: [{ role: 'finance' }] },
    });
    expect(kind.status).toBe(422);
    expect(kind.body.member).toBe('kind');
    const made = await m.call(
      m.tokens.admin,
      'POST',
      '/v1/policies',
      m.onTool(ref, EVERYONE, { mode: 'ask' })
    );
    expect(made.data).not.toHaveProperty('authority');
    const connection = await m.call(m.tokens.admin, 'POST', '/v1/connections', {
      name: 'c',
      url: 'https://rev22.test/mcp',
      transport: 'mcp',
    });
    expect(connection.data).not.toHaveProperty('provider_ref');
    const { features } = (await m.call(m.tokens.admin, 'GET', '/v1/capabilities')).data;
    for (const feature of [
      'approvals.arguments_kept',
      'policies.self_tightening',
      'policies.availability',
    ])
      expect(features).not.toContain(feature);
  });

  it('refuses an unknown authority where the feature is served', async () => {
    const m = await make();
    const asked = await m.call(m.tokens.member, 'GET', '/v1/policies?authority=team');
    expect(asked.status).toBe(400);
  });
});
