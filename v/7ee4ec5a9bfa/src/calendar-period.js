import { dateKey, day, fmt, utc, wall } from './time.js';
import { safe, title } from './ui.js';

export function shiftDay(key, offset) {
  const d = day(key);
  d.setDate(d.getDate() + offset);
  return dateKey(d);
}

export function period(key, quarter) {
  if (quarter === 'week') {
    const monday = shiftDay(key, -((day(key).getDay() + 6) % 7));
    const days = Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
    const start = day(monday), last = day(days[6]);
    const short = { day: 'numeric', month: 'numeric' };
    return {
      start, days,
      span: { p_from: utc(monday, '00:00'), p_to: utc(shiftDay(monday, 7), '00:00') },
      label: fmt(start, start.getMonth() === last.getMonth() ? {day:'numeric'} : short) +
        ' – ' + fmt(last, { ...short, year:'numeric' }),
    };
  }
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
  const review = new Set(booked.filter(s => s.record?.proposal && s.record.mine === false).map(s => s.id));
  for (const p of previews) if (p.mine === false) review.add(p.id);
  for (const s of booked) {
    const o = s.occurrence;
    if (o?.ready && o.status === 'pending' && !o.mine && o.other) review.add(s.id);
  }
  add('review', '!', 'K vyřízení', review.size);
  add('completeInfo', '?', 'Doplnit průběh', booked.filter(s =>
    s.occurrence?.ready && s.occurrence.status === 'planned').length);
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
    const key = dateKey(d);
    html += dayButton(key, selected, today, lookup, false);
    d.setDate(d.getDate() + 1);
  }
  html += '<div></div>'.repeat((8 - d.getDay()) % 7);
  return quarter
    ? `<section class="mini-month"><h3>${name}</h3><div class="days">${html}</div></section>`
    : html;
}

const signs = {
  review: ['K vyřízení', 'M12 3 2 21H22Z M12 9v5m0 3v.2'],
  completeInfo: ['Doplnit průběh', 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1Z M14 6l4 4'],
  task:['Úkol','M6 4h12v17H6z M9 3h6v4H9z M9 14l2 2 4-5'],
  block:['Blokace','M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3'],
  activity:['Aktivita','M2 12h5l4-9 3 18 4-9h4'],
  idea:['Nápad','M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9z M9 21h6'],
  cancelled: ['Zrušeno', 'M5 5l14 14M5 19 19 5'],
  proposed: ['Návrh', 'M3 8h17l-5-5M21 16H4l5 5'],
  confirmed: ['Potvrzeno', 'M3 6h18v15H3Z M7 3v5M17 3v5M7 14l3 3 6-6'],
  alternative: ['Alternativy', 'M4 12h5l5-6h6l-3-3M9 12l5 6h6l-3 3'],
  available: ['Volno', 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2'],
};
function sign(kind) {
  return `<i class="dateSign ${kind}" title="${signs[kind][0]}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="${signs[kind][1]}"/></svg></i>`;
}
export const legend = Object.entries(signs).map(([k, [name]]) =>
  `<span>${sign(k)}${name}</span>`).join('');

function dayButton(key, selected, today, lookup, week) {
  const d = day(key), {list, cancelled, previews, additions=[]} = lookup(key);
  const states = badges(list, cancelled, previews, key);
  for(const kind of new Set(additions.map(e=>e.kind))){
    states.push({kind,label:signs[kind][0],n:additions.filter(e=>e.kind===kind).length});
  }
  const sorted = Object.keys(signs).map(k => states.find(s => s.kind === k)).filter(Boolean);
  const visible = sorted;
  const count = week ? 3 : 2;
  const marks = visible.slice(0, count).map(s => sign(s.kind)).join('');
  const overflow = visible.length > count || list.length > count || visible.some(s => s.n > 1);
  const label = [
    fmt(d, { weekday:'long', day:'numeric', month:'long', year:'numeric' }),
    ...(key === today ? ['dnes'] : []),
    ...states.map(s => s.label + ' ' + s.n),
  ];
  let text = '';
  if (week) {
    const lines = list.slice(0, 2).map(s => {
      const time = s.date < key ? '← 00:00' : s.start;
      const name = s.booked ? s.plan || 'Potvrzeno' : 'Volno';
      label.push(time + ' ' + name);
      return `<span><b>${safe(time)}</b>${safe(name)}</span>`;
    });
    text = `<span class="weekText">${lines.join('') || visible[0]?.label || ''}</span>`;
  }
  const number = week ? `<small>${safe(fmt(d,{weekday:'short'}))}</small>` : '';
  return `<button data-day="${key}" aria-label="${safe(label.join(', '))}" aria-pressed="${selected === key}" class="${key === today ? 'today ' : ''}${selected === key ? 'active' : ''}"><span class="num">${number}${d.getDate()}</span>${text}<span aria-hidden="true" class="dateMarks">${marks}${overflow ? '<b>…</b>' : ''}</span></button>`;
}

export function renderWeek(days, selected, today, lookup) {
  return days.map(key => dayButton(key, selected, today, lookup, true)).join('');
}
