/**
 * `useApprovals`: binds the headless store to React with `useSyncExternalStore`. The hook imports no CSS
 * and no component. The store is keyed on `(baseUrl, scope, enabled)`: a change creates a new store (its
 * snapshot starts at `loading`) and disposes the old one. `getToken`, `fetch`, `onSessionExpired` and `onFault` are
 * read through a ref, so an inline arrow function does not rebuild the store on every render.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { createApprovalsStore, createApprovalsStoreFor } from './approvals-store.js';
import type { Audience, AudienceStore } from './approvals-store.js';
import { reportFault } from './fault.js';
import type {
  ApprovalsController,
  ApprovalsSnapshot,
  ApprovalsStatus,
  ApprovalsStore,
  AudienceState,
  UseApprovalsOptions,
} from './approvals-types.js';

interface Held {
  readonly key: string;
  readonly store: ApprovalsStore;
}

/** The creator store behind `others`, with the subscription `loadOthers` holds so it runs before React subscribes. */
interface HeldCreator extends Held {
  readonly store: AudienceStore;
  readonly release: () => void;
}

const noop = (): void => undefined;

/** Binds the headless approvals store to React: returns the controller `<Approvals controller={…}/>` takes. */
export function useApprovals(options: UseApprovalsOptions): ApprovalsController {
  const latest = useRef(options);
  latest.current = options;

  const enabled = options.enabled !== false;
  const key = JSON.stringify([options.baseUrl, options.scope ?? null, enabled]);

  // Both stores report an expired session here: the host hears it once per expiry, not once per store.
  // The latch is cleared when the host reads again (`refresh`, or `loadOthers` after the first) and when a store
  // becomes `ready` again, so the next expiry is told too.
  const expiredLatch = useRef(false);
  const buildStore = (audience: Audience): ApprovalsStore => {
    const storeOptions: UseApprovalsOptions = {
      baseUrl: options.baseUrl,
      ...(options.scope === undefined ? {} : { scope: options.scope }),
      enabled,
      getToken: (x) => latest.current.getToken(x),
      fetch: (input, init) => (latest.current.fetch ?? globalThis.fetch)(input, init),
      ...(options.pollMs === undefined ? {} : { pollMs: options.pollMs }),
      ...(options.reconcileMs === undefined ? {} : { reconcileMs: options.reconcileMs }),
      onSessionExpired: () => {
        if (expiredLatch.current) return;
        expiredLatch.current = true;
        latest.current.onSessionExpired?.();
      },
      // Always given, and read when the fault happens: a host that adds or removes `onFault` later does not lose faults.
      onFault: (fault: unknown) => {
        const handler = latest.current.onFault;
        if (handler === undefined) reportFault(fault);
        else handler(fault);
      },
    };
    return audience === 'approver'
      ? createApprovalsStore(storeOptions)
      : createApprovalsStoreFor(audience, storeOptions);
  };

  const held = useRef<Held | null>(null);
  if (held.current?.key !== key) {
    // Creating a store does nothing until it is subscribed, so a render that React discards leaks nothing.
    held.current = { key, store: buildStore('approver') };
  }
  const store = held.current.store;

  // "Waiting on others": the creator store is built by the first `loadOthers` and by nothing else.
  const creator = useRef<HeldCreator | null>(null);
  const [, setCreatorBuilt] = useState(0);
  const waiting = useRef(new Set<() => void>());
  const others = creator.current?.key === key ? creator.current.store : null;

  // The previous store is disposed once the new one has committed. Disposing in a cleanup would end a
  // store that StrictMode re-mounts, so a store is disposed only when it has been replaced.
  const previous = useRef<ApprovalsStore | null>(null);
  useEffect(() => {
    if (previous.current !== null && previous.current !== store) previous.current.dispose();
    previous.current = store;
    const stale = creator.current;
    if (stale !== null && stale.key !== key) {
      creator.current = null;
      stale.release();
      stale.store.dispose();
      setCreatorBuilt((n) => n + 1);
    }
  }, [store, key]);

  // On unmount nothing stays subscribed: the approver store stops with its last subscriber, and the creator
  // store's own subscription is released here (its React subscription ends with the component).
  useEffect(() => {
    const pending = waiting.current;
    return () => {
      creator.current?.release();
      for (const resolve of [...pending]) resolve();
    };
  }, []);

  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store]);
  const getSnapshot = useCallback(() => store.getSnapshot(), [store]);
  const getServerSnapshot = useCallback(() => store.getServerSnapshot(), [store]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const subscribeOthers = useCallback(
    (listener: () => void) => (others === null ? noop : others.subscribe(listener)),
    [others]
  );
  const getOthersSnapshot = useCallback(
    (): ApprovalsSnapshot | undefined => others?.getSnapshot(),
    [others]
  );
  const getOthersServerSnapshot = useCallback((): ApprovalsSnapshot | undefined => undefined, []);
  const othersSnapshot = useSyncExternalStore(
    subscribeOthers,
    getOthersSnapshot,
    getOthersServerSnapshot
  );
  const othersState = useMemo<AudienceState | undefined>(
    () =>
      othersSnapshot === undefined
        ? undefined
        : {
            status: othersSnapshot.status,
            approvals: othersSnapshot.approvals,
            ...(othersSnapshot.error === undefined ? {} : { error: othersSnapshot.error }),
            truncated: othersSnapshot.truncated,
            connection: othersSnapshot.connection,
          },
    [othersSnapshot]
  );

  // A store that becomes `ready` again starts a new expiry: the next 401 is told to the host.
  const seen = useRef<{ own: ApprovalsStatus; others: ApprovalsStatus | undefined }>({
    own: snapshot.status,
    others: undefined,
  });
  useEffect(() => {
    const was = seen.current;
    const now = { own: snapshot.status, others: othersState?.status };
    if (
      (now.own === 'ready' && was.own !== 'ready') ||
      (now.others === 'ready' && was.others !== 'ready')
    ) {
      expiredLatch.current = false;
    }
    seen.current = now;
  }, [snapshot.status, othersState?.status]);

  const loadOthers = useCallback((): Promise<void> => {
    const current = creator.current;
    if (current?.key === key) {
      expiredLatch.current = false;
      return current.store.refresh();
    }
    // A creator store of older options ends here: a caller's effect (`<Approvals>` asking for the missing "others")
    // runs before this hook's own effect, which would then see the key match and leave the old store running.
    if (current !== null) {
      creator.current = null;
      current.release();
      current.store.dispose();
    }
    const built = buildStore('creator') as AudienceStore;
    // Subscribed now, so the first read starts before the next render has subscribed React.
    const release = built.subscribe(noop);
    creator.current = { key, store: built, release };
    setCreatorBuilt((n) => n + 1);
    if (!enabled) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const pending = waiting.current;
      let stop = noop;
      const done = (): void => {
        pending.delete(done);
        stop();
        resolve();
      };
      pending.add(done);
      stop = built.subscribe(() => {
        const status = built.getSnapshot().status;
        if (status !== 'idle' && status !== 'loading') done();
      });
    });
    // `buildStore` reads only refs and the options of the render `key` stands for.
  }, [key, enabled]);
  const loadMoreOthers = useCallback(
    () => creator.current?.store.loadMore() ?? Promise.resolve(),
    []
  );

  const refresh = useCallback(() => {
    expiredLatch.current = false;
    return store.refresh();
  }, [store]);
  const openDetail = useCallback(
    (id: string) => {
      store.openDetail(id);
    },
    [store]
  );
  const closeDetail = useCallback(() => {
    store.closeDetail();
  }, [store]);
  const retryDetail = useCallback(() => {
    store.retryDetail();
  }, [store]);
  const readCard = useCallback(
    (id: string) => {
      store.readCard(id);
    },
    [store]
  );
  const releaseCard = useCallback(
    (id: string) => {
      store.releaseCard(id);
    },
    [store]
  );
  const retryCard = useCallback(
    (id: string) => {
      store.retryCard(id);
    },
    [store]
  );
  const approve = useCallback<ApprovalsController['approve']>(
    (id, o) => store.approve(id, o),
    [store]
  );
  const deny = useCallback<ApprovalsController['deny']>((id, o) => store.deny(id, o), [store]);
  const loadMore = useCallback(() => store.loadMore(), [store]);
  const loadRecent = useCallback(() => store.loadRecent(), [store]);
  const loadMoreRecent = useCallback(() => store.loadMoreRecent(), [store]);
  const approveMany = useCallback(
    (ids: readonly string[], shown: ReadonlyMap<string, string>) => store.approveMany(ids, shown),
    [store]
  );

  const withdraw = useCallback(
    async (id: string) => {
      const result = await store.withdraw(id);
      // The creator store hears of it from its stream or a list too; told here, the row follows at once. A refusal
      // says as much as a success: the approval as it is now, or that it is gone.
      const others = creator.current?.store;
      if (result.ok) others?.noteApproval(result.approval);
      else if (result.error.kind === 'conflict' && result.error.current !== undefined)
        others?.noteApproval(result.error.current);
      else if (result.error.kind === 'not_found') others?.noteGone(id);
      return result;
    },
    [store]
  );
  const readOutcome = useCallback<NonNullable<ApprovalsController['readOutcome']>>(
    (approval) => store.readOutcome(approval),
    [store]
  );
  const followOutcome = useCallback(
    (id: string, signal?: AbortSignal) => store.followOutcome(id, signal),
    [store]
  );

  return useMemo(
    () => ({
      ...snapshot,
      ...(othersState === undefined ? {} : { others: othersState }),
      loadOthers,
      loadMoreOthers,
      refresh,
      openDetail,
      closeDetail,
      retryDetail,
      readCard,
      releaseCard,
      retryCard,
      approve,
      deny,
      loadMore,
      loadRecent,
      loadMoreRecent,
      approveMany,
      withdraw,
      readOutcome,
      followOutcome,
    }),
    [
      snapshot,
      othersState,
      loadOthers,
      loadMoreOthers,
      refresh,
      openDetail,
      closeDetail,
      retryDetail,
      readCard,
      releaseCard,
      retryCard,
      approve,
      deny,
      loadMore,
      loadRecent,
      loadMoreRecent,
      approveMany,
      withdraw,
      readOutcome,
      followOutcome,
    ]
  );
}
