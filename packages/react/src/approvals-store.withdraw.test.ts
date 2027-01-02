import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApprovalsStore, createApprovalsStoreFor } from './approvals-store.js';
import type { ApprovalsStore, UseApprovalsOptions } from './approvals-types.js';
import { consume, decide, openAction, recordOutcome } from './testing/action-status-harness.js';
import { advance, advanceUntil, fakeTime } from './testing/approvals-fake-time.js';
import {
  call,
  ids,
  inProcessFetch,
  jsonResponse,
  openApproval,
  openLoaded,
  problemResponse,
  recorder,
  startHarness,
  until,
} from './testing/approvals-harness.js';
import type { Harness, Recorder } from './testing/approvals-harness.js';

let h: Harness;
const open: ApprovalsStore[] = [];
beforeAll(async () => {
  h = await startHarness();
});
afterEach(() => {
  for (const store of open.splice(0)) store.dispose();
  vi.useRealTimers();
});
afterAll(async () => {
  await h.stop();
});

/** A subscribed store of the creator's own requests, as `creator_user`. */
function subscribed(rec: Recorder, extra: Partial<UseApprovalsOptions> = {}): ApprovalsStore {
  const store = createApprovalsStore({
    baseUrl: h.baseUrl,
    getToken: () => h.tokens.creator_user,
    fetch: rec.fetch,
    reconcileMs: 600_000,
    ...extra,
  });
  open.push(store);
  store.subscribe(() => undefined);
  return store;
}

const ready = (store: ApprovalsStore): Promise<unknown> =>
  until(store, (s) => s.status === 'ready');

