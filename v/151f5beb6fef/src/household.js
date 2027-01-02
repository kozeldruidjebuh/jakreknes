import { repeatEditor, repeatLabel } from './recurrence.js';
import { safe, plain } from './ui.js';
import { attachSheet } from './sheet.js';
import { dayKey } from './task-view.js';

const people = { daniel: 'Daniel', gabriela: 'Gabriela', both: 'Oba' };
const modes = { one: 'Stačí jeden', each: 'Každý zvlášť', joint: 'Společně' };
const labels = {
  stop: 'Ukončit opakování',
  mark: '✓ Splnit',
  undo: 'Vzít zpět',
  approve: 'Potvrdit',
  return: 'Vrátit',
};
export function householdRows(items, role, cats, f) {
  const me = role.toLowerCase(),
    other = me === 'daniel' ? 'gabriela' : 'daniel';
  const children = new Map(items.filter((h) => h.predecessor).map((h) => [h.predecessor, h]));
  return items
    .map((h) => {
      const marks = Object.values(h.marks),
        mine = h.marks[me],
        actions = [];
      const both = h.target === 'both';
      if ((both || h.target === me) && !mine && (h.mode === 'each' || !marks.length))
        actions.push('mark');
      if (['pending', 'done'].includes(mine) && !(children.get(h.id)?.rev > 1)) actions.push('undo');
      if (h.marks[other] === 'pending') actions.push('approve', 'return');
      const state = marks.includes('pending')
        ? 'reported'
        : marks.length === (h.mode === 'each' ? 2 : 1)
          ? 'completed'
          : 'accepted';
      if (h.recurrence && state !== 'completed') actions.push('stop');
      const status = h.mode === 'each' && state === 'accepted' && marks.length ? 'Splněno 1/2' : null;
      return {
        id: h.id,
        h,
        rev: h.rev,
        actions,
        state,
        status,
        assignee: both ? 'oba' : h.target,
        current: {
          ...h,
          version: 1,
          name: cats.find((c) => c.id === h.category)?.name || 'Úkol',
          icon: 'house',
        },
      };
    })
    .filter(
      (t) =>
        (!f.state || f.state === 'any' || t.state === f.state) &&
        (!f.waiting || t.actions.includes('approve')) &&
        (!f.side || t.h.target === 'both' || t.h.target === (f.side === 'received' ? me : other)) &&
        (!f.category || f.category === t.h.category) &&
        plain(t.h.description).includes(plain(f.query || '')),
    );
}
const button = (key, label, primary = false) =>
  `<button type="button" data-choice="${safe(key)}" class="${primary ? 'primary' : ''}">${safe(label)}</button>`;
