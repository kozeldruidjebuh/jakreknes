import { createBrowser } from './idea-browser.js';
import { $, safe, plain } from './ui.js';
import { utc, wall } from './time.js';
export function createPlans(auth) {
  const { logout, rpc } = auth;
  let board = null,
    activeList = '',
    writing = false;
  let modern = false,
    classic = false;
  const browser = createBrowser(auth, async (row) => {
    const data = await rpc('plans', { action: 'read', data: {} });
    classic = true;
    board = { ...data, items: data.items.filter((i) => !i.profile && !i.declined_by?.length) };
    if (row) activeList = row.list_id;
    renderPlans();
    const card = row && $('board').querySelector('[data-item="' + row.id + '"]');
    if (card) {
      card.querySelector('details').open = true;
      card.scrollIntoView({ block: 'center' });
    }
  });
  function showPlans(on, render = true) {
    $('taskBoard').hidden = true;
    $('showTasks').removeAttribute('aria-current');
    $('showTasks').classList.remove('chosen');
    $('pageTitle').textContent = on ? 'Nápady' : 'Kalendář';
    document.title =
      document.querySelector('.brand').textContent.trim() + ' · ' + $('pageTitle').textContent;
    for (const id of ['showPlans', 'showCal']) {
      if ((id === 'showPlans') === on) $(id).setAttribute('aria-current', 'page');
      else $(id).removeAttribute('aria-current');
    }
    $('board').hidden = !on;
    document.querySelector('main').hidden = on;
    $('showPlans').classList.toggle('chosen', on);
    $('showCal').classList.toggle('chosen', !on);
    if (on && render) renderPlans();
  }
  function newsMarkup(news) {
    const unread = news.filter((n) => !n.seen);
    $('newsCount').textContent = unread.length ? ' (' + unread.length + ')' : '';
    return (
      '<details><summary>Oznámení · ' +
      unread.length +
      ' nových</summary>' +
      (unread.length ? '<button data-act="seen">Označit jako přečtené</button>' : '') +
      news.map((n) => '<p>' + (n.seen ? '' : '● ') + safe(n.message) + '</p>').join('') +
      '</details>'
    );
  }
  async function refreshNews() {
    const current = board;
    if (!current?.news.some((n) => !n.seen)) return;
    const data = await rpc('plans', { action: 'read', data: {} }).catch(() => null);
    if (!data || board !== current || !$('planNews')) return;
    current.news = data.news;
    const open = $('planNews').querySelector('details').open;
    $('planNews').innerHTML = newsMarkup(current.news);
    $('planNews').querySelector('details').open = open;
  }
  function renderPlans() {
    const pane = $('board');
    if (modern && !classic) {
      if (!pane.hidden) browser.display();
      return;
    }
    if (!board) {
      $('newsCount').textContent = ' · nedostupné';
      pane.textContent = 'Plány se nepodařilo načíst. Zkus Obnovit.';
      return;
    }
    const { lists, items, news } = board;
    if (!lists.some((l) => l.id === activeList)) activeList = lists[0]?.id || '';
    const list = lists.find((l) => l.id === activeList);
    const buttons = lists
      .map(
        (l) =>
          '<button data-list="' +
          l.id +
          '" class="' +
          (l === list ? 'chosen' : '') +
          '">' +
          safe(l.name) +
          '</button>',
      )
      .join('');
    const cards = items
      .filter((i) => i.list_id === activeList)
      .map((i) => {
        const mine = i[auth.role.toLowerCase()];
        const planned = i.state === 'scheduled',
          past = planned && Date.parse(i.starts_at) <= Date.now();
        const status = planned
          ? past
            ? 'V kalendáři'
            : 'Naplánováno'
          : i.state === 'archived'
            ? 'V archivu'
            : i.state === 'declined'
              ? 'Odmítnuto'
              : i.daniel && i.gabriela
                ? 'Oba máte zájem · doplňte čas a místo'
                : mine
                  ? 'Čeká na druhého'
                  : 'Čeká na tebe';
        const stamp = (t) =>
          t
            ? new Date(t).toLocaleString('cs-CZ', {
                timeZone: 'Europe/Prague',
                dateStyle: 'medium',
                timeStyle: 'short',
              })
            : '…';
        const group =
          i.state === 'open'
            ? i.daniel && i.gabriela
              ? 'both'
              : mine
                ? 'waiting'
                : 'mine'
            : i.state;
        return (
          '<article data-group="' +
          group +
          '" data-item="' +
          i.id +
          '"><details><summary><strong>' +
          safe(i.title) +
          '</strong>' +
          (i.starts_at ? '<time>' + stamp(i.starts_at) + '</time>' : '') +
          '<small>' +
          status +
          '</small></summary>' +
          (i.starts_at || i.ends_at
            ? '<p>' + stamp(i.starts_at) + ' – ' + stamp(i.ends_at) + '</p>'
            : '') +
          (i.place ? '<p>' + safe(i.place) + '</p>' : '') +
          (i.note ? '<p class="memo">' + safe(i.note) + '</p>' : '') +
          (/^https?:\/\//.test(i.link)
            ? '<a href="' +
              safe(i.link) +
              '" rel="noopener noreferrer" target="_blank">Detail aktivity ↗</a>'
            : '') +
          '<p><small>' +
          (i.daniel ? '✓ ' : '○ ') +
          'Daniel　' +
          (i.gabriela ? '✓ ' : '○ ') +
          'Gabriela</small></p><div class="options">' +
          (!mine && i.state === 'open'
            ? '<button class="chosen" data-act="accept">Souhlasím</button><button data-act="decline">Nemám zájem</button>'
            : '') +
          (!past
            ? '<button data-act="edit">' +
              (i.state === 'open' || planned ? 'Upravit návrh' : 'Navrhnout znovu') +
              '</button>'
            : '') +
          (!planned && i.state !== 'archived'
            ? '<button data-act="archive">Archivovat</button>'
            : '') +
          '</div></details></article>'
        );
      })
      .join('');
    const mobile = list
      ? '<div class="mobileLists"><select id="mobileList" aria-label="Vybrat seznam">' +
        lists
          .map(
            (l) =>
              '<option value="' +
              l.id +
              '" ' +
              (l === list ? 'selected' : '') +
              '>' +
              safe(l.name) +
              '</option>',
          )
          .join('') +
        '</select><button id="toggleList" aria-controls="newList" aria-expanded="false">+ Seznam</button></div>'
      : '';
    pane.innerHTML =
      '<section>' +
      (modern
        ? '<button data-act="back">← Všechny nápady</button><h2>Samostatné plánování</h2>'
        : '<h2>Seznamy</h2>') +
      mobile +
      '<div class="options desktopLists">' +
      buttons +
      '</div>' +
      '<form id="newList" class="' +
      (list ? 'collapsed' : '') +
      '"><input aria-label="Název seznamu" name="name" required maxlength="60" placeholder="Třeba 🎭 Kultura"><button>+ Vytvořit seznam</button></form>' +
      '<div id="planNews">' +
      newsMarkup(news) +
      '</div></section>' +
      '<section id="ideas">' +
      (list
        ? '<h2>' +
          safe(list.name) +
          '</h2><button class="primary" data-act="new">+ Přidat nápad</button><div id="editor"></div>' +
          (cards
            ? '<div class="filter"><input type="search" id="findIdea" placeholder="Hledat v seznamu…" aria-label="Hledat v seznamu"><select id="ideaState" aria-label="Stav"><option value="">Všechny stavy</option><option value="mine">Čeká na tebe</option><option value="waiting">Čeká na druhého</option><option value="both">Oba máte zájem</option><option value="scheduled">V kalendáři</option><option value="archived">Archiv</option><option value="declined">Odmítnuto</option></select></div><p hidden id="noMatch">Nic nenalezeno.</p>'
            : '') +
          (cards || '<p>Zatím tu žádný nápad není.</p>')
        : '<h3>Začněte prvním seznamem</h3><p>Stačí název. Potom můžete oba přidávat nápady.</p>') +
      '</section>';
    if ($('mobileList')) {
      $('mobileList').onchange = (e) => {
        if ($('ideaForm') && !confirm('Zahodit rozepsané změny a přepnout seznam?')) {
          e.target.value = activeList;
          return;
        }
        activeList = e.target.value;
        renderPlans();
        $('mobileList').focus({ preventScroll: true });
      };
      $('toggleList').onclick = (e) => {
        const closed = $('newList').classList.toggle('collapsed');
        e.currentTarget.setAttribute('aria-expanded', String(!closed));
        if (!closed) $('newList').elements.name.focus();
      };
    }
    if ($('findIdea')) {
      const rows = [...$('ideas').querySelectorAll('article')];
      const search = new Map(
        items.map((i) => [i.id, plain([i.title, i.note, i.place, i.link].join(' '))]),
      );
      $('findIdea').oninput = $('ideaState').onchange = () => {
        const q = plain($('findIdea').value.trim()),
          state = $('ideaState').value;
        for (const row of rows)
          row.hidden =
            !!(state && row.dataset.group !== state) || !search.get(row.dataset.item).includes(q);
        $('noMatch').hidden = rows.some((r) => !r.hidden);
      };
    }
  }
  function editIdea(i = {}) {
    const field = (label, key, value, type = 'text', attrs = '') =>
      '<div>' +
      label +
      '<input aria-label="' +
      label +
      '" name="' +
      key +
      '" type="' +
      type +
      '" value="' +
      safe(value) +
      '" ' +
      attrs +
      '></div>';
    const dt = (t) => (t ? wall(Date.parse(t)).replace(' ', 'T') : '');
    const box = $('editor');
    box.innerHTML =
      '<form id="ideaForm"><h3>' +
      (i.id ? 'Upravit nápad · ' + safe(i.title) : 'Nový nápad') +
      '</h3>' +
      '<small>' +
      (i.id
        ? 'Po uložení dostane druhý oznámení a změny bude potřeba znovu potvrdit.'
        : 'Stačí název. Druhému přijde oznámení o návrhu.') +
      '</small>' +
      '<div class="fields">' +
      field('Název *', 'title', i.title, 'text', 'required maxlength="120"') +
      '<div>Seznam<select aria-label="Seznam" name="list_id">' +
      board.lists
        .map(
          (l) =>
            '<option value="' +
            l.id +
            '" ' +
            (l.id === activeList ? 'selected' : '') +
            '>' +
            safe(l.name) +
            '</option>',
        )
        .join('') +
      '</select></div></div>' +
      'Poznámka<textarea name="note" aria-label="Poznámka" maxlength="2000" rows="3">' +
      safe(i.note) +
      '</textarea>' +
      '<div class="fields">' +
      field('Odkaz', 'link', i.link, 'url', 'maxlength="2048" placeholder="https://"') +
      field('Místo', 'place', i.place, 'text', 'maxlength="160"') +
      field('Od · Praha', 'starts_at', dt(i.starts_at), 'datetime-local', 'step="900"') +
      field('Do · Praha', 'ends_at', dt(i.ends_at), 'datetime-local', 'step="900"') +
      '</div>' +
      '<div class="actions"><button type="submit" class="primary">' +
      (i.id ? 'Uložit změny' : 'Odeslat návrh') +
      '</button><button type="button" data-act="cancel">Zrušit</button></div></form>';
    const f = $('ideaForm');
    f.elements.title.focus({ preventScroll: true });
    $('ideas').scrollIntoView({ block: 'start' });
    f.onsubmit = (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if (!d.title.trim()) return planError('Napiš název.');
      if (d.link && !/^https?:\/\//.test(d.link))
        return planError('Odkaz musí začínat https:// nebo http://.');
      try {
        for (const k of ['starts_at', 'ends_at']) d[k] = d[k] ? utc(...d[k].split('T')) : null;
      } catch (err) {
        return planError(err.reason);
      }
      if (d.starts_at && d.ends_at && d.starts_at >= d.ends_at)
        return planError('Konec musí být po začátku.');
      if (
        i.state === 'scheduled' &&
        !confirm(
          'Původní událost zmizí ze společného kalendáře. Původní volno se neobnoví. V Apple Kalendáři ji smažte ručně. Odeslat nový návrh?',
        )
      )
        return;
      changePlan(i.id ? 'edit' : 'new', { ...d, id: i.id, rev: i.rev });
    };
  }
  function planError(msg) {
    $('notice').textContent = msg;
    $('notice').scrollIntoView({ block: 'nearest' });
  }
  async function changePlan(action, data) {
    if (writing || !auth.current) return;
    const session = auth.current;
    writing = true;
    $('board').inert = true;
    try {
      const result = await rpc('plans', { action, data });
      if (session !== auth.current) return;
      board = modern
        ? { ...result, items: result.items.filter((i) => !i.profile && !i.declined_by?.length) }
        : result;
      activeList = result.selected || activeList;
      renderPlans();
      if (action === 'seen') $('board').dispatchEvent(new Event('newsread'));
      planError('Uloženo.');
    } catch (err) {
      if (session !== auth.current) return;
      if (err.status === 401) return logout();
      planError(err.reason || 'Uložení se nepodařilo ověřit. Obnov seznam.');
    } finally {
      writing = false;
      $('board').inert = false;
    }
  }
  $('board').onsubmit = (e) => {
    e.preventDefault();
    if (e.target.id === 'newList') changePlan('list', { name: e.target.elements.name.value });
  };
  $('board').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || writing) return;
    const a = b.dataset.act;
    if (a === 'back') {
      classic = false;
      renderPlans();
      return;
    }
    if (b.dataset.list) {
      activeList = b.dataset.list;
      renderPlans();
      $('ideas').scrollIntoView({ block: 'nearest' });
      return;
    }
    if (a === 'seen') return changePlan(a, { ids: board.news.map((n) => n.id) });
    if (a === 'cancel') {
      $('editor').replaceChildren();
      $('notice').textContent = '';
      $('ideas').scrollIntoView({ block: 'nearest' });
      return;
    }
    if (a === 'new') return editIdea();
    const item = board.items.find((i) => i.id === b.closest('article')?.dataset.item);
    if (!item) return;
    if (a === 'edit') return editIdea(item);
    if (
      a === 'accept' &&
      item.starts_at &&
      item.ends_at &&
      item.place &&
      !confirm('Potvrdit plán a zapsat do kalendáře?')
    )
      return;
    if (a === 'archive' && !confirm('Přesunout do společného archivu?')) return;
    changePlan(a, { id: item.id, rev: item.rev });
  };

  return {
    showPlans,
    refreshNews,
    get data() {
      return board;
    },
    get activeList() {
      return activeList;
    },
    select(id) {
      activeList = id;
    },
    browser,
    get modern() {
      return modern;
    },
    openIdea(id) {
      classic = false;
      return browser.open(id, () => showPlans(true, false));
    },
    update(data) {
      modern = !!data?.browser;
      classic = false;
      board = data;
      renderPlans();
    },
    clear() {
      browser.clear();
      modern = classic = false;
      board = null;
      activeList = '';
      $('board').replaceChildren();
      $('newsCount').textContent = '';
      showPlans(false);
    },
  };
}
