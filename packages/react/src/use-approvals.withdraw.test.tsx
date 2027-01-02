// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { Approvals } from './components/Approvals.js';
import { useApprovals } from './use-approvals.js';
import { consume, openAction, recordOutcome, spend } from './testing/action-status-harness.js';
import {
  call,
  ids,
  jsonResponse,
  openApproval,
  problemResponse,
  recorder,
  startHarness,
} from './testing/approvals-harness.js';
import type { Harness, Recorder } from './testing/approvals-harness.js';
import type { ApprovalsController, UseApprovalsOptions } from './approvals-types.js';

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

const options = (rec: Recorder, extra: Partial<UseApprovalsOptions> = {}): UseApprovalsOptions => ({
  baseUrl: h.baseUrl,
  getToken: () => h.tokens.creator_user,
  fetch: rec.fetch,
  reconcileMs: 600_000,
  ...extra,
});

async function waiting(rec: Recorder, extra: Partial<UseApprovalsOptions> = {}) {
  const hook = renderHook(() => useApprovals(options(rec, extra)));
  await waitFor(() => {
    expect(hook.result.current.status).toBe('ready');
  });
  await act(async () => {
    await hook.result.current.loadOthers?.();
  });
  await waitFor(() => {
    expect(hook.result.current.others?.status).toBe('ready');
  });
  return hook;
}

const held = (controller: ApprovalsController): string[] => ids(controller.others?.approvals ?? []);

describe('withdraw through useApprovals', () => {
  it('drops the row from "waiting on others" at once, without a stream or a list', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    rec.intercept((c) =>
      c.path === '/v1/approvals/stream' ? problemResponse(403, 'forbidden') : undefined
    );
    const { result } = await waiting(rec, { pollMs: 600_000 });
    expect(held(result.current)).toContain(opened.id);
    await act(async () => {
      expect(await result.current.withdraw?.(opened.id)).toMatchObject({ ok: true });
    });
    expect(held(result.current)).not.toContain(opened.id);
  });

  it('takes a request withdrawn in one window off the list of another', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const first = await waiting(recorder());
    const second = await waiting(recorder());
    expect(held(second.result.current)).toContain(opened.id);
    await act(async () => {
      await first.result.current.withdraw?.(opened.id);
    });
    await waitFor(() => {
      expect(held(second.result.current)).not.toContain(opened.id);
    });
  });

  it('keeps the list when the service refuses and the request is still pending', async () => {
    const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
    const rec = recorder();
    rec.intercept((c) =>
      c.path.endsWith('/withdraw') ? problemResponse(409, 'obligation_expired') : undefined
    );
    const { result } = await waiting(rec);
    await act(async () => {
      expect(await result.current.withdraw?.(opened.id)).toMatchObject({ ok: false });
    });
    expect(held(result.current)).toContain(opened.id);
  });

  it.each(['answered', 'gone'] as const)(
    'drops the row at once when the refusal says the request is %s',
    async (how) => {
      const opened = await openApproval(h.baseUrl, h.tokens.creator_user);
      const single = await call(
        h.baseUrl,
        h.tokens.creator_user,
        'GET',
        `/v1/approvals/${opened.id}`
      );
      const { data } = (await single.json()) as { data: object };
      const rec = recorder();
      let refused = false;
      rec.intercept((c) => {
        if (c.path === '/v1/approvals/stream') return problemResponse(403, 'forbidden');
        if (c.path.endsWith('/withdraw')) {
          refused = true;
          return how === 'gone'
            ? problemResponse(404, 'not_found')
            : problemResponse(409, 'already_resolved');
        }
        // The read that follows a 409 finds it answered.
        if (refused && c.path === `/v1/approvals/${opened.id}`)
          return jsonResponse({ data: { ...data, state: 'rejected' } });
        return undefined;
      });
      const { result } = await waiting(rec, { pollMs: 600_000 });
      expect(held(result.current)).toContain(opened.id);
      await act(async () => {
        expect(await result.current.withdraw?.(opened.id)).toMatchObject({ ok: false });
      });
      expect(held(result.current)).not.toContain(opened.id);
    }
  );
});

function Page({ rec }: { readonly rec: Recorder }) {
  const controller = useApprovals(options(rec, { getToken: () => h.tokens.creator }));
  return <Approvals controller={controller} />;
}

describe('how the call went, through useApprovals', () => {
  /** A used approval whose record holds a summary and an error that must not reach the page. */
  async function recordedWithSecrets(): Promise<void> {
    const a = await openAction(h);
    await consume(h, a);
    const response = await call(h.baseUrl, h.tokens.creator, 'POST', '/v1/records', {
      tool_ref: a.action.tool_ref,
      decision: 'allow',
      approval_id: a.id,
      outcome: {
        status: 'failed',
        summary: '<img src=x onerror=alert(1)> SUMMARY-SECRET',
        error: 'ERROR-SECRET sk_live_1',
      },
    });
    expect(response.status).toBe(201);
  }

  it('follows a yes given here with the outcome of the call', { timeout: 20_000 }, async () => {
    // A queue of its own, so the one card is the one approved.
    const own = await startHarness();
    try {
      const opened = await openAction(own);
      const Own = () => (
        <Approvals
          controller={useApprovals({
            baseUrl: own.baseUrl,
            getToken: () => own.tokens.approver,
            reconcileMs: 600_000,
          })}
        />
      );
      const user = userEvent.setup();
      const view = render(<Own />);
      const approve = await screen.findByRole('button', { name: 'Approve' });
      await waitFor(() => {
        expect((approve as HTMLButtonElement).disabled).toBe(false);
      });
      await user.click(approve);
      const said = (): string => document.querySelector('.nc-live')?.textContent ?? '';
      await waitFor(() => {
        expect(said()).toContain('Approved.');
      });
      await spend(own, opened);
      await recordOutcome(own, opened);
      await waitFor(
        () => {
          expect(said()).toContain('The call was made');
        },
        { timeout: 10_000 }
      );
      view.unmount();
    } finally {
      await own.stop();
    }
  });

  it('shows the result and never the record’s summary or error', async () => {
    await recordedWithSecrets();
    const user = userEvent.setup();
    const rec = recorder();
    render(<Page rec={rec} />);
    await user.click(screen.getByRole('button', { name: 'History' }));
    await waitFor(() => {
      expect(document.body.textContent).toContain('The call was made and failed.');
    });
    expect(document.body.innerHTML).not.toMatch(/SECRET|onerror|sk_live/);
    expect(rec.count('GET', /^\/v1\/records\//)).toBeGreaterThan(0);
  });

  it.each([403, 404])('shows no error to a reader who gets %d for the record', async (status) => {
    await recordedWithSecrets();
    const user = userEvent.setup();
    const rec = recorder();
    rec.intercept((c) =>
      c.path.startsWith('/v1/records/')
        ? problemResponse(status, status === 403 ? 'forbidden' : 'not_found')
        : undefined
    );
    render(<Page rec={rec} />);
    await user.click(screen.getByRole('button', { name: 'History' }));
    await waitFor(() => {
      expect(rec.count('GET', /^\/v1\/records\//)).toBeGreaterThan(0);
    });
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(document.body.textContent).toContain('The call was made.');
    expect(document.body.textContent).not.toMatch(/made and|do not have access|gone/);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
