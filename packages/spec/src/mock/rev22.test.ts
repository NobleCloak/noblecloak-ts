/**
 * The mock's rev 22 behaviour that the scenarios do not reach: how an opener's call is decided, what a join of two
 * opener views shows, the bound on what is kept, and what a mock started without a feature refuses.
 */
import { argDigest } from '@noblecloak/client';
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';
import { eventsDuring } from './stream.test-support.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;

const DIGEST = 'a'.repeat(64);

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
    const parsed = (await response.json()) as Json;
    return { status: response.status, body: parsed, data: parsed.data as Json };
  };
  let n = 0;
  const tool = async (extra: Json = {}): Promise<string> => {
    n += 1;
    const ref = `ext:rev22:${String(n)}`;
    const made = await call(tokens.admin, 'POST', '/v1/tools', {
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
  /** Opens a proposal of one row for `ref` with this view: a `role` row for `role`, else the baseline. */
  const propose = (ref: string, view: Json, role?: string) =>
    call(tokens.entitled, 'POST', '/v1/approvals', {
      action: {
        tool_ref: 'tool:noblecloak:propose-policy-set',
        arguments: {
          policies: [
            {
              role: role === undefined ? 'baseline' : 'role',
              rationale: 'Because.',
              assessment: {
                side_effect_level: 'write',
                blast_radius: 'one_record',
                reversible: true,
                external_party: false,
                financial: false,
              },
              policy: {
                kind: 'tool_invocation',
                subjects: [{ type: 'role', id: role ?? 'everyone' }],
                targets: { tools: [ref] },
                config: { mode: 'ask', approval_view: view },
              },
            },
          ],
        },
      },
      continuation: { kind: 'mcp_held', delivery: 'held' },
    });
  const publish = async (
    ref: string,
    config: Json,
    subject: Json = { type: 'organization' }
  ): Promise<{ id: string; version: number }> => {
    const made = await call(tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      subjects: [subject],
      targets: { tools: [ref] },
      config,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = String(made.data.id);
    const published = await call(tokens.admin, 'POST', `/v1/policies/${id}/publish`);
    return { id, version: Number(published.data.version) };
  };
  const statement = (args: Json, evaluated: unknown[] = []): Json => ({
    view: { arguments: args, default: 'withhold', withheld: [], masked: [] },
    evaluated,
  });
  const decide = (ref: string, opener: Json, digest = DIGEST) =>
    call(tokens.creator, 'POST', '/v1/decisions', {
      action: { tool_ref: ref, arg_digest: digest },
      continuation: { kind: 'langgraph', delivery: 'pull' },
      opener,
    });
  const read = async (answer: { data: Json }, token = tokens.admin): Promise<Json> => {
    const id = String((answer.data.approval as Json).id);
    return (await call(token, 'GET', `/v1/approvals/${id}`)).data;
  };
  return { mock, tokens, call, tool, propose, publish, statement, decide, read };
};

describe('a call with an opener', () => {
  it('is never answered allow, on a tool the fixture or a policy would allow', async () => {
    const m = await make();
    const fixture = await m.decide('mcp:tracker:search', m.statement({}));
    expect(fixture.data.decision).toBe('step_up');
    const ref = await m.tool();
    await m.publish(ref, {
      mode: 'always_allow',
      approval_view: { default: 'show' },
    });
    expect((await m.decide(ref, m.statement({}))).data.decision).toBe('step_up');
  });

  it('is still denied by a policy that denies without a fact, even one it names', async () => {
    const m = await make();
    const ref = await m.tool();
    const policy = await m.publish(ref, { mode: 'deny', approvers: [{ role: 'finance' }] });
    const answer = await m.decide(ref, m.statement({}, [{ policy }]));
    expect(answer.data.decision).toBe('deny');
  });

  it('is denied by a named policy whose mode denies when no rule is said to have asked', async () => {
    const m = await make();
    const ref = await m.tool({ facts: { amount: { path: '.amount', type: 'number' } } });
    const policy = await m.publish(ref, {
      mode: 'deny',
      rules: [{ when: [{ fact: 'amount', op: 'lt', value: 10 }], then: 'ask' }],
    });
    expect((await m.decide(ref, m.statement({}, [{ policy }]))).data.decision).toBe('deny');
    const asked = await m.decide(ref, m.statement({}, [{ policy, rule: 0 }]));
    expect(asked.data.decision).toBe('step_up');
  });

  it('is denied by an unnamed policy that denies and carries only a view', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.publish(ref, { mode: 'deny', approval_view: { default: 'show' } });
    expect((await m.decide(ref, m.statement({}))).data.decision).toBe('deny');
  });

  it('asks for the conditional entries the opener lists and every unconditional one, and refuses an index past the list', async () => {
    const m = await make();
    const ref = await m.tool({ facts: { n: { path: '.n', type: 'number' } } });
    const when = [{ fact: 'n', op: 'gt', value: 1 }];
    const policy = await m.publish(ref, {
      mode: 'ask',
      approvers: [{ role: 'a' }, { role: 'b', when }, { role: 'c', when }],
    });
    const named = await m.decide(ref, m.statement({}, [{ policy, approvers: [2] }]));
    expect((await m.read(named)).requirements).toMatchObject([
      { approvers: [{ role: 'a' }, { role: 'c' }] },
    ]);
    const past = await m.decide(ref, m.statement({}, [{ policy, approvers: [3] }]), 'b'.repeat(64));
    expect(past.status).toBe(400);
    expect(past.body.member).toBe('opener.evaluated[0].approvers');
  });

  it('that says the walk stopped takes the count and entries of that rule, else one administrator', async () => {
    const m = await make();
    const ref = await m.tool({ facts: { n: { path: '.n', type: 'number' } } });
    const when = [{ fact: 'n', op: 'gt', value: 1 }];
    const policy = await m.publish(ref, {
      mode: 'ask',
      approvers: [{ role: 'support' }],
      approvals_needed: 3,
      rules: [
        { when, then: 'ask', approvals_needed: 2, approvers: [{ role: 'a' }, { role: 'b', when }] },
        { when, then: 'ask' },
      ],
    });
    const asked = async (digest: string, item: Json): Promise<unknown> => {
      const answer = await m.decide(ref, m.statement({}, [{ policy, ...item }]), digest.repeat(64));
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      return (await m.read(answer)).requirements;
    };
    const a = { role: 'a' };
    expect(await asked('1', { stopped_at: 0 })).toMatchObject([{ approvers: [a], needed: 2 }]);
    expect(await asked('2', { stopped_at: 0, approvers: [1] })).toMatchObject([
      { approvers: [a, { role: 'b' }], needed: 2 },
    ]);
    expect(await asked('3', { stopped_at: 1 })).toMatchObject([{ approvers: [], needed: 1 }]);
    // No list applies there, so no index of it does, the policy's own included.
    const past = await m.decide(ref, m.statement({}, [{ policy, stopped_at: 1, approvers: [0] }]));
    expect(past.body.member).toBe('opener.evaluated[0].approvers');
  });

  it('is refused when it names one policy twice', async () => {
    const m = await make();
    const ref = await m.tool();
    const policy = await m.publish(ref, { mode: 'ask', approvers: [{ role: 'a' }] });
    const twice = await m.decide(ref, m.statement({}, [{ policy }, { policy }]));
    expect(twice.status).toBe(400);
    expect(twice.body.member).toBe('opener.evaluated[1].policy');
  });

  it('that joins another shows only what both show', async () => {
    const m = await make();
    const ref = await m.tool();
    const first = await m.decide(ref, m.statement({ a: 1, b: 2, c: 3 }));
    const second = await m.decide(ref, m.statement({ a: 1, b: 9 }));
    expect((second.data.approval as Json).id).toBe((first.data.approval as Json).id);
    expect((await m.read(first)).arguments).toEqual({ a: 1, b: '[redacted]' });
  });

  it('that a call with arguments joins shows no more than the opener did, or the view allows', async () => {
    const m = await make();
    const ref = await m.tool();
    const args = { a: 1, b: 2 };
    const opened = await m.decide(ref, m.statement(args), await argDigest(args));
    await m.publish(ref, {
      mode: 'ask',
      approval_view: { default: 'show', fields: [{ path: '.b', level: 'withhold' }] },
    });
    const joined = await m.call(m.tokens.creator, 'POST', '/v1/decisions', {
      action: { tool_ref: ref, arguments: args },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    expect((joined.data.approval as Json).id).toBe((opened.data.approval as Json).id);
    const approval = await m.read(opened);
    expect(approval.arguments).toEqual({ a: 1 });
    expect(approval.arguments_view).toMatchObject({
      withheld: [{ path: '.b' }],
      applied_by: 'opener',
    });
  });

  it('and a call with arguments and no view join in either order to what the tool setting allows', async () => {
    const m = await make();
    const args = { a: 1 };
    const digest = await argDigest(args);
    for (const setting of [false, true])
      for (const openerFirst of [true, false]) {
        const ref = await m.tool({ show_arguments_to_approvers: setting });
        const direct = () =>
          m.call(m.tokens.creator, 'POST', '/v1/approvals', {
            action: { tool_ref: ref, arguments: args },
            continuation: { kind: 'langgraph', delivery: 'pull' },
          });
        const opened = () => m.decide(ref, m.statement(args), digest);
        await (openerFirst ? opened() : direct());
        const joined = await (openerFirst ? direct() : opened());
        const id = openerFirst ? joined.data.id : (joined.data.approval as Json).id;
        const approval = await m.read({ data: { approval: { id } } });
        const label = `setting ${String(setting)}, opener first ${String(openerFirst)}`;
        expect(approval.arguments ?? {}, label).toEqual(setting ? args : {});
      }
  });

  it('that is repeated, its members in any order, emits no approval.updated', async () => {
    const m = await make();
    const ref = await m.tool();
    const withheld = [{ path: '.c', description: 'Key' }];
    // An integer a canonical form refuses is still a value a view may show.
    const first = {
      withheld,
      masked: [],
      default: 'withhold',
      arguments: { a: 1e20, b: { x: 1 } },
    };
    const again = {
      arguments: { b: { x: 1 }, a: 1e20 },
      default: 'withhold',
      masked: [],
      withheld: [{ description: 'Key', path: '.c' }],
    };
    await m.decide(ref, { view: first, evaluated: [] });
    const repeated = await eventsDuring(m.mock, m.tokens.admin, async () => {
      for (const view of [first, again])
        expect((await m.decide(ref, { view, evaluated: [] })).status).toBe(200);
    });
    expect(repeated).toEqual([]);
  });

  it('emits one approval.updated when it joins an approval opened without a view', async () => {
    const m = await make();
    const ref = await m.tool();
    const args = { a: 1 };
    await m.call(m.tokens.creator, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: args },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    const digest = await argDigest(args);
    // Its arguments were not kept, so none are shown; the digest its readers are given changes.
    const joined = await eventsDuring(m.mock, m.tokens.admin, () =>
      m.decide(ref, m.statement(args), digest)
    );
    expect(joined).toHaveLength(1);
    expect(joined[0]?.action_digest).not.toBe(digest);
  });

  it('has its view bounded as approval arguments are', async () => {
    const m = await make({ approvalArgumentsMaxBytes: 16 });
    const ref = await m.tool();
    const answer = await m.decide(ref, m.statement({ long: 'x'.repeat(32) }));
    expect(answer.status).toBe(400);
  });

  it('gives a reader who did not open it the same stand-in digest in the list and on the stream', async () => {
    const m = await make();
    const ref = await m.tool();
    await m.decide(ref, m.statement({ a: 1, b: 2 }));
    // Opening emits no event; a join that hides more does.
    const delivered = await eventsDuring(m.mock, m.tokens.admin, () =>
      m.decide(ref, m.statement({ a: 1 }))
    );
    const listed = await m.call(m.tokens.admin, 'GET', '/v1/approvals?state=pending');
    const row = (listed.body.data as Json[]).find((one) => one.tool_ref === ref);
    const streamed = delivered.find((one) => one.tool_ref === ref);
    expect(row?.action_digest).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.action_digest).not.toBe(DIGEST);
    expect(streamed?.action_digest).toBe(row?.action_digest);
  });
});

describe('a policy with a view', () => {
  it('has the arguments it keeps bounded, whatever the tool setting', async () => {
    const m = await make({ approvalArgumentsMaxBytes: 16 });
    const ref = await m.tool();
    await m.publish(ref, { mode: 'ask', approval_view: {} });
    const answer = await m.call(m.tokens.creator, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: { long: 'x'.repeat(32) } },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    expect(answer.status).toBe(400);
  });
});

describe('a proposed view', () => {
  it('is compared only with the policies every caller of the row holds and that allow no call', async () => {
    const m = await make();
    const show = { default: 'show' };
    const role = (id: string): Json => ({ type: 'role', id });
    const rule = { when: [{ fact: 'n', op: 'exists' }], then: 'always_allow' };
    const cases: [string, Json, Json, string | undefined, boolean][] = [
      ['another role, for the baseline', { mode: 'ask' }, role('finance'), undefined, true],
      ['another role, for a role row', { mode: 'ask' }, role('finance'), 'support', true],
      ['the same role, for a role row', { mode: 'ask' }, role('finance'), 'finance', false],
      ['everyone, for a role row', { mode: 'ask' }, role('everyone'), 'finance', false],
      ['the organisation', { mode: 'ask' }, { type: 'organization' }, undefined, false],
      ['a mode that allows', { mode: 'always_allow' }, { type: 'organization' }, undefined, true],
      ['a rule that allows', { mode: 'ask', rules: [rule] }, role('everyone'), 'finance', true],
    ];
    for (const [label, config, subject, row, showsMore] of cases) {
      const ref = await m.tool({ facts: { n: { path: '.n', type: 'number' } } });
      await m.publish(ref, { ...config, approval_view: show }, subject);
      const opened = await m.propose(ref, show, row);
      expect(opened.status, JSON.stringify(opened.body)).toBe(201);
      const approval = await m.read({ data: { approval: opened.data } });
      expect((approval.preview as Json).views, label).toMatchObject([{ shows_more: showsMore }]);
    }
  });

  it("is checked against the organisation's own tool, not one of the same name elsewhere", async () => {
    const m = await make();
    const secret = { type: 'object', properties: { ssn: { type: 'string', writeOnly: true } } };
    const show = { fields: [{ path: '.ssn', level: 'show' }] };
    const elsewhere = async (ref: string, input_schema: Json): Promise<void> => {
      const made = await m.call(m.tokens.other_org, 'POST', '/v1/tools', {
        tool_ref: ref,
        transport: 'external',
        input_schema,
        side_effect_level: 'write',
      });
      expect(made.status).toBe(201);
    };
    // Registered elsewhere first, so that a lookup by `tool_ref` alone meets that row first.
    await elsewhere('ext:rev22:1', secret);
    const plain = await m.tool();
    expect((await m.propose(plain, show)).status).toBe(201);
    await elsewhere('ext:rev22:2', { type: 'object' });
    const own = await m.tool({ input_schema: secret });
    const refused = await m.propose(own, show);
    expect(refused.status).toBe(422);
    expect(refused.body.member).toBe(
      'action.arguments.policies[0].policy.config.approval_view.fields[0].level'
    );
  });
});

describe('a mock started without a rev 22 feature', () => {
  it('refuses a policy view as a form it does not enforce', async () => {
    const m = await make({ argumentViews: false });
    const ref = await m.tool();
    const answer = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      subjects: [{ type: 'organization' }],
      targets: { tools: [ref] },
      config: { mode: 'ask', approval_view: {} },
    });
    expect(answer.status).toBe(422);
    expect(answer.body.member).toBe('config.approval_view');
  });

  it('refuses an opener member as its closed schemas would', async () => {
    const m = await make({ openerView: false });
    const answer = await m.decide('mcp:tracker:search', m.statement({}));
    expect(answer.status).toBe(400);
  });
});
