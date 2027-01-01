import { createDraftStore, isDraftKind } from './drafts.js';
import { recovery, nextWrite, remainingWrite, uncertainWrite } from './idea-recovery.js';

const runs = new WeakMap();

// Only private draft RPCs are used here. Never retry a domain submission.
export function syncClosed(auth) {
  const identity = auth.current;
  if (!identity || !navigator.onLine || !navigator.locks) return Promise.resolve();
  if (runs.has(identity)) return runs.get(identity).then(() => identity === auth.current && syncClosed(auth));
  const run = drain(auth).finally(() => runs.delete(identity));
  runs.set(identity, run);
  return run;
}

async function drain(auth) {
  if (!Object.keys(localStorage).some(name => name.startsWith('jr.work.'))) return;
  const store = createDraftStore(auth);
  const db = await recovery(auth);
  for (const { slot } of await db.list()) {
    if (!store.active() || !navigator.onLine) break;
    await navigator.locks.request('jr.edit.' + slot, { ifAvailable: true }, async lock => {
      if (!lock || !store.active()) return;
      const row = (await db.list()).find(r => r.slot === slot);
      if (!row || !isDraftKind(row.kind)) return;
      let branch = row;
      while (store.active() && navigator.onLine) {
        const sent = nextWrite(branch);
        let version;
        try {
          version = await store.save(branch, sent.body.step, sent.body, sent.mode);
        } catch (error) {
          // A lost response may have committed. Keep that exact write for
          // an editor reopening this branch before the next background pass.
          if (store.active() && uncertainWrite(error) && !branch.pendingWrite)
            await db.settle(branch, { ...branch, pendingWrite:sent });
          return;
        }
        const { more, pendingManual } = remainingWrite(sent, branch.pendingManual, branch.body);
        if (!more) return db.settle(branch, null);
        const next = { ...branch, ...version, base:sent.body, pendingManual, pendingWrite:null };
        if (!await db.settle(branch, next)) return;
        branch = next;
      }
    });
  }
}

export function startDraftSync(auth) {
  const run = () => syncClosed(auth).catch(() => {});
  window.addEventListener('online', run);
  window.addEventListener('pageshow', run);
  window.addEventListener('draftclosed', run);
  return run;
}
