import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cannedApproval,
  eventFrame,
  handStream,
  inProcessFetch,
  jsonResponse,
  live,
  openApprovalIn,
  problemResponse,
  recorder,
  startHarness,
} from './testing/approvals-harness.js';
import type { Harness, Live, Recorder } from './testing/approvals-harness.js';
import { advance, advanceUntil, fakeTime } from './testing/approvals-fake-time.js';
import type { ApprovalDetailStatus } from './approvals-types.js';

let h: Harness;
let mockFetch: typeof fetch;
beforeAll(async () => {
  h = await startHarness();
  mockFetch = inProcessFetch(h.mock);
});
afterAll(async () => {
  await h.stop();
});

let open: Live[] = [];
beforeEach(() => {
  fakeTime();
});
afterEach(() => {
  for (const l of open) l.close();
  open = [];
  vi.useRealTimers();
});

const started = async (
  rec: Recorder,
  extra: Partial<Parameters<typeof live>[0]> = {}
): Promise<Live> => {
  const l = live({
    baseUrl: h.baseUrl,
    getToken: () => h.tokens.approver,
    fetch: rec.fetch,
    reconcileMs: 600_000,
    ...extra,
  });
  open.push(l);
  await advanceUntil(() => l.snapshot().status === 'ready' && l.snapshot().connection === 'live');
  return l;
};

const cardStatus = (l: Live, id: string): ApprovalDetailStatus | undefined =>
  l.snapshot().details?.get(id)?.status;

const cardDigest = (l: Live, id: string): string | undefined => {
  const card = l.snapshot().details?.get(id);
  return card !== undefined && 'approval' in card ? card.approval.action_digest : undefined;
};

const resolvePosts = (rec: Recorder, id: string): { expected_action_digest?: string }[] =>
  rec.calls
    .filter((c) => c.method === 'POST' && c.path === `/v1/approvals/${id}/resolve`)
    .map((c) => c.body as { expected_action_digest?: string });

const D1 = `sha256:${'1'.repeat(64)}`;
const D2 = `sha256:${'2'.repeat(64)}`;

