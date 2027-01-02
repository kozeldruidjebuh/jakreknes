import { draftBody } from './drafts.js';

const sessions = new WeakMap();
const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
function encode(data) {
  let s = '';
  for (const byte of new Uint8Array(data)) s += String.fromCharCode(byte);
  return btoa(s);
}

// One opaque bucket per membership, serialized across tabs. No account IDs or
// draft metadata in clear text. Only a live session can request its own key.
export function recovery(auth) {
  const identity = auth.current;
  if (!identity) return Promise.reject(new Error('expired'));
  if (!sessions.has(identity)) {
    const ready = auth.rpc('idea_work', { p_action: 'key', p_data: {} }).then(async result => {
      if (identity !== auth.current || !result?.bucket || !navigator.locks || !crypto.subtle)
        throw new Error('unavailable');
      const name = 'jr.work.' + result.bucket;
      const key = await crypto.subtle.importKey('raw', bytes(result.secret), 'AES-GCM', false,
        ['encrypt', 'decrypt']);
      const receipts = 'jr.check.' + result.bucket;
      function access(change, bucket = name, allowed = () => true) {
        const additionalData = new TextEncoder().encode(bucket);
        return navigator.locks.request(bucket, async () => {
          const raw = localStorage.getItem(bucket);
          let rows = [];
          if (raw) {
            const [nonce, data] = JSON.parse(raw);
            const plain = await crypto.subtle.decrypt(
              { name: 'AES-GCM', iv: bytes(nonce), additionalData }, key, bytes(data));
            rows = JSON.parse(new TextDecoder().decode(plain));
          }
          if (!change) {
            if (auth.current !== identity) throw new Error('expired');
            return rows;
          }
          const next = change(rows);
          if (next === rows) return false;
          rows = next;
          if (!allowed()) throw new Error('expired');
          if (!rows.length) {
            localStorage.removeItem(bucket);
            return true;
          }
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData },
            key, new TextEncoder().encode(JSON.stringify(rows)));
          if (!allowed()) throw new Error('expired');
          localStorage.setItem(bucket, JSON.stringify([encode(iv), encode(cipher)]));
          return true;
        });
      }
      // Use the same lock order as background sync. A stale list must never
      // delete an edit made after the user opened the draft center.
      async function changeLocal(snapshot, restore) {
        if (!snapshot?.slot || !snapshot.id) throw new Error('invalid_draft');
        const active = () => auth.current === identity;
        return navigator.locks.request('jr.edit.' + snapshot.slot, { ifAvailable:true }, async lock => {
          if (!active()) throw new Error('expired');
          if (!lock) return 'busy';
          const changed = await access(rows => {
            const index = rows.findIndex(row => row.slot === snapshot.slot);
            if (restore) return index === -1 ? [snapshot, ...rows] : rows;
            if (index < 0 || !same(rows[index], snapshot)) return rows;
            return rows.filter((_,i) => i !== index);
          }, name, active);
          return changed ? 'ok' : 'changed';
        });
      }
      return {
        discard: snapshot => changeLocal(snapshot, false),
        undoDiscard: snapshot => changeLocal(snapshot, true),
        checks: {
          list: () => access(null, receipts),
          add: item => access(rows => rows.some(r => r.token === item.token) ? rows : [item, ...rows], receipts),
          remove: token => access(rows => rows.filter(r => r.token !== token), receipts),
        },
        list: () => access(),
        matches: async snapshot => (await access()).some(row => row.slot === snapshot.slot && same(row, snapshot)),
        // A tab may have replaced the snapshot while the server was answering.
        // Never recreate or remove a newer local branch on a late response.
        settle: (snapshot, next) => access(rows => {
          const i = rows.findIndex(row => row.slot === snapshot.slot);
          if (i < 0 || !same(rows[i], snapshot)) return rows;
          return next ? rows.map((row, index) => index === i ? next : row) : rows.filter((_, index) => index !== i);
        }, name, () => auth.current === identity),
        put: (row, old) => access(rows => [row, ...rows.filter(r => r.slot !== row.slot && r.slot !== old)]),
        remove: (slot, old) => access(rows => rows.filter(r => r.slot !== slot && r.slot !== old)),
      };
    }).catch(error => {
      sessions.delete(identity);
      throw error;
    });
    sessions.set(identity, ready);
  }
  return sessions.get(identity);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// The private draft RPC treats a retry as idempotent only for the same
