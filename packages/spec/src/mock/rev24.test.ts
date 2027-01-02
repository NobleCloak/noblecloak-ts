/**
 * The mock's rev 24 behaviour that the scenarios do not reach: who counts as the same caller, undoing a
 * deployment-applied change, what requirement counts and waiting lists say of an undo, self policies and the tool's
 * own mode as denies, the reversals it knows, a join, and, of an undo the deployment runs itself, the link it waits for
 * and what a further undo is answered.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock, MOCK_REVERSAL_TOOL_REF, MOCK_REVERSIBLE_TOOL_REF } from './app.js';
import type { Mock, MockOptions } from './app.js';
import { eventsDuring } from './stream.test-support.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;

const DIGEST = 'a'.repeat(64);
const CONTINUATION = { kind: 'langgraph', delivery: 'pull' };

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
  const tool = async (ref?: string): Promise<string> => {
    n += 1;
    const toolRef = ref ?? `ext:rev24:${String(n)}`;
    const made = await call(tokens.admin, 'POST', '/v1/tools', {
      tool_ref: toolRef,
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return toolRef;
  };
  const publish = async (
    ref: string,
    config: Json,
    subject: Json = { type: 'organization' },
    token = tokens.admin
  ): Promise<void> => {
    const made = await call(token, 'POST', '/v1/policies', {
      kind: 'tool_invocation',
      subjects: [subject],
      targets: { tools: [ref] },
      config,
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const published = await call(token, 'POST', `/v1/policies/${String(made.data.id)}/publish`);
    expect(published.status, JSON.stringify(published.body)).toBe(200);
  };
  const read = async (id: string, token = tokens.admin): Promise<Json> =>
    (await call(token, 'GET', `/v1/approvals/${id}`)).data;
  const open = (token: string, ref: string, undo?: Json, args: Json = { n: 1 }) =>
    call(token, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arguments: args },
      continuation: CONTINUATION,
      ...(undo === undefined ? {} : { undo_of: undo }),
    });
  const approve = async (id: string, token = tokens.approver) =>
    call(token, 'POST', `/v1/approvals/${id}/approve`, {
      expected_action_digest: (await read(id, token)).action_digest,
    });
  const consume = async (id: string, token: string, ref: string, args: Json = { n: 1 }) => {
    const resumption = await call(token, 'GET', `/v1/approvals/${id}/resumption`);
    const done = await call(token, 'POST', `/v1/approvals/${id}/consume`, {
      resume_token: resumption.data.resume_token,
      action: { tool_ref: ref, arguments: args },
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
  };
  /** A used approval of `ref` that `token` opened and the approvers answered. */
  const used = async (ref: string, token = tokens.creator_user, approvers = [tokens.approver]) => {
    const opened = await open(token, ref);
    const id = String(opened.data.id);
    for (const approver of approvers) expect((await approve(id, approver)).status).toBe(200);
    await consume(id, token, ref);
    return id;
  };
  /** Opens `ref` through a caller that keeps the arguments, its opener's `evaluated` as given. */
  const openByOpener = (token: string, ref: string, evaluated: Json[] = [], undo?: Json) =>
    call(token, 'POST', '/v1/approvals', {
      action: { tool_ref: ref, arg_digest: DIGEST },
      continuation: CONTINUATION,
      opener: {
        view: { arguments: {}, default: 'withhold', withheld: [], masked: [] },
        evaluated,
      },
      ...(undo === undefined ? {} : { undo_of: undo }),
    });
  /** As `used`, opened by `token` as `openByOpener` does. */
  const usedByOpener = async (ref: string, token: string, approver = tokens.approver) => {
    const opened = await openByOpener(token, ref);
    const id = String(opened.data.id);
    expect((await approve(id, approver)).status).toBe(200);
    const resumption = await call(token, 'GET', `/v1/approvals/${id}/resumption`);
    const done = await call(token, 'POST', `/v1/approvals/${id}/consume`, {
      resume_token: resumption.data.resume_token,
      action: { tool_ref: ref, arg_digest: DIGEST },
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return id;
  };
  const idOf = async (token: string): Promise<string> => {
    const opened = await open(token, 'mcp:tracker:create_issue', undefined, { who: token });
    return String(((await read(String(opened.data.id), token)).requester as Json).id);
  };
  return {
    mock,
    tokens,
    call,
    tool,
    publish,
    read,
    open,
    openByOpener,
    approve,
    consume,
    used,
    usedByOpener,
    idOf,
  };
};

describe('the mock, rev 24', () => {
  it('lists the feature, and without it neither lists it nor takes the member', async () => {
    const on = await make();
    const off = await make({ undoOf: false });
    const features = async (m: typeof on): Promise<unknown> =>
      (await m.call(m.tokens.creator, 'GET', '/v1/capabilities')).data.features;
    expect(await features(on)).toContain('approvals.undo_of');
    expect(await features(off)).not.toContain('approvals.undo_of');
    const refused = await off.open(off.tokens.creator_user, 'mcp:tracker:create_issue', {
      approval_id: 'apr_none',
    });
    expect([refused.status, refused.body.member]).toEqual([400, 'undo_of']);
  });

  it('names the original on a row of the list and on a stream event, and gives no requirements where none were', async () => {
    const m = await make();
    const ref = await m.tool();
    const original = await m.used(ref);
    let undo = '';
    const events = await eventsDuring(m.mock, m.tokens.approver, async () => {
      undo = String(
        (await m.open(m.tokens.creator_user, ref, { approval_id: original }, { n: 0 })).data.id
      );
      expect((await m.approve(undo)).status).toBe(200);
    });
    expect(events.map((e) => e.undo_of)).toContainEqual({ approval_id: original });
    const rows = (await m.call(m.tokens.approver, 'GET', '/v1/approvals?limit=200'))
      .data as unknown as Json[];
    expect(rows.find((row) => row.id === undo)?.undo_of).toEqual({ approval_id: original });
    expect(await m.read(undo)).not.toHaveProperty('requirements');
  });

  it('lets a person known only through a caller name only an original opened through that caller', async () => {
    const m = await make();
    const ref = await m.tool();
    const original = await m.usedByOpener(ref, m.tokens.external_person);
    const elsewhere = await m.open(m.tokens.external_elsewhere, ref, { approval_id: original });
    expect([elsewhere.status, elsewhere.body.code]).toEqual([422, 'original_not_found']);
    // Another person through the same caller, and a member, may.
    const same = await m.open(m.tokens.external_approver, ref, { approval_id: original });
    expect(same.status, JSON.stringify(same.body)).toBe(201);
    await m.call(
      m.tokens.external_approver,
      'POST',
      `/v1/approvals/${String(same.data.id)}/withdraw`
    );
    expect((await m.open(m.tokens.approver, ref, { approval_id: original })).status).toBe(201);
  });

  it('has an undo of a deployment-applied change approved by an administrator only', async () => {
    const m = await make();
    const ref = await m.tool();
    const proposed = await m.call(m.tokens.creator_user, 'POST', '/v1/approvals', {
      action: {
        tool_ref: 'tool:noblecloak:propose-policy-set',
        arguments: {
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
              policy: {
                kind: 'tool_invocation',
                subjects: [{ type: 'role', id: 'everyone' }],
                targets: { tools: [ref] },
                config: { mode: 'ask' },
              },
            },
          ],
        },
      },
      continuation: { kind: 'mcp_held', delivery: 'held' },
    });
    const original = String(proposed.data.id);
    expect((await m.approve(original, m.tokens.admin)).status).toBe(200);
    expect((await m.read(original)).state).toBe('consumed');
    const undo = await m.open(m.tokens.creator_user, await m.tool(), { approval_id: original });
    const id = String(undo.data.id);
    const byMember = await m.approve(id, m.tokens.approver);
    expect([byMember.status, String(byMember.body.type).split('/').at(-1)]).toEqual([
      403,
      'not_eligible',
    ]);
    expect((await m.approve(id, m.tokens.admin)).status).toBe(200);
  });

  it("counts the original's requester and the starter out of what a copied requirement needs and waits on", async () => {
    const m = await make();
    const creator = await m.idOf(m.tokens.creator_user);
    const approver = await m.idOf(m.tokens.approver);
    const admin = await m.idOf(m.tokens.admin);
    const original = await m.tool();
    await m.publish(original, {
      mode: 'ask',
      approvers: [{ user: creator }, { user: approver }, { user: admin }],
      approvals_needed: 2,
      exclude: ['requester'],
    });
    const used = await m.used(original, m.tokens.creator_user, [m.tokens.approver, m.tokens.admin]);
    const undo = await m.open(m.tokens.approver, await m.tool(), { approval_id: used });
    const read = await m.read(String(undo.data.id), m.tokens.approver);
    expect(read.requirements).toMatchObject([{ eligible_count: 1 }]);
    const waiting = (read.waiting_on as { principals: Json[] }).principals.map((p) => p.id);
    expect(waiting).toContain(admin);
    expect(waiting).not.toContain(creator);
    expect(waiting).not.toContain(approver);
  });

  it('adds to a joined undo what the call now asks, and frees its starter from neither', async () => {
    const m = await make();
    const approver = await m.idOf(m.tokens.approver);
    const original = await m.tool();
    await m.publish(original, {
      mode: 'ask',
      approvers: [{ user: approver }],
      exclude: ['requester'],
    });
    const used = await m.used(original);
    const back = await m.tool();
    const first = await m.open(m.tokens.approver, back, { approval_id: used });
    await m.publish(back, {
      mode: 'ask',
      approvers: [{ role: 'finance' }],
      exclude: ['requester'],
    });
    const again = await m.open(m.tokens.approver, back, { approval_id: used });
    expect(again.data).toMatchObject({ id: first.data.id, created: false });
    const id = String(first.data.id);
    expect((await m.read(id)).requirements).toMatchObject([
      { approvers: [{ user: approver }] },
      { approvers: [{ role: 'finance' }] },
    ]);
    expect((await m.approve(id, m.tokens.approver_from_surface)).status).toBe(403);
  });

  it('counts once a requirement the undo and its original both ask, listing both policies', async () => {
    const m = await make();
    const original = await m.tool();
    const back = await m.tool();
    await m.publish(original, { mode: 'ask', approvers: [{ role: 'finance' }] });
    await m.publish(back, { mode: 'ask', approvers: [{ role: 'finance' }] });
    const used = await m.used(original, m.tokens.creator_user, [m.tokens.admin]);
    const undo = await m.open(m.tokens.creator_user, back, { approval_id: used });
    const requirements = (await m.read(String(undo.data.id))).requirements as Json[];
    expect(requirements).toHaveLength(1);
    expect(requirements[0]?.policies).toHaveLength(2);
  });

  it("refuses an undo the original's requester is denied by their own policy, and not by another's", async () => {
    const m = await make();
    const original = await m.tool();
    const back = await m.tool();
    const used = await m.used(original);
    const person = await m.idOf(m.tokens.approver);
    await m.publish(back, { mode: 'deny' }, { type: 'user', id: person }, m.tokens.approver);
    // The approver's own policy denies the approver, and nobody else.
    const own = await m.open(m.tokens.approver, back, { approval_id: used });
    expect([own.status, own.body.code]).toEqual([422, 'denied']);
    const other = await m.open(m.tokens.admin, back, { approval_id: used });
    expect(other.status, JSON.stringify(other.body)).toBe(201);
    await m.call(m.tokens.admin, 'POST', `/v1/approvals/${String(other.data.id)}/withdraw`);
    const creator = await m.idOf(m.tokens.creator_user);
    await m.publish(back, { mode: 'deny' }, { type: 'user', id: creator }, m.tokens.creator_user);
    const requester = await m.open(m.tokens.admin, back, { approval_id: used });
    expect([requester.status, requester.body.code]).toEqual([422, 'denied']);
  });

  it("holds a role deny against the original's requester by the roles it knows, where none are stated", async () => {
    const m = await make();
    const original = await m.tool();
    const back = await m.tool();
    // The administrator holds the role, and the person who starts the undo does not.
    const used = await m.used(original, m.tokens.admin);
    await m.publish(back, { mode: 'deny' }, { type: 'role', id: 'policy_admin' });
    const refused = await m.open(m.tokens.creator_user, back, { approval_id: used });
    expect([refused.status, refused.body.code]).toEqual([422, 'denied']);
    expect((await m.open(m.tokens.creator_user, back)).status).toBe(201);
  });

  it("holds a deny by user against the original's requester whatever roles are stated", async () => {
    const m = await make();
    const ref = await m.tool();
    const back = await m.tool();
    const original = await m.usedByOpener(ref, m.tokens.external_person);
    const requester = String(((await m.read(original)).requester as Json).id);
    await m.publish(back, { mode: 'deny' }, { type: 'user', id: requester });
    const refused = await m.open(m.tokens.external_approver, back, {
      approval_id: original,
      requester_roles: ['finance'],
    });
    expect([refused.status, refused.body.code]).toEqual([422, 'denied']);
  });

  it("takes from an opener a policy that governs the call for the original's requester alone, and asks nothing for it", async () => {
    const m = await make();
    const ref = await m.tool();
    const back = await m.tool();
    const atEdge = await m.usedByOpener(ref, m.tokens.external_person);
    const byMember = await m.used(ref);
    const asks = { mode: 'ask', approvers: [{ role: 'finance' }] };
    await m.publish(back, asks, { type: 'role', id: 'finance' });
    const evaluated = [{ policy: { id: [...m.mock.state.policies.keys()].at(-1), version: 1 } }];
    const undo = (approval_id: string, roles: Json = {}) =>
      m.openByOpener(m.tokens.external_approver, back, evaluated, { approval_id, ...roles });
    const neither = await undo(atEdge);
    expect([neither.status, neither.body.member]).toEqual([400, 'opener.evaluated[0].policy']);
    // This caller may not name a member's original: that is the answer, not one about the policy.
    const hidden = await undo(byMember);
    expect([hidden.status, hidden.body.code]).toEqual([422, 'original_not_found']);
    const opened = await undo(atEdge, { requester_roles: ['finance'] });
    expect(opened.status, JSON.stringify(opened.body)).toBe(201);
    expect(await m.read(String(opened.data.id))).not.toHaveProperty('requirements');
  });

  it("bars the owner of the service principal that opened the original, and the member its external requester is, from another's undo", async () => {
    const m = await make();
    const approver = await m.idOf(m.tokens.approver);
    const admin = await m.idOf(m.tokens.admin);
    const ref = await m.tool();
    const back = await m.tool();
    await m.publish(ref, {
      mode: 'ask',
      approvers: [{ user: approver }, { user: admin }],
      exclude: ['requester'],
    });
    const originals = [
      await m.used(ref, m.tokens.approver_owned_service, [m.tokens.admin]),
      await m.usedByOpener(ref, m.tokens.external_approver, m.tokens.admin),
    ];
    for (const original of originals) {
      const undo = await m.open(m.tokens.creator_user, back, { approval_id: original });
      const id = String(undo.data.id);
      for (const token of [m.tokens.approver, m.tokens.approver_from_surface])
        expect((await m.approve(id, token)).status, original).toBe(403);
      expect((await m.approve(id, m.tokens.admin)).status, original).toBe(200);
    }
  });

  it('leaves the requester of an original with no requirements free to approve its undo', async () => {
    const m = await make();
    const ref = await m.tool();
    const used = await m.used(ref, m.tokens.approver, [m.tokens.admin]);
    expect(await m.read(used)).not.toHaveProperty('requirements');
    const undo = await m.open(m.tokens.creator_user, ref, { approval_id: used }, { n: 0 });
    const id = String(undo.data.id);
    expect((await m.approve(id, m.tokens.creator_user)).status).toBe(403);
    expect((await m.approve(id, m.tokens.approver)).status).toBe(200);
  });

  it('is not used by a decision of the restoring call', async () => {
    const m = await make();
    const ref = await m.tool();
    const used = await m.used(ref);
    const undo = await m.open(m.tokens.creator_user, ref, { approval_id: used }, { n: 0 });
    const id = String(undo.data.id);
    expect((await m.approve(id)).status).toBe(200);
    await m.call(m.tokens.creator_user, 'POST', '/v1/decisions', {
      action: { tool_ref: ref, arguments: { n: 0 } },
      continuation: CONTINUATION,
    });
    expect((await m.read(id)).state).toBe('approved');
    await m.consume(id, m.tokens.creator_user, ref, { n: 0 });
    expect((await m.read(id)).state).toBe('consumed');
  });

  it('runs an approved undo by a tool the deployment executes, which its caller has nothing to consume of', async () => {
    const m = await make();
    const used = await m.used(await m.tool());
    const proxied = 'mcp:tracker:create_issue';
    const undo = await m.open(m.tokens.creator_user, proxied, { approval_id: used });
    expect(undo.data).toMatchObject({ created: true, resume_token_will_issue: false });
    const id = String(undo.data.id);
    const approved = await m.approve(id);
    expect(approved.data).toMatchObject({ state: 'consumed', resolution: 'approved' });
    const again = await m.open(m.tokens.creator_user, proxied, { approval_id: used });
    expect(again.body.code).toBe('already_undone');
    // An ordinary approval of the same call waits for the call, as before.
    const ordinary = await m.open(m.tokens.creator_user, proxied);
    expect((await m.approve(String(ordinary.data.id))).data.state).toBe('approved');
  });

  it("runs an approved undo once its creator's link no longer blocks it", async () => {
    const m = await make();
    const used = await m.used(await m.tool());
    const registered = await m.call(m.tokens.admin, 'POST', '/v1/connections', {
      name: 'undo',
      url: 'https://undo.test/mcp',
      transport: 'mcp',
      owner_kind: 'org',
      auth: { kind: 'bearer' },
      credential_tier: 'per_user',
    });
    const connection = String(registered.data.id);
    await m.call(m.tokens.admin, 'POST', `/v1/connections/${connection}/refresh`);
    const tools = (await m.call(m.tokens.admin, 'GET', `/v1/tools?connection=${connection}`))
      .data as unknown as Json[];
    const write = String(tools.find((t) => t.side_effect_level === 'write')?.tool_ref);
    const undo = await m.open(m.tokens.creator_user, write, { approval_id: used });
    const id = String(undo.data.id);
    expect((await m.approve(id)).data.state).toBe('approved');
    expect(await m.read(id, m.tokens.creator_user)).toMatchObject({
      state: 'approved',
      blocked_on: { connection_id: connection },
    });
    const linked = await m.call(
      m.tokens.creator_user,
      'POST',
      `/v1/connections/${connection}/link`,
      { consent: true, token: 't' }
    );
    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    expect((await m.read(id)).state).toBe('consumed');
  });

  it('refuses the digest of a restoring call the deployment would have to run', async () => {
    const m = await make();
    const used = await m.used(await m.tool());
    const byDigest = (tool_ref: string) =>
      m.call(m.tokens.creator_user, 'POST', '/v1/approvals', {
        action: { tool_ref, arg_digest: DIGEST },
        continuation: CONTINUATION,
        undo_of: { approval_id: used },
      });
    const refused = await byDigest('mcp:tracker:create_issue');
    expect([refused.status, refused.body.member]).toEqual([400, 'undo_of']);
    expect((await byDigest(await m.tool())).status).toBe(201);
  });

  it('refuses an undo where a policy of the restoring tool is not_granted', async () => {
    const m = await make();
    const back = await m.tool();
    const used = await m.used(await m.tool());
    await m.publish(back, { mode: 'ask' });
    // The mock writes no `not_granted` policy, so the published one is made one where it is stored.
    const stored = [...m.mock.state.policyVersions.values()].at(-1)?.at(-1);
    if (stored === undefined) throw new Error('the policy just published');
    stored.config = { mode: 'not_granted' };
    const refused = await m.open(m.tokens.creator_user, back, { approval_id: used });
    expect([refused.status, refused.body.code]).toEqual([422, 'denied']);
  });

  it('opens another undo once an unanswered one has expired', async () => {
    const m = await make();
    const ref = await m.tool();
    const used = await m.used(ref);
    const first = await m.open(m.tokens.creator_user, ref, { approval_id: used }, { n: 0 });
    const early = await m.open(m.tokens.approver, ref, { approval_id: used }, { n: 0 });
    expect(early.body.code).toBe('undo_pending');
    const expires = String((await m.read(String(first.data.id))).expires_at);
    m.mock.state.clockOffsetMs = Date.parse(expires) - Date.now() + 1000;
    const late = await m.open(m.tokens.approver, ref, { approval_id: used }, { n: 0 });
    expect(late.status, JSON.stringify(late.body)).toBe(201);
    expect(late.data.id).not.toBe(first.data.id);
  });

  it("refuses a restoring call the tool's own mode denies, where no rule-bearing policy decides", async () => {
    const m = await make();
    const used = await m.used(await m.tool());
    const denied = 'mcp:crm:delete_account';
    const refused = await m.open(m.tokens.creator_user, denied, { approval_id: used });
    expect([refused.status, refused.body.code]).toEqual([422, 'denied']);
    expect((await m.open(m.tokens.creator_user, denied)).status).toBe(201);
  });

  it('opens the reversal it knows, by default and as configured, and refuses another', async () => {
    const byDefault = await make();
    const reversible = await byDefault.tool(MOCK_REVERSIBLE_TOOL_REF);
    const reversal = await byDefault.tool(MOCK_REVERSAL_TOOL_REF);
    const used = await byDefault.used(reversible);
    const other = await byDefault.open(byDefault.tokens.creator_user, reversible, {
      approval_id: used,
    });
    expect(other.body.code).toBe('not_a_reversal');
    expect(
      (await byDefault.open(byDefault.tokens.creator_user, reversal, { approval_id: used })).status
    ).toBe(201);

    const configured = await make({ reversals: { 'ext:rev24:1': 'ext:rev24:2' } });
    const made = await configured.tool();
    const undone = await configured.used(made);
    const refused = await configured.open(configured.tokens.creator_user, made, {
      approval_id: undone,
    });
    expect(refused.body.code).toBe('not_a_reversal');
  });

  it('serves it on an edge deployment too', async () => {
    const m = await make({ deployment: 'edge' });
    const ref = await m.tool();
    const used = await m.used(ref);
    const undo = await m.open(m.tokens.creator_user, ref, { approval_id: used }, { n: 0 });
    expect(undo.status).toBe(201);
    expect((await m.read(String(undo.data.id))).undo_of).toEqual({ approval_id: used });
  });
});