const withdraws = (rec: Recorder): number => rec.count('POST', /\/withdraw$/);
const recordReads = (rec: Recorder): number => rec.count('GET', /^\/v1\/records\//);

/** A store on fake timers, its requests served by the mock in this process. */
async function timed(
  rec: Recorder,
  token: string = h.tokens.creator,
  extra: Partial<UseApprovalsOptions> = {}
): Promise<ApprovalsStore> {
  fakeTime();
  const store = subscribed(rec, { getToken: () => token, ...extra });
  await advanceUntil(() => store.getSnapshot().status === 'ready');
  return store;
}

describe('withdraw', () => {
  it('takes a pending request back with one request, and shows the card of it resolved', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    const store = subscribed(rec);
    await ready(store);
    store.readCard(opened.id);
    await until(store, (s) => s.details?.get(opened.id)?.status === 'loaded');
    const [first, second] = await Promise.all([
      store.withdraw(opened.id),
      store.withdraw(opened.id),
    ]);
    expect(first).toMatchObject({ ok: true, approval: { id: opened.id, state: 'withdrawn' } });
    expect(second).toBe(first);
    expect(withdraws(rec)).toBe(1);
    expect(store.getSnapshot().details?.get(opened.id)).toMatchObject({
      status: 'resolved',
      approval: { state: 'withdrawn' },
    });
    expect(ids(store.getSnapshot().approvals)).not.toContain(opened.id);
  });

  it('takes back an approval that was approved and not used', async () => {
    const a = await openAction(h);
    await decide(h, a);
    const store = subscribed(recorder(), { getToken: () => h.tokens.creator });
    await ready(store);
    expect(await store.withdraw(a.id)).toMatchObject({ ok: true });
  });

  it.each([
    ['rejected', 'already_resolved'],
    ['consumed', 'obligation_consumed'],
  ] as const)('answers %s with %s and reads the card again', async (state, code) => {
    const a = await openAction(h);
    const rec = recorder();
    const store = subscribed(rec, { getToken: () => h.tokens.creator });
    await ready(store);
    store.readCard(a.id);
    await until(store, (s) => s.details?.get(a.id)?.status === 'loaded');
    // Someone answers after the card was read.
    if (state === 'rejected') await decide(h, a, 'deny');
    else await consume(h, a);
    const result = await store.withdraw(a.id);
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'conflict', code, current: { state } },
    });
    await until(store, (s) => {
      const card = s.details?.get(a.id);
      return card?.status === 'resolved' && card.approval.state === state;
    });
  });

  it('keeps the refusal of an expired request, with the code the service gave', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    rec.intercept((c) =>
      c.path.endsWith('/withdraw') ? problemResponse(409, 'obligation_expired') : undefined
    );
    const store = subscribed(rec);
    await ready(store);
    expect(await store.withdraw(opened.id)).toMatchObject({
      ok: false,
      error: { kind: 'conflict', code: 'obligation_expired' },
    });
  });

  it('answers ok when the request is withdrawn already: a retry of an answer that was lost', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const done = await call(
      h.baseUrl,
      h.tokens.creator_user,
      'POST',
      `/v1/approvals/${opened.id}/withdraw`
    );
    expect(done.status).toBe(200);
    const store = subscribed(recorder());
    await ready(store);
    expect(await store.withdraw(opened.id)).toMatchObject({
      ok: true,
      approval: { state: 'withdrawn' },
    });
  });

  it('says a failed fetch is a network error and sends it again when asked', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    let fail = true;
    rec.intercept((c) => {
      if (!c.path.endsWith('/withdraw') || !fail) return undefined;
      fail = false;
      throw new TypeError('offline');
    });
    const store = subscribed(rec);
    await ready(store);
    expect(await store.withdraw(opened.id)).toMatchObject({
      ok: false,
      error: { kind: 'network', code: 'network' },
    });
    expect(await store.withdraw(opened.id)).toMatchObject({ ok: true });
    expect(withdraws(rec)).toBe(2);
  });

  it('refuses an approval reply of another id', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    rec.intercept((c) =>
      c.path.endsWith('/withdraw')
        ? jsonResponse({ data: { id: 'apr_other', state: 'withdrawn' } })
        : undefined
    );
    const store = subscribed(rec);
    await ready(store);
    expect(await store.withdraw(opened.id)).toMatchObject({
      ok: false,
      error: { kind: 'malformed_response' },
    });
  });

  it('takes a gone approval out, and ends the session on a 401', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    const expired = vi.fn();
    // The creator's own list holds the request (it is in no approver queue of theirs).
    const store = createApprovalsStoreFor('creator', {
      baseUrl: h.baseUrl,
      getToken: () => h.tokens.creator_user,
      fetch: rec.fetch,
      reconcileMs: 600_000,
      onSessionExpired: expired,
    });
    open.push(store);
    store.subscribe(() => undefined);
    await ready(store);
    store.readCard(opened.id);
    await until(store, (s) => s.details?.get(opened.id)?.status === 'loaded');
    expect(ids(store.getSnapshot().approvals)).toContain(opened.id);
    rec.intercept((c) =>
      c.path.endsWith('/withdraw') ? problemResponse(404, 'not_found') : undefined
    );
    expect(await store.withdraw(opened.id)).toMatchObject({ error: { kind: 'not_found' } });
    expect(ids(store.getSnapshot().approvals)).not.toContain(opened.id);
    expect(store.getSnapshot().details?.get(opened.id)).toMatchObject({ status: 'not_found' });
    rec.intercept((c) =>
      c.path.endsWith('/withdraw') ? problemResponse(401, 'unauthorized') : undefined
    );
    expect(await store.withdraw(opened.id)).toMatchObject({ error: { kind: 'unauthorized' } });
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('sends nothing from a store that is not running', async () => {
    const rec = recorder();
    const store = createApprovalsStore({
      baseUrl: h.baseUrl,
      getToken: () => h.tokens.creator_user,
      fetch: rec.fetch,
    });
    open.push(store);
    expect(await store.withdraw('apr_x')).toMatchObject({ ok: false, error: { kind: 'network' } });
    expect(rec.calls).toEqual([]);
  });
});

