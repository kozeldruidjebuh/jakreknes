import { $, safe } from './ui.js';
import { utc, wall } from './time.js';
import { mark } from './marks.js';
import { decisions } from './offers.js';

const later = 'Domluvíme později';
const button = (key, label) => `<button type="button" data-review="${key}">${label}</button>`;
const date = (t) =>
  new Date(t).toLocaleDateString('cs-CZ', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });
const clock = (t) => wall(t).slice(-5);
export const intervalLabel = (a, b) =>
  date(a) +
  ' · ' +
  clock(a) +
  '–' +
  (wall(a).slice(0, 10) === wall(b).slice(0, 10) ? '' : date(b) + ' · ') +
  clock(b);

export function bookingTiles(id) {
  return (
    '</div><div class="br-tiles">' +
    [
      ['full', 'achieved', 'Rezervovat'],
      ['part', 'pending', 'Vybrat část času'],
      ['plan', 'open', 'Rezervovat s plánem'],
    ]
      .map(
        ([route, icon, name]) =>
          `<button type="button" data-id="${safe(id)}" data-slot-action="reserve" data-route="${route}">${mark(icon)}${name}</button>`,
      )
      .join('') +
    '</div>'
  );
}
export function remaining(slot, start, end) {
  const a = Date.parse(start),
    b = Date.parse(end),
    first = Date.parse(slot.exportData.start),
    last = Date.parse(slot.exportData.end);
  if (!(first <= a && a < b && b <= last)) throw { reason: 'Vyber čas uvnitř nabídky.' };
  return [
    [first, a],
    [b, last],
  ]
    .filter(([x, y]) => x < y)
    .map(([x, y]) => intervalLabel(x, y));
}

