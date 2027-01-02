import { createTasks } from './tasks.js';
import { attachSheet } from './sheet.js';
import { $ } from './ui.js';
import { createInbox } from './inbox.js';

const labels = {
  'progress.manual': 'Splnění cíle k potvrzení',
  'progress.participation': 'Účast k potvrzení',
  'progress.confirm': 'Potvrzení přijato',
  'progress.reject': 'Potvrzení odmítnuto',
  'progress.withdraw': 'Potvrzení staženo',
  'progress.achieved': 'Cíl splněn',
  'goal.propose': 'Návrh ve stromu úspěchů',
  'goal.accept': 'Návrh cíle přijat',
  'goal.reject': 'Návrh cíle odmítnut',
  'goal.withdraw': 'Návrh cíle stažen',
  'reward.earned': 'Získaná odměna',
  'reward.report': 'Využití odměny k potvrzení',
  'reward.confirm': 'Využití odměny potvrzeno',
  'reward.reject': 'Využití odměny odmítnuto',
  'reward.withdraw': 'Hlášení o využití staženo',
  'task.offer': 'Nový úkol k přijetí',
  'task.accept': 'Úkol přijat',
  'task.decline': 'Úkol odmítnut',
  'task.change': 'Návrh změny úkolu',
  'task.approve': 'Změna úkolu přijata',
  'task.reject': 'Změna úkolu odmítnuta',
  'task.withdraw': 'Návrh změny úkolu stažen',
  'task.report': 'Splnění úkolu čeká na potvrzení',
  'task.return': 'Úkol vrácen k doplnění',
  'task.complete': 'Splnění úkolu potvrzeno',
  'task.cancel': 'Zrušení úkolu na vědomí',
  'plan.propose': 'Nový návrh plánu',
  'plan.update': 'Změna plánu',
  'rights.propose': 'Návrh změny oprávnění',
  'rights.accept': 'Oprávnění byla změněna',
  'rights.decline': 'Návrh oprávnění byl odmítnut',
  'rights.withdraw': 'Návrh oprávnění byl stažen',
  'occurrence.report': 'Potvrzení průběhu termínu',
  'occurrence.verified': 'Průběh potvrzen oběma',
  'occurrence.missed': 'Termín se nekonal',
  'series_collision.pending': 'Změna výskytů série · čeká na rozhodnutí',
  'series_collision.declined': 'Změna výskytů série · odmítnuta',
  'series_collision.accepted': 'Změna výskytů série · přijata',
  'series_collision.withdrawn': 'Změna výskytů série · stažena',
  'alternative.pending': 'Alternativa · čeká na rozhodnutí',
  'alternative.declined': 'Alternativa · odmítnuta',
  'alternative.accepted': 'Alternativa · přijata',
  'alternative.withdrawn': 'Alternativa · stažena',
  'booking.omitted': 'Některé nápady byly vynechány',
  'series.propose': 'Návrh pravidelné série',
  'series.accepted': 'Série přijata',
  'series.declined': 'Série odmítnuta',
  'series.withdrawn': 'Návrh série stažen',
  'booking.change': 'Návrh změny rezervace',
  'booking.accepted': 'Změna rezervace přijata',
  'booking.declined': 'Změna rezervace odmítnuta',
  'booking.withdrawn': 'Návrh změny stažen',
  'booking.cancelled': 'Rezervace zrušena',
  'booking.restore': 'Žádost o obnovení nabídky',
  'booking.restored': 'Nabídka obnovena',
  'booking.refused': 'Obnovení nabídky odmítnuto',
  'booking.confirm': 'Potvrzená rezervace',
  personal: 'Osobní oznámení',
};
const categories = {
  proposals: 'Návrhy plánů',
  updates: 'Změny plánů',
  bookings: 'Potvrzené rezervace',
  rights: 'Oprávnění kalendáře',
};
const format = new Intl.DateTimeFormat('cs-CZ', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Prague',
});
const response = { pending: 'Čeká na tebe', answered: 'Vyřízeno', closed: 'Uzavřeno', none: '' };
function element(tag, text, cls = '') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}