describe('readOutcome', () => {
  it('gives the result and the time of the record, and nothing of its summary or error', async () => {
    const a = await openAction(h);
    await consume(h, a);
    const response = await call(h.baseUrl, h.tokens.creator, 'POST', '/v1/records', {
      tool_ref: a.action.tool_ref,
      decision: 'allow',
      approval_id: a.id,
      outcome: { status: 'failed', summary: 'sk_live_SECRET', error: '<b>SECRET</b>' },
    });
    const recordId = ((await response.json()) as { data: { id: string } }).data.id;
    const store = subscribed(recorder(), { getToken: () => h.tokens.creator });
    await ready(store);
    const outcome = await store.readOutcome({ id: a.id, outcome_record_id: recordId });
    expect(outcome).toEqual({
      status: 'recorded',
      result: 'failed',
      recordedAt: expect.any(String) as string,
    });
    expect(JSON.stringify(outcome)).not.toContain('SECRET');
  });

  it('asks for nothing when the approval names no record', async () => {
    const rec = recorder();
    const store = subscribed(rec);
    await ready(store);
    expect(await store.readOutcome({ id: 'apr_x', outcome_record_id: null })).toEqual({
      status: 'made',
    });
    expect(rec.count('GET', /^\/v1\/records\//)).toBe(0);
  });

  it.each([
    ['403', () => problemResponse(403, 'forbidden'), 1],
    ['404', () => problemResponse(404, 'not_found'), 1],
    ['503', () => problemResponse(503, 'service_unavailable'), 3],
    ['a page that is not JSON', () => new Response('<html>', { status: 200 }), 3],
    [
      "another approval's record",
      () => jsonResponse({ data: { id: 'rec_1', approval_id: 'apr_other', ts: 'now' } }),
      1,
    ],
  ])('says only that the call was made on %s', async (_name, answer, asked) => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) => (c.path.startsWith('/v1/records/') ? answer() : undefined));
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.readOutcome({ id: 'apr_1', outcome_record_id: 'rec_1' }).then((r) => {
      result = r;
    });
    await advance(20_000, 500);
    expect(result).toEqual({ status: 'made' });
    expect(recordReads(rec)).toBe(asked);
    expect(store.getSnapshot().status).toBe('ready');
  });

  it('reads again after a failure that may pass, and gives the result', async () => {
    const a = await openAction(h);
    await consume(h, a);
    const recordId = await recordOutcome(h, a);
    const rec = recorder(inProcessFetch(h.mock));
    let failures = 1;
    rec.intercept((c) => {
      if (!c.path.startsWith('/v1/records/') || failures === 0) return undefined;
      failures -= 1;
      return problemResponse(503, 'service_unavailable');
    });
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.readOutcome({ id: a.id, outcome_record_id: recordId }).then((r) => {
      result = r;
    });
    await advance(2000, 200);
    expect(result).toMatchObject({ status: 'recorded' });
    expect(recordReads(rec)).toBe(2);
  });

  it('ends the session on a 401 for the record, and reads no more', async () => {
    const expired = vi.fn();
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.path.startsWith('/v1/records/') ? problemResponse(401, 'unauthorized') : undefined
    );
    const store = await timed(rec, h.tokens.creator, { onSessionExpired: expired });
    let result: unknown = 'waiting';
    void store.readOutcome({ id: 'apr_1', outcome_record_id: 'rec_1' }).then((r) => {
      result = r;
    });
    await advance(10_000, 500);
    expect(result).toEqual({ status: 'made' });
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('reads no more once the store stops', async () => {
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.path.startsWith('/v1/records/') ? problemResponse(503, 'service_unavailable') : undefined
    );
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.readOutcome({ id: 'apr_1', outcome_record_id: 'rec_1' }).then((r) => {
      result = r;
    });
    await advance(200, 100);
    store.dispose();
    await advance(10, 10);
    expect(result).toEqual({ status: 'made' });
    await advance(10_000, 500);
    expect(recordReads(rec)).toBe(1);
  });
});

