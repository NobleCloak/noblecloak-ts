import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { PoliciesStore, PolicyInfo, PolicyWorkingCopy } from './permissions-types.js';
import {
  call,
  inProcessFetch,
  jsonResponse,
  recorder,
  startHarness,
} from './testing/approvals-harness.js';
import type { Harness, Recorder } from './testing/approvals-harness.js';
import { livePolicies, untilState } from './testing/permissions-harness.js';

/** The store's writes of call limits, spending limits and availability policies, on the contract's mock. */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.stop();
});

const spendingWrite = (name: string, amount = 100): PolicyWorkingCopy => ({
  kind: 'spending',
  name,
  subjects: [{ type: 'organization' }],
  targets: 'all',
  config: { limit: { amount, currency: 'USD' }, per: 'day', total: 'each', over: 'deny' },
});
const callWrite = (name: string): PolicyWorkingCopy => ({
  kind: 'call_limit',
  name,
  subjects: [{ type: 'organization' }],
  targets: 'all',
  config: { calls: 5, per: 'hour' },
});
const connectWrite = (name: string): PolicyWorkingCopy => ({
  kind: 'availability',
  name,
  subjects: [{ type: 'organization' }],
  targets: 'all',
  config: { actions: ['connect'], only: [{ role: 'finance' }] },
});

async function ready(rec: Recorder = recorder(inProcessFetch(h.mock)), readOnly = false) {
  const live = livePolicies({
    baseUrl: h.baseUrl,
    getToken: () => h.tokens.admin,
    fetch: rec.fetch,
    readOnly,
  });
  await untilState(live.store, (s) => s.status === 'ready' && s.others.status === 'ready');
  return {
    store: live.store,
    rec,
    close: (): void => {
      live.close();
    },
  };
}

const ok = <T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> => {
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
  return result as Extract<T, { ok: true }>;
};

const listed = (store: PoliciesStore, id: string): PolicyInfo | undefined =>
  store.getSnapshot().others.policies.find((o) => o.policy.id === id)?.policy;

const draftIds = (store: PoliciesStore): string[] =>
  store.getSnapshot().drafts.map((d) => d.policyId);
const limitDraftIds = (store: PoliciesStore): string[] =>
  (store.getSnapshot().limitDrafts ?? []).map((d) => d.policyId);

