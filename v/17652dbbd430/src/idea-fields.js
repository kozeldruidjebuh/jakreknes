import { startingProfile } from './list-presets.js';
import { iconField, iconSvg } from './icon-picker.js';
import { safe } from './ui.js';
import { ideaDraft, webLink } from './ideas.js';
export const usages = { once: 'Jednorázově', repeat: 'Opakovaně', regular: 'Pravidelně' };
export const button = (key, text, primary = false) =>
  `<button type="button" data-do="${key}" ${primary ? 'class="primary"' : ''}>${safe(text)}</button>`;
export function options(map, value) {
  return Object.entries(map)
    .map(
      ([k, v]) =>
        `<option value="${safe(k)}" ${k === String(value) ? 'selected' : ''}>${safe(v)}</option>`,
    )
    .join('');
}
export const select = (name, label, choices, value) =>
  `<label>${safe(label)}<select name="${name}">${options(choices, value)}</select></label>`;
export const iconSelect = (value) => iconField(value);
export const input = (name, label, value = '', attrs = '') =>
  `<label>${safe(label)}<input name="${name}" value="${safe(value)}" ${attrs}></label>`;
export const saveButton = (label = 'Uložit') =>
  `<button class="primary" type="submit">${safe(label)}</button>`;
const defKey = (d) => d.kind + '@' + d.version;
function showValue(field, value, links) {
  if (field.type === 'money')
    return safe(value.amount) + ' ' + safe(value.currency === 'CZK' ? 'Kč' : value.currency);
  if (field.type === 'boolean') return value ? 'Ano' : 'Ne';
  if (field.type === 'url' && links && webLink(value))
    return `<a href="${safe(webLink(value))}" target="_blank" rel="noopener noreferrer">${safe(value)} ↗</a>`;
  return safe(value);
}
export function readIdea(row, def, links = true) {
  const draft = ideaDraft(row, def);
  const fields = def.fields.slice();
  if (row.place && !fields.some((f) => f.key === 'place')) {
    fields.push({ key: 'place', label: 'Místo' });
    draft.values.place = row.place;
  }
  const values = fields
    .filter((f) => draft.values[f.key] != null)
    .map((f) => `<dt>${safe(f.label)}</dt><dd>${showValue(f, draft.values[f.key], links)}</dd>`)
    .join('');
  return `<div class="ib-copy"><small>${safe(def.name)} · ${usages[draft.usage]}</small><h3>${iconSvg(draft.icon)} ${safe(row.title)}</h3><dl>${values}${row.private && row.memo ? '<dt>Jen pro mě</dt><dd>' + safe(row.memo) + '</dd>' : ''}</dl></div>`;
}
function control(f, i, value) {
  const key = 'v' + i,
    title = safe(f.label) + (f.required ? ' *' : ''),
    req = f.required ? 'required' : '';
  const wrap = (html) => `<label>${title}${html}</label>`;
  switch (f.type) {
    case 'memo':
      return wrap(
        `<textarea maxlength="2000" rows="3" name="${key}" ${req}>${safe(value)}</textarea>`,
      );
    case 'boolean':
    case 'choice': {
      const choices = f.type === 'choice' ? f.options : [true, false];
      return wrap(
        `<select name="${key}" ${req}><option value="">Nevybráno</option>${choices.map((c) => `<option value="${safe(c)}" ${c === value ? 'selected' : ''}>${safe(typeof c === 'boolean' ? (c ? 'Ano' : 'Ne') : c)}</option>`).join('')}</select>`,
      );
    }
    case 'money':
      return `<div class="ib-money">${wrap(`<input type="number" step="0.01" min="0" max="999999999.99" name="${key}" value="${safe(value?.amount)}" ${req}>`)}${input(key + 'c', 'Měna', value?.currency || 'CZK', 'maxlength="3" pattern="[A-Z]{3}" required')}</div>`;
    default:
      return wrap(
        `<input name="${key}" ${req} value="${safe(value)}" ${f.type === 'url' ? 'type="url" maxlength="2048" placeholder="https://"' : f.type === 'number' ? 'type="number" step="any"' : 'maxlength="160"'}>`,
      );
  }
}
// Native controls remain the source of truth for validation and draft restoration.
export function syncTiles(form) {
  for (const select of form.querySelectorAll('select')) {
    if (select.options.length > 12) continue;
    if (select.name === 'kind' && select.options.length === 1) {
      select.closest('label').hidden = true;
      continue;
    }
    let group = select.closest('label').nextElementSibling;
    if (!group?.classList.contains('ib-options')) {
      group = document.createElement('div');
      group.className = 'ib-options';
      group.setAttribute('role','group');
      group.setAttribute('aria-label',select.closest('label').firstChild.textContent);
      select.closest('label').after(group);
      select.hidden = true;
      for (const option of select.options) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.textContent = option.textContent;
        tile.onclick = () => {
          if (option.selected) return;
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          select.dispatchEvent(new Event('input', { bubbles: true }));
          syncTiles(form);
        };
        group.append(tile);
      }
    }
    [...group.children].forEach((tile,i) => tile.setAttribute('aria-pressed',String(i === select.selectedIndex)));
  }
}