describe('followOutcome', () => {
  const reads = (rec: Recorder, id: string): number => rec.count('GET', `/v1/approvals/${id}`);

  it('gives the outcome once the call is made and recorded', async () => {
    const a = await openAction(h);
    await decide(h, a);
    const resumption = await call(
      h.baseUrl,
      h.tokens.creator,
      'GET',
      `/v1/approvals/${a.id}/resumption`
    );
    const { data } = (await resumption.json()) as { data: { resume_token: string } };
    const rec = recorder(inProcessFetch(h.mock));
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(3500, 250);
    expect(result).toBe('waiting');
    // The agent consumes it and records the outcome.
    const asAgent = (path: string, body: unknown): Promise<Response> =>
      inProcessFetch(h.mock)(`${h.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${h.tokens.creator}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    await asAgent(`/v1/approvals/${a.id}/consume`, {
      resume_token: data.resume_token,
      action: a.action,
    });
    await advance(3000, 250);
    expect(result).toBe('waiting');
    await asAgent('/v1/records', {
      tool_ref: a.action.tool_ref,
      decision: 'allow',
      approval_id: a.id,
      outcome: { status: 'succeeded' },
    });
    await advance(6000, 500);
    expect(result).toMatchObject({ status: 'recorded', result: 'succeeded' });
  });

  it('keeps following a yes that leaves the request waiting for more approvers', async () => {
    const a = await openAction(h);
    await consume(h, a);
    await recordOutcome(h, a);
    const single = await call(h.baseUrl, h.tokens.creator, 'GET', `/v1/approvals/${a.id}`);
    const { data } = (await single.json()) as { data: object };
    const rec = recorder(inProcessFetch(h.mock));
    let waits = 2;
    rec.intercept((c) => {
      if (c.path !== `/v1/approvals/${a.id}` || waits === 0) return undefined;
      waits -= 1;
      return jsonResponse({ data: { ...data, state: 'pending' } });
    });
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(12_000, 500);
    expect(result).toMatchObject({ status: 'recorded' });
    expect(reads(rec, a.id)).toBe(3);
  });

  it('keeps looking after a failed read of the record', async () => {
    const a = await openAction(h);
    await consume(h, a);
    await recordOutcome(h, a);
    const rec = recorder(inProcessFetch(h.mock));
    let failures = 1;
    rec.intercept((c) => {
      if (!c.path.startsWith('/v1/records/') || failures === 0) return undefined;
      failures -= 1;
      return problemResponse(503, 'service_unavailable');
    });
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(6000, 500);
    expect(result).toMatchObject({ status: 'recorded' });
    expect(recordReads(rec)).toBe(2);
  });

  it('asks for nothing more after 30 seconds, and says nothing of a call that was not made', async () => {
    const a = await openAction(h);
    await decide(h, a);
    const rec = recorder(inProcessFetch(h.mock));
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(29_000, 500);
    expect(result).toBe('waiting');
    await advance(1500, 500);
    expect(result).toBeUndefined();
    const asked = rec.calls.length;
    expect(reads(rec, a.id)).toBeGreaterThan(3);
    expect(reads(rec, a.id)).toBeLessThan(10);
    await advance(20_000, 1000);
    expect(rec.calls.length).toBe(asked);
  });

  it('says the call was made when it was used and no record came in time', async () => {
    const a = await openAction(h);
    await consume(h, a);
    const rec = recorder(inProcessFetch(h.mock));
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(31_000, 500);
    expect(result).toEqual({ status: 'made' });
  });

  it('says the call was made at once when this reader may not see the record', async () => {
    const a = await openAction(h);
    await consume(h, a);
    await recordOutcome(h, a);
    const rec = recorder(inProcessFetch(h.mock));
    rec.intercept((c) =>
      c.path.startsWith('/v1/records/') ? problemResponse(403, 'forbidden') : undefined
    );
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(1200, 200);
    expect(result).toEqual({ status: 'made' });
    expect(rec.count('GET', /^\/v1\/records\//)).toBe(1);
  });

  it.each(['deny', 'gone'] as const)('stops at once when the approval is %s', async (how) => {
    const a = await openAction(h);
    if (how === 'deny') await decide(h, a, 'deny');
    const rec = recorder(inProcessFetch(h.mock));
    if (how === 'gone') {
      rec.intercept((c) =>
        c.path === `/v1/approvals/${a.id}` ? problemResponse(404, 'not_found') : undefined
      );
    }
    const store = await timed(rec);
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(1200, 200);
    expect(result).toBeUndefined();
    await advance(10_000, 1000);
    expect(reads(rec, a.id)).toBe(1);
  });

  it('ends with the caller’s signal and with the store, and asks for nothing more', async () => {
    const a = await openAction(h);
    await decide(h, a);
    const rec = recorder(inProcessFetch(h.mock));
    const store = await timed(rec);
    const stop = new AbortController();
    const results: unknown[] = [];
    void store.followOutcome(a.id, stop.signal).then((r) => results.push(r));
    await advance(1200, 200);
    stop.abort();
    await advance(10, 10);
    expect(results).toEqual([undefined]);
    void store.followOutcome(a.id).then((r) => results.push(r));
    await advance(1200, 200);
    store.dispose();
    await advance(10, 10);
    expect(results).toEqual([undefined, undefined]);
    const asked = reads(rec, a.id);
    await advance(10_000, 1000);
    expect(reads(rec, a.id)).toBe(asked);
    // A store that has stopped follows nothing.
    await expect(store.followOutcome(a.id)).resolves.toBeUndefined();
  });

  it('keeps looking after a failed read, and ends the session on a 401', async () => {
    const a = await openAction(h);
    await consume(h, a);
    await recordOutcome(h, a);
    const rec = recorder(inProcessFetch(h.mock));
    let failures = 1;
    rec.intercept((c) => {
      if (c.path !== `/v1/approvals/${a.id}` || failures === 0) return undefined;
      failures -= 1;
      return problemResponse(503, 'service_unavailable');
    });
    const expired = vi.fn();
    const store = await timed(rec, h.tokens.creator, { onSessionExpired: expired });
    let result: unknown = 'waiting';
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(3200, 200);
    expect(result).toMatchObject({ status: 'recorded' });
    rec.intercept((c) =>
      c.path === `/v1/approvals/${a.id}` ? problemResponse(401, 'unauthorized') : undefined
    );
    void store.followOutcome(a.id).then((r) => {
      result = r;
    });
    await advance(1200, 200);
    expect(result).toBeUndefined();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('opens no detail and changes nothing on the queue', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const store = subscribed(recorder());
    await ready(store);
    await openLoaded(store, opened.id);
    const before = store.getSnapshot();
    const stop = new AbortController();
    stop.abort();
    await store.followOutcome(opened.id, stop.signal);
    expect(store.getSnapshot()).toBe(before);
  });
});