describe('writing a limit', () => {
  it.each([
    ['a call limit', callWrite('store calls')],
    ['a spending limit', spendingWrite('store spending')],
    ['an availability policy', connectWrite('store connect')],
  ])('creates, publishes, edits, discards and retires %s', async (_what, write) => {
    const { store, close } = await ready();
    const made = ok(await store.create(write)).policy;
    // A draft of these kinds is its section's, never the Drafts tray's.
    expect(limitDraftIds(store)).toContain(made.id);
    expect(draftIds(store)).not.toContain(made.id);
    const published = ok(await store.publish(made.id, made)).policy;
    expect(published.state).toBe('published');
    await untilState(store, () => listed(store, made.id)?.state === 'published');
    expect(limitDraftIds(store)).not.toContain(made.id);

    const seen = ok(await store.latest(made.id)).policy;
    const edited = ok(await store.update(made.id, seen, { ...write, name: 'renamed' })).policy;
    expect(edited.name).toBe('renamed');
    expect(limitDraftIds(store)).toContain(made.id);
    expect(draftIds(store)).not.toContain(made.id);
    expect(ok(await store.discardDraft(made.id, edited))).toMatchObject({ deleted: false });
    expect(limitDraftIds(store)).not.toContain(made.id);

    ok(await store.retire(made.id));
    expect(listed(store, made.id)).toBeUndefined();
    close();
  });

  it('names no tool in a policy that only says who may connect', async () => {
    const { store, rec, close } = await ready();
    const made = ok(await store.create(connectWrite('no targets'))).policy;
    const sent = rec.calls.find((c) => c.method === 'POST')?.body;
    expect(sent).not.toHaveProperty('targets');
    ok(await store.retire(made.id).then(() => store.discardDraft(made.id)));
    close();
  });

  it('edits a connect policy the service returns with no targets, and still names none', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    rec.intercept(async (c, request) => {
      if (c.method !== 'GET' || !c.path.endsWith('/versions')) return undefined;
      const body = (await (await real(request)).json()) as { data: { targets?: unknown }[] };
      for (const version of body.data) delete version.targets;
      return jsonResponse(body);
    });
    const { store, close } = await ready(rec);
    const made = ok(await store.create(connectWrite('untargeted'))).policy;
    const seen = ok(await store.latest(made.id)).policy;
    expect(seen.targets).toBeUndefined();
    ok(await store.update(made.id, seen, connectWrite('untargeted, renamed')));
    expect(rec.calls.find((c) => c.method === 'PUT')?.body).not.toHaveProperty('targets');
    ok(await store.discardDraft(made.id));
    close();
  });

  it('writes nothing over a newer version that differs only in a member it does not know', async () => {
    let newer = false;
    const rec = recorder(inProcessFetch(h.mock));
    const real = inProcessFetch(h.mock);
    rec.intercept(async (c, request) => {
      if (!newer || c.method !== 'GET' || !c.path.endsWith('/versions')) return undefined;
      const body = (await (await real(request)).json()) as {
        data: { subjects: Record<string, unknown>[] }[];
      };
      for (const version of body.data)
        for (const subject of version.subjects) subject.unless = 'weekends';
      return jsonResponse(body);
    });
    const { store, close } = await ready(rec);
    const made = ok(await store.create(spendingWrite('scope'))).policy;
    const seen = ok(await store.latest(made.id)).policy;
    newer = true;
    expect(await store.update(made.id, seen, spendingWrite('mine'))).toMatchObject({
      ok: false,
      error: { code: 'draft_changed' },
    });
    expect(rec.calls.filter((c) => c.method === 'PUT')).toEqual([]);
    ok(await store.discardDraft(made.id));
    close();
  });

  it('tells the second of two administrators, and writes nothing of theirs over', async () => {
    const { store, rec, close } = await ready();
    const made = ok(await store.create(spendingWrite('shared'))).policy;
    ok(await store.publish(made.id, made));
    const seen = ok(await store.latest(made.id)).policy;
    const other = await call(h.baseUrl, h.tokens.admin, 'PUT', `/v1/policies/${made.id}`, {
      kind: 'spending',
      name: 'theirs',
      subjects: [{ type: 'organization' }],
      config: { limit: { amount: 7, currency: 'USD' }, per: 'day', total: 'each' },
    });
    expect(other.status).toBe(200);
    const writes = rec.calls.filter((c) => c.method === 'PUT').length;
    expect(await store.update(made.id, seen, spendingWrite('mine'))).toMatchObject({
      ok: false,
      error: { kind: 'precondition', code: 'draft_changed' },
    });
    expect(rec.calls.filter((c) => c.method === 'PUT').length).toBe(writes);
    ok(await store.retire(made.id));
    close();
  });

  it('never writes over a configuration with a member it does not know', async () => {
    const { store, rec, close } = await ready();
    const made = ok(await store.create(spendingWrite('newer'))).policy;
    const newer = { ...made, config: { ...made.config, burst: 1 } };
    const before = rec.calls.length;
    expect(await store.update(made.id, newer, spendingWrite('mine'))).toMatchObject({
      ok: false,
      error: { code: 'config_not_known' },
    });
    expect(rec.calls.length).toBe(before);
    ok(await store.discardDraft(made.id));
    close();
  });

  it('never writes over an availability policy with an action it does not know', async () => {
    const { store, rec, close } = await ready();
    const made = ok(await store.create(connectWrite('newer action'))).policy;
    const newer = {
      ...made,
      targets: ['mcp:stripe:create_refund'],
      config: { ...made.config, actions: ['connect', 'share'] },
    };
    const before = rec.calls.length;
    expect(await store.update(made.id, newer, connectWrite('mine'))).toMatchObject({
      ok: false,
      error: { code: 'config_not_known' },
    });
    expect(rec.calls.length).toBe(before);
    ok(await store.discardDraft(made.id));
    close();
  });

  it('refuses a kind it does not write, a change of kind, and every write when read-only', async () => {
    const { store, rec, close } = await ready();
    const made = ok(await store.create(callWrite('kind'))).policy;
    const before = rec.calls.length;
    for (const kind of ['duplicate_requests', 'approval_routing', 'later_kind'])
      expect(await store.create({ ...callWrite('no'), kind })).toMatchObject({
        ok: false,
        error: { code: 'kind_not_editable' },
      });
    expect(await store.update(made.id, made, spendingWrite('other kind'))).toMatchObject({
      ok: false,
      error: { code: 'kind_not_editable' },
    });
    expect(
      await store.update(made.id, { ...made, authority: 'self' }, callWrite('theirs'))
    ).toMatchObject({ ok: false, error: { code: 'authority_not_editable' } });
    expect(await store.saveImported(callWrite('x'), { origin: {} as never })).toMatchObject({
      ok: false,
      error: { code: 'kind_not_editable' },
    });
    expect(rec.calls.length).toBe(before);
    ok(await store.discardDraft(made.id));
    close();

    const readOnly = await ready(undefined, true);
    expect(await readOnly.store.create(callWrite('ro'))).toMatchObject({
      ok: false,
      error: { code: 'read_only' },
    });
    expect(await readOnly.store.update(made.id, made, callWrite('ro'))).toMatchObject({
      ok: false,
      error: { code: 'read_only' },
    });
    readOnly.close();
  });

  it('refuses a kind the service does not list, without a request', async () => {
    const without = await startHarness({ spendingLimits: false });
    const rec = recorder(inProcessFetch(without.mock));
    const live = livePolicies({
      baseUrl: without.baseUrl,
      getToken: () => without.tokens.admin,
      fetch: rec.fetch,
    });
    await untilState(live.store, (s) => s.status === 'ready');
    const before = rec.calls.length;
    expect(await live.store.create(spendingWrite('x'))).toMatchObject({
      ok: false,
      error: { code: 'kind_not_offered' },
    });
    expect(rec.calls.length).toBe(before);
    expect(await live.store.spendingUsage('pol_refund_cap')).toMatchObject({ ok: false });
    live.close();
    await without.stop();
  });

  it('gives the reason of a refusal for the plan, and keeps authoring on', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.method === 'POST' && c.path === '/v1/policies'
        ? jsonResponse(
            {
              type: 'https://problems.test/entitlement_required',
              title: 'Forbidden',
              status: 403,
              detail: 'The organisation is not entitled to policy.advanced_kinds.enabled.',
            },
            403
          )
        : undefined
    );
    const { store, close } = await ready(rec);
    expect(await store.create(spendingWrite('plan'))).toMatchObject({
      ok: false,
      error: {
        code: 'entitlement_required',
        detail: 'The organisation is not entitled to policy.advanced_kinds.enabled.',
      },
    });
    expect(store.getSnapshot().authoring.readOnly).toBe(false);
    close();
  });

  it.each(['create', 'update', 'publish', 'discard', 'retire'] as const)(
    'keeps authoring on when a %s of a limit is refused for the plan',
    async (op) => {
      let refusing = false;
      const rec = recorder(inProcessFetch(h.mock));
      rec.intercept((c) =>
        refusing && c.method !== 'GET'
          ? jsonResponse(
              {
                type: 'https://problems.test/entitlement_required',
                title: 'Forbidden',
                status: 403,
              },
              403
            )
          : undefined
      );
      const { store, close } = await ready(rec);
      const made = ok(await store.create(callWrite(`plan ${op}`))).policy;
      // Retire and update act on a published policy; publish and discard on a draft never published.
      if (op === 'retire' || op === 'update') ok(await store.publish(made.id, made));
      const seen = ok(await store.latest(made.id)).policy;
      refusing = true;
      const result = await {
        create: () => store.create(callWrite('plan again')),
        update: () => store.update(made.id, seen, callWrite('plan edited')),
        publish: () => store.publish(made.id, seen),
        discard: () => store.discardDraft(made.id, seen),
        retire: () => store.retire(made.id),
      }[op]();
      expect(result).toMatchObject({ ok: false, error: { code: 'entitlement_required' } });
      expect(store.getSnapshot().authoring.readOnly).toBe(false);
      refusing = false;
      ok(await store.retire(made.id).then(() => store.create(callWrite(`after ${op}`))));
      close();
    }
  );

  it('keeps authoring on when the refused discard is of a draft no list has shown', async () => {
    let cut = false;
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) => {
      if (!cut) return undefined;
      // The lists cannot be read again, so the new draft is in none of them.
      if (c.method === 'GET' && c.path === '/v1/policies')
        return jsonResponse({ type: 'about:blank', title: 'Down', status: 500 }, 500);
      return c.method === 'DELETE'
        ? jsonResponse(
            { type: 'https://problems.test/entitlement_required', title: 'No', status: 403 },
            403
          )
        : undefined;
    });
    const { store, close } = await ready(rec);
    cut = true;
    const made = ok(await store.create(callWrite('unlisted'))).policy;
    expect(listed(store, made.id)).toBeUndefined();
    expect(await store.discardDraft(made.id, made)).toMatchObject({
      ok: false,
      error: { code: 'entitlement_required' },
    });
    expect(store.getSnapshot().authoring.readOnly).toBe(false);
    cut = false;
    ok(await store.discardDraft(made.id, made));
    close();
  });

  it('turns authoring off after a 403 that says the caller is no administrator', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.method === 'POST' && c.path === '/v1/policies'
        ? jsonResponse(
            { type: 'https://problems.test/forbidden', title: 'Forbidden', status: 403 },
            403
          )
        : undefined
    );
    const { store, close } = await ready(rec);
    await store.create(spendingWrite('no'));
    expect(store.getSnapshot().authoring.readOnly).toBe(true);
    close();
  });
});

