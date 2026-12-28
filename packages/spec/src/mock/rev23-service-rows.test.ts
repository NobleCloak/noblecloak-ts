/**
 * The mock's `service` rows (rev 23) in more cases than the scenarios reach: that `loosening` says what the service
 * principal's own simulation shows before and after the approval, for any binding; what a row may name; the checks run
 * again at approval; how a proposed view is compared; and a deployment that does not list the kind.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';
import { ruleRefusal } from './proposal.js';
import type { RowKind } from './proposal.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;

/** Two service principals the mock knows from the start. */
const SP = 'svc_other';
const ANOTHER = 'svc_no_scope';
const SUBJECT_AT = 'action.arguments.policies[0].policy.subjects[0]';

const row = (role: RowKind, subject: Json, tool: string, config: Json): Json => ({
  role,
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
    subjects: [subject],
    targets: { tools: [tool] },
    config,
  },
});
const serviceRow = (id: string, tool: string, mode: string, config: Json = {}): Json =>
  row('service', { type: 'service', id }, tool, { mode, ...config });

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
  const tool = async (extra: Json = {}): Promise<string> => {
    n += 1;
    const ref = `ext:rows:${String(n)}`;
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
  const agent = async (): Promise<string> =>
    String((await call(tokens.creator, 'POST', '/v1/agents', { name: 'an agent' })).data.id);
  const bind = async (id: string, principal: string): Promise<void> => {
    const bound = await call(tokens.admin, 'PUT', `/v1/agents/${id}/principal`, {
      principal_id: principal,
    });
    expect(bound.status, JSON.stringify(bound.body)).toBe(200);
  };
  const unbind = (id: string) => call(tokens.admin, 'DELETE', `/v1/agents/${id}/principal`);
  const publish = async (ref: string, subject: Json, config: Json): Promise<string> => {
    const made = await call(tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      subjects: [subject],
      targets: { tools: [ref] },
      config,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = String(made.data.id);
    expect((await call(tokens.admin, 'POST', `/v1/policies/${id}/publish`)).status).toBe(200);
    return id;
  };
  const open = (args: Json, token = tokens.creator_user) =>
    call(token, 'POST', '/v1/approvals', {
      action: { tool_ref: 'tool:noblecloak:propose-policy-set', arguments: args },
      continuation: { kind: 'mcp_held', delivery: 'held' },
    });
  /** Opens a proposal that is accepted, and reads it as the administrator. */
  const opened = async (args: Json): Promise<{ id: string; digest: string; preview: Json }> => {
    const made = await open(args);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = String(made.data.id);
    const read = await call(tokens.admin, 'GET', `/v1/approvals/${id}`);
    return { id, digest: String(read.data.action_digest), preview: read.data.preview as Json };
  };
  const approve = async (approval: { id: string; digest: string }): Promise<Json> =>
    (
      await call(tokens.admin, 'POST', `/v1/approvals/${approval.id}/approve`, {
        expected_action_digest: approval.digest,
      })
    ).data;
  /** The decision of a call to `ref` by the service principal `id`, from its own simulation. */
  const decisionFor = async (ref: string, id: string): Promise<string> => {
    const answer = await call(tokens.admin, 'POST', '/v1/policies/simulate', {
      // The route needs one body; this one is for a role the simulated principal does not hold.
      policies: [
        {
          kind: 'tool_invocation',
          subjects: [{ type: 'role', id: 'nobody_here' }],
          targets: { tools: [ref] },
          config: { mode: 'deny' },
        },
      ],
      action: { tool_ref: ref, arguments: {} },
      subject: { type: 'service', id },
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return String(answer.data.decision);
  };
  return {
    mock,
    tokens,
    call,
    tool,
    agent,
    bind,
    unbind,
    publish,
    open,
    opened,
    approve,
    decisionFor,
  };
};

const LOOSENESS: Readonly<Record<string, number>> = { deny: 0, step_up: 1, allow: 2 };
const DECISION: Readonly<Record<string, string>> = {
  deny: 'deny',
  ask: 'step_up',
  always_allow: 'allow',
};

describe('the loosening of a service row', () => {
  it('is what the service principal gets before and after the approval, whatever binds it and whatever else applies', async () => {
    const m = await make();
    let loosened = 0;
    let cases = 0;
    for (const everyone of [undefined, 'ask'])
      for (const agentHas of [undefined, 'deny', 'always_allow'])
        for (const boundNow of [false, true])
          for (const names of [
            'no agent',
            'the agent',
            'the agent and SP',
            'the agent and another',
          ])
            for (const tightens of [false, true])
              for (const mode of ['always_allow', 'ask']) {
                // A tightening needs the agent, and would conflict with a policy the agent already has.
                if (tightens && (names === 'no agent' || agentHas !== undefined)) continue;
                const label = JSON.stringify({
                  everyone,
                  agentHas,
                  boundNow,
                  names,
                  tightens,
                  mode,
                });
                const ref = await m.tool();
                const agent = await m.agent();
                if (everyone !== undefined)
                  await m.publish(ref, { type: 'role', id: 'everyone' }, { mode: everyone });
                if (agentHas !== undefined)
                  await m.publish(ref, { type: 'agent', id: agent }, { mode: agentHas });
                if (boundNow) await m.bind(agent, SP);
                const principal =
                  names === 'the agent and SP'
                    ? { principal_id: SP }
                    : names === 'the agent and another'
                      ? { principal_id: ANOTHER }
                      : {};
                const before = await m.decisionFor(ref, SP);
                const approval = await m.opened({
                  ...(names === 'no agent' ? {} : { agent: { id: agent, ...principal } }),
                  policies: [
                    ...(tightens
                      ? [row('tightening', { type: 'agent', id: agent }, ref, { mode: 'deny' })]
                      : []),
                    serviceRow(SP, ref, mode),
                  ],
                });
                expect(await m.approve(approval), label).toMatchObject({ state: 'consumed' });
                const after = await m.decisionFor(ref, SP);
                const [entry, ...rest] = approval.preview.loosening as Json[];
                expect(rest, label).toEqual([]);
                if ((LOOSENESS[after] ?? -1) > (LOOSENESS[before] ?? -1)) {
                  loosened += 1;
                  expect(entry, label).toMatchObject({
                    tool_ref: ref,
                    subject: { type: 'service', id: SP },
                  });
                  expect(
                    [DECISION[String(entry?.from)], DECISION[String(entry?.to)]],
                    label
                  ).toEqual([before, after]);
                } else expect(entry, label).toBeUndefined();
                cases += 1;
                await m.unbind(agent);
              }
    // Both outcomes are reached.
    expect(loosened).toBeGreaterThan(5);
    expect(cases - loosened).toBeGreaterThan(5);
  }, 120_000);

  it('counts the baseline of the same proposal, and the row is then in ineffective', async () => {
    const m = await make();
    const ref = await m.tool();
    const { preview } = await m.opened({
      policies: [
        serviceRow(SP, ref, 'always_allow'),
        serviceRow(ANOTHER, ref, 'deny'),
        row('baseline', { type: 'role', id: 'everyone' }, ref, { mode: 'ask' }),
      ],
    });
    expect(preview.loosening).toEqual([]);
    expect(preview.ineffective).toEqual([{ tool_ref: ref, subject: { type: 'service', id: SP } }]);
  });

  it('reports what a changed binding loosens only for the tool of a service row for the principal unbound', async () => {
    const m = await make();
    const [governed, other] = [await m.tool(), await m.tool()];
    const agent = await m.agent();
    await m.publish(governed, { type: 'agent', id: agent }, { mode: 'deny' });
    await m.bind(agent, SP);
    const rebind = (tool: string) => ({
      agent: { id: agent, principal_id: ANOTHER },
      policies: [serviceRow(SP, tool, 'ask')],
    });
    expect((await m.opened(rebind(governed))).preview.loosening).toEqual([
      { tool_ref: governed, from: 'deny', to: 'ask', subject: { type: 'service', id: SP } },
    ]);
    const approval = await m.opened(rebind(other));
    expect(approval.preview.loosening).toEqual([]);
    expect(await m.decisionFor(governed, SP)).toBe('deny');
    expect(await m.approve(approval)).toMatchObject({ state: 'consumed' });
    expect(await m.decisionFor(governed, SP)).toBe('step_up');
  });

  it('is not hidden by the defect that leaves out the role rows', async () => {
    const m = await make({ breaks: new Set(['preview_role_loosening_missing']) });
    const ref = await m.tool();
    const { preview } = await m.opened({ policies: [serviceRow(SP, ref, 'always_allow')] });
    expect(preview.loosening).toEqual([
      { tool_ref: ref, from: 'ask', to: 'always_allow', subject: { type: 'service', id: SP } },
    ]);
  });
});

describe('what a service row may name', () => {
  it('refuses a user, an agent, a role, the organisation and an id of none, naming the subject', async () => {
    const m = await make();
    const ref = await m.tool();
    // A user the mock has seen: known to the organisation, and no service principal.
    await m.call(m.tokens.member, 'GET', '/v1/capabilities');
    expect(m.mock.state.principals.get('org_mock|user_member')?.kind).toBe('user');
    for (const subject of [
      { type: 'user', id: SP },
      { type: 'agent', id: await m.agent() },
      { type: 'role', id: 'everyone' },
      { type: 'organization' },
      { type: 'service', id: 'user_member' },
      { type: 'service', id: 'svc_nobody' },
      { type: 'service', id: `${SP} ` },
      { type: 'service', id: '' },
    ]) {
      const answer = await m.open({ policies: [row('service', subject, ref, { mode: 'ask' })] });
      expect(answer.status, JSON.stringify(subject)).toBe(422);
      expect(answer.body, JSON.stringify(subject)).toMatchObject({
        code: 'shape',
        member: SUBJECT_AT,
      });
    }
  });

  it('refuses a service principal of another organisation', async () => {
    const m = await make();
    const ref = await m.tool();
    // The service principal is known in its own organisation, and named from this one.
    m.mock.state.principals.set('org_elsewhere|svc_elsewhere', {
      id: 'svc_elsewhere',
      kind: 'service',
      display_name: 'Elsewhere',
    });
    const answer = await m.open({ policies: [serviceRow('svc_elsewhere', ref, 'ask')] });
    expect(answer.body).toMatchObject({ code: 'shape', member: SUBJECT_AT });
  });

  it('refuses a second row for the same tool and service principal, and takes one for another', async () => {
    const m = await make();
    const ref = await m.tool();
    const twice = await m.open({
      policies: [serviceRow(SP, ref, 'ask'), serviceRow(SP, ref, 'deny')],
    });
    expect(twice.body).toMatchObject({
      code: 'shape',
      member: 'action.arguments.policies[1].policy.targets.tools[0]',
    });
    expect(
      (await m.open({ policies: [serviceRow(SP, ref, 'ask'), serviceRow(ANOTHER, ref, 'deny')] }))
        .status
    ).toBe(201);
  });

  it('holds a service row to one tool, one subject and its mode', () => {
    const of = (policy: Json) =>
      ruleRefusal({
        tools: [],
        tool_grants: [],
        policies: [
          {
            role: 'service',
            policy: { ...(serviceRow(SP, 'ext:t', 'ask').policy as Json), ...policy },
          },
        ],
      });
    expect(of({})).toBeUndefined();
    expect(of({ targets: { tools: ['ext:t', 'ext:u'] } })).toMatchObject({ code: 'shape' });
    expect(of({ targets: { tools: 'all' } })).toMatchObject({ code: 'shape' });
    expect(
      of({
        subjects: [
          { type: 'service', id: SP },
          { type: 'service', id: ANOTHER },
        ],
      })
    ).toMatchObject({ member: 'action.arguments.policies[0].policy.subjects' });
    expect(of({ config: { mode: 'ask', expires_after: 'PT1H' } })).toMatchObject({
      member: 'action.arguments.policies[0].policy.config.expires_after',
    });
    expect(of({ config: { mode: 'ask', approval_view: { default: 'show' } } })).toBeUndefined();
  });
});

describe('a service row at approval', () => {
  it('is refused, with nothing applied, when its service principal is no longer one of the organisation', async () => {
    const m = await make();
    const ref = await m.tool();
    m.mock.state.principals.set('org_mock|svc_leaving', {
      id: 'svc_leaving',
      kind: 'service',
      display_name: 'Leaving',
    });
    const approval = await m.opened({
      policies: [serviceRow(SP, ref, 'deny'), serviceRow('svc_leaving', ref, 'deny')],
    });
    m.mock.state.principals.delete('org_mock|svc_leaving');
    const answer = await m.approve(approval);
    expect(answer.state).toBe('rejected');
    expect((answer.resolution_history as Json[]).at(-1)).toMatchObject({
      reason: 'proposal_refused:shape',
    });
    expect((await m.call(m.tokens.admin, 'GET', `/v1/policies?tool=${ref}`)).data).toEqual([]);
  });
});

describe('the view of a service row', () => {
  it('is compared with what the bound agent hides today too', async () => {
    const m = await make();
    // The tool shows its arguments, so only the policy of the agent hides anything.
    const ref = await m.tool({ show_arguments_to_approvers: true });
    const agent = await m.agent();
    await m.publish(
      ref,
      { type: 'agent', id: agent },
      { mode: 'ask', approval_view: { default: 'withhold' } }
    );
    const showsMore = async (rationale: string): Promise<unknown> => {
      const { preview } = await m.opened({
        policies: [
          {
            ...serviceRow(SP, ref, 'ask', { approval_view: { default: 'show' } }),
            rationale,
          },
        ],
      });
      return (preview.views as Json[])[0]?.shows_more;
    };
    expect(await showsMore('unbound')).toBe(false);
    await m.bind(agent, SP);
    expect(await showsMore('bound')).toBe(true);
  });
});

describe('a deployment that does not list service', () => {
  it('refuses the row before anything else, naming its kind', async () => {
    const m = await make({
      proposals: { row_kinds: ['baseline', 'tightening', 'role'], members: ['tool_grants'] },
    });
    const ref = await m.tool();
    const answer = await m.open({
      policies: [
        row('baseline', { type: 'role', id: 'everyone' }, ref, { mode: 'ask' }),
        serviceRow('svc_nobody', ref, 'ask'),
      ],
    });
    expect(answer.status).toBe(422);
    expect(answer.body).toMatchObject({
      code: 'shape',
      member: 'action.arguments.policies[1].role',
    });
  });
});