// expected revision and body. Preserve an unacknowledged write ahead of edits.
export function uncertainWrite(error) {
  return !['conflict','not_found','invalid_draft','expired'].includes(error.message) &&
    !(error.status >= 400 && error.status < 500 && error.status !== 408);
}

export function nextWrite({ pendingWrite, pendingManual, body }) {
  if (pendingWrite && ['auto','manual'].includes(pendingWrite.mode)) return pendingWrite;
  return pendingManual ? { mode:'manual', body:pendingManual } : { mode:'auto', body };
}

export function remainingWrite(sent, pendingManual, body) {
  if (sent.mode === 'manual' && same(sent.body, pendingManual)) pendingManual = null;
  return { pendingManual, more: !!pendingManual || !same(sent.body, body) };
}

export function mergeIdeas(base, local, remote, prefer) {
  if (!base || !same(base.refs, local.refs) || !same(base.refs, remote.refs)) return null;
  const merged = structuredClone(local);
  function combine(a, b, c) {
    if (same(b, c) || same(a, c)) return b;
    if (same(a, b)) return c;
    if (prefer === 'local') return b;
    if (prefer === 'remote') return c;
    throw new Error('conflict');
  }
  try {
    for (const key of ['title', 'usage', 'icon', 'memo']) {
      if (key in base.fields)
        merged.fields[key] = combine(base.fields[key], local.fields[key], remote.fields[key]);
    }
    // A changed schema invalidates positional answers. Keep them together.
    const group = body => [body.fields.kind, body.answers];
    if (base.fields.kind !== local.fields.kind || base.fields.kind !== remote.fields.kind) {
      [merged.fields.kind, merged.answers] = combine(group(base), group(local), group(remote));
    } else {
      if (base.answers.length !== local.answers.length || base.answers.length !== remote.answers.length)
        return null;
      merged.answers = base.answers.map((v, i) => combine(v, local.answers[i], remote.answers[i]));
    }
    return draftBody(local.step, merged);
  } catch {
    return null;
  }
}

