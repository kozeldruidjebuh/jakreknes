import { $, safe, plain } from './ui.js';
import { utc, wall } from './time.js';
import { mark } from './marks.js';
import { createHousehold, householdDetail, householdRows } from './household.js';
import { attachSheet } from './sheet.js';

const names = { idea: 'Nápad', activity: 'Aktivita', task: 'Úkol', block: 'Blokace času' };
const symbols = { idea: 'earned', activity: 'open', task: 'achieved', block: 'locked' };
export function itemsForDay(data, date) {
  if (!data) return [];
  return [
    ...data.entries
      .filter((e) => wall(e.start).slice(0, 10) === date)
      .map((e) => ({ ...e, time: wall(e.start).slice(-5) + '–' + wall(e.end).slice(-5) })),
    ...data.tasks
      .filter((h) => h.due_on === date)
      .map((h) => ({
        kind: 'task',
        label: h.description,
        h,
        time: h.target === 'both' ? 'Oba' : h.target === 'daniel' ? 'Daniel' : 'Gabriela',
      })),
  ];
}
const button = (k, label, cls = '') =>
  `<button type="button" class="${cls}" data-dc="${k}">${safe(label)}</button>`;
export function dayActions({ auth, date, data, settings, browser, refresh, future }) {
  const day = $('daySheet'),
    choice = $('dayChoice'),
    session = auth.current;
  const live = () => session === auth.current && choice.isConnected && day.open;
  const rpc = (p_action, p_data) => auth.rpc('day_items', { p_action, p_data });
  const host = document.createElement('div');
  host.className = 'dc-host';
  day.append(host);
  const cleanup = () => {
    host.querySelectorAll('dialog[open]').forEach((d) => d.close());
    host.remove();
  };
  day.querySelectorAll('.dc-host').forEach((el) => {
    if (el !== host) {
      el.querySelectorAll('dialog[open]').forEach((d) => d.close());
      el.remove();
    }
  });
  let dialog,
    pane,
    working = false;
  const stamp = new Date(date + 'T12:00').toLocaleDateString('cs-CZ', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });
  function show(title, html, choose, prev) {
    if (!live()) return;
    if (!dialog?.open) {
      const d = document.createElement('dialog');
      dialog = d;
      d.className = 'dc-panel';
      d.setAttribute('aria-label', stamp);
      d.innerHTML =
        '<header><button aria-label="Zpět">‹</button><h2 tabindex="-1"></h2><button aria-label="Zavřít">×</button></header><div class="dc-content"></div><p role="alert"></p>';
      host.append(d);
      attachSheet(d);
      d.showModal();
      d.onclose = () => d.remove();
      d.oncancel = (e) => {
        if (working) e.preventDefault();
      };
      d.querySelector('header button:last-child').onclick = () => d.close();
    }
    dialog.querySelector('header button').onclick = prev || (() => dialog.close());
    const h = dialog.querySelector('h2');
    h.textContent = title;
    pane = document.createElement('div');
    pane.className = 'dc-content';
    dialog.querySelector('.dc-content').replaceWith(pane);
    pane.innerHTML = html;
    dialog.querySelector('[role=alert]').textContent = '';
    pane.onclick = (e) => {
      const b = e.target.closest('[data-dc]');
      if (b && !working) choose(b.dataset.dc);
    };
    dialog.scrollTop = 0;
    h.focus({ preventScroll: true });
    return pane;
  }
  function error(e) {
    const msg =
      e.reason ||
      (e.message?.includes('day_block_conflict')
        ? 'Čas už je obsazený. Vyber jiný interval.'
        : 'Změnu se nepodařilo ověřit. Zkontroluj kalendář.');
    if (live())
      (dialog?.open ? dialog.querySelector('[role=alert]') : $('dayStatus')).textContent = msg;
  }
  async function write(fn) {
    if (working || !live()) return;
    working = true;
    const surface = dialog?.open ? dialog : day;
    surface.inert = true;
    try {
      await fn();
      dialog?.close();
      if (live()) await refresh();
    } catch (e) {
      error(e);
    } finally {
      surface.inert = false;
      working = false;
    }
  }
  const household = (a, h) => {
    if (a === 'stop' && !confirm('Ukončit opakování?')) return;
    if (a === 'mark' && h.mode === 'joint' && !confirm('Dokončili jste úkol společně?')) return;
    return write(() =>
      auth.rpc('household', { p_action: a, p_data: a === 'create' ? h : { id: h.id, rev: h.rev } }),
    );
  };
  async function tasks(fn) {
    const loading = show('Úkol', 'Načítám…');
    try {
      const [cats, all] = await Promise.all(
        ['tasks', 'household'].map((name) =>
          auth.rpc(name, { p_action: name === 'tasks' ? 'categories' : 'list', p_data: {} }),
        ),
      );
      if (live() && loading.isConnected && dialog.open) fn(cats.items, all.items);
    } catch (e) {
      error(e);
    }
  }
  function timed(kind, label, back, idea = null, newActivity = false) {
    const id = crypto.randomUUID();
    const root = show(
      names[kind],
      `<strong>${safe(label)}</strong><small>${safe(stamp)} · Praha</small><div class="dc-time"><label>Od<input type="time" required step="900" value="18:00"></label><label>Do<input type="time" required step="900" value="19:00"></label></div>` +
        (newActivity ? '<label><input type="checkbox"> Uložit i do aktivit</label>' : '') +
        button('save', kind === 'block' ? 'Zablokovat čas' : 'Přidat do dne', 'primary'),
      () => {
        const [a, b, keep] = root.querySelectorAll('input');
        if (!a.reportValidity() || !b.reportValidity()) return;
        let range;
        try {
          range = { p_from: utc(date, a.value), p_to: utc(date, b.value) };
        } catch (e) {
          return error(e);
        }
        if (range.p_from >= range.p_to || Date.parse(range.p_from) < Date.now())
          return error({ reason: 'Vyber budoucí čas se začátkem před koncem.' });
        write(async () => {
          await rpc('create', { id, kind, label, idea: idea?.id, rev: idea?.rev, ...range });
          if (keep?.checked && session === auth.current) {
            try {
              await auth.rpc('activities', {
                p_action: 'add',
                p_version: settings.version,
                p_id: null,
                p_label: label,
                p_active: true,
              });
            } catch {
              alert('Aktivita je v kalendáři. Do katalogu se ji nepodařilo uložit.');
            }
          }
        });
      },
      back,
    );
  }
  function pick(kind, items, cats) {
    const list = () => pick(kind, items, cats);
    function taskEditor(template) {
      if (!cats.some((c) => c.active)) return error({ reason: 'Nejdřív v Úkolech přidej kategorii.' });
      createHousehold(
        host,
        cats,
        items.map((x) => x.h),
        household,
        null,
        { date, template },
      );
    }
    const root = show(
      names[kind],
      '<div class="dc-search"><input type="search" aria-label="Hledat" placeholder="Hledat…">' +
        button('new', '＋', 'primary') +
        '</div><div class="dc-results"></div>',
      (k) => {
        if (k === 'new') {
          if (kind === 'idea')
            return browser.createForOffer((row) => {
              if (live()) {
                items.unshift({ idea: row, label: row.title });
                timed(kind, row.title, list, row);
              }
            });
          if (kind === 'task') return taskEditor();
          const form = show(
            'Nová aktivita',
            '<input placeholder="Název aktivity" aria-label="Název aktivity" required maxlength="60">' +
              button('next', 'Dál', 'primary'),
            () => {
              const value = form.querySelector('input').value.trim();
              if (value) timed(kind, value, list, null, true);
            },
            list,
          );
          return;
        }
        const item = items[Number(k)];
        if (kind === 'task') {
          if (item.template) return taskEditor(item.h);
          return show(
            'Termín úkolu',
            '<strong>' +
              safe(item.label) +
              '</strong>' +
              button('assign', 'Přidat · ' + stamp, 'primary'),
            () => write(() => rpc('assign', { id: item.h.id, rev: item.h.rev, due: date })),
            list,
          );
        }
        timed(kind, item.label, list, item.idea);
      },
    );
    const input = root.querySelector('input'),
      out = root.querySelector('.dc-results');
    root.querySelector('button').setAttribute('aria-label', 'Vytvořit · ' + names[kind]);
    input.oninput = () => {
      const q = plain(input.value.trim());
      out.innerHTML =
        items
          .map((it, i) =>
            plain(it.label).includes(q) ? button(i, it.label + (it.meta ? ' · ' + it.meta : '')) : '',
          )
          .join('') || '<small>Žádné položky</small>';
    };
    input.oninput();
  }
  async function start(kind) {
    if (kind === 'block') return timed(kind, names.block);
    if (kind === 'activity')
      return pick(
        kind,
        settings.items.filter((i) => i.active),
      );
    if (kind === 'task')
      return tasks((cats, items) => {
        const me = auth.role.toLowerCase();
        pick(
          kind,
          [
            ...items
              .filter(
                (h) =>
                  !h.due_on &&
                  !Object.keys(h.marks).length &&
                  (h.creator === me || h.target === me || h.target === 'both'),
              )
              .map((h) => ({ h, label: h.description, meta: 'Bez termínu' })),
            ...items
              .filter((h) => h.template)
              .map((h) => ({ h, label: h.description, template: true, meta: 'Šablona' })),
          ],
          cats,
        );
      });
    const loading = show('Nápad', 'Načítám…');
    try {
      const items = [];
      for (;;) {
        const page = await auth.rpc('browser_v2', {
          p_scope: 'items',
          p_query: '',
          p_id: null,
          p_offset: items.length,
          p_include_private: false,
          p_filters: { state: 'open', private: false },
        });
        if (!live() || !loading.isConnected || !dialog.open) return;
        items.push(...page.rows);
        if (!page.rows.length || items.length >= page.count) break;
      }
      pick(
        kind,
        items
          .filter((i) => !i.private && i.state === 'open')
          .map((idea) => ({ idea, label: idea.title, meta: idea.list_name })),
      );
    } catch (e) {
      error(e);
    }
  }
  if (future) {
    const tiles = document.createElement('div');
    tiles.className = 'dc-grid';
    for (const [kind, name] of Object.entries(names)) {
      if (kind === 'block' && !$('add')) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = kind;
      b.innerHTML = mark(symbols[kind]) + safe(name);
      b.onclick = () => start(kind);
      tiles.append(b);
    }
    choice.prepend(tiles);
  }
  const rows = $('dayList');
  for (const item of itemsForDay(data, date)) {
    rows.querySelector('p')?.remove();
    const b = item.h
      ? document.createElement('button')
      : rows.querySelector('[data-day-item="' + item.id + '"]');
    if (!b) continue;
    b.className = 'dayRow';
    b.dataset.kind = item.kind;
    b.innerHTML = `<span class="dayIcon">${mark(symbols[item.kind])}</span><span><strong>${safe(item.label)}</strong><span>${safe(item.time)}</span></span><b>›</b>`;
    b.onclick = () => {
      if (item.h)
        return tasks((cats, items) => {
          const t = householdRows(items, auth.role, cats, {}).find((t) => t.id === item.h.id);
          dialog.close();
          if (t) householdDetail(host, t, household);
        });
      show(
        names[item.kind],
        '<strong>' +
          safe(item.label) +
          '</strong><small>' +
          safe(stamp + ' · ' + item.time) +
          '</small>' +
          (item.mine ? button('remove', 'Odebrat z kalendáře') : ''),
        () => {
          if (confirm('Odebrat z kalendáře?')) write(() => rpc('remove', { id: item.id }));
        },
      );
    };
    if (item.h) rows.querySelector('.dayTools').before(b);
    else $('timeline').querySelector('[data-day-item="' + item.id + '"]').onclick = b.onclick;
  }
  return cleanup;
}
