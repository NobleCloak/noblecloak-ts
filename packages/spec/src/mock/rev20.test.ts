/**
 * The mock's rev 20 behaviour that the conformance scenarios do not read: the feature it advertises (and the option
 * that turns it off), the member on each route, the batch pre-scan's edges, and a batch element that meets a stored
 * obligation.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from '../spec/testing.js';
import { createMock } from './app.js';
import type { MockOptions } from './app.js';

const spec = loadCommittedDocument();
type Json = Record<string, unknown>;
const FEATURE = 'continuations.conflict_approval_id';
const TOOL = 'mcp:tracker:create_issue';

const retry = (toolUseId: string): Json => ({
  kind: 'claude_agent_sdk',
  delivery: 'pull',
  correlation: { session_id: 's1', tool_use_id: toolUseId, mode: 'retry' },
});

const item = (title: string, toolUseId?: string): Json => ({
  action: { tool_ref: TOOL, arguments: { title } },
  ...(toolUseId === undefined ? {} : { continuation: retry(toolUseId) }),
});

const make = async (
  options: Partial<MockOptions> = {}
): Promise<{
  call: (method: string, path: string, body?: unknown) => Promise<Response>;
  json: (response: Response) => Promise<Json>;
  decide: (title: string, toolUseId?: string) => Promise<Response>;
  batch: (items: readonly Json[]) => Promise<Response>;
  callAs: (token: string, method: string, path: string, body?: unknown) => Promise<Response>;
  tokens: Awaited<ReturnType<Awaited<ReturnType<typeof createMock>>['tokens']>>;
}> => {
  const mock = await createMock({ control: true, spec, ...options });
  const tokens = await mock.tokens();
  const callAs = (
    token: string,
    method: string,
    path: string,
    body?: unknown
  ): Promise<Response> =>
    Promise.resolve(
      mock.app.request(path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    );
  const call = (method: string, path: string, body?: unknown): Promise<Response> =>
    callAs(tokens.creator_user, method, path, body);
  const json = async (response: Response): Promise<Json> => (await response.json()) as Json;
  return {
    call,
    callAs,
    tokens,
    json,
    decide: (title, toolUseId) => call('POST', '/v1/decisions', item(title, toolUseId)),
    batch: (items) => call('POST', '/v1/decisions/batch', { requests: items }),
  };
};

describe('the mock, rev 20', () => {
  it('advertises continuations.conflict_approval_id wherever it serves approvals, and not with the option off', async () => {
    for (const deployment of ['hosted', 'edge'] as const) {
      const m = await make({ deployment });
      const caps = (await m.json(await m.call('GET', '/v1/capabilities'))).data as Json;
      expect(caps.features, deployment).toContain(FEATURE);
    }
    const off = await make({ conflictApprovalId: false });
    const caps = (await off.json(await off.call('GET', '/v1/capabilities'))).data as Json;
    expect(caps.features).not.toContain(FEATURE);
  });

  it('names the open approval on a conflict of /v1/decisions and of POST /v1/approvals', async () => {
    const m = await make();
    const first = (await m.json(await m.decide('single', 't1'))).data as Json;
    const id = (first.approval as Json).id;
    const again = await m.decide('single', 't2');
    expect(again.status).toBe(409);
    expect(await m.json(again)).toMatchObject({ approval_id: id });
    const created = await m.call('POST', '/v1/approvals', {
      action: { tool_ref: TOOL, arguments: { title: 'single' } },
      continuation: retry('t3'),
    });
    expect(created.status).toBe(409);
    expect(await m.json(created)).toMatchObject({ approval_id: id });
  });

  it('with the option off, the same conflict is a 409 without the member', async () => {
    const m = await make({ conflictApprovalId: false });
    await m.decide('off', 't1');
    const again = await m.decide('off', 't2');
    expect(again.status).toBe(409);
    expect(await m.json(again)).not.toHaveProperty('approval_id');
  });

  it('an identical continuation is the idempotent retry, not a conflict', async () => {
    const m = await make();
    await m.decide('same', 't1');
    expect((await m.decide('same', 't1')).status).toBe(200);
  });

  it('a batch whose elements offer different continuations for one call is refused whole, naming no approval and storing nothing', async () => {
    const m = await make();
    const answer = await m.batch([item('b1', 't1'), item('b1', 't2')]);
    expect(answer.status).toBe(409);
    const body = await m.json(answer);
    expect(body.type).toMatch(/continuation_conflict$/);
    expect(body).not.toHaveProperty('approval_id');
    const fresh = (await m.json(await m.decide('b1', 't3'))).data as Json;
    expect((fresh.approval as Json).created).toBe(true);
  });

  it('a batch is not refused for elements that are different calls, equal continuations, or no continuation', async () => {
    const m = await make();
    for (const items of [
      [item('c1', 't1'), item('c2', 't2')],
      [item('c3', 't1'), item('c3', 't1')],
      [item('c4'), item('c4', 't1')],
    ]) {
      expect((await m.batch(items)).status).toBe(200);
    }
  });

  it('a batch element that meets a stored obligation answers the 409 that names it', async () => {
    const m = await make();
    const first = (await m.json(await m.decide('stored', 't1'))).data as Json;
    const answer = await m.batch([item('stored', 't2')]);
    expect(answer.status).toBe(409);
    expect(await m.json(answer)).toMatchObject({ approval_id: (first.approval as Json).id });
  });

  it('a batch refused for a stored conflict stores nothing for the elements before it', async () => {
    const m = await make();
    const first = (await m.json(await m.decide('stored2', 't1'))).data as Json;
    const answer = await m.batch([item('fresh-before', 't1'), item('stored2', 't2')]);
    expect(answer.status).toBe(409);
    expect(await m.json(answer)).toMatchObject({ approval_id: (first.approval as Json).id });
    const again = (await m.json(await m.decide('fresh-before', 't1'))).data as Json;
    expect((again.approval as Json).created).toBe(true);
  });

  it('adv-1: a batch element the rejected-duplicate rule denies does not step up, so it is no conflict', async () => {
    const m = await make();
    const first = (await m.json(await m.decide('denied', 't1'))).data as Json;
    const id = (first.approval as Json).id as string;
    const denied = await m.callAs(m.tokens.approver, 'POST', `/v1/approvals/${id}/deny`, {
      expected_action_digest: first.action_digest,
    });
    expect(denied.status).toBe(200);
    const single = (await m.json(await m.decide('denied', 't2'))).data as Json;
    expect(single).toMatchObject({ decision: 'deny', reason: 'rejected_duplicate' });
    const answer = await m.batch([item('denied', 't1'), item('denied', 't2')]);
    expect(answer.status).toBe(200);
    const decisions = ((await m.json(answer)).data as Json).decisions as Json[];
    expect(decisions).toHaveLength(2);
    for (const d of decisions) {
      expect(d).toMatchObject({
        decision: 'deny',
        reason: 'rejected_duplicate',
        rejected_approval_id: id,
      });
    }
  });

  it('adv-4: an element that disagrees with an earlier element is refused without an approval_id, even if it also conflicts with a stored obligation', async () => {
    const m = await make();
    await m.decide('both', 't1');
    // The second element differs from the stored continuation t1 and from the first element, which offers t1.
    const answer = await m.batch([item('both', 't1'), item('both', 't2')]);
    expect(answer.status).toBe(409);
    const body = await m.json(answer);
    expect(body.type).toMatch(/continuation_conflict$/);
    expect(body).not.toHaveProperty('approval_id');
  });

  it('adv-3: a batch element `decide` would refuse on its own is refused as `decide` refuses it, not as a conflict', async () => {
    // (a) A delivery the deployment does not serve: 400 invalid_continuation, as the single decision answers.
    const pull = await make({ deliveries: ['pull'] });
    await pull.decide('guarded', 't1');
    const held: Json = {
      action: { tool_ref: TOOL, arguments: { title: 'guarded' } },
      continuation: { kind: 'mcp_held', delivery: 'held' },
    };
    const single = await pull.call('POST', '/v1/decisions', held);
    expect(single.status).toBe(400);
    const guarded = await pull.batch([held]);
    expect(guarded.status).toBe(400);
    expect((await pull.json(guarded)).type).toMatch(/invalid_continuation$/);

    // (b) The approver surface opens nothing: 403 forbidden.
    const surface = await make();
    await surface.decide('surfaced', 't1');
    const refused = await surface.callAs(
      surface.tokens.approver_surface_token,
      'POST',
      '/v1/decisions/batch',
      { requests: [item('surfaced', 't2')] }
    );
    expect(refused.status).toBe(403);

    // (c) Arguments above the bound this deployment advertises: 400 invalid_request.
    const bounded = await make({ approvalArgumentsMaxBytes: 64 });
    const created = await bounded.callAs(bounded.tokens.admin, 'POST', '/v1/tools', {
      tool_ref: 'ext:shown',
      transport: 'external',
      input_schema: { type: 'object' },
      side_effect_level: 'write',
      owner_kind: 'org',
      show_arguments_to_approvers: true,
    });
    expect(created.status).toBe(201);
    const big = (toolUseId: string): Json => ({
      action: { tool_ref: 'ext:shown', arguments: { q: 'x'.repeat(100) } },
      continuation: retry(toolUseId),
    });
    const tooLarge = await bounded.batch([big('t1'), big('t2')]);
    expect(tooLarge.status).toBe(400);
    expect((await bounded.json(tooLarge)).type).toMatch(/invalid_request$/);
  });
});
