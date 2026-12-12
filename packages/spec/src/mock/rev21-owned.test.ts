/**
 * The mock's rev 21 owned approvals (`approvals.created_by_owned`): `created_by=owned` on the list and the stream, the
 * owner of a service principal (`MockOptions.servicePrincipalCreators`, by default `svc_owned` created by
 * `user_owner`) reading that principal's approvals as their creator for `waiting_on`, the arguments rule and `on_deny`
 * but never for `continuation`, a revoked principal (`MockOptions.revokedServicePrincipals` and the control member
 * `revoke_service_principal`) still counting for ownership, and a deployment without the feature
 * (`MockOptions.owned: false`).
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { APPROVER_SURFACE_CLIENT, createMock, USER_RESOLVE_SCOPE } from './app.js';
import type { Mock, MockOptions } from './app.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;
const FEATURE = 'approvals.created_by_owned';
/** The mock's tool whose matching policy is `ask` and states `on_deny: resume` (see `MOCK_FIXTURES.on_deny_tool_ref`). */
const ON_DENY_TOOL = 'mcp:tracker:create_issue';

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
  const control = async (body: Json): Promise<number> =>
    (
      await mock.app.request('/__mock/control', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).status;
  const data = (answer: { body: Json }): Json => answer.body.data as Json;
  let n = 0;
  /** Registers an organisation-owned external tool; `show` sets `show_arguments_to_approvers`. */
  const tool = async (show = false): Promise<string> => {
    n += 1;
    const ref = `ext:owned:${String(n)}`;
    const answer = await call(tokens.admin, 'POST', '/v1/tools', {
      tool_ref: ref,
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
      ...(show ? { show_arguments_to_approvers: true } : {}),
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    return ref;
  };
  /** Opens an approval of `ref` as `token`, with an explicit continuation; returns its id. */
  const open = async (token: string, ref: string, args: Json): Promise<string> => {
    const answer = await call(token, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: args },
      continuation: { kind: 'langgraph', delivery: 'pull' },
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    return String(data(answer).id);
  };
  /** A decision on the on_deny tool as `token`: a step-up whose approval carries `on_deny`; returns its id. */
  const askOnDeny = async (token: string, args: Json): Promise<string> => {
    const answer = await call(token, 'POST', '/v1/decisions', {
      action: { tool_ref: ON_DENY_TOOL, arguments: args },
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
  const ids = async (query: string, token: string): Promise<string[]> => {
    const answer = await call(token, 'GET', `/v1/approvals${query}`);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return (answer.body.data as Json[]).map((row) => String(row.id));
  };
  /** Opens the stream at `query` as `token`, runs `act`, and returns every event delivered until 60 ms of quiet. */
  const events = async (
    query: string,
    act: () => Promise<unknown>,
    token: string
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
  const mintAgent = (): Promise<string> =>
    mock.issuer.mint({
      sub: 'agent_owned_probe',
      org: 'org_mock',
      aud: mock.config.audience,
      exp: Math.floor(Date.now() / 1000) + 60,
      principal_kind: 'agent',
      scope: 'module_api',
    });
  /**
   * Three approvals of one tool: the owner's own, the owned service principal's and the other service principal's
   * (`svc_other`, which no user of the mock created).
   */
  const three = async (): Promise<{ own: string; owned: string; others: string }> => {
    const ref = await tool();
    return {
      own: await open(tokens.service_owner, ref, { n: 1 }),
      owned: await open(tokens.owned_service, ref, { n: 2 }),
      others: await open(tokens.other_service, ref, { n: 3 }),
    };
  };
  return {
    mock,
    tokens,
    call,
    control,
    data,
    tool,
    open,
    askOnDeny,
    read,
    ids,
    events,
    mintAgent,
    three,
  };
};

/** The members only the creator (and, rev 21, the owner) reads. */
const CREATOR_ONLY = ['waiting_on', 'on_deny', 'continuation'] as const;

describe('the mock, rev 21: created_by=owned and owner visibility', () => {
  it('advertises approvals.created_by_owned wherever it serves approvals, and not with the option off', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const m = await make({ deployment });
      const caps = m.data(await m.call(m.tokens.creator_user, 'GET', '/v1/capabilities'));
      expect(caps.features, deployment).toContain(FEATURE);
    }
    const off = await make({ owned: false });
    const caps = off.data(await off.call(off.tokens.creator_user, 'GET', '/v1/capabilities'));
    expect(caps.features).not.toContain(FEATURE);
    const noApprovals = await make({ advertise: ['policies'] });
    const without = noApprovals.data(
      await noApprovals.call(noApprovals.tokens.creator_user, 'GET', '/v1/capabilities')
    );
    expect(without.features).not.toContain(FEATURE);
  });

  it("lists the owner's own approvals and its service principal's, and not another service principal's", async () => {
    const m = await make();
    const { own, owned, others } = await m.three();
    const listed = await m.ids('?created_by=owned', m.tokens.service_owner);
    expect(listed).toContain(own);
    expect(listed).toContain(owned);
    expect(listed).not.toContain(others);
    // `me` stays the caller's own.
    const mine = await m.ids('?created_by=me', m.tokens.service_owner);
    expect(mine).toContain(own);
    expect(mine).not.toContain(owned);
  });

  it('combines owned with state as AND', async () => {
    const m = await make();
    const { own, owned } = await m.three();
    expect(
      (await m.call(m.tokens.owned_service, 'POST', `/v1/approvals/${owned}/withdraw`)).status
    ).toBe(200);
    const pending = await m.ids('?created_by=owned&state=pending', m.tokens.service_owner);
    expect(pending).toContain(own);
    expect(pending).not.toContain(owned);
    expect(await m.ids('?created_by=owned&state=withdrawn', m.tokens.service_owner)).toContain(
      owned
    );
  });

  it("keeps a revoked service principal's approvals on the owner's list", async () => {
    const m = await make();
    const { own, owned, others } = await m.three();
    expect(await m.control({ revoke_service_principal: 'svc_owned' })).toBe(200);
    // Revoked: its token is refused.
    expect((await m.call(m.tokens.owned_service, 'GET', '/v1/approvals')).status).toBe(401);
    const listed = await m.ids('?created_by=owned', m.tokens.service_owner);
    expect(listed).toEqual(expect.arrayContaining([own, owned]));
    expect(listed).not.toContain(others);
    // And the owner still reads it as its creator.
    expect((await m.read(owned, m.tokens.service_owner)).waiting_on).toBeDefined();
  });

  it('starts with the principals of revokedServicePrincipals revoked, and a reset keeps only those', async () => {
    const m = await make({ revokedServicePrincipals: ['svc_other'] });
    expect((await m.call(m.tokens.other_service, 'GET', '/v1/approvals')).status).toBe(401);
    expect((await m.call(m.tokens.owned_service, 'GET', '/v1/approvals')).status).toBe(200);
    expect(await m.control({ revoke_service_principal: 'svc_owned' })).toBe(200);
    expect((await m.call(m.tokens.owned_service, 'GET', '/v1/approvals')).status).toBe(401);
    expect(await m.control({ reset: true })).toBe(200);
    expect((await m.call(m.tokens.owned_service, 'GET', '/v1/approvals')).status).toBe(200);
    expect((await m.call(m.tokens.other_service, 'GET', '/v1/approvals')).status).toBe(401);
  });

  it('refuses a revoke or a retire that names no string', async () => {
    const m = await make();
    expect(await m.control({ revoke_service_principal: 3 })).toBe(400);
    expect(await m.control({ retire_service_principal: 3 })).toBe(400);
  });

  it('keeps a retired principal revoked across a reset, and its approval on the owner list', async () => {
    const m = await make();
    const ref = await m.tool();
    const id = await m.open(m.tokens.retired_owned_service, ref, { n: 1 });
    expect(await m.control({ retire_service_principal: 'svc_owned_retired' })).toBe(200);
    expect(await m.control({ reset: true })).toBe(200);
    expect((await m.call(m.tokens.retired_owned_service, 'GET', '/v1/approvals')).status).toBe(401);
    expect(await m.ids('?created_by=owned&state=pending', m.tokens.service_owner)).toContain(id);
  });

  it("never makes the owner eligible to approve: it reads its service principal's arguments as the owner only", async () => {
    const m = await make();
    const ref = await m.tool(true);
    const id = await m.open(m.tokens.owned_service, ref, { amount: 3 });
    const asOwner = await m.read(id, m.tokens.service_owner);
    expect(asOwner.arguments).toEqual({ amount: 3 });
    expect(asOwner).not.toHaveProperty('available_actions');
    const off = await make({ owned: false });
    const offRef = await off.tool(true);
    const offId = await off.open(off.tokens.owned_service, offRef, { amount: 3 });
    const offRead = await off.read(offId, off.tokens.service_owner);
    expect(offRead).not.toHaveProperty('arguments');
    expect(offRead.arguments_state).toBe('withheld');
  });

  it('still delivers to the open owned stream the event of an approval whose principal was revoked meanwhile', async () => {
    const m = await make();
    const ref = await m.tool();
    const id = await m.open(m.tokens.owned_service, ref, { n: 1 });
    const digest = String((await m.read(id, m.tokens.service_owner)).action_digest);
    const delivered = await m.events(
      '?created_by=owned',
      async () => {
        expect(await m.control({ revoke_service_principal: 'svc_owned' })).toBe(200);
        const approved = await m.call(m.tokens.approver, 'POST', `/v1/approvals/${id}/approve`, {
          expected_action_digest: digest,
        });
        expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      },
      m.tokens.service_owner
    );
    const event = delivered.find((e) => e.id === id);
    expect(event?.state).toBe('approved');
  });

  it('answers owned 400 to a service principal and to an agent', async () => {
    const m = await make();
    for (const token of [m.tokens.owned_service, m.tokens.creator, await m.mintAgent()]) {
      for (const path of [
        '/v1/approvals?created_by=owned',
        '/v1/approvals/stream?created_by=owned',
      ]) {
        const answer = await m.call(token, 'GET', path);
        expect(answer.status, path).toBe(400);
        expect(String(answer.body.type), path).toMatch(/invalid_request$/);
      }
    }
  });

  it("gives the owner the creator's waiting_on, arguments and on_deny of its service principal's approval, and not its continuation", async () => {
    const m = await make();
    const id = await m.askOnDeny(m.tokens.owned_service, { title: 'owned on deny' });
    // An approver has called, so waiting_on names someone.
    await m.call(m.tokens.approver, 'GET', '/v1/capabilities');
    const asOwner = await m.read(id, m.tokens.service_owner);
    const waiting = asOwner.waiting_on as Json;
    expect(typeof waiting.count).toBe('number');
    expect(Array.isArray(waiting.principals)).toBe(true);
    expect((waiting.principals as Json[]).length).toBeLessThanOrEqual(5);
    expect(asOwner.on_deny).toBe('resume');
    expect(asOwner).not.toHaveProperty('continuation');
    expect(asOwner.continuation_kind).toBe('langgraph');
    // The service principal itself reads the count only, and its continuation.
    const asCreator = await m.read(id, m.tokens.owned_service);
    expect(asCreator.waiting_on).toEqual({ count: expect.any(Number) as number });
    expect(asCreator.on_deny).toBe('resume');
    expect(asCreator.continuation).toEqual({ kind: 'langgraph', delivery: 'pull' });
    // Another user reads none of the creator's members.
    const asMember = await m.read(id, m.tokens.member);
    for (const member of CREATOR_ONLY) expect(asMember, member).not.toHaveProperty(member);
  });

  it('gives the owner on_deny on its list row and its stream event, and never continuation', async () => {
    const m = await make();
    const id = await m.askOnDeny(m.tokens.owned_service, { title: 'owned stream' });
    // The mock delivers an event when an approval changes: its creator withdraws it.
    const delivered = await m.events(
      '?created_by=owned',
      () => m.call(m.tokens.owned_service, 'POST', `/v1/approvals/${id}/withdraw`),
      m.tokens.service_owner
    );
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.on_deny).toBe('resume');
    expect(delivered[0]).not.toHaveProperty('continuation');
    const answer = await m.call(m.tokens.service_owner, 'GET', '/v1/approvals?created_by=owned');
    const row = (answer.body.data as Json[]).find((r) => r.id === delivered[0]?.id);
    expect(row?.on_deny).toBe('resume');
    expect(row).not.toHaveProperty('continuation');
    expect(row).not.toHaveProperty('waiting_on');
  });

  it('shows the owner the arguments as to the creator, though it is not eligible to approve', async () => {
    const m = await make();
    const ref = await m.tool(true);
    // Only user_approver may approve, so the owner sees the arguments as the creator, not as an approver.
    const created = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      subjects: [{ type: 'organization' }],
      targets: { tools: [ref] },
      config: { mode: 'ask', approvers: [{ user: 'user_approver' }] },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const policyId = String(m.data(created).id);
    expect((await m.call(m.tokens.admin, 'POST', `/v1/policies/${policyId}/publish`)).status).toBe(
      200
    );
    const id = await m.open(m.tokens.owned_service, ref, { amount: 7 });
    const asOwner = await m.read(id, m.tokens.service_owner);
    expect(asOwner.arguments).toEqual({ amount: 7 });
    expect(asOwner.arguments_state).toBe('shown');
    const asMember = await m.read(id, m.tokens.member);
    expect(asMember).not.toHaveProperty('arguments');
    expect(asMember.arguments_state).toBe('withheld');
    // A deployment without the feature: the owner is neither the creator nor eligible.
    const off = await make({ owned: false });
    const offRef = await off.tool(true);
    const offPolicy = await off.call(off.tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      subjects: [{ type: 'organization' }],
      targets: { tools: [offRef] },
      config: { mode: 'ask', approvers: [{ user: 'user_approver' }] },
    });
    const offPolicyId = String(off.data(offPolicy).id);
    await off.call(off.tokens.admin, 'POST', `/v1/policies/${offPolicyId}/publish`);
    const offId = await off.open(off.tokens.owned_service, offRef, { amount: 7 });
    const offRead = await off.read(offId, off.tokens.service_owner);
    expect(offRead).not.toHaveProperty('arguments');
    expect(offRead.arguments_state).toBe('withheld');
  });

  it('delivers on the stream with owned the same approvals the list gives', async () => {
    const m = await make();
    const made = await m.three();
    // Each creator withdraws its own, so each approval changes once while the stream is open.
    const delivered = await m.events(
      '?created_by=owned',
      async () => {
        for (const [token, id] of [
          [m.tokens.service_owner, made.own],
          [m.tokens.owned_service, made.owned],
          [m.tokens.other_service, made.others],
        ] as const)
          expect((await m.call(token, 'POST', `/v1/approvals/${id}/withdraw`)).status).toBe(200);
      },
      m.tokens.service_owner
    );
    const streamed = delivered.map((e) => String(e.id));
    expect(streamed).toEqual(expect.arrayContaining([made.own, made.owned]));
    expect(streamed).not.toContain(made.others);
    const listed = await m.ids('?created_by=owned', m.tokens.service_owner);
    expect([...new Set(streamed)].sort()).toEqual([...listed].sort());
  });

  it('takes servicePrincipalCreators: a principal not listed has no owner', async () => {
    const m = await make({ servicePrincipalCreators: { svc_other: 'user_owner' } });
    const { own, owned, others } = await m.three();
    const listed = await m.ids('?created_by=owned', m.tokens.service_owner);
    expect(listed).toEqual(expect.arrayContaining([own, others]));
    expect(listed).not.toContain(owned);
  });

  it('without the feature: owned is 400, and the owner reads the non-creator view', async () => {
    const m = await make({ owned: false });
    for (const path of [
      '/v1/approvals?created_by=owned',
      '/v1/approvals/stream?created_by=owned',
    ]) {
      const answer = await m.call(m.tokens.service_owner, 'GET', path);
      expect(answer.status, path).toBe(400);
    }
    const id = await m.askOnDeny(m.tokens.owned_service, { title: 'owned off' });
    const asOwner = await m.read(id, m.tokens.service_owner);
    for (const member of CREATOR_ONLY) expect(asOwner, member).not.toHaveProperty(member);
  });

  it("does not change what scenarios before rev 21 see: the adapter's approvals have no owner", async () => {
    const m = await make();
    const ref = await m.tool();
    const id = await m.open(m.tokens.creator, ref, { n: 1 });
    for (const token of [m.tokens.admin, m.tokens.creator_user, m.tokens.service_owner]) {
      const seen = await m.read(id, token);
      for (const member of CREATOR_ONLY) expect(seen, member).not.toHaveProperty(member);
    }
    expect(await m.ids('?created_by=owned', m.tokens.admin)).not.toContain(id);
  });
});

describe('the mock, rev 21: the owner counts as the requester for every self-approval rule', () => {
  /** A token of `user_approver`, the owner of `svc_approver_owned`, issued to the approver surface. */
  const surfaceToken = (m: Awaited<ReturnType<typeof make>>): Promise<string> =>
    m.mock.issuer.mint({
      sub: 'user_approver',
      org: 'org_mock',
      aud: m.mock.config.audience,
      exp: Math.floor(Date.now() / 1000) + 600,
      principal_kind: 'user',
      scope: USER_RESOLVE_SCOPE,
      client_id: APPROVER_SURFACE_CLIENT,
    });
  /** Opens an approval as `svc_approver_owned` (created by `user_approver`); returns its id and digest. */
  const openOwnedByApprover = async (
    m: Awaited<ReturnType<typeof make>>,
    ref?: string
  ): Promise<{ id: string; digest: string }> => {
    const id = await m.open(m.tokens.approver_owned_service, ref ?? (await m.tool()), { n: 1 });
    return { id, digest: String((await m.read(id, m.tokens.admin)).action_digest) };
  };
  const approve = (
    m: Awaited<ReturnType<typeof make>>,
    token: string,
    opened: { id: string; digest: string }
  ) =>
    m.call(token, 'POST', `/v1/approvals/${opened.id}/approve`, {
      expected_action_digest: opened.digest,
    });
  /** Publishes an ask policy on a new tool with `config`; returns the tool. */
  const askTool = async (m: Awaited<ReturnType<typeof make>>, config: Json): Promise<string> => {
    const ref = await m.tool();
    const created = await m.call(m.tokens.admin, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      subjects: [{ type: 'organization' }],
      targets: { tools: [ref] },
      config: { mode: 'ask', ...config },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const published = await m.call(
      m.tokens.admin,
      'POST',
      `/v1/policies/${String(m.data(created).id)}/publish`
    );
    expect(published.status).toBe(200);
    return ref;
  };

  it('bars the owner as the creator is barred, and not without the feature', async () => {
    const m = await make();
    const opened = await openOwnedByApprover(m);
    const refused = await approve(m, m.tokens.approver, opened);
    expect(refused.status).toBe(403);
    expect(String(refused.body.type)).toMatch(/not_eligible$/);
    const off = await make({ owned: false });
    expect((await approve(off, off.tokens.approver, await openOwnedByApprover(off))).status).toBe(
      200
    );
  });

  it('leaves the owner out of waiting_on, and not without the feature', async () => {
    const names = async (m: Awaited<ReturnType<typeof make>>): Promise<unknown[]> => {
      await m.call(m.tokens.approver, 'GET', '/v1/capabilities');
      const { id } = await openOwnedByApprover(m);
      const waiting = (await m.read(id, m.tokens.approver)).waiting_on as Json | undefined;
      // With the feature the approver reads it as the owner; without, the creator (a service principal) is asked.
      return ((waiting?.principals ?? []) as Json[]).map((p) => p.id);
    };
    expect(await names(await make())).not.toContain('user_approver');
    const off = await make({ owned: false });
    await off.call(off.tokens.approver, 'GET', '/v1/capabilities');
    const { id } = await openOwnedByApprover(off);
    expect((await off.read(id, off.tokens.approver)).waiting_on).toBeUndefined();
    const asCreator = (await off.read(id, off.tokens.approver_owned_service)).waiting_on as Json;
    expect(asCreator.count).toBeGreaterThanOrEqual(1);
  });

  it('lets the owner resolve from the approver surface exactly as the creator may, and not elsewhere', async () => {
    const m = await make();
    const fromSurface = await approve(m, await surfaceToken(m), await openOwnedByApprover(m));
    expect(fromSurface.status, JSON.stringify(fromSurface.body)).toBe(200);
    expect((await approve(m, m.tokens.approver, await openOwnedByApprover(m))).status).toBe(403);
  });

  it('never lets exclude: requester count the owner, from any surface, and does without the feature', async () => {
    const m = await make();
    const ref = await askTool(m, {
      approvers: [{ user: 'user_approver' }],
      exclude: ['requester'],
    });
    const opened = await openOwnedByApprover(m, ref);
    expect((await approve(m, await surfaceToken(m), opened)).status).toBe(403);
    expect((await approve(m, m.tokens.approver, opened)).status).toBe(403);
    const requirement = ((await m.read(opened.id, m.tokens.admin)).requirements as Json[])[0];
    expect(requirement?.eligible_count).toBe(0);
    const off = await make({ owned: false });
    const offRef = await askTool(off, {
      approvers: [{ user: 'user_approver' }],
      exclude: ['requester'],
    });
    const offOpened = await openOwnedByApprover(off, offRef);
    const offRequirement = (
      (await off.read(offOpened.id, off.tokens.admin)).requirements as Json[]
    )[0];
    expect(offRequirement).not.toHaveProperty('eligible_count');
    expect((await approve(off, off.tokens.approver, offOpened)).status).toBe(200);
  });

  it('bars an administrator owner under break-glass as it bars an administrator creator', async () => {
    const m = await make({ servicePrincipalCreators: { svc_approver_owned: 'user_admin' } });
    const ref = await askTool(m, { approvers: [{ user: 'user_approver' }] });
    const opened = await openOwnedByApprover(m, ref);
    // user_admin holds the administrator role, so break-glass would let it answer, but it is the owner.
    expect((await approve(m, m.tokens.admin, opened)).status).toBe(403);
    const off = await make({
      owned: false,
      servicePrincipalCreators: { svc_approver_owned: 'user_admin' },
    });
    const offRef = await askTool(off, { approvers: [{ user: 'user_approver' }] });
    expect(
      (await approve(off, off.tokens.admin, await openOwnedByApprover(off, offRef))).status
    ).toBe(200);
  });
});
