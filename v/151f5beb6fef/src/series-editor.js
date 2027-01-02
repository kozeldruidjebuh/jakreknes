import { safe } from './ui.js';

const iso = t => new Date(t).toISOString().slice(0, 10);
export const numberAt = (draft, i) => draft.source?.[i]?.number ?? i + 1;
export const differs = (a, b) => ['start', 'end', 'place'].some(key => a[key] !== b[key]);
export const readRows = form => [...form.querySelectorAll('fieldset')].map(field =>
  Object.fromEntries([...field.querySelectorAll('input')].map(el => [el.name, el.value])));

export function copyTimes(first, row) {
  if (!row.start) return null;
  const day = value => Date.parse(value.slice(0, 10) + 'T00:00Z');
  const endDay = day(row.start) + day(first.end) - day(first.start);
  return {
    start: row.start.slice(0, 10) + first.start.slice(10),
    end: iso(endDay) + first.end.slice(10),
    place: first.place,
  };
}

export function navigate(form, draft, index, changed) {
  const fields = [...form.querySelectorAll('fieldset')];
  const select = form.querySelector('[data-index]');
  const mobile = matchMedia('(max-width: 760px)');
  function label(i) {
    const start = fields[i].querySelector('[name=start]').value;
    const date = start ? start.slice(0,10).split('-').reverse().join('.') + ' ' + start.slice(11) : 'Doplnit datum';
    select.options[i].textContent = 'Výskyt ' + numberAt(draft, i) + ' · ' + date;
  }
  const previous = form.querySelector('[data-series=previous]');
  const next = form.querySelector('[data-series=next]');
  function draw() {
    fields.forEach((f, i) => { f.hidden = mobile.matches && index !== i; });
    select.value = String(index);
    previous.disabled = !index;
    next.disabled = index === fields.length - 1;
    form.querySelector('[data-position]').textContent = (index + 1) + ' z ' + fields.length;
  }
  function go(i) {
    index = i;
    draw();
    fields[i].focus({ preventScroll: true });
    fields[i].scrollIntoView({ block: 'nearest' });
  }
  select.onchange = () => go(+select.value);
  const resize = () => {
    if (!form.isConnected) return;
    const active = fields.findIndex(f => f.contains(document.activeElement));
    if (active >= 0) index = active;
    draw();
  };
  mobile.addEventListener('change', resize);
  const observer = new MutationObserver(() => {
    if (form.isConnected) return;
    mobile.removeEventListener('change', resize);
    observer.disconnect();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  const targets = form.querySelector('[data-targets]');
  fields.forEach((field, i) => {
    field.oninput = () => {
      changed.add(i);
      label(i);
      if (targets) targets.replaceChildren();
    };
  });
  draw();
  return {
    go,
    move(delta) { go(index + delta); },
    validate() {
      const bad = fields.findIndex(f => f.querySelector(':invalid'));
      if (bad === -1) return true;
      go(bad);
      fields[bad].querySelector(':invalid').reportValidity();
      return false;
    },
    choose() {
      const rows = readRows(form);
      if (fields[0].querySelector(':invalid') || rows[0].end <= rows[0].start || !rows[0].place.trim()) {
        go(0);
        throw { reason: 'Zkontroluj čas a místo prvního termínu.' };
      }
      targets.innerHTML = '<p>Vyber termíny, které mají převzít čas a místo prvního výskytu. Jejich počáteční datum zůstane stejné.</p>' +
        rows.map((r, i) => {
          if (!i) return '';
          const next = copyTimes(rows[0], r);
          if (!next || !differs(next, r)) return '';
          const checked = draft.mode === 'new' && !changed.has(i) && !draft.rows[i].issue;
          return '<label><input type="checkbox" value="' + i + '" ' + (checked ? 'checked' : '') +
            '>Výskyt ' + numberAt(draft, i) + ' · ' + safe(r.start.replace('T', ' ') + ' · ' + r.place) + '</label>';
        }).join('');
      if (!targets.querySelector('input')) {
        targets.textContent = 'Žádný další vyplněný výskyt nevyžaduje změnu.';
      } else {
        targets.insertAdjacentHTML('beforeend', '<button type="button" data-series="apply">Přenést na vybrané</button>');
      }
      targets.scrollIntoView({ block: 'nearest' });
    },
    apply() {
      const rows = readRows(form);
      const selected = [...targets.querySelectorAll('input:checked')];
      if (!selected.length) throw { reason: 'Vyber alespoň jeden výskyt.' };
      for (const input of selected) {
        const i = Number(input.value);
        const row = copyTimes(rows[0], rows[i]);
        for (const el of fields[i].querySelectorAll('input')) el.value = row[el.name];
        changed.add(i);
        label(i);
      }
      targets.textContent = 'Upravené výskyty · ' + selected.map(el => numberAt(draft, +el.value)).join(', ');
    },
  };
}