describe('per-card reads (details)', () => {
  it('1. readCard holds each card as loaded, and the focused detail stays undefined', async () => {
    const a = await openApprovalIn(h.mock, h.tokens.creator_user);
    const b = await openApprovalIn(h.mock, h.tokens.creator_user);
    const rec = recorder(mockFetch);
    const l = await started(rec);
    expect(l.snapshot().details).toBeUndefined();
    l.store.readCard(a.id);
    l.store.readCard(b.id);
    await advanceUntil(() => cardStatus(l, a.id) === 'loaded' && cardStatus(l, b.id) === 'loaded');
    expect(l.snapshot().detail).toBeUndefined();
    expect(l.snapshot().details?.get(a.id)).toMatchObject({
      id: a.id,
      status: 'loaded',
      approval: { id: a.id, action_digest: a.digest },
    });
    expect(cardDigest(l, b.id)).toBe(b.digest);
    // A card already held is not read again, and the snapshot does not change.
    const reads = rec.count('GET', `/v1/approvals/${a.id}`);
    const before = l.snapshot();
    l.store.readCard(a.id);
    await advance(200);
    expect(rec.count('GET', `/v1/approvals/${a.id}`)).toBe(reads);
    expect(l.snapshot()).toBe(before);
  });

  it('2. approve on a read card, with no openDetail, sends the card digest and succeeds', async () => {
    const b = await openApprovalIn(h.mock, h.tokens.creator_user);
    const rec = recorder(mockFetch);
    const l = await started(rec);
    l.store.readCard(b.id);
    await advanceUntil(() => cardStatus(l, b.id) === 'loaded');
    const shown = cardDigest(l, b.id);
    const [result] = await Promise.all([l.store.approve(b.id), advance(100)]);
    expect(result).toMatchObject({ ok: true, approval: { id: b.id, state: 'approved' } });
    expect(resolvePosts(rec, b.id)).toEqual([
      expect.objectContaining({ expected_action_digest: shown }),
    ]);
    expect(l.snapshot().detail).toBeUndefined();
    expect(cardStatus(l, b.id)).toBe('resolved');
  });

  it('3. approve on a card never read is refused locally and sends nothing', async () => {
    const c = await openApprovalIn(h.mock, h.tokens.creator_user);
    const rec = recorder(mockFetch);
    const l = await started(rec);
    await advanceUntil(() => l.snapshot().approvals.some((r) => r.id === c.id));
    const result = await l.store.approve(c.id);
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'precondition', code: 'detail_not_read', local: true },
    });
    expect(resolvePosts(rec, c.id)).toEqual([]);
  });

  it('4. a changed digest re-reads the card once; an approve before it lands sends the old digest and conflicts', async () => {
    const stream = handStream();
    let digest = D1;
    let reads = 0;
    const rec = recorder(mockFetch);
    rec.intercept((c) => {
      if (c.path === '/v1/approvals/stream') return stream.response();
      if (c.method === 'GET' && c.path === '/v1/approvals/apr_b') {
        reads += 1;
        return jsonResponse({ data: cannedApproval('apr_b', { action_digest: digest }) });
      }
      if (c.method === 'POST' && c.path === '/v1/approvals/apr_b/resolve') {
        const sent = (c.body as { expected_action_digest?: string }).expected_action_digest;
        return sent === digest
          ? jsonResponse({
              data: cannedApproval('apr_b', { action_digest: digest, state: 'approved' }),
            })
          : problemResponse(409, 'approval_conflict');
      }
      return undefined;
    });
    const l = await started(rec);
    l.store.readCard('apr_b');
    await advanceUntil(() => cardStatus(l, 'apr_b') === 'loaded');
    expect(reads).toBe(1);
    // The service changes the request; the stream says so twice before the card can re-read.
    digest = D2;
    stream.push(eventFrame(cannedApproval('apr_b', { action_digest: D2 })));
    stream.push(eventFrame(cannedApproval('apr_b', { action_digest: D2 })));
    await advanceUntil(() => cardStatus(l, 'apr_b') === 'refreshing', 500, 5);
    // The card still shows the digest it read: an approve now sends that one, and the service refuses it.
    expect(cardDigest(l, 'apr_b')).toBe(D1);
    const conflict = await l.store.approve('apr_b');
    expect(conflict).toMatchObject({ ok: false, error: { kind: 'conflict' } });
    // The 409 reads the approval once to report it as it is now.
    expect(reads).toBe(2);
    await advanceUntil(() => cardStatus(l, 'apr_b') === 'loaded' && cardDigest(l, 'apr_b') === D2);
    await advance(3000);
    // One coalesced re-read of the card for both events and the 409.
    expect(reads).toBe(3);
    const [ok] = await Promise.all([l.store.approve('apr_b'), advance(100)]);
    expect(ok).toMatchObject({ ok: true });
    // Every digest sent is one the card showed when it was sent.
    expect(resolvePosts(rec, 'apr_b').map((b) => b.expected_action_digest)).toEqual([D1, D2]);
  });

  it('5. at most 4 reads in flight; release lets the set shrink to 50, never evicting the focused or resolving card', async () => {
    const ids = Array.from({ length: 61 }, (_, i) => `apr_c${String(i).padStart(2, '0')}`);
    let holding = true;
    let inflight = 0;
    let most = 0;
    const held: (() => void)[] = [];
    let releasePost: (() => void) | undefined;
    const rec = recorder(mockFetch);
    rec.intercept(async (c) => {
      const read = /^\/v1\/approvals\/(apr_c\d+)$/.exec(c.path);
      if (c.method === 'GET' && read !== null) {
        const id = read[1] ?? '';
        inflight += 1;
        most = Math.max(most, inflight);
        if (holding) await new Promise<void>((r) => held.push(r));
        inflight -= 1;
        return jsonResponse({ data: cannedApproval(id) });
      }
      if (c.method === 'POST' && c.path === '/v1/approvals/apr_c01/resolve') {
        await new Promise<void>((r) => {
          releasePost = r;
        });
        return jsonResponse({ data: cannedApproval('apr_c01', { state: 'approved' }) });
      }
      return undefined;
    });
    const l = await started(rec);
    for (const id of ids.slice(0, 60)) l.store.readCard(id);
    await advance(100);
    expect(inflight).toBe(4);
    while (held.length > 0) {
      held.shift()?.();
      await advance(10, 10);
      expect(inflight).toBeLessThanOrEqual(4);
    }
    expect(most).toBe(4);
    expect(rec.calls.filter((c) => c.method === 'GET' && /apr_c\d+$/.test(c.path))).toHaveLength(
      60
    );
    expect(l.snapshot().details?.size).toBe(60);
    holding = false;
    // The focused card, and one with a decision on its way.
    l.store.openDetail('apr_c00');
    await advanceUntil(() => l.snapshot().detail?.status === 'loaded');
    const posting = l.store.approve('apr_c01');
    await advanceUntil(() => releasePost !== undefined);
    expect(l.snapshot().resolving.has('apr_c01')).toBe(true);
    for (const id of ids.slice(0, 30)) l.store.releaseCard(id);
    const details = l.snapshot().details;
    expect(details?.size).toBe(50);
    expect(details?.has('apr_c00')).toBe(true);
    expect(details?.has('apr_c01')).toBe(true);
    // Least recently used first: the released cards after the two kept.
    for (const id of ids.slice(2, 12)) expect(details?.has(id)).toBe(false);
    for (const id of ids.slice(12, 60)) expect(details?.has(id)).toBe(true);
    // A released card read again is the most recently used, and no longer evictable.
    l.store.readCard('apr_c12');
    l.store.readCard('apr_c60');
    await advanceUntil(() => cardStatus(l, 'apr_c60') === 'loaded');
    expect(l.snapshot().details?.has('apr_c12')).toBe(true);
    expect(l.snapshot().details?.has('apr_c13')).toBe(false);
    expect(l.snapshot().details?.size).toBe(50);
    releasePost?.();
    await Promise.all([posting, advance(100)]);
  }, 60_000);

  it('6. a 401 on a card read ends the session once; refresh reads the card again', async () => {
    let expired = true;
    let releaseSlow: (() => void) | undefined;
    const rec = recorder(mockFetch);
    rec.intercept(async (c) => {
      if (c.method === 'GET' && /^\/v1\/approvals\/apr_u\d$/.test(c.path)) {
        const id = c.path.split('/').pop() ?? '';
        // The read of apr_u3 is still in flight when the session ends.
        if (id === 'apr_u3' && expired) {
          await new Promise<void>((r) => {
            releaseSlow = r;
          });
        }
        return expired
          ? problemResponse(401, 'unauthorized')
          : jsonResponse({ data: cannedApproval(id) });
      }
      return undefined;
    });
    const onSessionExpired = vi.fn();
    const l = await started(rec, { onSessionExpired });
    l.store.readCard('apr_u3');
    await advanceUntil(() => releaseSlow !== undefined);
    l.store.readCard('apr_u1');
    l.store.readCard('apr_u2');
    await advanceUntil(
      () => cardStatus(l, 'apr_u1') === 'unauthorized' && cardStatus(l, 'apr_u2') === 'unauthorized'
    );
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(l.snapshot().error?.kind).toBe('unauthorized');
    // A card whose read the dead session strands says so instead of loading for ever.
    expect(cardStatus(l, 'apr_u3')).toBe('unauthorized');
    releaseSlow?.();
    await advance(100);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expired = false;
    void l.store.refresh();
    await advanceUntil(
      () =>
        cardStatus(l, 'apr_u1') === 'loaded' &&
        cardStatus(l, 'apr_u2') === 'loaded' &&
        cardStatus(l, 'apr_u3') === 'loaded'
    );
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('7. dispose leaves no read in flight and no timer', async () => {
    const held: (() => void)[] = [];
    const rec = recorder(mockFetch);
    rec.intercept(async (c) => {
      if (c.method !== 'GET') return undefined;
      if (c.path === '/v1/approvals/apr_r') return problemResponse(503, 'service_unavailable');
      const read = /^\/v1\/approvals\/(apr_d\d)$/.exec(c.path);
      if (read === null) return undefined;
      await new Promise<void>((r) => held.push(r));
      return jsonResponse({ data: cannedApproval(read[1] ?? '') });
    });
    const l = await started(rec);
    l.store.readCard('apr_r');
    await advanceUntil(() => cardStatus(l, 'apr_r') === 'unavailable');
    for (let i = 0; i < 6; i += 1) l.store.readCard(`apr_d${String(i)}`);
    await advance(100);
    expect(held).toHaveLength(4);
    const cardReads = (): number =>
      rec.calls.filter((c) => c.method === 'GET' && /\/apr_[dr]\d?$/.test(c.path)).length;
    const sent = cardReads();
    l.close();
    open = open.filter((x) => x !== l);
    const after = l.snapshot();
    expect(after.details).toBeUndefined();
    for (const release of held.splice(0)) release();
    await advance(60_000, 1000);
    expect(cardReads()).toBe(sent);
    expect(held).toHaveLength(0);
    expect(l.snapshot()).toBe(after);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('8. a decision answered 404 leaves the card not_found, and a second one is refused locally', async () => {
    const rec = recorder(mockFetch);
    rec.intercept((c) => {
      if (c.method === 'GET' && c.path === '/v1/approvals/apr_g') {
        return jsonResponse({ data: cannedApproval('apr_g') });
      }
      if (c.method === 'POST' && c.path === '/v1/approvals/apr_g/resolve') {
        return problemResponse(404, 'not_found');
      }
      return undefined;
    });
    const l = await started(rec);
    l.store.readCard('apr_g');
    await advanceUntil(() => cardStatus(l, 'apr_g') === 'loaded');
    const [gone] = await Promise.all([l.store.deny('apr_g'), advance(100)]);
    expect(gone).toMatchObject({ ok: false, error: { kind: 'not_found' } });
    expect(cardStatus(l, 'apr_g')).toBe('not_found');
    expect(await l.store.approve('apr_g')).toMatchObject({
      ok: false,
      error: { kind: 'conflict', code: 'already_resolved', local: true },
    });
    expect(resolvePosts(rec, 'apr_g')).toHaveLength(1);
  });
});

/**
 * One canned approval `id` whose digest the test changes, with no stream events: a GET reads the current digest,
 * and a decision is accepted only with it (409 otherwise).
 */
function cannedServer(id: string): { rec: Recorder; digest: string } {
  const stream = handStream();
  const rec = recorder(mockFetch);
  const server = { rec, digest: D1 };
  rec.intercept((c) => {
    if (c.path === '/v1/approvals/stream') return stream.response();
    if (c.method === 'GET' && c.path === `/v1/approvals/${id}`) {
      return jsonResponse({ data: cannedApproval(id, { action_digest: server.digest }) });
    }
    if (c.method === 'POST' && c.path === `/v1/approvals/${id}/resolve`) {
      const sent = (c.body as { expected_action_digest?: string }).expected_action_digest;
      return sent === server.digest
        ? jsonResponse({
            data: cannedApproval(id, { action_digest: server.digest, state: 'approved' }),
          })
        : problemResponse(409, 'approval_conflict');
    }
    return undefined;
  });
  return server;
}

const focusedDigest = (l: Live): string | undefined => {
  const d = l.snapshot().detail;
  return d !== undefined && 'approval' in d ? d.approval.action_digest : undefined;
};

describe('the card and the open detail of one id (fix round 1)', () => {
  it('9. they show different digests: approve sends nothing, conflicts locally, and both are read again', async () => {
    const server = cannedServer('apr_m');
    const l = await started(server.rec);
    l.store.openDetail('apr_m');
    await advanceUntil(() => l.snapshot().detail?.status === 'loaded');
    expect(focusedDigest(l)).toBe(D1);
    // The service changes the call; the card is read after the change, the open detail before it.
    server.digest = D2;
    l.store.readCard('apr_m');
    await advanceUntil(() => cardStatus(l, 'apr_m') === 'loaded');
    expect(cardDigest(l, 'apr_m')).toBe(D2);
    expect(await l.store.approve('apr_m')).toMatchObject({
      ok: false,
      error: { kind: 'conflict', code: 'approval_conflict', local: true },
    });
    expect(resolvePosts(server.rec, 'apr_m')).toEqual([]);
    await advanceUntil(
      () =>
        l.snapshot().detail?.status === 'loaded' &&
        focusedDigest(l) === D2 &&
        cardStatus(l, 'apr_m') === 'loaded' &&
        cardDigest(l, 'apr_m') === D2
    );
    const [ok] = await Promise.all([l.store.approve('apr_m'), advance(100)]);
    expect(ok).toMatchObject({ ok: true });
    expect(resolvePosts(server.rec, 'apr_m').map((b) => b.expected_action_digest)).toEqual([D2]);
  });

  it('10. a 409 from the open detail reads the card of the same id again, so a retry sends the new digest', async () => {
    const server = cannedServer('apr_n');
    const l = await started(server.rec);
    l.store.openDetail('apr_n');
    l.store.readCard('apr_n');
    await advanceUntil(
      () => l.snapshot().detail?.status === 'loaded' && cardStatus(l, 'apr_n') === 'loaded'
    );
    server.digest = D2;
    const [conflict] = await Promise.all([l.store.approve('apr_n'), advance(100)]);
    expect(conflict).toMatchObject({ ok: false, error: { kind: 'conflict' } });
    expect(conflict.ok ? undefined : conflict.error.local).toBeUndefined();
    // With no list and no event, only the 409's re-read can tell the card.
    await advanceUntil(() => cardStatus(l, 'apr_n') === 'loaded' && cardDigest(l, 'apr_n') === D2);
    expect(focusedDigest(l)).toBe(D2);
    const [ok] = await Promise.all([l.store.approve('apr_n'), advance(100)]);
    expect(ok).toMatchObject({ ok: true });
    expect(resolvePosts(server.rec, 'apr_n').map((b) => b.expected_action_digest)).toEqual([
      D1,
      D2,
    ]);
  });

  it('12. a newer read of the open detail reads the card of the same id again, with no list or event', async () => {
    const server = cannedServer('apr_p');
    const l = await started(server.rec);
    l.store.openDetail('apr_p');
    l.store.readCard('apr_p');
    await advanceUntil(
      () => l.snapshot().detail?.status === 'loaded' && cardStatus(l, 'apr_p') === 'loaded'
    );
    server.digest = D2;
    // The open detail is read again (closed and opened): only its read sees the change.
    l.store.closeDetail();
    l.store.openDetail('apr_p');
    await advanceUntil(() => l.snapshot().detail?.status === 'loaded' && focusedDigest(l) === D2);
    await advanceUntil(() => cardStatus(l, 'apr_p') === 'loaded' && cardDigest(l, 'apr_p') === D2);
    const [ok] = await Promise.all([l.store.approve('apr_p'), advance(100)]);
    expect(ok).toMatchObject({ ok: true });
    expect(resolvePosts(server.rec, 'apr_p').map((b) => b.expected_action_digest)).toEqual([D2]);
  });

  it('13. a newer read of a card reads the open detail of the same id again, with no list or event', async () => {
    const server = cannedServer('apr_q');
    const l = await started(server.rec);
    l.store.openDetail('apr_q');
    await advanceUntil(() => l.snapshot().detail?.status === 'loaded');
    server.digest = D2;
    l.store.readCard('apr_q');
    await advanceUntil(() => cardStatus(l, 'apr_q') === 'loaded' && cardDigest(l, 'apr_q') === D2);
    // No approve, list or event: only the card's read can tell the open detail.
    await advanceUntil(() => l.snapshot().detail?.status === 'loaded' && focusedDigest(l) === D2);
    const [ok] = await Promise.all([l.store.approve('apr_q'), advance(100)]);
    expect(ok).toMatchObject({ ok: true });
    expect(resolvePosts(server.rec, 'apr_q').map((b) => b.expected_action_digest)).toEqual([D2]);
  });

  it('11. a decision that lands while the card is being read again is not overwritten by the late read', async () => {
    const stream = handStream();
    let reads = 0;
    let releaseRead: (() => void) | undefined;
    const rec = recorder(mockFetch);
    rec.intercept(async (c) => {
      if (c.path === '/v1/approvals/stream') return stream.response();
      if (c.method === 'GET' && c.path === '/v1/approvals/apr_l') {
        reads += 1;
        const digest = reads === 1 ? D1 : D2;
        if (reads === 2) {
          await new Promise<void>((r) => {
            releaseRead = r;
          });
        }
        return jsonResponse({ data: cannedApproval('apr_l', { action_digest: digest }) });
      }
      if (c.method === 'POST' && c.path === '/v1/approvals/apr_l/resolve') {
        return jsonResponse({ data: cannedApproval('apr_l', { state: 'approved' }) });
      }
      return undefined;
    });
    const l = await started(rec);
    l.store.readCard('apr_l');
    await advanceUntil(() => cardStatus(l, 'apr_l') === 'loaded');
    stream.push(eventFrame(cannedApproval('apr_l', { action_digest: D2 })));
    await advanceUntil(() => releaseRead !== undefined);
    expect(cardStatus(l, 'apr_l')).toBe('refreshing');
    const [ok] = await Promise.all([l.store.approve('apr_l'), advance(100)]);
    expect(ok).toMatchObject({ ok: true });
    expect(cardStatus(l, 'apr_l')).toBe('resolved');
    releaseRead?.();
    await advance(2000);
    expect(cardStatus(l, 'apr_l')).toBe('resolved');
    expect(reads).toBe(2);
  });
});
