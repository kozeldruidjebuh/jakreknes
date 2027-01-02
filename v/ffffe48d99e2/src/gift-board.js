import { $, showPage } from './ui.js';
import { openGiftStock, giftBody } from './gift-stock.js';
import { createRewardBoard, rewardRows } from './reward-board.js';
import { panel } from './household.js';
import { mark } from './marks.js';
import { iconSvg } from './icon-picker.js';

const scopes = { earned: 'Získané', promised: 'Slíbené', stock: 'Zásoba' };
const limit = 20;
const symbol = (path) =>
  `<svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="${path}"/></svg>`;
const tile = (id, name, on = false) => `<button data-choice="${id}" aria-pressed="${on}">${name}</button>`;

export function createGiftBoard(auth, browser, notify) {
  const root = $('giftBoard');
  const rewards = createRewardBoard(auth, browser, () => {
    notify();
    if (!root.hidden && scope !== 'stock') load(0);
  });
  let scope,
    host,
    controller,
    stock,
    timer,
    serial = 0,
    offset = 0,
    state,
    origin,
    input;
  function clear() {
    serial++;
    clearTimeout(timer);
    controller?.abort();
    rewards.clear();
    root.replaceChildren();
    root.hidden = true;
    host = scope = stock = null;
  }
  root.addEventListener('leavegifts', clear);
  function open(initial = 'earned') {
    if (location.hash === '#plany') history.replaceState(null, '', location.pathname + location.search);
    showPage('showGifts');
    root.innerHTML = `<div class="gb-tabs" role="group" aria-label="Přehled dárků">${Object.entries(scopes)
      .map(([id, name]) => `<button data-gift-scope="${id}">${name}</button>`)
      .join('')}</div>
  <div class="gb-tools">
  <button data-gb="search" aria-label="Hledat" aria-expanded="false">${symbol('M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6')}</button>
  <button data-gb="filters" aria-label="Filtry">${symbol('M3 7h3m5 0h10M3 17h10m5 0h3M6 4h5v6H6zM13 14h5v6h-5z')}</button>
  <button data-gb="drafts" aria-label="Koncepty dárků">${iconSvg('notebook')}</button>
  <button data-gb="add" class="primary" aria-label="Nový dárek">${mark('plus')}</button></div>
  <input hidden type="search" maxlength="200" name="query" aria-label="Hledat dárek" autocomplete="off">
  <div class="gb-body"></div>`;
    host = root.querySelector('.gb-body');
    input = root.querySelector('[name=query]');
    for (const b of root.querySelectorAll('[data-gift-scope]')) b.onclick = () => select(b.dataset.giftScope);
    tool('search').onclick = () => {
      input.hidden = !input.hidden;
      tool('search').setAttribute('aria-expanded', String(!input.hidden));
      if (!input.hidden) input.focus();
      else if (input.value) {
        input.value = '';
        reload();
      }
    };
    input.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 220);
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        reload();
      }
    };
    tool('filters').onclick = filters;
    tool('drafts').onclick = () => stock?.drafts();
    tool('add').onclick = () => {
      const signal = controller.signal;
      panel(root)(
        'Nový dárek',
        `<button data-choice="idea" class="primary">${iconSvg('lightbulb')} Společný nápad</button><button data-choice="text">${iconSvg('gift')} Vlastní dárek</button>`,
        (a, d) => {
          d.close();
          if (a === 'text') return select('stock', giftBody());
          browser.pick(
            (row) => {
              if (
                signal.aborted ||
                row.private !== false ||
                !Number.isSafeInteger(row.content_rev) ||
                row.content_rev < 1
              )
                return;
              const body = giftBody();
              body.fields.mode = 'idea';
              body.answers.splice(3, 3, row.id, row.content_rev, row.title);
              select('stock', body);
            },
            [],
            true,
          );
        },
      );
    };
    select(Object.hasOwn(scopes, initial) ? initial : 'earned');
    $('pageTitle').focus({ preventScroll: true });
  }
  function tool(name) {
    return root.querySelector('[data-gb=' + name + ']');
  }
  function filters() {
    const show = panel(root);
    let group = origin,
      kind = state;
    const states =
      scope === 'stock'
        ? { current: 'Aktivní', all: 'I neaktivní' }
        : {
            current: 'Aktuální',
            ...(scope === 'promised' ? { promised: 'Slíbené' } : {}),
            wrapped: scope === 'earned' ? 'K rozbalení' : 'Zabalené',
            available: 'K využití',
            pending: 'K potvrzení',
            used: 'Využité',
          };
    const origins = { any: 'Vše', task: 'Úkoly', achievement: 'Cíle' };
    const options = (set, v) =>
      '<div class="gb-grid">' +
      Object.entries(set)
        .map(([id, n]) => tile(id, n, id === v))
        .join('') +
      '</div>';
    function draw() {
      show(
        'Filtry',
        options(states, kind) +
          (scope === 'stock' ? '' : '<strong>Původ</strong>' + options(origins, group)) +
          '<button class="primary" data-choice="apply">Zobrazit</button>',
        (a, d) => {
          if (a === 'apply') {
            d.close();
            state = kind;
            origin = group;
            reload();
            return;
          }
          if (Object.hasOwn(states, a)) kind = a;
          else group = a;
          draw();
        },
      );
    }
    draw();
  }
  function select(next, initial) {
    serial++;
    clearTimeout(timer);
    controller?.abort();
    controller = new AbortController();
    scope = next;
    offset = 0;
    state = 'current';
    origin = 'any';
    stock = null;
    input.hidden = true;
    input.value = '';
    input.placeholder = scope === 'stock' ? 'Název nebo poznámka' : 'Název dárku';
    tool('search').setAttribute('aria-expanded', 'false');
    tool('filters').setAttribute('aria-pressed', 'false');
    tool('drafts').hidden = scope !== 'stock';
    host.replaceChildren();
    for (const b of root.querySelectorAll('[data-gift-scope]'))
      b.setAttribute('aria-pressed', String(b.dataset.giftScope === scope));
    window.scrollTo(0, 0);
    if (scope === 'stock') {
      openGiftStock(auth, browser, {
        host,
        signal: controller.signal,
        initial,
        connect: (api) => (stock = api),
      });
      return;
    }
    host.innerHTML = '<p role="status"></p><div class="rw-list"></div><div class="rw-line"></div>';
    host.querySelector('.rw-list').onclick = (e) => {
      const b = e.target.closest('[data-rw=open]');
      if (b) rewards.open(b.dataset.id);
    };
    load(0);
  }
  function reload() {
    clearTimeout(timer);
    tool('filters').setAttribute('aria-pressed', String(origin !== 'any' || state !== 'current'));
    if (scope === 'stock') return stock?.filter(input.value, state);
    load(0);
  }
  async function load(start) {
    const token = ++serial;
    const status = host.querySelector('[role=status]'),
      list = host.querySelector('.rw-list'),
      page = host.querySelector('.rw-line');
    const filters = { limit, offset: start, state };
    if (origin !== 'any') filters.origin = origin;
    if (input.value.trim()) filters.query = input.value.trim();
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
      status.textContent =
        result.count > limit
          ? `${start + 1}–${start + result.items.length} z ${result.count}`
          : result.count
            ? ''
            : filters.origin || filters.state !== 'current' || filters.query
              ? 'Žádný dárek neodpovídá výběru.'
              : scope === 'earned'
                ? 'Zatím nemáš žádné získané odměny.'
                : 'Zatím tu nejsou žádné přísliby.';
      list.innerHTML = rewardRows(result.items);
      if (start) button('Předchozí', start - limit);
      if (result.more) button('Další', start + limit);
    } catch (e) {
      if (token !== serial) return;
      status.textContent =
        e.code === 'PGRST202'
          ? 'Přehled zatím není na serveru dostupný.'
          : e.reason || 'Přehled se nepodařilo načíst.';
      button('Zkusit znovu', start);
    }
  }
  return {
    open,
    clear,
    reward: rewards.open,
    refresh() {
      if (scope === 'stock') stock?.refresh();
      else if (scope) return load(offset);
    },
    get scope() {
      return scope;
    },
  };
}