export function editor(form, defs, list, row, original, submit, panels) {
  const draft = row ? ideaDraft(row, original) : { values: {}, usage: list.setup?.usage || 'once' };
  const types = defs.filter((d) => list.private || !d.private);
  if (original && !types.some((d) => defKey(d) === defKey(original))) types.unshift(original);
  const preferred = startingProfile(list, original, types);
  if (list.setup) form.dataset.suggest = list.setup.icons.join(' ');
  const choices = Object.fromEntries(
    types.filter(t=>t===preferred || (!list.setup && !t.managed)).map((d) => [
      defKey(d),
      d.name + (d.private ? ' · tajná' : '') + (d.builtin ? '' : ' · v' + d.version),
    ]),
  );
  form.innerHTML =
    `<p>${list.private ? 'Jen pro mě' : 'Společný seznam'} · ${safe(list.name)}</p>` +
    select('kind', 'Typ nápadu', choices, defKey(preferred)) +
    input('title', 'Název *', draft.title, 'required maxlength="120"') +
    '<div data-fields></div>' +
    select('usage', 'Použití', usages, draft.usage) +
    iconSelect(row ? draft.icon : list.icon) +
    (list.private
      ? `<label>Soukromá poznámka · nikdy se nesdílí<textarea name="memo" rows="2" maxlength="2000">${safe(draft.memo)}</textarea></label>`
      : !row ? '' : '<small>Po změně obsahu bude druhý znovu posuzovat svůj zájem.</small>') +
    saveButton(row ? 'Uložit změny' : 'Uložit nápad');
  if (panels) {
    const [basic, details, usage] = panels;
    basic.before(form);
    basic.querySelector('legend').classList.add('ib-sr');
    basic.append(form.querySelector('p'), form.elements.title.closest('label'));
    details.append(form.elements.kind.closest('label'));
    details.append(form.querySelector('[data-fields]'));
    form.querySelector('[type=submit]').remove();
    usage.append(...form.children);
    usage.prepend(usage.querySelector('.icon-field'));
    form.append(...panels);
  }
  const kind = form.elements.kind,
    fields = form.querySelector('[data-fields]');
  let def, changed;
  function draw() {
    def = types.find((d) => defKey(d) === kind.value);
    changed = !!original && defKey(def) !== defKey(original);
    fields.innerHTML =
      (changed
        ? `<details open><summary>Původní verze zůstane v historii</summary>${readIdea(row, original, false)}</details>`
        : '') +
      (panels && !def.fields.length ? '<small>Tento typ nemá další pole.</small>' : '') +
      def.fields
        .map((f, i) =>
          control(
            f,
            i,
            !changed || original.fields.some((o) => o.key === f.key && o.type === f.type)
              ? draft.values[f.key]
              : undefined,
          ),
        )
        .join('');
  }
  kind.onchange = () => {
    if (fields.querySelector(':user-invalid') || fields.dataset.dirty) {
      if (!confirm('Při změně typu se obnoví pole z uložené verze. Pokračovat?')) {
        kind.value = defKey(def);
        return;
      }
    }
    delete fields.dataset.dirty;
    draw();
    if (panels) syncTiles(form);
  };
  fields.oninput = () => {
    fields.dataset.dirty = '1';
  };
  draw();
  return () => {
    const data = new FormData(form),
      values = {};
    def.fields.forEach((f, i) => {
      const v = data.get('v' + i);
      if (v === '') return;
      if (f.type === 'url' && !webLink(v))
        throw { reason: 'Zkontroluj odkaz v poli ' + f.label + '.' };
      values[f.key] =
        f.type === 'money'
          ? { amount: Number(v), currency: data.get('v' + i + 'c') }
          : f.type === 'number'
            ? Number(v)
            : f.type === 'boolean'
              ? v === 'true'
              : v;
    });
    if (changed && !confirm('Nahradit obsah novou šablonou? Původní údaje zůstanou v historii.'))
      return;
    return submit(
      {
        kind: def.kind,
        version: def.version,
        title: data.get('title'),
        values,
        usage: data.get('usage'),
        icon: data.get('icon') || null,
        memo: data.get('memo'),
      },
      changed,
    );
  };
}
