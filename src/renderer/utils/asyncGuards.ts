/**
 * Concurrency guards shared by workspace draft saving and locale preference persistence.
 * Pure TypeScript (no React / DOM dependency) so timing edge cases are directly unit-tested.
 */

export interface DraftDrainController<TDraft extends { pageId: string }> {
  hasPending: () => boolean;
  hasPendingForOtherPage: (pageId: string) => boolean;
  getPending: (pageId?: string) => TDraft | null;
  getAllPending: () => TDraft[];
  enqueue: (draft: TDraft) => void;
  clear: (pageId?: string) => void;
  flush: (saveDraft: (draft: TDraft) => Promise<boolean>) => Promise<boolean>;
}

export function createDraftDrainController<
  TDraft extends { pageId: string },
>(): DraftDrainController<TDraft> {
  const pendingDrafts = new Map<string, TDraft>();
  let drainPromise: Promise<boolean> | null = null;
  let inFlightPageId: string | null = null;

  return {
    hasPending: () => pendingDrafts.size > 0 || inFlightPageId !== null,
    hasPendingForOtherPage: (pageId: string) => {
      if (inFlightPageId !== null && inFlightPageId !== pageId) {
        return true;
      }
      for (const key of pendingDrafts.keys()) {
        if (key !== pageId) return true;
      }
      return false;
    },
    getPending: (pageId?: string) => {
      if (pageId !== undefined) {
        return pendingDrafts.get(pageId) ?? null;
      }
      const first = pendingDrafts.values().next();
      return first.done ? null : first.value;
    },
    getAllPending: () => Array.from(pendingDrafts.values()),
    enqueue: (draft: TDraft) => {
      pendingDrafts.set(draft.pageId, draft);
    },
    clear: (pageId?: string) => {
      if (pageId !== undefined) {
        pendingDrafts.delete(pageId);
      } else {
        pendingDrafts.clear();
      }
    },
    flush: async (saveDraft) => {
      while (drainPromise || pendingDrafts.size > 0) {
        if (drainPromise) {
          const ok = await drainPromise;
          if (!ok) return false;
          continue;
        }
        if (pendingDrafts.size === 0) return true;

        const loopPromise = (async (): Promise<boolean> => {
          while (pendingDrafts.size > 0) {
            const firstEntry = pendingDrafts.entries().next();
            if (firstEntry.done) break;
            const [pageId, draft] = firstEntry.value;
            pendingDrafts.delete(pageId);
            inFlightPageId = pageId;
            let ok: boolean;
            try {
              ok = await saveDraft(draft);
            } finally {
              if (inFlightPageId === pageId) {
                inFlightPageId = null;
              }
            }
            if (!ok) {
              if (!pendingDrafts.has(pageId)) {
                pendingDrafts.set(pageId, draft);
              }
              return false;
            }
          }
          return true;
        })();

        drainPromise = loopPromise;
        try {
          const ok = await loopPromise;
          if (!ok) return false;
        } finally {
          if (drainPromise === loopPromise) {
            drainPromise = null;
          }
        }
      }

      return true;
    },
  };
}

export interface SerializedPreferenceController<TPref> {
  setCommitted: (pref: TPref) => void;
  getLastCommitted: () => TPref;
  getLatestDesired: () => TPref;
  isInFlight: () => boolean;
  update: (
    next: TPref,
    options: {
      onOptimistic?: (next: TPref) => void;
      persist: (next: TPref) => Promise<TPref>;
      onLatestCommitted: (value: TPref, isStillLatest: () => boolean) => Promise<void> | void;
      onLatestRollback?: (
        committedValue: TPref,
        isStillLatest: () => boolean,
      ) => Promise<void> | void;
    },
  ) => Promise<boolean>;
}

export function createSerializedPreferenceController<TPref>(
  initial: TPref,
): SerializedPreferenceController<TPref> {
  let lastCommitted: TPref = initial;
  let latestDesired: TPref = initial;
  let seq = 0;
  let inFlightCount = 0;
  let chain: Promise<void> = Promise.resolve();

  return {
    setCommitted: (pref: TPref) => {
      lastCommitted = pref;
      latestDesired = pref;
    },
    getLastCommitted: () => lastCommitted,
    getLatestDesired: () => latestDesired,
    isInFlight: () => inFlightCount > 0,
    update: (next, options) => {
      if (latestDesired === next) {
        return Promise.resolve(false);
      }
      latestDesired = next;
      const mySeq = ++seq;
      options.onOptimistic?.(next);
      inFlightCount += 1;

      const task = async (): Promise<boolean> => {
        const isStillLatest = () => mySeq === seq;
        try {
          const committed = await options.persist(next);
          // Always record the last persisted value, even when superseded by a newer click
          lastCommitted = committed;
          if (!isStillLatest()) {
            return false;
          }
          await options.onLatestCommitted(committed, isStillLatest);
          return isStillLatest();
        } catch (err) {
          if (isStillLatest()) {
            latestDesired = lastCommitted;
            await options.onLatestRollback?.(lastCommitted, isStillLatest);
          }
          throw err;
        } finally {
          inFlightCount = Math.max(0, inFlightCount - 1);
        }
      };

      const chained = chain.then(task, task);
      chain = chained.then(
        () => undefined,
        () => undefined,
      );
      return chained;
    },
  };
}
