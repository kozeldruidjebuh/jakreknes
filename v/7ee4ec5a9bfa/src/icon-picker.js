import { plain, safe } from './ui.js';
import { catalog } from './icon-catalog.js';

const byId = new Map(catalog.map((item) => [item.id, item]));
const categories = [...new Set(catalog.map((item) => item.category))];
const aliases = new Map([
  ['film', 'film-strip'],
  ['clapper', 'film-slate'],
  ['music', 'music-notes'],
  ['map', 'map-trifold'],
  ['sparkles', 'sparkle'],
]);

// Resolve old records for presentation only. Keep the saved ID until a new choice.
const resolve = (id) => byId.get(aliases.get(id) ?? id);
export const iconLabel = (id) => resolve(id)?.label ?? (id ? 'Původní ikona' : 'Bez ikony');

export function iconSvg(id) {
  if (!id) return '';
  const key = resolve(id)?.id ?? 'star';
  return `<svg aria-hidden="true" width="22" height="22" class="ph-icon"><use href="./v/7ee4ec5a9bfa/src/phosphor.svg#${key}"/></svg>`;
}

export function searchIcons(query, category = '') {
  const words = plain(query.trim()).split(/\s+/);
  return catalog.filter((item) => {
    if (category && item.category !== category) return false;
    const text = plain([item.label, item.terms, item.id].join(' '));
    return words.every((word) => text.includes(word));
  });
}

const caption = (id) => iconSvg(id) + ' Ikona · ' + safe(iconLabel(id));

export function iconField(value = '', required = false) {
  const id = value || (required ? 'star' : '');
  return `<div class="icon-field"><input type="hidden" name="icon" value="${safe(id)}">
    <button type="button" aria-haspopup="dialog" data-icon-picker="${required ? 'required' : 'optional'}">${caption(id)}</button></div>`;
}

function openPicker(trigger) {
  const input = trigger.previousElementSibling;
  const current = resolve(input.value)?.id;
  const panel = document.createElement('dialog');
  panel.className = 'icon-picker';
  panel.setAttribute('aria-label', 'Vybrat ikonu');
  panel.innerHTML = `
    <div class="row"><strong>Vybrat ikonu</strong><button type="button" data-close>Zavřít</button></div>
    <input type="search" autofocus placeholder="Hledat ikonu" aria-label="Hledat ikonu">
    <select aria-label="Kategorie ikon"><option value="">Všechny kategorie</option>
      ${categories.map((name) => `<option>${safe(name)}</option>`).join('')}</select>
    <small role="status"></small>
    <div class="icon-choices"></div>
    ${trigger.dataset.iconPicker === 'optional' ? '<button type="button" data-choice="">Bez ikony</button>' : ''}`;
  const search = panel.querySelector('input');
  const select = panel.querySelector('select');
  const grid = panel.querySelector('.icon-choices');
  const recommended = (trigger.closest('[data-suggest]')?.dataset.suggest || '').split(' ').map(resolve).filter(Boolean);
  const toggle = document.createElement('button');
  let full = !recommended.length;
  if (!full) {
    toggle.type = 'button';
    grid.after(toggle);
    toggle.onclick = () => { full = !full; render(); if (full) search.focus(); };
  }
  function render() {
    search.hidden = select.hidden = !full;
    toggle.textContent = full ? 'Doporučené' : 'Všechny ikony';
    const results = full ? searchIcons(search.value, select.value) : recommended;
    panel.querySelector('[role=status]').textContent = !full ? 'Doporučené' : results.length
      ? 'Počet ikon · ' + results.length
      : 'Žádná shoda. Zkus jiné slovo nebo kategorii.';
    grid.innerHTML = results.map(({ id, label }) =>
      `<button type="button" data-choice="${id}" aria-pressed="${id === current}"
        title="${safe(label)}" aria-label="${safe(label)}">${iconSvg(id)}</button>`,
    ).join('');
    grid.scrollTop = 0;
  }
  search.oninput = select.onchange = render;
  grid.onkeydown = (event) => {
    const buttons = [...grid.children];
    const index = buttons.indexOf(event.target);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const next = {
      ArrowLeft: index - 1, ArrowRight: index + 1,
      ArrowUp: index - columns, ArrowDown: index + columns,
      Home: 0, End: buttons.length - 1,
    };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    buttons[next[event.key]]?.focus();
  };
  panel.querySelector('[data-close]').onclick = () => panel.close();
  panel.onclick = (event) => {
    const option = event.target.closest('[data-choice]');
    if (!option) return;
    const id = option.dataset.choice;
    if (id !== current && (byId.has(id) || (!id && trigger.dataset.iconPicker === 'optional'))) {
      input.value = id;
      trigger.innerHTML = caption(id);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    panel.close();
  };
  const parent = trigger.closest('dialog');
  const close = () => panel.close();
  parent?.addEventListener('close', close);
  panel.onclose = () => {
    parent?.removeEventListener('close', close);
    panel.remove();
    if (trigger.isConnected && (!parent || parent.open)) trigger.focus();
  };
  render();
  document.body.append(panel);
  panel.showModal();
}

export function setupIconPicker() {
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('button[data-icon-picker]');
    if (trigger) openPicker(trigger);
  }, true);
}
