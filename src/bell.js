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
  let serial = 0,
    countRequest = 0,
    rows = [],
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
    rows = [];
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
  async function list(valid, older = false) {
    const data = await api.page(older ? rows.at(-1).id : null);
    if (!valid()) return;
    badge(data.unread);
    const offset = older ? rows.length : 0;
    rows = older ? [...rows, ...data.items] : data.items;
    const tools = element('div', '', 'alertTools');
    tools.append(button('E-maily', prefs, 'quiet'));
    if (data.unread)
      tools.append(
        button(
          'Označit vše jako přečtené',
          async (ok) => {
            const result = await api.markAllRead();
            if (!ok()) return;
            badge(result.unread);
            plans.refreshNews();
            await list(ok);
            if (ok()) status.textContent = 'Přečteno. Návrhy zůstávají beze změny.';
          },
          'quiet',
        ),
      );
    const feed = element('div', '', 'feed');
    for (const row of rows) {
      const b = button('', (ok) => detail(ok, row.id), 'alertRow' + (row.read_at ? '' : ' unread'));
      const info = element('span', '');
      info.append(
        element('strong', labels[row.kind] || 'Oznámení'),
        element('small', format.format(new Date(row.created_at))),
      );
      if (response[row.reaction]) info.append(element('em', response[row.reaction]));
      b.append(element('span', row.read_at ? '' : '●', 'dot'), info, element('span', '›'));
      if (!row.read_at)
        b.setAttribute(
          'aria-label',
          'Nepřečteno · ' + [...info.children].map((c) => c.textContent).join(' · '),
        );
      feed.append(b);
    }
    if (!rows.length) feed.append(element('p', 'Zatím tu nejsou žádná oznámení.'));
    view('Oznámení', tools, feed);
    if (data.more) body.append(button('Starší oznámení', (ok) => list(ok, true)));
    if (offset) requestAnimationFrame(() => feed.children[offset]?.focus());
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
    if (target && Object.hasOwn(labels, row.kind))
      body.append(button(target, (ok) => navigate(ok, row, group), 'primary'));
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
    view('E-maily', back(), element('p', 'Co chceš dostávat i e-mailem?'));
    for (const [key, text] of Object.entries(categories)) {
      const label = element('label', text);
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = key;
      input.checked = current.categories.includes(key);
      label.prepend(input);
      body.append(label);
    }
    const mode = document.createElement('input');
    if (endpoint === 'mail_settings') {
      const label = element('label', 'Diskrétní e-maily');
      mode.type = 'checkbox';
      mode.checked = current.discreet;
      mode.id = 'discreet';
      label.prepend(mode);
      body.append(
        element('h3', 'Obsah zpráv'),
        label,
        element('p', 'Jen upozornění s odkazem, bez podrobností a příloh.'),
      );
    }
    body.append(
      element('p', 'Přihlašovací kódy chodí vždy.'),
      button(
        'Uložit výběr',
        async (ok) => {
          const chosen = [...body.querySelectorAll('input:checked:not(#discreet)')].map(
            (i) => i.value,
          );
          const saved = await auth.rpc(endpoint, {
            ...(endpoint === 'mail_settings' ? { p_discreet: mode.checked } : {}),
            p_categories: chosen,
            p_revision: current.revision,
          });
          if (!ok()) return;
          current.revision = saved.revision;
          status.textContent = 'Výběr uložen.';
        },
        'primary',
      ),
    );
  }
  bell.onclick = () => {
    countRequest++;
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
    rows = [];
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
      dialog.showModal();
      run(prefs)();
    },
  };
}
