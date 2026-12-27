import { dateKey, day, fmt, utc, wall } from './time.js';
import { safe, title } from './ui.js';

export function period(key, quarter) {
  const start = day(key);
  start.setDate(1);
  if (quarter) start.setMonth(3 * Math.floor(start.getMonth() / 3));
  const months = Array.from({ length: quarter ? 3 : 1 }, (_, i) => {
    const d = new Date(start);
    d.setMonth(start.getMonth() + i);
    return d;
  });
  const end = new Date(start);
  end.setMonth(start.getMonth() + months.length);
  return {
    start,
    months,
    span: { p_from: utc(dateKey(start), '00:00'), p_to: utc(dateKey(end), '00:00') },
    label: quarter
      ? start.getMonth() / 3 + 1 + '. čtvrtletí ' + start.getFullYear()
      : title(fmt(start, { month: 'long', year: 'numeric' })),
  };
}
export function localRange(start, end) {
  const [date, a] = wall(start).split(' '),
    [endDate, b] = wall(end).split(' ');
  return { date, start: a, endDate, end: b };
}
export function coversDate(s, key) {
  return s.date <= key && (s.endDate > key || (s.endDate === key && s.end !== '00:00'));
}
export function alternativesFor(list, key) {
  const offers = list.filter((s) => !s.booked);
  const ids = new Set();
  const begin = key + '00:00',
    end = key + '24:00';
  const sorted = offers
    .map((s) => ({ id: s.id, a: s.date + s.start, b: s.endDate + s.end }))
    .filter((s) => s.a < end && s.b > begin)
    .sort((a, b) => a.a.localeCompare(b.a));
  let last;
  for (const s of sorted) {
    if (last && last.b > s.a) {
      ids.add(s.id);
      ids.add(last.id);
    }
    if (!last || last.b < s.b) last = s;
  }
  return ids;
}
export function badges(list, cancelled, previews, key) {
  const alternatives = alternativesFor(list, key),
    states = [];
  const add = (kind, symbol, label, n) => {
    if (n) states.push({ kind, symbol, label, n });
  };
  const booked = list.filter((s) => s.booked);
  add('available', '●', 'Volno', list.length - booked.length - alternatives.size);
  add('alternative', '∥', 'Alternativy', alternatives.size);
  add('confirmed', '◆', 'Potvrzeno', booked.length);
  const changes = new Set(booked.filter((s) => s.record?.proposal).map((s) => s.id));
  for (const p of previews) changes.add(p.id);
  add('proposed', '△', 'Návrh', changes.size);
  add(
    'cancelled',
    '×',
    'Zrušeno',
    cancelled.filter((c) => (!c.mine && !c.ack) || (c.owner && c.restore === 'requested')).length,
  );
  return states;
}
export function renderMonth(month, quarter, selected, today, lookup) {
  const d = new Date(month),
    name = title(fmt(d, { month: 'long' }));
  let html = 'Po Út St Čt Pá So Ne'
    .split(' ')
    .map((s) => '<span>' + s + '</span>')
    .join('');
  html += '<div></div>'.repeat((d.getDay() + 6) % 7);
  while (d.getMonth() === month.getMonth()) {
    const key = dateKey(d),
      active = selected === key;
    const { list, cancelled, previews } = lookup(key);
    const states = badges(list, cancelled, previews, key);
    const label = [
      fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      ...(key === today ? ['dnes'] : []),
      ...states.map((s) => s.label + ' ' + s.n),
    ].join(', ');
    const chips = states
      .map((s) => {
        const text =
          s.kind === 'confirmed' && s.n === 1
            ? list.find((x) => x.booked).plan || s.label
            : s.label;
        return `<span class="chip ${s.kind}"><b>${s.symbol}</b><span>${safe(text)}${s.n > 1 ? ' · ' + s.n : ''}</span></span>`;
      })
      .join('');
    html += `<button data-day="${key}" aria-label="${safe(label)}" aria-pressed="${active}" class="${key === today ? 'today ' : ''}${active ? 'active' : ''}"><span class="num">${d.getDate()}</span><span aria-hidden="true" class="chips">${chips}</span></button>`;
    d.setDate(d.getDate() + 1);
  }
  html += '<div></div>'.repeat((8 - d.getDay()) % 7);
  return quarter
    ? `<section class="mini-month"><h3>${name}</h3><div class="days">${html}</div></section>`
    : html;
}

export function dayIndex(list, history, alternatives) {
  const entries = [
    ...list.map((s) => ({
      id: s.id,
      at: s.date + s.start,
      time: s.start + ' – ' + s.end,
      type: s.booked ? 'confirmed' : alternatives.has(s.id) ? 'alternative' : 'available',
      label: s.booked
        ? '◆ ' + s.plan + (s.record?.proposal ? ' · Návrh změny' : '')
        : (alternatives.has(s.id) ? '∥ ' : '● ') +
          s.allowed.map((x) => (x === 'Jiné' ? s.other : x)).join(', '),
    })),
    ...history
      .filter((c) => (!c.mine && !c.ack) || (c.owner && c.restore === 'requested'))
      .map((c) => ({
        id: c.id,
        at: c.date + c.start,
        time: c.start + ' – ' + c.end,
        type: 'cancelled',
        label: '× Zrušeno',
      })),
  ];
  if (entries.length < 2 || (entries.length === 2 && !alternatives.size && !history.length))
    return '';
  return (
    '<div class="day-index" role="group" aria-label="Přejít na termín">' +
    entries
      .sort((a, b) => a.at.localeCompare(b.at))
      .map(
        (e) =>
          `<button type="button" class="${e.type}" data-jump-slot="${safe(e.id)}"><time>${safe(e.time)}</time><span>${safe(e.label)}</span><span aria-hidden="true">›</span></button>`,
      )
      .join('') +
    '</div>'
  );
}
