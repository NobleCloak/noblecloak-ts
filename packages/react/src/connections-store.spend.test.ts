// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { createConnectionsStore } from './connections-store.js';
import type { ConnectionsSnapshot, ConnectionsStore } from './connections-types.js';
import {
  call,
  inProcessFetch,
  jsonResponse,
  recorder,
  startHarness,
} from './testing/approvals-harness.js';
import type { Harness, Recorder } from './testing/approvals-harness.js';
import { untilState } from './testing/permissions-harness.js';
import type { ToolSpend } from './tool-spend.js';

const SPEND: ToolSpend = {
  amount: { path: '.amount', unit: 'major' },
  currency: { fixed: 'USD' },
};

let h: Harness | undefined;
const closers: (() => void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) close();
  await h?.stop();
  h = undefined;
});

/** A registration with tools, open in a store whose requests `rec` records. */
async function open(
  options: {
    readonly spendingLimits?: boolean;
    readonly readOnly?: boolean;
    readonly ownerKind?: 'org' | 'principal';
    readonly intercept?: (rec: Recorder, real: typeof fetch) => void;
  } = {}
) {
  const harness = await startHarness(
    options.spendingLimits === false ? { spendingLimits: false } : {}
  );
  h = harness;
  const made = (await (
    await call(harness.baseUrl, harness.tokens.admin, 'POST', '/v1/connections', {
      name: 'spend',
      url: 'https://spend-store.example.com/mcp',
      transport: 'mcp',
      owner_kind: options.ownerKind ?? 'org',
    })
  ).json()) as { data: { id: string } };
  await call(
    harness.baseUrl,
    harness.tokens.admin,
    'POST',
    `/v1/connections/${made.data.id}/refresh`
  );
  const rec = recorder(inProcessFetch(harness.mock));
  options.intercept?.(rec, inProcessFetch(harness.mock));
  const store: ConnectionsStore = createConnectionsStore({
    baseUrl: harness.baseUrl,
    getToken: () => harness.tokens.admin,
    fetch: rec.fetch,
    ...(options.readOnly === true ? { readOnly: true } : {}),
  });
  const stop = store.subscribe(() => undefined);
  await untilState<ConnectionsSnapshot>(store, (s) => s.status === 'ready');
  const detail = store.detail(made.data.id);
  const stopDetail = detail.subscribe(() => undefined);
  const snapshot = await untilState(detail, (s) => s.status === 'ready');
  closers.push(() => {
    stopDetail();
    stop();
    store.dispose();
  });
  const toolId = snapshot.tools[0]?.id ?? '';
  const patches = () => rec.calls.filter((c) => c.method === 'PATCH');
  return { store, detail, toolId, patches };
}

const code = (value: string) => ({ ok: false, error: { kind: 'precondition', code: value } });

describe('updateToolSpend', () => {
  it('writes { spend } alone and keeps the tool the service answered', async () => {
    const o = await open();
    expect(await o.store.updateToolSpend(o.toolId, SPEND)).toMatchObject({ ok: true });
    expect(o.patches().map((c) => c.body)).toEqual([{ spend: SPEND }]);
    expect(o.detail.getSnapshot().tools.find((t) => t.id === o.toolId)?.spend).toEqual(SPEND);
  });

  it.each([
    ['entitlement_required', false],
    ['forbidden', true],
  ] as const)('after a 403 %s, turns administration off: %s', async (problem, off) => {
    const o = await open({
      intercept: (rec) => {
        rec.intercept((c) =>
          c.method === 'PATCH'
            ? jsonResponse(
                { type: `https://problems.test/${problem}`, title: 'Forbidden', status: 403 },
                403
              )
            : undefined
        );
      },
    });
    expect(await o.store.updateToolSpend(o.toolId, SPEND)).toMatchObject({
      ok: false,
      error: { code: problem },
    });
    expect(o.store.getSnapshot().administration.readOnly).toBe(off);
  });

  it('sends nothing where the feature is not listed', async () => {
    const o = await open({ spendingLimits: false });
    expect(await o.store.updateToolSpend(o.toolId, SPEND)).toMatchObject(code('spend_not_offered'));
    expect(o.patches()).toEqual([]);
  });

  it('sends nothing for a read-only host, or for a tool it does not hold', async () => {
    const o = await open({ readOnly: true });
    expect(await o.store.updateToolSpend(o.toolId, SPEND)).toMatchObject(code('read_only'));
    expect(await o.store.updateToolSpend('nope', SPEND)).toMatchObject(code('not_loaded'));
    expect(o.patches()).toEqual([]);
  });

  it('is an administrator’s write on a person’s own registration too', async () => {
    const o = await open({ readOnly: true, ownerKind: 'principal' });
    expect(o.toolId).not.toBe('');
    expect(await o.store.updateToolSpend(o.toolId, SPEND)).toMatchObject(code('read_only'));
    expect(o.patches()).toEqual([]);
  });

  it('never replaces or removes a declaration it cannot read', async () => {
    const o = await open({
      intercept: (rec, real) => {
        rec.intercept(async (c, request) => {
          if (c.method !== 'GET' || c.path !== '/v1/tools') return undefined;
          const body = (await (await real(request)).json()) as {
            data: Record<string, unknown>[];
          };
          for (const tool of body.data) tool.spend = { ...SPEND, fee: 1 };
          return jsonResponse(body);
        });
      },
    });
    for (const next of [SPEND, null])
      expect(await o.store.updateToolSpend(o.toolId, next)).toMatchObject(
        code('spend_not_offered')
      );
    expect(o.patches()).toEqual([]);
  });
});