export function bookingReview(form, slot, route, rpc) {
  const find = (s) => form.querySelector(s),
    all = (s) => [...form.querySelectorAll(s)];
  const submit = find('[type=submit]');
  form.classList.add('br-form');
  form.noValidate = true;
  const [timeHeading, activityHeading, placeHeading] = all('[data-calendar-step]');
  const selected = (key) => new FormData(form).getAll(key);
  const pages = {};
  function part(name, els) {
    const node = document.createElement('div');
    node.className = 'br-page';
    node.dataset.step = name;
    node.append(...els.filter(Boolean));
    pages[name] = node;
    form.insertBefore(node, submit);
  }
  const groups = all('.options');
  const ideaNodes = [];
  for (
    let el = $('activityOther').nextElementSibling;
    el && el !== placeHeading;
    el = el.nextElementSibling
  )
    ideaNodes.push(el);
  part('time', [timeHeading, ...all('.row')]);
  part('activity', [activityHeading, groups[0], $('activityOther')]);
  part('ideas', ideaNodes);
  part('place', [placeHeading, groups[1], $('placeOther')]);
  part('summary', []);
  const drafts = document.createElement('details');
  drafts.innerHTML = '<summary>Koncept</summary>';
  drafts.append(...all('[data-save-booking],[data-copy-booking],[data-undo-booking]'));
  form.insertBefore(drafts, submit);
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'br-next';
  next.textContent = 'Dál';
  form.insertBefore(next, submit);
  submit.textContent = 'Potvrdit rezervaci';
  find('.offer-heading')?.remove();
  $('offerConflicts').hidden = true;
  const steps = ['time', 'activity', ...(slot.extras.length ? ['ideas'] : []), 'place', 'summary'];
  let timeOnly = false,
    page,
    planned = route === 'plan',
    ticket = 0,
    impact = null,
    reviewed = '';
  const state = () =>
    JSON.stringify([...new FormData(form).entries(), $('activityOther').value, $('placeOther').value]);
  function show(key) {
    page = key;
    ticket++;
    impact = null;
    $('warning').textContent = '';
    for (const [name, node] of Object.entries(pages)) node.hidden = key !== name;
    drafts.hidden = key === 'summary';
    next.hidden = key === 'summary';
    submit.hidden = true;
    next.textContent = key === 'place' || timeOnly || !planned ? 'Shrnutí' : 'Dál';
    $('daySheet').scrollTop = 0;
    $('dayTitle').focus({ preventScroll: true });
  }
  function validate(key) {
    const data = new FormData(form);
    if (key === 'time') {
      const a = utc(data.get('dateOd'), data.get('Od')),
        b = utc(data.get('dateDo'), data.get('Do'));
      if (Date.parse(a) <= Date.now()) throw { reason: 'Začátek musí být v budoucnu.' };
      const rest = remaining(slot, a, b);
      return { a, b, rest };
    }
    if (key === 'activity') {
      const acts = selected('activity');
      if (!acts.length || acts.length > 6) throw { reason: 'Vyber jednu až šest aktivit.' };
      if (acts.includes('Jiné') && !$('activityOther').value.trim())
        throw { reason: 'Doplň vlastní aktivitu.' };
    }
    if (key === 'ideas') decisions(slot, data);
    if (
      key === 'place' &&
      (!data.get('place') || (data.get('place') === 'Jiné' && !$('placeOther').value.trim()))
    )
      throw { reason: 'Vyber místo.' };
  }
  function quick() {
    for (const el of all('[name=activity]')) el.checked = false;
    find('[name=place][value="Jiné"]').checked = true;
    $('placeOther').value = later;
    for (const el of all('[value=skip]')) el.checked = true;
    form.onchange();
  }
  async function summary() {
    let key = 'time';
    try {
      const { a, b, rest } = validate(key);
      if (planned) for (key of steps.slice(1, -1)) validate(key);
      show('summary');
      const n = ticket,
        snapshot = state();
      pages.summary.innerHTML =
        '<p role="status">Ověřuji dostupnost…</p>' + button('time', 'Upravit čas');
      let result;
      try {
        result = await rpc('booking_impact', {
          p_slot: slot.id,
          p_version: slot.version,
          p_start: a,
          p_end: b,
        });
        if (!Array.isArray(result?.lost) || typeof result.keep !== 'boolean') throw Error('impact');
      } catch (e) {
        if (n === ticket && form.isConnected)
          pages.summary.innerHTML =
            '<p role="alert">' +
            safe(e.reason || 'Dostupnost se nepodařilo ověřit.') +
            '</p>' +
            button('time', 'Upravit čas') +
            button('summary', 'Ověřit znovu');
        return;
      }
      if (n !== ticket || !form.isConnected) return;
      if (snapshot !== state()) return show('time');
      impact = result;
      reviewed = snapshot;
      const data = new FormData(form);
      const names = selected('activity').map((v) =>
        v === 'Jiné' ? $('activityOther').value.trim() : v,
      );
      const place = data.get('place') === 'Jiné' ? $('placeOther').value.trim() : data.get('place');
      const ideas = slot.extras
        .filter((x, i) => data.get('decision-' + i) === 'include')
        .map((x) => x.title);
      const skipped = slot.extras
        .filter((x, i) => data.get('decision-' + i) === 'skip')
        .map((x) => x.title);
      const line = (label, text) =>
        '<div><small>' + label + '</small><strong>' + safe(text) + '</strong></div>';
      pages.summary.innerHTML =
        '<h3>Shrnutí rezervace</h3><div class="br-card">' +
        line('Čas · Praha', intervalLabel(a, b)) +
        line('Program', planned ? [...names, ...ideas, place].join(' · ') : 'Doplníte později') +
        (skipped.length ? line('Tentokrát vynecháno', skipped.join(', ')) : '') +
        (rest.length
          ? line(
              result.keep ? 'Zůstane volné' : 'Stáhne se',
              rest.map((x) => (x.startsWith(date(a) + ' · ') ? x.split(' · ')[1] : x)).join(' a '),
            )
          : '') +
        (result.lost.length
          ? line(
              'Zaniknou celé nabídky',
              result.lost
                .map((x) => intervalLabel(x.start, x.end) + (x.alternative ? ' (alternativa)' : ''))
                .join(' • '),
            )
          : '') +
        '</div><div class="br-edit">' +
        button('time', 'Upravit čas') +
        button('activity', planned ? 'Upravit plán' : 'Přidat plán') +
        '</div>';
      submit.hidden = false;
    } catch (e) {
      timeOnly = false;
      show(key);
      $('warning').textContent = e.reason || 'Zkontroluj výběr.';
    }
  }
  function edit(k) {
    timeOnly = k === 'time' && !!impact;
    if (k === 'activity' && !planned) {
      planned = true;
      for (const el of all('[name=place],.offer-item input')) el.checked = false;
      $('placeOther').value = '';
      form.onchange();
    }
    show(k);
  }
  next.onclick = () => {
    try {
      validate(page);
      const key = planned && !timeOnly ? steps[steps.indexOf(page) + 1] : 'summary';
      if (key === 'summary') return summary();
      show(key);
    } catch (e) {
      $('warning').textContent = e.reason || 'Zkontroluj výběr.';
    }
  };
  pages.summary.onclick = (e) => {
    const k = e.target.closest('[data-review]')?.dataset.review;
    if (k === 'summary') summary();
    else if (k) edit(k);
  };
  function resume() {
    timeOnly = false;
    planned = selected('activity').length > 0 || $('placeOther').value !== later;
    show('time');
  }
  const api = {
    resume,
    start() {
      if (route === 'resume') return show('time');
      if (!planned) quick();
      if (route === 'full') summary();
      else show('time');
    },
    back() {
      if (page === 'time' || (page === 'summary' && !planned && route === 'full')) return false;
      timeOnly = false;
      show(planned ? steps[steps.indexOf(page) - 1] : 'time');
      return true;
    },
    checked() {
      return page === 'summary' && impact && reviewed === state() && !submit.hidden ? impact : null;
    },
    get planned() {
      return planned;
    },
  };
  return api;
}
