import { $, showPage } from './ui.js';
import { openGiftStock } from './gift-stock.js';
import { createRewardBoard, rewardRows } from './reward-board.js';

const scopes = { stock: 'Zásoba', promised: 'Slíbené', earned: 'Získané' };
const limit = 20;

export function createGiftBoard(auth, browser, notify) {
  const root = $('giftBoard');
  const rewards = createRewardBoard(auth, browser, () => {
    notify();
    if (!root.hidden && scope !== 'stock') load(0);
  });
  let scope, host, controller, serial = 0, offset = 0, query = '';
  function clear() {
    serial++;
    controller?.abort();
    rewards.clear();
    root.replaceChildren();
    root.hidden = true;
    host = scope = null;
  }
  root.addEventListener('leavegifts', clear);

  function open(initial = 'stock') {
    if (location.hash === '#plany')
      history.replaceState(null, '', location.pathname + location.search);
    showPage('showGifts');
    root.innerHTML = `<div class="gb-tabs" role="group" aria-label="Přehled dárků">
      ${Object.entries(scopes).map(([id, name]) =>
        `<button data-gift-scope="${id}">${name}</button>`).join('')}
      </div><div class="gb-body"></div>`;
    host = root.querySelector('.gb-body');
    for (const button of root.querySelectorAll('[data-gift-scope]'))
      button.onclick = () => select(button.dataset.giftScope);
    select(Object.hasOwn(scopes, initial) ? initial : 'stock');
    $('pageTitle').focus({ preventScroll: true });
  }
  function select(next) {
    serial++;
    controller?.abort();
    controller = new AbortController();
    scope = next;
    offset = 0;
    query = '';
    host.replaceChildren();
    for (const button of root.querySelectorAll('[data-gift-scope]'))
      button.setAttribute('aria-pressed', String(button.dataset.giftScope === scope));
    window.scrollTo(0, 0);
    if (scope === 'stock') {
      openGiftStock(auth, browser, { host, signal: controller.signal });
      return;
    }
    const sent = scope === 'promised';
    host.innerHTML = `<h2>${sent ? 'Slíbené partnerovi' : 'Získané odměny'}</h2>
      <form class="gb-filters">
        <input type="search" name="query" aria-label="Hledat podle názvu" placeholder="Název dárku" maxlength="200" autocomplete="off">
        <button type="submit">Hledat</button>
        <select name="origin" aria-label="Původ"><option value="">Úkoly i cíle</option>
          <option value="task">Úkoly</option><option value="achievement">Cíle</option></select>
        <select name="state" aria-label="Stav"><option value="">Všechny stavy</option>
          ${sent ? '<option value="promised">Přislíbené</option>' : ''}
          <option value="available">K využití</option><option value="pending">Čeká na potvrzení</option>
          <option value="used">Využité</option></select>
      </form>
      <p role="status"></p><div class="rw-list"></div><div class="rw-line"></div>`;
    const form = host.querySelector('form');
    form.onsubmit = (e) => { e.preventDefault(); load(0); };
    for (const select of form.querySelectorAll('select')) select.onchange = () => load(0);
    form.elements.query.onsearch = () => { if (!form.elements.query.value) load(0); };
    host.querySelector('.rw-list').onclick = (e) => {
      const row = e.target.closest('[data-rw=open]');
      if (row) rewards.open(row.dataset.id);
    };
    load(0);
  }
  async function load(start) {
    const token = ++serial;
    const status = host.querySelector('[role=status]');
    const list = host.querySelector('.rw-list');
    const page = host.querySelector('.rw-line');
    const filters = { limit, offset: start };
    for (const [key, value] of new FormData(host.querySelector('form')))
      if (value.trim()) filters[key] = value.trim();
    if ((filters.query || '') !== query) start = filters.offset = 0;
    query = filters.query || '';
    const button = (text, target) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.onclick = () => {
        load(target);
        status.focus();
        window.scrollTo(0, 0);
      };
      page.append(b);
    };
    status.tabIndex = -1;
    status.textContent = 'Načítám dárky…';
    list.replaceChildren();
    page.replaceChildren();
    try {
      const result = await auth.rpc('reward_overview', { p_scope: scope, p_filters: filters });
      if (token !== serial) return;
      if (!result.items.length && start) return load(0);
      offset = start;
      status.textContent = result.count
        ? `${start + 1}–${start + result.items.length} z ${result.count}`
        : filters.origin || filters.state || filters.query
          ? 'Žádný dárek neodpovídá výběru.'
          : scope === 'earned' ? 'Zatím nemáš žádné získané odměny.' : 'Zatím tu nejsou žádné přísliby.';
      list.innerHTML = rewardRows(result.items);
      if (start) button('Předchozí', start - limit);
      if (result.more) button('Další', start + limit);
    } catch (e) {
      if (token !== serial) return;
      status.textContent = e.code === 'PGRST202'
        ? 'Přehled zatím není na serveru dostupný.' : e.reason || 'Přehled se nepodařilo načíst.';
      button('Zkusit znovu', start);
    }
  }
  return {
    open, clear, reward: rewards.open,
    refresh() {
      if (scope === 'stock') host.querySelector('[data-stock-refresh]')?.click();
      else if (scope) return load(offset);
    },
    get scope() { return scope; },
  };
}