describe('a limit draft written here and changed elsewhere', () => {
  it('is no longer a draft once the list shows it published, or shows it gone', async () => {
    const { store, close } = await ready();
    const never = ok(await store.create(callWrite('published elsewhere'))).policy;
    const gone = ok(await store.create(callWrite('retired elsewhere'))).policy;
    ok(await store.publish(gone.id, gone));
    await untilState(store, () => listed(store, gone.id)?.state === 'published');
    const seen = ok(await store.latest(gone.id)).policy;
    ok(await store.update(gone.id, seen, callWrite('retired elsewhere, edited')));
    expect(limitDraftIds(store)).toEqual(expect.arrayContaining([never.id, gone.id]));
    await call(h.baseUrl, h.tokens.admin, 'POST', `/v1/policies/${never.id}/publish`);
    await call(h.baseUrl, h.tokens.admin, 'POST', `/v1/policies/${gone.id}/retire`);
    // Any write reads the lists again.
    ok(await store.create(callWrite('a later write')));
    await untilState(store, () => listed(store, never.id)?.state === 'published');
    expect(limitDraftIds(store)).not.toContain(never.id);
    expect(limitDraftIds(store)).not.toContain(gone.id);
    close();
  });
});

describe('what the limit screens read', () => {
  it('lists the built-in tools apart from the grid’s tools', async () => {
    const { store, close } = await ready();
    const snapshot = await untilState(store, (s) => s.builtInTools !== undefined);
    expect(snapshot.builtInTools?.map((t) => t.toolRef)).toEqual(['mcp:stripe:create_refund']);
    expect(snapshot.tools.map((t) => t.toolRef)).not.toContain('mcp:stripe:create_refund');
    close();
  });

  it('reads what a limit has used', async () => {
    const { store, close } = await ready();
    expect(ok(await store.spendingUsage('pol_refund_cap')).usage).toMatchObject({
      total: 'together',
      spent: 3200,
      limit: { amount: 5000, currency: 'USD' },
    });
    close();
  });
});
