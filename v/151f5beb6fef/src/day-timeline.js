import { utc, wall, tomorrow } from './time.js';
import { localRange } from './calendar-period.js';

const names = {
  idea:'Nápad', activity:'Aktivita', block:'Blokace času',
  available: 'Volno',
  alternative: 'Alternativa',
  confirmed: 'Potvrzeno',
  cancelled: 'Zrušeno',
  suspended: 'Pozastaveno',
  change: 'Návrh změny',
  series: 'Návrh série',
  offer_merge: 'Návrh sloučení',
  series_collision: 'Změna série',
  replacement: 'Návrh náhrady',
};
const describe = (body) =>
  [
    ...(body.activities || []).map((x) => (x === 'Jiné' ? body.custom || body.label || x : x)),
    ...(body.ideas || []).map((i) => i.title),
    body.where || body.place,
  ]
    .filter(Boolean)
    .join(' · ');

// Keep the proposal identity for review, even when a series has several rows on one day.
export function collisionRows(offers, alternatives, series) {
  const rows = [];
  function add(kind, proposal, time, sources) {
    const link = { name: kind, id: proposal.id };
    function push(type, x, body) {
      rows.push({
        id: proposal.id,
        link,
        mine: proposal.mine,
        type,
        label: describe(body),
        startAt: x.start,
        endAt: x.end,
        ...localRange(x.start, x.end),
      });
    }
    for (const source of sources)
      if (source.kind === 'offer') push('suspended', source, source.body);
    push(kind === 'alternative' ? 'replacement' : kind, time, time.body);
  }
  for (const p of offers)
    add(
      'offer_merge',
      p,
      p,
      p.sources.map((s) => s.original),
    );
  for (const p of alternatives) add('alternative', p, { ...p.windows[0], body: p.body }, []);
  for (const p of series)
    for (const row of p.plan.rows) add('series_collision', p, row, row.sources);
  return rows;
}

export function dayEntries(list, cancelled, pending, alternatives) {
  const entries = list.map((s) => ({
    id: s.id,
    startAt: s.exportData.start,
    endAt: s.exportData.end,
    type: s.booked ? 'confirmed' : alternatives.has(s.id) ? 'alternative' : 'available',
    label: s.booked
      ? [s.plan, s.place].filter(Boolean).join(' · ')
      : [...s.allowed.map((x) => (x === 'Jiné' ? s.other : x)), s.author]
          .filter(Boolean)
          .join(' · '),
    changing: !!s.record?.proposal,
  }));
  for (const c of cancelled)
    entries.push({
      id: c.id,
      type: 'cancelled',
      label: describe(c.body),
      startAt: c.body.start,
      endAt: c.body.end,
    });
  for (const p of pending) {
    if (p.link) {
      entries.push(p);
      continue;
    }
    const item = list.find((s) => s.id === p.id);
    entries.push({
      id: p.id,
      type: p.kind === 'series' ? 'series' : 'change',
      label: item?.record?.proposal ? describe(item.record.proposal) : 'Čas zatím není blokovaný',
      startAt: p.starts_at,
      endAt: p.ends_at,
    });
  }
  return entries;
}

// Use instants for overlap and clipping. Prague days may last 23 or 25 hours.
export function layout(key, entries) {
  const from = Date.parse(utc(key, '00:00')),
    until = Date.parse(utc(tomorrow(key), '00:00'));
  const sorted = entries
    .map((e) => ({
      ...e,
      a: Math.max(from, Date.parse(e.startAt)),
      b: Math.min(until, Date.parse(e.endAt)),
    }))
    .filter((e) => e.a < e.b)
    .sort((x, y) => x.a - y.a || y.b - x.b);
  const groups = [];
  let group;
  for (const entry of sorted) {
    if (!group || entry.a >= group.end) {
      group = { items: [], lanes: [], end: entry.b };
      groups.push(group);
    }
    const free = group.lanes.findIndex((end) => end <= entry.a);
    entry.column = free < 0 ? group.lanes.length : free;
    group.lanes[entry.column] = entry.b;
    group.end = Math.max(group.end, entry.b);
    group.items.push(entry);
  }
  return groups;
}
const el = (tag, text) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
};
function clock(ms) {
  const time = wall(ms);
  // An autumn clock reading can occur twice.
  const repeated = [ms - 3600000, ms + 3600000].some((t) => wall(t) === time);
  return time.slice(11) + (repeated ? (wall(ms + 3600000) === time ? ' ①' : ' ②') : '');
}
export function renderTimeline(root, key, entries, open) {
  if (!entries.length) return;
  const groups = layout(key, entries);
  if (!groups.length) return;
  root.append(el('h3', 'Časová osa'));
  for (const group of groups) {
    const times = [...new Set(group.items.flatMap((e) => [e.a, e.b]))].sort((a, b) => a - b);
    const count = group.lanes.length;
    const grid = el('div');
    grid.className = 'time-grid';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Termíny od ' + clock(times[0]));
    grid.style.gridTemplateColumns = '3.2rem repeat(' + count + ', minmax(6.7rem, 1fr))';
    grid.style.gridTemplateRows =
      times
        .slice(1)
        .map((t, i) => 'minmax(' + Math.min(156, Math.max(32, (t - times[i]) / 60000)) + 'px,auto)')
        .join(' ') + ' auto';
    if (count > 1)
      root.append(
        el(
          'small',
          'Souběžné termíny · ' +
            count +
            (count < 5 ? ' sloupce' : ' sloupců') +
            (count >= 3 ? ' · posun do stran ↔' : ''),
        ),
      );
    times.forEach((t, i) => {
      const tick = el('time', wall(t).slice(0, 10) === key ? clock(t) : '24:00');
      tick.dateTime = new Date(t).toISOString();
      tick.style.gridArea = i + 1 + ' / 1';
      grid.append(tick);
    });
    for (const e of group.items) {
      const b = el('button');
      b.type = 'button';
      b.dataset.state = e.type;
      b.dataset.entry = e.id;
      if(e.dayItem)b.dataset.dayItem=e.id;
      b.style.gridColumn = String(e.column + 2);
      b.style.gridRow = times.indexOf(e.a) + 1 + ' / ' + (times.indexOf(e.b) + 1);
      const start = Date.parse(e.startAt),
        end = Date.parse(e.endAt);
      const time =
        (start < e.a ? '← ' : '') +
        clock(e.a) +
        '–' +
        (wall(e.b).slice(0, 10) !== key ? '24:00' : clock(e.b)) +
        (end > e.b ? ' →' : '');
      const state = names[e.type] + (e.changing ? ' · změna' : '');
      b.append(el('strong', time), el('span', state), el('small', e.label || 'Detail termínu'));
      b.setAttribute(
        'aria-label',
        state + ' · ' + wall(start) + ' – ' + wall(end) + ' · ' + e.label,
      );
      b.onfocus = () => {
        const left = grid.getBoundingClientRect().left + grid.firstElementChild.offsetWidth + 10;
        const delta = b.getBoundingClientRect().left - left;
        if (delta < 0) grid.scrollLeft += delta;
      };
      b.onclick = () => open(e, b);
      grid.append(b);
    }
    root.append(grid);
  }
}