export function setupBell(auth, plans, calendar, tasks, getGoals, openReward) {
  const api = createInbox(auth.rpc),
    dialog = $('alerts'),
    body = $('alertBody'),
    status = $('alertStatus'),
    bell = $('bell');
  const resetSheet = attachSheet(dialog, null, { persistent: true });
  let serial = 0,
    countRequest = 0,
    busy = false;
  function badge(n) {
    if (!Number.isSafeInteger(n) || n < 0) throw new TypeError();
    bell.hidden = false;
    $('badge').hidden = !n;
    $('badge').textContent = n > 99 ? '99+' : String(n);
    bell.setAttribute('aria-label', 'Oznámení · nepřečteno ' + n);
  }
  async function refresh() {
    if (
      !auth.current ||
      dialog.open ||
      document.hidden ||
      document.body.classList.contains('checking')
    )
      return;
    const token = ++countRequest;
    try {
      const data = await auth.rpc('notifications', { p_action: 'count' });
      if (token === countRequest) badge(data.unread);
    } catch (e) {
      if (token !== countRequest) return;
      if (e.status === 401) return auth.logout();
      bell.hidden = e.status === 404 && e.code === 'PGRST202';
      $('badge').hidden = true;
      bell.setAttribute('aria-label', 'Oznámení');
    }
  }
  function clear() {
    serial++;
    countRequest++;
    busy = false;
    dialog.close();
    body.inert = false;
    body.replaceChildren();
    status.textContent = '';
    bell.hidden = true;
    $('badge').textContent = '';
    bell.setAttribute('aria-label', 'Oznámení');
  }
  function run(task) {
    return async () => {
      if (busy || !dialog.open) return;
      const id = ++serial;
      busy = true;
      body.inert = true;
      status.textContent = 'Načítám…';
      const valid = () => id === serial && dialog.open;
      try {
        await task(valid);
      } catch (e) {
        if (!valid()) return;
        if (e.status === 401) return auth.logout();
        status.textContent = e.reason || 'Stav nelze ověřit. Zkus to znovu.';
        if (!body.childElementCount) body.append(button('Zkusit znovu', list));
      } finally {
        if (id === serial) {
          busy = false;
          body.inert = false;
          if (status.textContent === 'Načítám…') status.textContent = '';
        }
      }
    };
  }
  function button(text, task, cls = '') {
    const b = element('button', text, cls);
    b.onclick = run(task);
    return b;
  }
  function view(title, ...nodes) {
    $('alertsTitle').textContent = title;
    body.replaceChildren(...nodes);
    dialog.scrollTop = 0;
    $('alertsTitle').focus({ preventScroll: true });
  }
  const back = () => button('← Všechna oznámení', list, 'quiet');
  function tool(label, symbol, task) {
    const b = button('', task, 'alertTool');
    b.setAttribute('aria-label', label);
    b.title = label;
    b.append(symbolIcon(symbol));
    return b;
  }
  function symbolIcon(symbol) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', './v/17652dbbd430/src/phosphor.svg#' + symbol);
    svg.setAttribute('aria-hidden', 'true');
    svg.append(use);
    return svg;
  }
  function notification(row) {
    const icons = {
      rights: 'lock-key', plan: 'lightbulb', task: 'clipboard-text', reward: 'gift',
      goal: 'trophy', progress: 'trophy', booking: 'calendar-check', occurrence: 'calendar-check',
      series: 'calendar-blank', series_collision: 'calendar-blank', alternative: 'calendar-blank',
    };
    const group = row.kind.split('.')[0];
    const b = button('', (ok) => detail(ok, row.id), 'alertRow' + (row.read_at ? '' : ' unread'));
    const medal = element('span', '', 'alertMedal');
    medal.append(symbolIcon(Object.hasOwn(icons, group) ? icons[group] : 'bell'));
    const info = element('span', '');
    const label = Object.hasOwn(labels, row.kind) ? labels[row.kind] : 'Oznámení';
    const date = format.format(new Date(row.created_at));
    const state = response[row.reaction];
    info.append(element('strong', label.replace(' · čeká na rozhodnutí', '')),
      element('small', date + (row.resolved_at ? ' · ' + state : '')));
    b.setAttribute('aria-label', [row.read_at ? '' : 'Nepřečteno', label, state, date].filter(Boolean).join(' · '));
    b.append(medal, info, symbolIcon('caret-right'));
    return b;
  }
  async function list(valid) {
    const first = await api.page();
    if (!valid()) return;
    badge(first.unread);
    const tools = element('div', '', 'alertTools');
    if (first.unread) tools.append(tool('Označit vše jako přečtené', 'checks', async (ok) => {
      const result = await api.markAllRead();
      if (!ok()) return;
      badge(result.unread);
      plans.refreshNews();
      await list(ok);
      if (ok()) status.textContent = 'Přečteno. Návrhy zůstávají beze změny.';
    }));
    tools.append(tool('E-maily', 'gear', prefs));
    const pending = element('div', '', 'feed pendingFeed');
    const history = element('div', '', 'feed historyFeed');
    const heading = element('h3', 'Čeká na tebe');
    const count = element('span', '', 'alertCount');
    heading.append(count);
    const historyTitle = element('h3', 'Historie', 'historyTitle');
    const progress = element('div', '', 'alertScan');
    progress.setAttribute('role', 'status');
    const older = element('button', 'Starší oznámení', 'quiet');
    const top = element('div', '', 'alertTop');
    top.append(heading, tools);
    view('Oznámení', top, pending, progress, historyTitle, history, older);
    const seen = new Set();
    const archived = [];
    let limit = 10;
    function showHistory() {
      historyTitle.hidden = history.hidden = !archived.length;
      while (history.childElementCount < Math.min(limit, archived.length))
        history.append(notification(archived[history.childElementCount]));
      older.hidden = archived.length <= limit;
    }
    older.onclick = () => {
      const offset = history.childElementCount;
      limit += 10;
      showHistory();
      history.children[offset]?.focus();
    };
    function append(page) {
      for (const row of page.items) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        if (row.reaction === 'pending') pending.append(notification(row));
        else archived.push(row);
      }
      pending.hidden = !pending.childElementCount;
      count.textContent = String(pending.childElementCount);
      count.hidden = pending.hidden;
      heading.textContent = pending.hidden ? (page.more ? 'Kontroluji žádosti…' :
        (archived.length ? 'Vše vyřízeno' : 'Zatím bez oznámení')) : 'Čeká na tebe';
      heading.append(count);
      progress.textContent = page.more && !pending.hidden ? 'Kontroluji starší žádosti…' : '';
      showHistory();
    }
    append(first);
    // Keep the first page interactive. A navigation or logout invalidates this scan.
    async function scan(page) {
      try {
        const cursors = new Set();
        while (valid() && page.more) {
          const cursor = page.items.at(-1)?.id;
          if (!cursor || cursors.has(cursor)) throw new Error('Invalid notification cursor');
          cursors.add(cursor);
          page = await api.page(cursor);
          if (!valid()) return;
          append(page);
        }
      } catch (error) {
        if (!valid()) return;
        if (error.status === 401) return auth.logout();
        if (pending.hidden) heading.textContent = 'Žádosti';
        progress.textContent = 'Starší oznámení se nepodařilo ověřit. ';
        progress.append(button('Zkusit znovu', list, 'quiet'));
      }
    }
    if (first.more) void scan(first);
  }
  async function quickTask(valid, row) {
    const service = createTasks(auth.rpc);
    const task = await service.get(row.object_id);
    if (!valid()) return;
    const report = row.kind === 'task.report';
    const action = report ? 'confirm' : 'accept';
    const v = task?.current;
    if (task?.id !== row.object_id || task.rev !== row.revision || task.pending ||
        task.state !== (report ? 'reported' : 'offered') || !!task.report !== report ||
        !task.actions?.includes(action) || !v?.description?.trim() ||
        typeof v.conditions !== 'string' || (report && typeof task.report.note !== 'string')) {
      status.textContent = 'Před rozhodnutím zkontroluj aktuální detail úkolu.';
      return;
    }
    const send = service.prepare(action, task);
    const box = element('section', '', 'quickTask');
    box.append(element('strong', v.description));
    if (v.conditions) box.append(element('p', 'Podmínky · ' + v.conditions));
    if (task.report?.note) box.append(element('p', 'Hlášení · ' + task.report.note));
    const label = report ? 'Potvrdit splnění a uzavřít' : 'Přijmout úkol';
    const approve = button(label, async (ok) => {
      // Read again in case another session resolved the event. The write itself
      // checks revision, version and report atomically, even after this read.
      const current = (await api.detail(row.id)).items[0];
      if (!ok()) return;
      if (current?.reaction !== 'pending' || current.id !== row.id ||
          current.revision !== row.revision || current.object_id !== row.object_id ||
          current.kind !== row.kind) {
        approve.remove();
        status.textContent = 'Žádost už není aktuální. Obnov oznámení.';
        return;
      }
      let result;
      try {
        result = await send();
        if (result?.id !== task.id || result.rev !== task.rev + 1) throw new Error();
      } catch (e) {
        if (!ok()) return;
        if (e.status === 401) throw e;
        if (e.status >= 400 && e.status < 500) {
          approve.remove();
          status.textContent = 'Úkol nelze potvrdit. Zkontroluj jeho detail.';
        } else {
          approve.textContent = 'Opakovat stejný požadavek';
          status.textContent = 'Výsledek se nepodařilo ověřit.';
        }
        return;
      }
      if (!ok()) return;
      const done = report ? 'Splnění potvrzeno.' : 'Úkol přijat.';
      view('Oznámení', back(), element('p', done));
      tasks.refreshAfterDecision(task.id);
      try {
        await list(ok);
        if (ok()) status.textContent = done;
      } catch (e) {
        if (e.status === 401) throw e;
        if (ok()) status.textContent = 'Přehled se nepodařilo obnovit.';
      }
    }, 'primary');
    box.append(approve);
    body.append(box);
  }
  async function detail(valid, id) {
    const data = await api.markRead(id);
    if (!valid()) return;
    badge(data.unread);
    const row = data.items[0];
    if (row?.kind.startsWith('plan.')) plans.refreshNews();
    if (!row) return view('Oznámení', back(), element('p', 'Oznámení už není dostupné.'));
    view(
      'Detail oznámení',
      back(),
      element('h3', labels[row.kind] || 'Oznámení'),
      element('small', format.format(new Date(row.created_at))),
      element(
        'p',
        row.reaction === 'pending'
          ? 'Čeká na tebe. Přečtením se nic nepotvrdilo.'
          : response[row.reaction] || 'Přečteno',
      ),
    );
    if (row.kind === 'booking.omitted') {
      const info = await auth.rpc('notifications', { p_action: 'booking', p_id: row.id });
      if (!valid()) return;
      if (info.omitted?.length) {
        const list = element('ul', '');
        for (const name of info.omitted) list.append(element('li', name));
        body.append(
          element('p', 'Rezervace platí. Jen pro tento termín se vynechaly následující nápady.'),
          list,
        );
      }
    }
    const group = row.kind.split('.')[0];
    const target = {
      goal: 'Otevřít návrh',
      progress: 'Otevřít detail',
      reward: 'Otevřít odměnu',
      task: 'Otevřít úkol',
      plan: 'Otevřít plán',
      series:
        row.kind === 'series.propose' && row.reaction === 'pending' ? 'Zkontrolovat sérii' : null,
      alternative: 'Zobrazit alternativu',
      series_collision: 'Zobrazit změny série',
      booking: 'Zobrazit rezervaci',
      occurrence: 'Zkontrolovat průběh',
      rights: 'Otevřít oprávnění',
    }[group];
    if (tasks && row.id === id && row.reaction === 'pending' &&
        ['task.offer', 'task.report'].includes(row.kind)) {
      try {
        await quickTask(valid, row);
      } catch (e) {
        if (e.status === 401) throw e;
        if (valid()) status.textContent = 'Aktuální zadání se nepodařilo ověřit.';
      }
      if (!valid()) return;
    }
    if (target && Object.hasOwn(labels, row.kind))
      body.append(button(target, (ok) => navigate(ok, row, group), body.querySelector('.quickTask') ? 'quiet' : 'primary'));
  }
  async function navigate(valid, row, group) {
    if (group === 'progress') {
      if (!tasks.canOpen()) return;
      await getGoals().event(row.kind, row.object_id);
      dialog.close();
      return;
    }
    if (group === 'goal') {
      if (!tasks.canOpen()) return;
      await getGoals().proposal(row.object_id);
      dialog.close();
      return;
    }
    if (group === 'reward') {
      dialog.close();
      await openReward(row.object_id);
      return;
    }
    if (group === 'task') {
      if (!tasks.canOpen()) return;
      dialog.close();
      await tasks.open(row.object_id, true);
      return;
    }
    if (group === 'alternative' || group === 'series_collision') {
      dialog.close();
      calendar.openCollision(group, row.object_id);
      return;
    }
    if (group === 'series') {
      if ($('ideaForm') && !confirm('Zahodit rozepsané změny a otevřít sérii?')) return;
      dialog.close();
      plans.showPlans(false);
      await calendar.openSeries(row.object_id);
      return;
    }
    if (group === 'occurrence') {
      dialog.close();
      await plans.browser.occurrence(row.object_id);
      return;
    }
    if (group === 'rights') {
      const state = await auth.rpc('permissions', { p_action: 'read' });
      if (!valid()) return;
      if (state.version !== row.revision && row.kind === 'rights.propose') {
        status.textContent = 'Tento návrh už není otevřený.';
        return;
      }
      dialog.close();
      $('permissions').click();
      return;
    }
    if ($('ideaForm') && !confirm('Zahodit rozepsané změny a otevřít oznámení?')) return;
    let card;
    if (group === 'plan' && plans.modern) {
      if (await plans.openIdea(row.object_id)) {
        dialog.close();
        return;
      }
    } else if (group === 'plan') {
      const data = await auth.rpc('plans', { action: 'read', data: {} });
      if (!valid()) return;
      const item = data.items.find((i) => i.id === row.object_id);
      if (item) {
        plans.select(item.list_id);
        plans.update(data);
        plans.showPlans(true);
        card = $('board').querySelector('[data-item="' + row.object_id + '"]');
        if (card) card.querySelector('details').open = true;
      }
    } else {
      const data = await auth.rpc('notifications', { p_action: 'booking', p_id: row.id });
      if (!valid()) return;
      if (data.starts_at) {
        if (location.hash === '#plany')
          history.replaceState(null, '', location.pathname + location.search);
        plans.showPlans(false);
        card = await calendar.openBooking(data.starts_at, row.object_id);
      }
    }
    if (!valid()) return;
    if (!card) {
      status.textContent = 'Položku se nepodařilo najít. Zkus obnovit přehled.';
      return;
    }
    dialog.close();
    card.tabIndex = -1;
    card.focus();
    card.scrollIntoView({ block: 'center' });
  }
  async function prefs(valid) {
    let endpoint = 'mail_settings',
      current;
    try {
      current = await auth.rpc(endpoint, {});
    } catch (error) {
      if (error.status !== 404 || error.code !== 'PGRST202') throw error;
      endpoint = 'mail_choices';
      current = await auth.rpc(endpoint, {});
    }
    if (!valid()) return;
    const advanced = current.options && endpoint === 'mail_settings';
    function form(guide, draft = {}) {
      const inputs = {};
      function choice(parent, key, text, checked) {
        const label = element('label', text);
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = key;
        input.checked = draft[key] ?? checked;
        input.id = key === 'discreet' ? key : 'mail-' + key;
        inputs[key] = input;
        label.prepend(input);
        parent.append(label);
        return input;
      }
      view(guide ? 'Průvodce e-maily' : 'E-maily', back());
      if (guide) {
        body.append(
          element('p', 'Volby platí jen pro tebe. Změny se projeví až po uložení.'),
          button('Přeskočit průvodce', async (ok) => {
            await auth.rpc('mail_options', { p_revision: current.revision, p_skip: true });
            if (ok()) dialog.close();
          }, 'quiet'),
        );
      } else if (advanced) {
        body.append(
          button('Otevřít průvodce', () => {
            const draft = Object.fromEntries(
              Object.entries(inputs).map(([key, input]) => [key, input.checked]),
            );
            form(true, draft);
          }, 'quiet'),
        );
      }
      body.append(element('h3', guide ? '1. Které zprávy chceš?' : 'Zprávy e-mailem'));
      for (const [key, text] of Object.entries(categories))
        choice(body, key, text, current.categories.includes(key));
      if (endpoint === 'mail_settings') {
        body.append(element('h3', guide ? '2. Co smí být vidět?' : 'Obsah zpráv'));
        const mode = choice(body, 'discreet', 'Diskrétní e-maily', current.discreet);
        if (!advanced) {
          body.append(element('p', 'Jen upozornění s odkazem, bez podrobností a příloh.'));
        } else {
          const privateBox = element('div', '');
          const regularBox = element('div', '');
          const fields = element('div', '');
          const options = current.options;
          privateBox.append(element('p', 'Standardně přijde jen upozornění s odkazem.'));
          choice(privateBox, 'show_kind', 'Uvést v předmětu typ oznámení', options.show_kind);
          choice(privateBox, 'anonymous_ics', 'Přiložit anonymní ICS', options.anonymous_ics);
          privateBox.append(element('p', 'Příloha prozradí čas termínu, ale ne název ani místo.'));
          const attach = choice(regularBox, 'regular_ics', 'Přiložit kalendářový soubor ICS', options.regular_ics);
          choice(fields, 'ics_title', 'Zahrnout dostupný název', options.ics_title);
          choice(fields, 'ics_place', 'Zahrnout dostupné místo', options.ics_place);
          regularBox.append(fields, element('p', 'Tyto volby mění jen přílohu. Text e-mailu může obsahovat podrobnosti.'));
          const sync = () => {
            regularBox.hidden = mode.checked;
            privateBox.hidden = !mode.checked;
            fields.hidden = !attach.checked;
          };
          mode.onchange = attach.onchange = sync;
          sync();
          body.append(privateBox, regularBox, element('p', 'Přílohy chodí jen k potvrzeným nebo zrušeným termínům.'));
        }
      }
      body.append(
        element('p', 'Přihlašovací kódy chodí vždy.'),
        button('Uložit výběr', async (ok) => {
          const chosen = Object.keys(categories).filter((key) => inputs[key].checked);
          const data = { p_categories: chosen, p_revision: current.revision };
          if (inputs.discreet) data.p_discreet = inputs.discreet.checked;
          if (advanced) {
            data.p_options = Object.fromEntries(
              Object.keys(current.options).map((key) => [key, inputs[key].checked]),
            );
          }
          const saved = await auth.rpc(advanced ? 'mail_options' : endpoint, data);
          if (!ok()) return;
          current = saved;
          if (guide) form(false);
          status.textContent = 'Výběr uložen.';
        }, 'primary'),
      );
    }
    form(advanced && !current.guide_seen);
  }
  bell.onclick = () => {
    countRequest++;
    resetSheet();
    dialog.showModal();
    run(list)();
  };
  $('dismissAlerts').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    serial++;
    busy = false;
    body.inert = false;
    body.replaceChildren();
    status.textContent = '';
  };
  $('board').addEventListener('newsread', refresh);
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 60000);
  return {
    clear,
    refresh,
    preferences() {
      countRequest++;
      resetSheet();
      dialog.showModal();
      run(prefs)();
    },
  };
}
