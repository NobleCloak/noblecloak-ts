/**
 * The card set: one single read per approval card, each its own `createDetailReader`, held beside the store's one
 * focused detail. Reads are sent at most `concurrency` at a time (the rest wait in order); at most `cap` cards are
 * held once cards have been released, the least recently used released card going first, never one the host keeps
 * (the focused card, one with a decision on its way). No React.
 */
import { createDetailReader } from './approvals-detail.js';
import type { DetailHost, DetailReader } from './approvals-detail.js';
import type { Exec } from './approvals-exec.js';
import type { Approval, ApprovalDetailState, ApprovalSummary } from './approvals-types.js';

const DEFAULT_CAP = 50;
const DEFAULT_CONCURRENCY = 4;

export interface CardSetOptions {
  /** The most cards held once released cards can go. Default 50. */
  readonly cap?: number;
  /** The most card reads in flight at once. Default 4. */
  readonly concurrency?: number;
  /** A card the host needs: never evicted, released or not. */
  readonly keep?: (id: string) => boolean;
}

export interface CardSet {
  /** Starts the single read of a card, or keeps the one held (then a no-op); the card becomes the most recently used. */
  read(id: string): void;
  /** The card may be evicted; it is not dropped until more than `cap` cards are held. */
  release(id: string): void;
  retry(id: string): void;
  state(id: string): ApprovalDetailState | undefined;
  /** Every card read, keyed by id. The same map while no card changed. */
  states(): ReadonlyMap<string, ApprovalDetailState>;
  /** A row seen elsewhere (a list, an event, a re-read): one coalesced re-read of its card when it differs. */
  noteRow(row: Approval): void;
  /** The approval was decided: the card drops its reads and shows it resolved. The caller commits. */
  markResolved(id: string, summary: ApprovalSummary): void;
  /** The approval is gone: the card drops its reads and says so. The caller commits. */
  markGone(id: string): void;
  /**
   * The session is over: every read is dropped, and a card left waiting on one (`loading`, `refreshing`,
   * `unavailable`) becomes `unauthorized`. The caller commits.
   */
  expire(cause: Extract<ApprovalDetailState, { status: 'unauthorized' }>['error']): void;
  /** Every card the expired session left `unauthorized` is read again from the start. */
  reopenUnauthorized(): void;
  /** Drops every card and every read. The caller commits. */
  clear(): void;
}

/** Whether a card has left the set: its reads are not sent. */
interface Life {
  dropped: boolean;
}

interface Card {
  readonly reader: DetailReader;
  readonly life: Life;
  released: boolean;
  /** What it shows came from a decision or an event (`markResolved`), not from a read of its own. */
  marked: boolean;
}

interface Waiter {
  readonly life: Life;
  readonly wake: (slot: boolean) => void;
}

const NO_CARDS: ReadonlyMap<string, ApprovalDetailState> = new Map();

