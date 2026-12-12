/**
 * The mock's rev 21 names, which no feature gates: `PolicyRef.name` on `Approval.policy` and on the policies of
 * `requirements`, `NamedPrincipalRef.email` for a user reader of the same organisation naming a user, and
 * `Approval.tool_display_name` from the `title` of a seed tool.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { Mock, MockOptions } from './app.js';
import type { Break } from './breaks.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;
/** A seed tool with a `title` ("Create issue"), one without (`mcp:tracker:add_comment`). */
const TITLED_TOOL = 'mcp:tracker:create_issue';
const TITLE = 'Create issue';
const UNTITLED_TOOL = 'mcp:tracker:add_comment';
/** The stored policy the titled tool is matched by (`pol_default`, version 3). */
const POLICY_NAME = 'Ask the members before a call';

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
  const tool = async (): Promise<string> => {
    n += 1;
    const ref = `ext:names:${String(n)}`;
    const answer = await call(tokens.admin, 'POST', '/v1/tools', {
      tool_ref: ref,
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    return ref;
  };
  /** Opens an approval of `ref` as `token`; returns its id. */
  const open = async (token: string, ref: string): Promise<string> => {
    n += 1;
    const answer = await call(token, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: { n } },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    return String(data(answer).id);
  };
  const decide = async (token: string, ref: string): Promise<string> => {
    n += 1;
    const answer = await call(token, 'POST', '/v1/decisions', {
      action: { tool_ref: ref, arguments: { n } },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(data(answer).decision).toBe('step_up');
    return String((data(answer).approval as Json).id);
  };
  const read = async (id: string, token: string): Promise<Json> => {
    const answer = await call(token, 'GET', `/v1/approvals/${id}`);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return data(answer);
  };
  const approve = async (id: string, token = tokens.approver): Promise<Json> => {
    const digest = String((await read(id, token)).action_digest);
    const answer = await call(token, 'POST', `/v1/approvals/${id}/approve`, {
      expected_action_digest: digest,
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return data(answer);
  };
  return { mock, tokens, call, data, tool, open, decide, read, approve };
};

const emailOf = (ref: unknown): unknown => (ref as Json | undefined)?.email;

describe('the mock, rev 21: NamedPrincipalRef.email', () => {
  it('shows a user reader the email of a named user, on requester, approver and resolution_history', async () => {
    const m = await make();
    const id = await m.open(m.tokens.creator_user, await m.tool());
    await m.approve(id);
    const seen = await m.read(id, m.tokens.approver);
    expect(emailOf(seen.requester)).toBe('user_creator@example.test');
    expect(emailOf(seen.approver)).toBe('user_approver@example.test');
    const history = seen.resolution_history as Json[];
    expect(emailOf(history[0]?.by)).toBe('user_approver@example.test');
  });

  it('names the principals of waiting_on with their emails to a user creator', async () => {
    const m = await make();
    const id = await m.open(m.tokens.creator_user, await m.tool());
    await m.read(id, m.tokens.approver);
    const principals = ((await m.read(id, m.tokens.creator_user)).waiting_on as Json)
      .principals as Json[];
    expect(principals.length).toBeGreaterThan(0);
    for (const principal of principals)
      expect(principal.email, String(principal.id)).toBe(`${String(principal.id)}@example.test`);
  });

  it('never gives a service reader an email, for the user it names or on any other reference', async () => {
    const m = await make();
    const id = await m.open(m.tokens.creator, await m.tool());
    await m.approve(id);
    const seen = await m.read(id, m.tokens.creator);
    expect(seen.approver).toMatchObject({ id: 'user_approver', kind: 'user' });
    expect(emailOf(seen.approver)).toBeUndefined();
    expect(emailOf((seen.resolution_history as Json[])[0]?.by)).toBeUndefined();
    expect(emailOf(seen.requester)).toBeUndefined();
    // The same approval, read by a user of the organisation, names the approver with an email.
    expect(emailOf((await m.read(id, m.tokens.approver)).approver)).toBe(
      'user_approver@example.test'
    );
  });

  it('never gives a service principal named as requester an email, for any reader', async () => {
    const m = await make();
    const t = m.tokens;
    const opened: [string, string][] = [
      [await m.open(t.creator, await m.tool()), 'svc_adapter'],
      [await m.open(t.owned_service, await m.tool()), 'svc_owned'],
      [await m.open(t.retired_owned_service, await m.tool()), 'svc_owned_retired'],
      [await m.open(t.approver_owned_service, await m.tool()), 'svc_approver_owned'],
    ];
    for (const [id, sub] of opened)
      for (const token of [t.approver, t.member, t.admin, t.service_owner]) {
        const requester = (await m.read(id, token)).requester as Json;
        expect(requester, sub).toMatchObject({ id: sub, kind: 'service' });
        expect(requester.email, sub).toBeUndefined();
      }
  });

  it('gives every user principal the email ${sub}@example.test, the owner and the approver included', async () => {
    const m = await make();
    const t = m.tokens;
    const owned = await m.open(t.owned_service, await m.tool());
    // The owner is a user the organisation knows once it has called: its service principal's requester is not it.
    const own = await m.open(t.service_owner, await m.tool());
    expect(emailOf((await m.read(own, t.approver)).requester)).toBe('user_owner@example.test');
    expect(emailOf((await m.read(owned, t.service_owner)).requester)).toBeUndefined();
    const memberOwn = await m.open(t.member, await m.tool());
    expect(emailOf((await m.read(memberOwn, t.approver)).requester)).toBe(
      'user_member@example.test'
    );
  });

  it('never gives an agent reader an email', async () => {
    const m = await make();
    const agent = await m.mock.issuer.mint({
      sub: 'agent_names_probe',
      org: 'org_mock',
      aud: m.mock.config.audience,
      exp: Math.floor(Date.now() / 1000) + 60,
      principal_kind: 'agent',
      scope: 'module_api',
    });
    const id = await m.open(m.tokens.creator_user, await m.tool());
    const answer = await m.call(agent, 'GET', `/v1/approvals/${id}`);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const seen = m.data(answer);
    expect(seen.requester).toMatchObject({ id: 'user_creator', kind: 'user' });
    expect(emailOf(seen.requester)).toBeUndefined();
  });

  it('goes to a user reader for a named service principal under email_for_named_service_principal', async () => {
    const m = await make({ breaks: new Set<Break>(['email_for_named_service_principal']) });
    const id = await m.open(m.tokens.creator, await m.tool());
    expect(emailOf((await m.read(id, m.tokens.approver)).requester)).toBe(
      'svc_adapter@example.test'
    );
    // A service reader is still refused: only the kind check of the named principal was dropped.
    expect(emailOf((await m.read(id, m.tokens.creator)).requester)).toBeUndefined();
  });

  it('adds exactly one member, email, to the reference a user reader already read', async () => {
    const m = await make();
    const id = await m.open(m.tokens.creator_user, await m.tool());
    const seen = await m.read(id, m.tokens.approver);
    expect(Object.keys(seen.requester as Json).sort()).toEqual([
      'display_name',
      'email',
      'id',
      'kind',
    ]);
  });

  it('goes to a service reader, for a user and a service principal alike, under the defect email_to_non_user_reader', async () => {
    const m = await make({ breaks: new Set<Break>(['email_to_non_user_reader']) });
    const id = await m.open(m.tokens.creator, await m.tool());
    await m.approve(id);
    const seen = await m.read(id, m.tokens.creator);
    expect(emailOf(seen.approver)).toBe('user_approver@example.test');
    expect(emailOf(seen.requester)).toBe('svc_adapter@example.test');
  });
});

describe('the mock, rev 21: PolicyRef.name', () => {
  it('is the policy name on Approval.policy, and is not the id', async () => {
    const m = await make();
    const id = await m.decide(m.tokens.creator_user, TITLED_TOOL);
    const policy = (await m.read(id, m.tokens.approver)).policy as Json;
    expect(policy).toEqual({ id: 'pol_default', version: 3, name: POLICY_NAME });
    expect(policy.name).not.toBe(policy.id);
  });

  it('is the policy name on the policies of each requirement', async () => {
    const m = await make();
    const ref = await m.tool();
    const created = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      name: 'Names under test',
      subjects: [{ type: 'organization' }],
      targets: { tools: [ref] },
      config: { mode: 'ask', exclude: ['requester'] },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const policyId = String(m.data(created).id);
    expect((await m.call(m.tokens.admin, 'POST', `/v1/policies/${policyId}/publish`)).status).toBe(
      200
    );
    const id = await m.decide(m.tokens.creator_user, ref);
    const seen = await m.read(id, m.tokens.approver);
    const requirements = seen.requirements as { policies: Json[] }[];
    expect(requirements.length).toBeGreaterThan(0);
    for (const requirement of requirements)
      for (const policy of requirement.policies) {
        expect(policy.id).toBe(policyId);
        expect(policy.name).toBe('Names under test');
        expect(policy.name).not.toBe(policy.id);
      }
    expect(seen.policy).toMatchObject({ id: policyId, name: 'Names under test' });
  });

  it('is absent from the Resumption and from a record of the same policy', async () => {
    const m = await make();
    const id = await m.decide(m.tokens.creator, TITLED_TOOL);
    await m.approve(id);
    const policy = (await m.read(id, m.tokens.creator)).policy as Json;
    expect(policy.name).toBe(POLICY_NAME);
    const resumption = m.data(
      await m.call(m.tokens.creator, 'GET', `/v1/approvals/${id}/resumption`)
    );
    expect(resumption.policy).toEqual({ id: 'pol_default', version: 3 });
    const record = await m.call(m.tokens.creator, 'POST', '/v1/records', {
      tool_ref: TITLED_TOOL,
      decision: 'allow',
      policy: { id: policy.id, version: policy.version },
    });
    expect(record.status, JSON.stringify(record.body)).toBe(201);
    expect(m.data(record).policy).toEqual({ id: 'pol_default', version: 3 });
  });

  it('drops a name a record body carries on store, with no 400', async () => {
    const m = await make();
    const record = await m.call(m.tokens.creator, 'POST', '/v1/records', {
      tool_ref: TITLED_TOOL,
      decision: 'allow',
      policy: { id: 'pol_default', version: 3, name: 'pol_default' },
    });
    expect(record.status, JSON.stringify(record.body)).toBe(201);
    expect(m.data(record).policy).toEqual({ id: 'pol_default', version: 3 });
    const read = await m.call(m.tokens.creator, 'GET', `/v1/records/${String(m.data(record).id)}`);
    expect(m.data(read).policy).toEqual({ id: 'pol_default', version: 3 });
  });

  it('names the Resumption policy under name_on_resumption, and a record under policy_name_on_record', async () => {
    const m = await make({
      breaks: new Set<Break>(['name_on_resumption', 'policy_name_on_record']),
    });
    const id = await m.decide(m.tokens.creator, TITLED_TOOL);
    await m.approve(id);
    const resumption = m.data(
      await m.call(m.tokens.creator, 'GET', `/v1/approvals/${id}/resumption`)
    );
    expect(resumption.policy).toMatchObject({ id: 'pol_default', name: POLICY_NAME });
    const record = await m.call(m.tokens.creator, 'POST', '/v1/records', {
      tool_ref: TITLED_TOOL,
      decision: 'allow',
      policy: { id: 'pol_default', version: 3, name: 'sent' },
    });
    expect(m.data(record).policy).toHaveProperty('name');
  });

  it('leaves a version the mock does not hold bare, and never borrows another version’s name', async () => {
    const m = await make();
    const ref = await m.tool();
    const created = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      name: 'Only version 1',
      subjects: [{ type: 'organization' }],
      targets: { tools: [ref] },
      config: { mode: 'ask', exclude: ['requester'] },
    });
    const policyId = String(m.data(created).id);
    await m.call(m.tokens.admin, 'POST', `/v1/policies/${policyId}/publish`);
    const id = await m.decide(m.tokens.creator_user, ref);
    expect(((await m.read(id, m.tokens.approver)).policy as Json).name).toBe('Only version 1');
    // Edit the policy so the approval's version is superseded: the name is the version it was opened at.
    const edited = await m.call(m.tokens.admin, 'PUT', `/v1/policies/${policyId}`, {
      kind: 'tool_invocation',
      name: 'Renamed',
      subjects: [{ type: 'organization' }],
      targets: { tools: [ref] },
      config: { mode: 'ask', exclude: ['requester'] },
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(((await m.read(id, m.tokens.approver)).policy as Json).name).toBe('Only version 1');
  });

  it('is the id under the defect policy_name_is_id', async () => {
    const m = await make({ breaks: new Set<Break>(['policy_name_is_id']) });
    const id = await m.decide(m.tokens.creator_user, TITLED_TOOL);
    expect(((await m.read(id, m.tokens.approver)).policy as Json).name).toBe('pol_default');
  });
});

describe('the mock, rev 21: Approval.tool_display_name', () => {
  it('is the title of a seed tool that has one', async () => {
    const m = await make();
    const id = await m.decide(m.tokens.creator_user, TITLED_TOOL);
    const seen = await m.read(id, m.tokens.approver);
    expect(seen.tool_display_name).toBe(TITLE);
    expect(seen.tool_display_name).not.toBe(seen.tool_ref);
  });

  it('is absent for a seed tool with no title and for a tool registered through the API', async () => {
    const m = await make();
    const seed = await m.read(
      await m.decide(m.tokens.creator_user, UNTITLED_TOOL),
      m.tokens.approver
    );
    expect(seed.tool_ref).toBe(UNTITLED_TOOL);
    expect(seed).not.toHaveProperty('tool_display_name');
    const registered = await m.read(
      await m.open(m.tokens.creator, await m.tool()),
      m.tokens.approver
    );
    expect(registered).not.toHaveProperty('tool_display_name');
  });

  it('is never a Tool member: the catalog read shows no title', async () => {
    const m = await make();
    const tools = m.call(m.tokens.admin, 'GET', '/v1/tools');
    const rows = (await tools).body.data as Json[];
    expect(rows.find((t) => t.tool_ref === TITLED_TOOL)).not.toHaveProperty('title');
  });

  it('is the tool_ref under the defect tool_display_name_is_ref, for a tool with no title', async () => {
    const m = await make({ breaks: new Set<Break>(['tool_display_name_is_ref']) });
    const seed = await m.read(
      await m.decide(m.tokens.creator_user, UNTITLED_TOOL),
      m.tokens.approver
    );
    expect(seed.tool_display_name).toBe(UNTITLED_TOOL);
  });
});

describe('the mock, rev 21: a rev 20 deployment (names: false)', () => {
  it('omits the policy name, the email and the tool display name everywhere', async () => {
    const m = await make({ names: false });
    const id = await m.decide(m.tokens.creator_user, TITLED_TOOL);
    await m.approve(id);
    const seen = await m.read(id, m.tokens.approver);
    expect(seen.policy).toEqual({ id: 'pol_default', version: 3 });
    expect(seen).not.toHaveProperty('tool_display_name');
    expect(seen.requester).not.toHaveProperty('email');
    expect(seen.approver).not.toHaveProperty('email');
  });
});
