// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { useApprovals } from './use-approvals.js';
import { ids, openApproval, recorder, startHarness } from './testing/approvals-harness.js';
import type { Harness } from './testing/approvals-harness.js';
import type { UseApprovalsOptions } from './approvals-types.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterEach(() => {
  cleanup();
});
afterAll(async () => {
  await h.stop();
});

const streams = (): number => h.mock.state.listeners.size;

const options = (extra: Partial<UseApprovalsOptions> = {}): UseApprovalsOptions => ({
  baseUrl: h.baseUrl,
  getToken: () => h.tokens.creator_user,
  reconcileMs: 600_000,
  ...extra,
});

describe('"waiting on others" on the controller', () => {
  it('runs nothing of the creator audience until loadOthers is called', async () => {
    const rec = recorder();
    const { result } = renderHook(() => useApprovals(options({ fetch: rec.fetch })));
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    await act(() => new Promise((r) => setTimeout(r, 150)));
    expect(result.current.others).toBeUndefined();
    expect(rec.calls.some((c) => c.query.includes('created_by=me'))).toBe(false);
  });

  it('lists what the caller created and left pending after loadOthers', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    const { result } = renderHook(() => useApprovals(options({ fetch: rec.fetch })));
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    await act(async () => {
      await result.current.loadOthers?.();
    });
    await waitFor(() => {
      expect(result.current.others?.status).toBe('ready');
    });
    expect(ids(result.current.others?.approvals ?? [])).toContain(opened.id);
    expect(rec.calls.some((c) => c.query.includes('created_by=me'))).toBe(true);
    expect(typeof result.current.loadMoreOthers).toBe('function');
    // A second call refreshes the one store, it does not build another.
    await act(async () => {
      await result.current.loadOthers?.();
    });
    await waitFor(() => {
      expect(result.current.others?.status).toBe('ready');
    });
    await waitFor(() => {
      expect(streams()).toBe(2);
    });
  });

  it('keeps the controller identity while neither snapshot changed', async () => {
    const { result, rerender } = renderHook(() => useApprovals(options()));
    await act(async () => {
      await result.current.loadOthers?.();
    });
    await waitFor(() => {
      expect(result.current.others?.status).toBe('ready');
    });
    await act(() => new Promise((r) => setTimeout(r, 100)));
    const same = result.current;
    rerender();
    expect(result.current).toBe(same);
  });

  it('disposes both stores on unmount: no stream and no request is left', async () => {
    const rec = recorder();
    const { result, unmount } = renderHook(() => useApprovals(options({ fetch: rec.fetch })));
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    await act(async () => {
      await result.current.loadOthers?.();
    });
    await waitFor(() => {
      expect(streams()).toBe(2);
    });
    unmount();
    await waitFor(() => {
      expect(streams()).toBe(0);
    });
    const sent = rec.calls.length;
    await new Promise((r) => setTimeout(r, 300));
    expect(rec.calls.length).toBe(sent);
  });

  it('calls onSessionExpired once when both stores see the 401', async () => {
    const expired = vi.fn();
    let bad = false;
    const { result } = renderHook(() =>
      useApprovals(
        options({
          getToken: () => (bad ? h.tokens.expired : h.tokens.creator_user),
          onSessionExpired: expired,
        })
      )
    );
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    await act(async () => {
      await result.current.loadOthers?.();
    });
    await waitFor(() => {
      expect(result.current.others?.status).toBe('ready');
    });
    bad = true;
    await act(async () => {
      await Promise.all([result.current.refresh(), result.current.loadOthers?.()]);
    });
    await waitFor(() => {
      expect(result.current.status).toBe('error');
      expect(result.current.others?.status).toBe('error');
    });
    expect(expired).toHaveBeenCalledTimes(1);
  });
});