export function createCardSet(
  host: Omit<DetailHost, 'commit'> & { commit(): void },
  options: CardSetOptions = {}
): CardSet {
  const cap = options.cap ?? DEFAULT_CAP;
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const keep = options.keep ?? ((): boolean => false);
  /** In order of use: the first is the least recently used. */
  const cards = new Map<string, Card>();
  let inFlight = 0;
  const waiting: Waiter[] = [];
  let shown: ReadonlyMap<string, ApprovalDetailState> = NO_CARDS;

  function pump(): void {
    while (inFlight < concurrency && waiting.length > 0) {
      const next = waiting.shift();
      if (next === undefined) break;
      inFlight += 1;
      next.wake(true);
    }
  }

  function releaseSlot(): void {
    inFlight -= 1;
    pump();
  }

  /** Wakes, without a slot, the reads of `card` (or of every card) that have not been sent. */
  function dropWaiting(card?: Card): void {
    for (let i = waiting.length - 1; i >= 0; i -= 1) {
      const w = waiting[i];
      if (w !== undefined && (card === undefined || w.life === card.life)) {
        waiting.splice(i, 1);
        w.wake(false);
      }
    }
  }

  /** The host's `exec`, sent only with one of the `concurrency` slots; waiting reads go in order. */
  function slotted(life: Life): Exec {
    return async (signal, send) => {
      // A function, so the check after the wait is not narrowed away by the one before it.
      const over = (): boolean => signal.aborted || life.dropped;
      if (over()) return { kind: 'aborted' };
      if (inFlight < concurrency) inFlight += 1;
      else {
        const slot = await new Promise<boolean>((wake) => {
          waiting.push({ life, wake });
        });
        if (!slot) return { kind: 'aborted' };
      }
      try {
        // The store stopped, or the card left, while the read waited for its slot.
        if (over()) return { kind: 'aborted' };
        return await host.exec(signal, send);
      } finally {
        releaseSlot();
      }
    };
  }

  function touch(id: string, card: Card): void {
    cards.delete(id);
    cards.set(id, card);
  }

  function drop(id: string, card: Card): void {
    card.life.dropped = true;
    card.reader.invalidate();
    dropWaiting(card);
    cards.delete(id);
  }

  /** While more than `cap` are held, the least recently used released card the host does not keep goes. */
  function evict(): boolean {
    let evicted = false;
    for (const [id, card] of cards) {
      if (cards.size <= cap) break;
      if (!card.released || keep(id)) continue;
      drop(id, card);
      evicted = true;
    }
    return evicted;
  }

  function create(id: string): Card {
    const life: Life = { dropped: false };
    const reader = createDetailReader({
      exec: slotted(life),
      signal: host.signal,
      active: host.active,
      commit: () => {
        host.commit();
      },
      reportFault: host.reportFault,
      onRead: host.onRead,
      onGone: host.onGone,
      onUnauthorized: host.onUnauthorized,
    });
    const card: Card = { reader, released: false, marked: false, life };
    cards.set(id, card);
    return card;
  }

  function states(): ReadonlyMap<string, ApprovalDetailState> {
    let count = 0;
    let same = true;
    for (const [id, card] of cards) {
      const s = card.reader.state();
      if (s === undefined) continue;
      count += 1;
      if (shown.get(id) !== s) {
        same = false;
        break;
      }
    }
    if (same && count === shown.size) return shown;
    const next = new Map<string, ApprovalDetailState>();
    for (const [id, card] of cards) {
      const s = card.reader.state();
      if (s !== undefined) next.set(id, s);
    }
    shown = next.size === 0 ? NO_CARDS : next;
    return shown;
  }

  return {
    read(id) {
      const held = cards.get(id);
      if (held !== undefined) {
        // A card that left the screen decided, and comes back (in History), is read again: an answer and a stream event
        // carry no arguments, and the service may have kept what the finished approval showed (contract rev 23).
        const reread = held.released && held.marked && host.active();
        held.released = false;
        touch(id, held);
        if (reread) {
          held.marked = false;
          held.reader.open(id);
        }
        return;
      }
      if (!host.active()) return;
      const card = create(id);
      card.reader.open(id);
      if (evict()) host.commit();
    },
    release(id) {
      const card = cards.get(id);
      if (card === undefined) return;
      card.released = true;
      touch(id, card);
      if (evict()) host.commit();
    },
    retry(id) {
      cards.get(id)?.reader.retry();
    },
    state: (id) => cards.get(id)?.reader.state(),
    states,
    noteRow(row) {
      const reader = cards.get(row.id)?.reader;
      if (reader?.differsFrom(row) === true) reader.noteChange();
    },
    markResolved(id, summary) {
      const card = cards.get(id);
      if (card === undefined) return;
      card.reader.invalidate();
      dropWaiting(card);
      card.marked = true;
      card.reader.set({ id, status: 'resolved', approval: summary });
    },
    markGone(id) {
      const card = cards.get(id);
      if (card === undefined) return;
      card.reader.invalidate();
      dropWaiting(card);
      card.reader.set({ id, status: 'not_found' });
    },
    expire(cause) {
      for (const card of cards.values()) {
        card.reader.invalidate();
        const s = card.reader.state();
        if (s?.status === 'loading' || s?.status === 'refreshing' || s?.status === 'unavailable') {
          card.reader.set({ id: s.id, status: 'unauthorized', error: cause });
        }
      }
      dropWaiting();
    },
    reopenUnauthorized() {
      for (const card of [...cards.values()]) card.reader.reopenUnauthorized();
    },
    clear() {
      for (const [id, card] of [...cards]) drop(id, card);
    },
  };
}