// A separate slot for each editing branch prevents concurrent tabs from
// deleting one another's unsent changes. Network writes run in revision order.
export function protectDraft({ auth, store, initial, read, apply, status, conflict, signal, merge = mergeIdeas }) {
  const slot = crypto.randomUUID();
  let lastWrite = Promise.resolve();
  // Keep the lock through any in-flight save, even after the form closes.
  let release;
  const closed = new Promise(resolve => { release = resolve; });
  if (navigator.locks) {
    for (const key of [slot, initial.slot].filter(Boolean)) {
      navigator.locks.request('jr.edit.' + key, () => closed).catch(() => {});
    }
  }
  let { id, rev, submission_id, manual, pendingManual, pendingWrite } = initial;
  let base = initial.slot ? initial.base : initial.body;
  let current = initial.body, changed = !!initial.slot, blocked = false;
  let reviewed, generation = 0, durable = !!initial.slot, timer, queue = Promise.resolve();
  const live = () => store.active() && !signal.aborted;
  const report = text => { if (live()) status(text, !!manual); };
  const version = () => ({ id, kind: initial.kind, rev, submission_id });
  const vault = () => recovery(auth);
  function persist() {
    const n = ++generation;
    durable = false;
    const row = { ...version(), slot, body: current, base, manual, pendingManual, pendingWrite,
      updated_at: new Date().toISOString(), issues: [] };
    lastWrite = vault().then(db => db.put(row, initial.slot)).then(() => {
      if (n !== generation) return;
      durable = true;
      report(blocked ? 'Konflikt · místní změny uloženy' :
        navigator.onLine ? 'Uloženo v zařízení' : 'Uloženo v zařízení · čeká na připojení');
    }).catch(() => {
      if (n === generation) report('Místní uložení se nezdařilo. Nezavírej formulář.');
    });
    return lastWrite;
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => sync().catch(() => {}), 1300);
  }
  function edit(force = false) {
    try {
      const next = read();
      if (!force && same(next, current)) return;
      current = next;
    } catch {
      ++generation;
      clearTimeout(timer);
      current = null;
      changed = true;
      durable = false;
      report('Údaje nelze uložit. Zkontroluj formulář.');
      return;
    }
    changed = true;
    persist();
    if (!blocked) schedule();
  }
  async function push() {
    if (!live() || !changed || blocked || !current) return;
    if (!navigator.onLine) {
      if (durable) report('Uloženo v zařízení · čeká na připojení');
      return;
    }
    const replay = !!pendingWrite;
    const sent = nextWrite({ pendingWrite, pendingManual, body:current });
    const { body, mode } = sent;
    pendingWrite = sent;
    report('Synchronizuji…');
    try {
      const result = await store.save(version(), body.step, body, mode);
      if (!store.active()) return;
      ({ rev, submission_id } = result);
      base = body;
      pendingWrite = null;
      const remaining = remainingWrite(sent, pendingManual, current);
      pendingManual = remaining.pendingManual;
      if (remaining.more) {
        if (current) await persist();
        if (live() && current && (replay || pendingManual)) return push();
        if (live()) schedule();
        return;
      }
      changed = false;
      const n = ++generation;
      try {
        const db = await vault();
        if (generation !== n) return;
        await db.remove(slot, initial.slot);
      } catch {
        if (generation === n) report('Synchronizováno · místní kopii se nepodařilo odstranit.');
        return;
      }
      if (generation === n) report('Synchronizováno · verze ' + rev);
    } catch (error) {
      if (!live()) return;
      if (error.message === 'conflict' || error.message === 'not_found') {
        pendingWrite = null;
        blocked = true;
        conflict(true);
        report('Konflikt · zkontroluj verze nebo ulož kopii.');
      } else {
        if (!uncertainWrite(error)) pendingWrite = null;
        if (current) await persist();
        report(durable ? 'Uloženo v zařízení · synchronizace selhala' : 'Uložení se nezdařilo.');
      }
      throw error;
    }
  }
  function sync() {
    clearTimeout(timer);
    queue = queue.catch(() => {}).then(push);
    return queue;
  }
  const reconnect = () => sync().catch(() => {});
  window.addEventListener('online', reconnect, { signal });
  window.addEventListener('offline', () => report('Offline · odeslání není dostupné'), { signal });
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    Promise.allSettled([lastWrite, queue]).then(() => {
      release();
      if (changed && store.active()) window.dispatchEvent(new Event('draftclosed'));
    });
  });
  if (changed) schedule();
  if (manual) report('Poslední ruční verze je dostupná.');
  return {
    edit, version, sync,
    represents: row => live() && !!row.slot && (row.slot === slot || row.slot === initial.slot)
      && row.id === id && same(row.body, current),
    dirty: () => changed,
    safe: () => !changed || durable,
    async save(copy) {
      clearTimeout(timer);
      await queue.catch(() => {});
      if (!live()) return;
      if (blocked && !copy) throw new Error('conflict');
      if (copy) {
        id = crypto.randomUUID();
        rev = 0;
        submission_id = base = pendingWrite = undefined;
        blocked = false;
        conflict(false);
      }
      manual = pendingManual = current = read();
      changed = true;
      await persist();
      await sync();
      if (changed && !durable) throw new Error('unavailable');
    },
    revert() {
      if (!same(manual?.refs, current?.refs)) throw new Error('invalid_draft');
      if (manual && confirm('Nahradit rozpracované změny poslední ruční verzí?')) {
        apply(manual);
        edit();
      }
    },
    async reconcile(prefer) {
      const remote = await store.get(id, true);
      if (!live()) return;
      if (!current || (prefer && remote.rev !== reviewed)) {
        report('Verze se změnila. Zkus znovu sloučit změny.');
        conflict(true);
        return;
      }
      const merged = merge(base, current, remote.body, prefer);
      if (!merged) {
        if (merge(base, current, remote.body, 'local')) {
          reviewed = remote.rev;
          conflict(true, true);
          report('Stejné pole se změnilo na obou zařízeních. Vyber přednost pro sporné údaje nebo zachovej obě verze jako kopie.');
        } else report('Verze nelze bezpečně sloučit. Ulož změny jako kopii.');
        return;
      }
      apply(merged);
      base = remote.body;
      ({ rev, submission_id, manual } = remote);
      pendingManual = pendingWrite = null;
      blocked = false;
      conflict(false);
      edit(true);
      await sync();
    },
  };
}
