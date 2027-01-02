// Only display queries belong here. Never replay a command, credentials or a preview ticket.
const pages = new Set([
  'calendar_v3', 'calendar_v2', 'slot_ideas', 'browser_v2', 'reward_overview',
  'offer_merges', 'alternatives', 'series_collisions', 'booking_merges',
]);
const reads = new Map([
  ['day_items', ['list']],
  ['household', ['list']],
  ['tasks', ['categories', 'list', 'get']],
  ['goals', ['list', 'get', 'proposal', 'history']],
  ['progress', ['tree', 'participants']],
  ['rewards', ['list', 'get']],
  ['gifts', ['list', 'get']],
  ['idea', ['history']],
  ['templates', ['list']],
  ['occurrence', ['idea', 'read']],
]);

export function displayQuery(name, args = {}) {
  return pages.has(name) || (name === 'plans' && args.action === 'read') ||
    reads.get(name)?.includes(args.p_action) === true;
}

export function offlineError(read) {
  const reason = read
    ? 'Tento přehled není v kartě uložený. Po připojení ho načti znovu.'
    : 'Bez připojení nelze změnu odeslat ani schválit.';
  // A local refusal is definite, unlike a timeout after submitting a command.
  return Object.assign(new TypeError(reason), { reason, status: 409, code: 'OFFLINE' });
}

export function sessionPages(limit = 48, budget = 2000000) {
  const rows = new Map();
  let size = 0, epoch = 0, sequence = 0;
  const pending = new Map();
  const key = (name, args) => JSON.stringify([name, args ?? {}]);
  function remove(k) {
    if (rows.has(k)) size -= k.length + rows.get(k).length;
    rows.delete(k);
  }
  return {
    clear() {
      epoch++;
      size = 0;
      rows.clear();
      pending.clear();
    },
    begin(name, args) {
      const k = key(name, args);
      const ticket = ++sequence, version = epoch;
      pending.set(k, ticket);
      return (value) => {
        if (version !== epoch || pending.get(k) !== ticket) return;
        pending.delete(k);
        if (value === undefined) return;
        remove(k);
        const data = JSON.stringify(value);
        if (value === null || k.length + data.length > budget) return;
        rows.set(k, data);
        size += k.length + data.length;
        while (rows.size > limit || size > budget) remove(rows.keys().next().value);
      };
    },
    read(name, args) {
      const data = rows.get(key(name, args));
      if (data === undefined) throw offlineError(true);
      return JSON.parse(data);
    },
  };
}