export function panel(root) {
  const d = document.createElement('dialog');
  d.className = 'tb-filter-panel hh-panel';
  d.setAttribute('aria-labelledby', 'hh-title');
  d.innerHTML =
    '<div class="tb-row"><button data-prev aria-label="Zpět">←</button><h2 id="hh-title" tabindex="-1"></h2><button data-close aria-label="Zavřít">×</button></div><section></section>';
  root.append(d);
  d.querySelector('[data-close]').onclick = () => d.close();
  d.onclose = () => d.remove();
  attachSheet(d);
  d.showModal();
  return (heading, html, choose, back) => {
    const title = d.querySelector('h2'),
      section = d.querySelector('section'),
      prev = d.querySelector('[data-prev]');
    title.textContent = heading;
    prev.hidden = !back;
    prev.onclick = back || null;
    section.onchange = null;
    section.innerHTML = html;
    section.onclick = (e) => {
      const b = e.target.closest('[data-choice]');
      if (b) choose(b.dataset.choice, d);
    };
    title.focus({ preventScroll: true });
    d.scrollTop = 0;
    return section;
  };
}
export function householdDetail(root, t, run) {
  const h = t.h;
  const marks = Object.entries(h.marks).map(
    ([k, v]) => people[k] + ' · ' + (v === 'pending' ? 'čeká na potvrzení' : 'splněno'),
  );
  panel(root)(
    h.description,
    `<p>${safe(t.current.name)} · ${h.due_on ? new Date(h.due_on).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) : 'Bez termínu'}</p>
 <p>${people[h.target]}${h.target === 'both' ? ' · ' + modes[h.mode] : ''}</p>
 ${h.recurrence ? '<p>↻ ' + safe(repeatLabel(h.recurrence)) + '</p>' : ''}
 ${h.review ? '<p>Potvrzuje druhý</p>' : ''}${marks.map((x) => '<p>' + safe(x) + '</p>').join('')}
 <div class="hh-grid">${t.actions.map((a) => button(a, labels[a], a === 'approve' || a === 'mark')).join('')}</div>`,
    (a, d) => {
      d.close();
      run(a, h);
    },
  );
}
export function createHousehold(root, cats, items, save, legacy, calendar=null) {
  const show = panel(root),
    active = cats.filter((c) => c.active);
  const templates = items.filter((h) => h.template);
  const x = {
    id: crypto.randomUUID(),
    description: '',
    target: 'daniel',
    mode: 'one',
    review: false,
    template: false,
    category: active[0]?.id,
    due_on: null,
  };
  const grid = (opts, selected) =>
    '<div class="hh-grid">' +
    Object.entries(opts)
      .map(([k, v]) => button(k, v, k === selected))
      .join('') +
    '</div>';
  function start() {
    show(
      'Nový úkol',
      button('once', 'Nové zadání', true) +
        (templates.length ? button('templates', 'Ze šablony') : '') +
        button('legacy', 'Nabídnout k přijetí'),
      (k, d) => {
        if (k === 'legacy') {
          d.close();
          return legacy();
        }
        if (k === 'templates') return pick();
        Object.assign(x, {
          recurrence: null,
          description: '',
          template: false,
          due_on: null,
          review: false,
          mode: 'one',
          category: active[0].id,
        });
        name();
      },
    );
  }
  function pick() {
    show(
      'Šablony',
      templates.map((h) => button(h.id, h.description)).join(''),
      (k) => {
        const h = templates.find((t) => t.id === k);
        Object.assign(x, {
          recurrence: h.recurrence || null,
          description: h.description,
          category: active.some((c) => c.id === h.category) ? h.category : active[0].id,
          target: h.target,
          mode: h.mode,
          review: h.review,
          template: false,
          due_on: null,
        });
        name(pick);
      },
      start,
    );
  }
  let origin;
  function name(back = start) {
    origin = back;
    const section = show(
      'Co je potřeba?',
      `<input maxlength="200" aria-label="Název úkolu" placeholder="Např. vyzvednout balíček" value="${safe(x.description)}">` +
        button('next', 'Dál', true),
      () => {
        if (!x.description.trim()) return input.focus();
        category();
      },
      back,
    );
    const input = section.querySelector('input');
    input.oninput = () => {
      x.description = input.value;
      section.querySelector('button').disabled = !x.description.trim();
    };
    input.oninput();
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) section.querySelector('button').click();
    };
    input.focus();
  }
  function category() {
    show(
      'Kategorie',
      grid(Object.fromEntries(active.map((c) => [c.id, c.name])), x.category),
      (k) => {
        x.category = k;
        who();
      },
      () => name(origin),
    );
  }
  function who() {
    show(
      'Kdo plní?',
      grid(people, x.target),
      (k) => {
        x.target = k;
        if (k === 'both') {
          if (x.recurrence) x.recurrence = { ...x.recurrence, rotate: false };
          return mode();
        }
        x.mode = 'one';
        if(calendar)return summary();
        when();
      },
      category,
    );
  }
  function mode() {
    show(
      'Jak splníte úkol?',
      grid(modes, x.mode) +
        '<small>U volby „Společně“ jeden z vás potvrdí, že jste úkol dokončili oba.</small>',
      (k) => {
        x.mode = k;
        if(calendar)return summary();
        when();
      },
      who,
    );
  }
  function when(repeat = false) {
    const scheduling = repeat === true;
    const now = dayKey(new Date()),
      tomorrow = new Date(Date.parse(now) + 86400000).toISOString().slice(0, 10);
    const section = show(
      scheduling ? 'První termín' : 'Termín',
      grid({ [now]: 'Dnes', [tomorrow]: 'Zítra', none: 'Bez termínu' }, x.due_on || 'none') +
        `<label>Jiné datum<input type="date" min="0001-01-01" max="9999-12-31" value="${safe(x.due_on)}"></label>` +
        button('date', 'Použít datum'),
      (k) => {
        const input = section.querySelector('input');
        if (k === 'date' && (!input.value || !input.reportValidity())) return input.focus();
        x.due_on = k === 'none' ? null : k === 'date' ? input.value : k;
        if (!x.due_on) x.recurrence = null;
        else if (scheduling) return repeatEditor(show, button, x, summary);
        summary();
      },
      scheduling ? summary : x.target === 'both' ? mode : who,
    );
  }
  function summary() {
    const toggle = (key, text) =>
      `<label><input type="checkbox" name="${key}" ${x[key] ? 'checked' : ''}>${text}</label>`;
    const section = show(
      'Nový úkol',
      `<strong>${safe(x.description)}</strong><small>${safe(active.find((c) => c.id === x.category).name)} · ${people[x.target]}${x.target === 'both' ? ' · ' + modes[x.mode] : ''} · ${x.due_on ? new Date(x.due_on).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' }) : 'Bez termínu'}</small>` +
        button(
          'repeat',
          x.due_on ? '↻ ' + repeatLabel(x.recurrence) : '↻ Vybrat termín pro opakování',
        ) +
        toggle('review', 'Vyžádat potvrzení druhého') +
        toggle('template', 'Uložit také jako šablonu') +
        button('save', 'Vytvořit', true),
      (k, d) => {
        if (k === 'repeat') {
          if (!x.due_on) return when(true);
          return repeatEditor(show, button, x, summary);
        }
        d.close();
        save('create', { ...x, description: x.description.trim() });
      },
      calendar?(x.target==='both'?mode:who):when,
    );
    section.onchange = (e) => {
      x[e.target.name] = e.target.checked;
    };
  }
  if(calendar){
    const t=calendar.template;
    if(t)Object.assign(x,{description:t.description,review:t.review,target:t.target,mode:t.mode,recurrence:t.recurrence||null,
      category:active.find(c=>c.id===t.category)?.id||active[0].id});
    x.due_on=calendar.date;
    return name(()=>root.querySelector('.hh-panel[open]')?.close());
  }
  start();
}
