// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Approvals } from './components/Approvals.js';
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

  it('with <Approvals> on "Waiting on others", a new scope ends the old creator store and builds one new one', async () => {
    const user = userEvent.setup();
    const rec = recorder();
    function Probe({ scope }: { readonly scope: string }) {
      const controller = useApprovals(options({ fetch: rec.fetch, scope }));
      return <Approvals controller={controller} />;
    }
    const { rerender } = render(<Probe scope="scope_old" />);
    await user.click(await screen.findByRole('button', { name: /Waiting on others/ }));
    await waitFor(() => {
      expect(rec.calls.some((c) => c.query.includes('created_by=me'))).toBe(true);
      expect(streams()).toBe(2);
    });
    // `<Approvals>`'s effect asks for the missing "others" before the hook's own effect has run.
    rerender(<Probe scope="scope_new" />);
    const changed = rec.calls.length;
    await waitFor(() => {
      expect(
        rec.calls.some((c) => c.query.includes('created_by=me') && c.query.includes('scope_new'))
      ).toBe(true);
    });
    await act(() => new Promise((r) => setTimeout(r, 200)));
    // One approver stream and one creator stream open: the old creator store streams nothing.
    expect(streams()).toBe(2);
    expect(rec.calls.slice(changed).some((c) => c.query.includes('scope_old'))).toBe(false);
  });
});
