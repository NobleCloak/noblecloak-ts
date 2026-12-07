/**
 * The mock's rev 19 behaviour: a requirement met by N distinct approvers (`approvals_needed` on a policy and on a rule,
 * served under `approvals.quorum`): the write-time checks and the 422 of a deployment without the feature, the count a
 * requirement takes from the policy or the rule, the requirement's identity with the count, partial approves, the
 * answer a principal has already given (approve and deny), break-glass as one answer, `eligible_count`, and the breaks.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';
import type { Break } from './breaks.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;

const make = async (options: Partial<MockOptions> = {}) => {
  const mock: Mock = await createMock({ control: true, spec, ...options });
  const tokens = await mock.tokens();
  const exp = Math.floor(Date.now() / 1000) + 3600;
  /** A user of the organisation holding `roles`, with the resolve scope. */
  const userWith = (sub: string, roles: readonly string[]): Promise<string> =>
    mock.issuer.mint({
      sub,
      org: 'org_mock',
      aud: mock.config.audience,
      exp,
      principal_kind: 'user',
      scope: ['approvals:resolve', ...roles.map((r) => `role:${r}`)].join(' '),
    } as never);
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
  /** Registers an organisation-owned tool that declares the fact `amount`; returns its reference. */
  const tool = async (): Promise<string> => {
    n += 1;
    const ref = `ext:rev19:${String(n)}`;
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
  const policy = (ref: string, config: Json, subject: Json = { type: 'organization' }): Json => ({
    kind: 'tool_invocation',
    subjects: [subject],
    targets: { tools: [ref] },
    config,
  });
  const write = (body: Json) => call(tokens.admin, 'POST', '/v1/policies', body);
  const publish = async (body: Json): Promise<string> => {
    const created = await write(body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = String(data(created).id);
    const published = await call(tokens.admin, 'POST', `/v1/policies/${id}/publish`);
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    return id;
  };
  const decide = (ref: string, args: Json, token = tokens.creator_user) =>
    call(token, 'POST', '/v1/decisions', {
      action: { tool_ref: ref, arguments: args },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
  const open = async (ref: string, args: Json, token = tokens.creator_user) => {
    const answer = await decide(ref, args, token);
    expect(data(answer).decision, JSON.stringify(answer.body)).toBe('step_up');
    return {
      id: String((data(answer).approval as Json).id),
      digest: String(data(answer).action_digest),
    };
  };
  const approve = (token: string, approval: { id: string; digest: string }) =>
    call(token, 'POST', `/v1/approvals/${approval.id}/approve`, {
      expected_action_digest: approval.digest,
    });
  const deny = (token: string, approval: { id: string; digest: string }) =>
    call(token, 'POST', `/v1/approvals/${approval.id}/deny`, {
      expected_action_digest: approval.digest,
    });
  const read = async (token: string, id: string): Promise<Json> =>
    data(await call(token, 'GET', `/v1/approvals/${id}`));
  const requirements = async (approval: { id: string }): Promise<Json[]> =>
    (await read(tokens.creator_user, approval.id)).requirements as Json[];
  /** The one requirement of an approval, or a failure when it carries another number. */
  const requirement = async (approval: { id: string }): Promise<Json> => {
    const list = await requirements(approval);
    const [only] = list;
    if (only === undefined || list.length !== 1)
      throw new Error(`expected one requirement, got ${String(list.length)}`);
    return only;
  };
  return {
    mock,
    tokens,
    userWith,
    call,
    data,
    tool,
    policy,
    write,
    publish,
    decide,
    open,
    approve,
    deny,
    read,
    requirements,
    requirement,
  };
};

const ROLE = { role: 'committee' };

describe('the mock, rev 19: the feature and the form', () => {
  it('advertises approvals.quorum and approvals_needed where it keeps requirements, and not without them or with quorum off', async () => {
    const hosted = await make();
    const caps = hosted.data(await hosted.call(hosted.tokens.creator, 'GET', '/v1/capabilities'));
    expect(caps.features).toContain('approvals.quorum');
    expect(
      (caps.policy_forms as { tool_invocation: { config_members: string[] } }).tool_invocation
        .config_members
    ).toContain('approvals_needed');

    const off = await make({ quorum: false });
    const offCaps = off.data(await off.call(off.tokens.creator, 'GET', '/v1/capabilities'));
    expect(offCaps.features).toContain('approvals.requirements');
    expect(offCaps.features).not.toContain('approvals.quorum');
    expect(
      (offCaps.policy_forms as { tool_invocation: { config_members: string[] } }).tool_invocation
        .config_members
    ).not.toContain('approvals_needed');

    const edge = await make({ deployment: 'edge' });
    const edgeCaps = edge.data(await edge.call(edge.tokens.creator, 'GET', '/v1/capabilities'));
    expect(edgeCaps.features).not.toContain('approvals.quorum');
  });

  it('without the feature, refuses approvals_needed on a policy and on a rule with 422 naming the member, and writes needed 1', async () => {
    const m = await make({ quorum: false });
    const ref = await m.tool();
    const onPolicy = await m.write(
      m.policy(ref, { mode: 'ask', approvers: [ROLE], approvals_needed: 2 })
    );
    expect(onPolicy.status).toBe(422);
    expect(onPolicy.body.member).toBe('config.approvals_needed');
    const onRule = await m.write(
      m.policy(ref, {
        mode: 'ask',
        rules: [
          {
            when: [{ fact: 'amount', op: 'gt', value: 1 }],
            then: 'ask',
            approvers: [ROLE],
            approvals_needed: 2,
          },
        ],
      })
    );
    expect(onRule.status).toBe(422);
    expect(onRule.body.member).toBe('config.rules[0].approvals_needed');
    await m.publish(m.policy(ref, { mode: 'ask', approvers: [ROLE] }));
    const approval = await m.open(ref, { amount: 5 });
    expect(await m.requirements(approval)).toMatchObject([{ needed: 1 }]);
  });

  it('refuses a count outside 1 to 10 and a count on a rule that does not ask as 400, and accepts a rule count with or without the rule approvers', async () => {
    const m = await make();
    const ref = await m.tool();
    for (const count of [0, 11, 1.5, '2'])
      expect(
        (await m.write(m.policy(ref, { mode: 'ask', approvers: [ROLE], approvals_needed: count })))
          .status,
        String(count)
      ).toBe(400);
    expect(
      (await m.write(m.policy(ref, { mode: 'ask', approvers: [ROLE], approvals_needed: 10 })))
        .status
    ).toBe(201);
    const when = [{ fact: 'amount', op: 'gt', value: 1 }];
    const rule = (extra: Json) =>
      m.write(m.policy(ref, { mode: 'ask', rules: [{ when, then: 'ask', ...extra }] }));
    // A rule's count is legal with or without the rule's own approvers.
    expect((await rule({ approvals_needed: 2 })).status).toBe(201);
    expect((await rule({ approvers: [ROLE], approvals_needed: 2 })).status).toBe(201);
    // And only an `ask` rule has either.
    for (const then of ['deny', 'always_allow'])
      expect(
        (
          await m.write(
            m.policy(ref, {
              mode: 'ask',
              rules: [{ when, then, approvers: [ROLE], approvals_needed: 2 }],
            })
          )
        ).status,
        then
      ).toBe(400);
  });
});

describe('the mock, rev 19: write-time refusal of a count the named users cannot meet', () => {
  const users = (...names: string[]): Json[] => names.map((user) => ({ user }));

  it('refuses it on a policy and on a rule with 400 invalid_request naming the member, counting a user once', async () => {
    const m = await make();
    const ref = await m.tool();
    const tooMany = await m.write(
      m.policy(ref, { mode: 'ask', approvers: users('a', 'b'), approvals_needed: 3 })
    );
    expect(tooMany.status).toBe(400);
    expect(String(tooMany.body.type)).toMatch(/invalid_request$/);
    expect(tooMany.body.member).toBe('config.approvals_needed');
    const twice = await m.write(
      m.policy(ref, { mode: 'ask', approvers: users('a', 'a'), approvals_needed: 2 })
    );
    expect(twice.status).toBe(400);
    const onRule = await m.write(
      m.policy(ref, {
        mode: 'ask',
        rules: [
          {
            when: [{ fact: 'amount', op: 'gt', value: 1 }],
            then: 'ask',
            approvers: users('a', 'b'),
            approvals_needed: 3,
          },
        ],
      })
    );
    expect(onRule.status).toBe(400);
    expect(onRule.body.member).toBe('config.rules[0].approvals_needed');
    // As many as there are users is met.
    expect(
      (
        await m.write(
          m.policy(ref, { mode: 'ask', approvers: users('a', 'b'), approvals_needed: 2 })
        )
      ).status
    ).toBe(201);
  });

  it("does not check a rule's count without approvers of its own against the policy's named users, since it is never used", async () => {
    const m = await make();
    const ref = await m.tool();
    const when = [{ fact: 'amount', op: 'gt', value: 1 }];
    const withRule = (approvers: Json[], approvals_needed: number) =>
      m.write(
        m.policy(ref, { mode: 'ask', approvers, rules: [{ when, then: 'ask', approvals_needed }] })
      );
    expect((await withRule(users('a', 'b'), 3)).status).toBe(201);
    // A rule with its own named users is checked against them.
    const own = await m.write(
      m.policy(ref, {
        mode: 'ask',
        rules: [{ when, then: 'ask', approvers: users('a', 'b'), approvals_needed: 3 }],
      })
    );
    expect(own.status).toBe(400);
    expect(own.body.member).toBe('config.rules[0].approvals_needed');
  });

  it('checks no list that involves a role or a condition, nor a count without approvers', async () => {
    const m = await make();
    const ref = await m.tool();
    const when = [{ fact: 'amount', op: 'gt', value: 1 }];
    for (const approvers of [[{ user: 'a' }, ROLE], [{ user: 'a', when }]])
      expect(
        (await m.write(m.policy(ref, { mode: 'ask', approvers, approvals_needed: 3 }))).status,
        JSON.stringify(approvers)
      ).toBe(201);
    expect((await m.write(m.policy(ref, { mode: 'ask', approvals_needed: 3 }))).status).toBe(201);
  });

  it('the defect quorum_write_unchecked accepts it', async () => {
    const m = await make({ breaks: new Set<Break>(['quorum_write_unchecked']) });
    const ref = await m.tool();
    expect(
      (await m.write(m.policy(ref, { mode: 'ask', approvers: users('a'), approvals_needed: 2 })))
        .status
    ).toBe(201);
  });
});

describe('the mock, rev 19: the count a requirement takes', () => {
  it("takes the policy's count with the policy's approvers, and N of the administrators when it has none", async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(m.policy(ref, { mode: 'ask', approvers: [ROLE], approvals_needed: 2 }));
    await m.publish(
      m.policy(ref, { mode: 'ask', approvals_needed: 3 }, { type: 'role', id: 'everyone' })
    );
    const approval = await m.open(ref, { amount: 5 });
    expect(await m.requirements(approval)).toMatchObject([
      { approvers: [ROLE], needed: 2 },
      { approvers: [], needed: 3 },
    ]);
  });

  it('makes a policy that carries only a count rule-bearing: N of the administrators, with no other policy', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(m.policy(ref, { mode: 'ask', approvals_needed: 3 }));
    expect(await m.requirements(await m.open(ref, { amount: 5 }))).toMatchObject([
      { approvers: [], needed: 3, met: false },
    ]);
  });

  it("takes the rule's count with the rule's approvers (1 without one, not the policy's), else the policy's with the policy's approvers", async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(
      m.policy(ref, {
        mode: 'ask',
        approvers: [{ role: 'base' }],
        approvals_needed: 4,
        rules: [
          {
            when: [{ fact: 'amount', op: 'gt', value: 1000 }],
            then: 'ask',
            approvers: [{ role: 'big' }],
            approvals_needed: 3,
          },
          {
            when: [{ fact: 'amount', op: 'gt', value: 100 }],
            then: 'ask',
            approvers: [{ role: 'mid' }],
          },
          { when: [{ fact: 'amount', op: 'gt', value: 10 }], then: 'ask' },
        ],
      })
    );
    const needed = async (args: Json): Promise<unknown> => {
      const r = await m.requirement(await m.open(ref, args));
      return { approvers: r.approvers, needed: r.needed };
    };
    expect(await needed({ amount: 5000 })).toEqual({ approvers: [{ role: 'big' }], needed: 3 });
    expect(await needed({ amount: 500 })).toEqual({ approvers: [{ role: 'mid' }], needed: 1 });
    // A matching ask rule with no approvers of its own leaves both to the policy.
    expect(await needed({ amount: 50 })).toEqual({ approvers: [{ role: 'base' }], needed: 4 });
    // No rule matches: the mode, with the policy's.
    expect(await needed({ amount: 1 })).toEqual({ approvers: [{ role: 'base' }], needed: 4 });
  });

  it("a stopped walk takes the stopping rule's count when its approvers are used, else 1 for the administrators", async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(
      m.policy(ref, {
        mode: 'ask',
        approvers: [{ role: 'base' }],
        approvals_needed: 4,
        rules: [
          {
            when: [{ fact: 'amount', op: 'gt', value: 1000 }],
            then: 'ask',
            approvers: [{ role: 'big' }],
            approvals_needed: 3,
          },
        ],
      })
    );
    const [withApprovers] = await m.requirements(await m.open(ref, { other: 1 }));
    expect(withApprovers).toMatchObject({ approvers: [{ role: 'big' }], needed: 3 });
    const bare = await m.tool();
    await m.publish(
      m.policy(bare, {
        mode: 'ask',
        approvers: [{ role: 'base' }],
        approvals_needed: 4,
        rules: [{ when: [{ fact: 'amount', op: 'gt', value: 1000 }], then: 'ask' }],
      })
    );
    const [fallback] = await m.requirements(await m.open(bare, { other: 1 }));
    expect(fallback).toMatchObject({ approvers: [], needed: 1 });
  });

  it("a rule's count without its own approvers is never used: the policy's count and approvers stay, and a stopped walk gives the administrators 1", async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(
      m.policy(ref, {
        mode: 'ask',
        approvers: [{ role: 'base' }],
        approvals_needed: 4,
        rules: [
          { when: [{ fact: 'amount', op: 'gt', value: 100 }], then: 'ask', approvals_needed: 2 },
        ],
      })
    );
    expect(await m.requirement(await m.open(ref, { amount: 500 }))).toMatchObject({
      approvers: [{ role: 'base' }],
      needed: 4,
    });
    // The rule does not match: the policy's own count.
    expect(await m.requirement(await m.open(ref, { amount: 5 }))).toMatchObject({ needed: 4 });
    // A fact with no value stops the walk at the rule: the administrators, whose count is 1.
    expect(await m.requirement(await m.open(ref, { other: 1 }))).toMatchObject({
      approvers: [],
      needed: 1,
    });
  });

  it('is part of the identity: the same approvers and exclude with the same count are one requirement, a different count are two', async () => {
    const m = await make();
    const ref = await m.tool();
    const config = { mode: 'ask', approvers: [ROLE], approvals_needed: 2 };
    await m.publish(m.policy(ref, config));
    await m.publish(m.policy(ref, config, { type: 'role', id: 'everyone' }));
    const same = await m.requirements(await m.open(ref, { amount: 1 }));
    expect(same).toHaveLength(1);
    expect(same[0]?.policies).toHaveLength(2);

    const other = await m.tool();
    await m.publish(m.policy(other, config));
    await m.publish(
      m.policy(other, { ...config, approvals_needed: 3 }, { type: 'role', id: 'everyone' })
    );
    const different = await m.requirements(await m.open(other, { amount: 1 }));
    expect(different).toMatchObject([{ needed: 2 }, { needed: 3 }]);
  });

  it('the defect quorum_count_ignored writes every requirement with needed 1', async () => {
    const m = await make({ breaks: new Set<Break>(['quorum_count_ignored']) });
    const ref = await m.tool();
    await m.publish(m.policy(ref, { mode: 'ask', approvers: [ROLE], approvals_needed: 2 }));
    expect(await m.requirements(await m.open(ref, { amount: 1 }))).toMatchObject([{ needed: 1 }]);
  });

  it('adds a requirement of the same approvers and a different count to a pending approval that lacks it', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(m.policy(ref, { mode: 'ask', approvers: [ROLE] }));
    const approval = await m.open(ref, { amount: 1 });
    expect(await m.requirements(approval)).toHaveLength(1);
    await m.publish(
      m.policy(
        ref,
        { mode: 'ask', approvers: [ROLE], approvals_needed: 2 },
        { type: 'role', id: 'everyone' }
      )
    );
    const joined = m.data(await m.decide(ref, { amount: 1 }));
    expect((joined.approval as Json).id).toBe(approval.id);
    expect(await m.requirements(approval)).toMatchObject([
      { id: 'r1', needed: 1 },
      { id: 'r2', needed: 2 },
    ]);
  });
});

describe('the mock, rev 19: answers', () => {
  /** A two-of-the-committee requirement, three holders of the role and one user who does not hold it. */
  const committee = async (breaks: Break[] = []) => {
    const m = await make({ breaks: new Set(breaks) });
    const ref = await m.tool();
    await m.publish(m.policy(ref, { mode: 'ask', approvers: [ROLE], approvals_needed: 2 }));
    const one = await m.userWith('user_one', ['committee']);
    const two = await m.userWith('user_two', ['committee']);
    const three = await m.userWith('user_three', ['committee']);
    const approval = await m.open(ref, { amount: 1 });
    return { m, ref, approval, one, two, three };
  };

  it('stays pending and updated on the first approve, refuses the same approver again, and is approved by a second distinct one', async () => {
    const { m, approval, one, two } = await committee();
    const updates: string[] = [];
    m.mock.state.listeners.add((o) => updates.push(o.state));
    const first = await m.approve(one, approval);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(m.data(first)).toMatchObject({ state: 'pending' });
    expect(m.data(first)).not.toHaveProperty('resolution');
    expect(updates).toEqual(['pending']);
    expect((m.data(first).requirements as Json[])[0]).toMatchObject({ met: false, needed: 2 });
    const again = await m.approve(one, approval);
    expect(again.status).toBe(403);
    expect(String(again.body.type)).toMatch(/not_eligible$/);
    // Nothing was written by the refusal.
    expect((await m.requirement(approval)).approvals).toHaveLength(1);
    const done = await m.approve(two, approval);
    expect(m.data(done)).toMatchObject({ state: 'approved', resolution: 'approved' });
    expect((m.data(done).requirements as Json[])[0]).toMatchObject({ met: true });
    expect((m.data(done).requirements as Json[])[0]?.approvals).toHaveLength(2);
  });

  it('refuses a deny by an approver that has answered, and lets any other eligible principal reject whatever has been met', async () => {
    const { m, approval, one, two } = await committee();
    expect((await m.approve(one, approval)).status).toBe(200);
    const own = await m.deny(one, approval);
    expect(own.status).toBe(403);
    expect(String(own.body.type)).toMatch(/not_eligible$/);
    const rejected = await m.deny(two, approval);
    expect(m.data(rejected)).toMatchObject({ state: 'rejected', resolution: 'rejected' });
  });

  it('the defect quorum_same_approver_counts_twice lets the same approver meet it alone', async () => {
    const { m, approval, one } = await committee(['quorum_same_approver_counts_twice']);
    expect((await m.approve(one, approval)).status).toBe(200);
    expect(m.data(await m.approve(one, approval))).toMatchObject({ state: 'approved' });
  });

  it('the defect quorum_count_ignored lets the first approve meet it', async () => {
    const { m, approval, one } = await committee(['quorum_count_ignored']);
    expect(m.data(await m.approve(one, approval))).toMatchObject({ state: 'approved' });
  });

  it('one approve meets a requirement of one and moves a requirement of two from none to one, in the same act', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(m.policy(ref, { mode: 'ask', approvers: [ROLE] }));
    await m.publish(
      m.policy(
        ref,
        { mode: 'ask', approvers: [ROLE], approvals_needed: 2 },
        { type: 'role', id: 'everyone' }
      )
    );
    const one = await m.userWith('user_one', ['committee']);
    const two = await m.userWith('user_two', ['committee']);
    const approval = await m.open(ref, { amount: 1 });
    const after = await m.approve(one, approval);
    expect(m.data(after).state).toBe('pending');
    expect(m.data(after).requirements).toMatchObject([
      { needed: 1, met: true, approvals: [{ by: { id: 'user_one' } }] },
      { needed: 2, met: false, approvals: [{ by: { id: 'user_one' } }] },
    ]);
    expect((await m.approve(one, approval)).status).toBe(403);
    expect(m.data(await m.approve(two, approval))).toMatchObject({ state: 'approved' });
  });

  it('counts a break-glass approve as one answer, and the administrator may not answer again', async () => {
    const { m, approval, one } = await committee();
    const glass = await m.approve(m.tokens.admin, approval);
    expect(m.data(glass)).toMatchObject({ state: 'pending' });
    expect((m.data(glass).requirements as Json[])[0]).toMatchObject({
      met: false,
      approvals: [{ basis: 'break_glass' }],
    });
    expect((await m.approve(m.tokens.admin, approval)).status).toBe(403);
    // A listed approver's answer is the second.
    expect(m.data(await m.approve(one, approval))).toMatchObject({ state: 'approved' });
  });

  it('keeps the requester out of the count when exclude names it, and says only one is eligible', async () => {
    const m = await make();
    const ref = await m.tool();
    // The creator user's id is the requester of an approval it opens, here before any policy asks.
    const opener = await m.call(m.tokens.creator_user, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: { n: 'who' } },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    const requester = String(
      ((await m.read(m.tokens.creator_user, String(m.data(opener).id))).requester as Json).id
    );
    await m.publish(
      m.policy(ref, {
        mode: 'ask',
        approvers: [{ user: requester }, { user: 'user_one' }],
        approvals_needed: 2,
        exclude: ['requester'],
      })
    );
    const approval = await m.open(ref, { amount: 7 });
    expect(await m.requirements(approval)).toMatchObject([{ needed: 2, eligible_count: 1 }]);
    // The one eligible user answers: nobody is left to give the outstanding answer, so the count is 0, not absent.
    const one = await m.userWith('user_one', []);
    expect((await m.approve(one, approval)).status).toBe(200);
    expect(await m.requirements(approval)).toMatchObject([{ needed: 2, eligible_count: 0 }]);
  });

  it('carries no eligible_count once the approval is no longer pending, though the requirement was unmet', async () => {
    const m = await make();
    const ref = await m.tool();
    const opener = await m.call(m.tokens.creator_user, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: { n: 'closed' } },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    const requester = String(
      ((await m.read(m.tokens.creator_user, String(m.data(opener).id))).requester as Json).id
    );
    await m.publish(
      m.policy(ref, {
        mode: 'ask',
        approvers: [{ user: requester }, { user: 'user_one' }],
        approvals_needed: 2,
        exclude: ['requester'],
      })
    );
    const approval = await m.open(ref, { amount: 7 });
    expect(await m.requirements(approval)).toMatchObject([{ eligible_count: 1 }]);
    const one = await m.userWith('user_one', []);
    expect(m.data(await m.deny(one, approval))).toMatchObject({ state: 'rejected' });
    const [closed] = await m.requirements(approval);
    expect(closed).toMatchObject({ met: false });
    expect(closed).not.toHaveProperty('eligible_count');
  });

  it('carries no eligible_count when the holders are enough or the mock cannot resolve them', async () => {
    const m = await make();
    const one = await m.userWith('user_one', []);
    const refFor = async (config: Json): Promise<{ id: string; digest: string }> => {
      const ref = await m.tool();
      await m.publish(m.policy(ref, { mode: 'ask', ...config }));
      return m.open(ref, { amount: 1 });
    };
    // Enough holders: absent. A role, or the administrators: the mock cannot resolve them, so absent.
    for (const config of [
      { approvers: [{ user: 'user_one' }, { user: 'user_two' }], approvals_needed: 2 },
      { approvers: [ROLE], approvals_needed: 2 },
      { approvals_needed: 2 },
    ])
      expect((await m.requirement(await refFor(config))).eligible_count).toBeUndefined();
    // After an answer, one is outstanding and one holder is left: still enough, and still absent.
    const approval = await refFor({
      approvers: [{ user: 'user_one' }, { user: 'user_two' }],
      approvals_needed: 2,
    });
    await m.approve(one, approval);
    expect((await m.requirement(approval)).eligible_count).toBeUndefined();
  });

  it('carries no eligible_count on a deployment without approvals.quorum', async () => {
    const m = await make({ quorum: false });
    const ref = await m.tool();
    await m.publish(
      m.policy(ref, { mode: 'ask', approvers: [{ user: 'user_one' }], exclude: ['requester'] })
    );
    const approval = await m.open(ref, { amount: 1 });
    expect((await m.requirement(approval)).eligible_count).toBeUndefined();
  });
});
