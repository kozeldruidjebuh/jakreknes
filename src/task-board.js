import { $, safe, title } from './ui.js';
import { createRewardBoard } from './reward-board.js';
import { createTasks } from './tasks.js';
export { taskStatus, detailPage, createTaskBoard };

const states = {
  offered: 'K přijetí',
  accepted: 'Probíhá',
  reported: 'K potvrzení',
  completed: 'Splněno',
  declined: 'Odmítnuto',
  cancelled: 'Zrušeno',
};
const labels = {
  offer: 'Nabídnout úkol',
  accept: 'Přijmout úkol',
  decline: 'Odmítnout úkol',
  change: 'Navrhnout změnu',
  approve: 'Přijmout změnu',
  reject: 'Odmítnout změnu',
  withdraw: 'Stáhnout návrh',
  report: 'Nahlásit splnění',
  return: 'Vrátit k doplnění',
  confirm: 'Potvrdit splnění',
  cancel: 'Zrušit úkol',
  ack: 'Beru zrušení na vědomí',
};
const events = {
  offer: 'Nabídka',
  accept: 'Přijetí',
  decline: 'Odmítnutí',
  change: 'Návrh změny',
  approve: 'Přijetí změny',
  reject: 'Odmítnutí změny',
  withdraw: 'Stažení návrhu',
  report: 'Hlášení splnění',
  return: 'Vrácení k doplnění',
  confirm: 'Potvrzení splnění',
  cancel: 'Zrušení',
  ack: 'Vzetí na vědomí',
};
const date = (at) =>
  new Date(at).toLocaleString('cs-CZ', {
    timeZone: 'Europe/Prague',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
const btn = (action, text, cls = '', id = '') =>
  `<button type="button" class="${cls}" data-action="${action}" data-id="${safe(id)}">${safe(text)}</button>`;
const option = (id, text, value) =>
  `<option value="${safe(id)}" ${id === value ? 'selected' : ''}>${safe(text)}</option>`;
const categoryOptions = (cats, value) =>
  cats.map((c) => option(c.id, c.name + (c.active ? '' : ' (archiv)'), value)).join('');
function taskStatus(t) {
  const who = (person) => ((t.mine ? t.issuer : t.assignee) === person ? 'ty' : title(person));
  const lines = [];
  if (t.state === 'cancelled')
    return t.acknowledged
      ? 'Zrušení vzato na vědomí'
      : `Na vědomí · ${who(t.cancelledBy === t.issuer ? t.assignee : t.issuer)}`;
  if (t.state === 'offered') lines.push(`Přijetí · ${who(t.assignee)}`);
  if (t.state === 'reported') lines.push(`Potvrzení v${t.current.version} · ${who(t.issuer)}`);
  if (t.pending) lines.push(`Změna v${t.pending.version} · ${who(t.assignee)}`);
  if (t.state === 'accepted' && !t.pending) lines.push(`Plní · ${who(t.assignee)}`);
  return lines.join(' / ');
}
function tabs(active) {
  return ` <div class="tb-tabs">${[
    ['all', 'Vše'],
    ['waiting', 'Čeká na mě'],
    ['done', 'Splněné'],
    ['earned', 'Odměny'],
  ]
    .map(
      ([key, text]) =>
        `<button data-action="${key}" aria-pressed="${key === active}">${text}</button>`,
    )
    .join('')}</div>
`;
}
function listPage({ items, more }, cats, f) {
  const filtered = f.category || f.side || f.query || f.state;
  const select = (name, label, opts) =>
    `<select name="${name}" aria-label="${label}"><option value="">${label}</option>${opts}</select>`;
  return `<div class="tb-row"><h2>Moje úkoly</h2>${btn('new', '+ Nový úkol', 'primary')}</div>
${tabs(f.waiting ? 'waiting' : f.state === 'completed' ? 'done' : !f.state ? 'all' : '')}
 <div class="tb-row"><details ${filtered ? 'open' : ''}><summary>Filtry a hledání</summary>
 <form data-form="filters" class="tb-tools">
 <input aria-label="Hledat" type="search" name="query" maxlength="150" placeholder="Hledat v zadání" value="${safe(f.query)}">
 ${select('side', 'Oba směry', option('received', 'Pro mě', f.side) + option('sent', 'Ode mě', f.side))}
 ${select(
   'state',
   'Všechny stavy',
   Object.entries(states)
     .map(([id, text]) => option(id, text, f.state))
     .join(''),
 )}
 ${select('category', 'Všechny kategorie', categoryOptions(cats, f.category))}
 <button class="primary">Použít</button>${btn('all', 'Vymazat filtry')}</form></details>${btn('categories', 'Kategorie', 'tb-link')}</div>
 <div class="tb-list">${items
   .map(
     (t) => `<button class="tb-card" data-action="detail" data-id="${safe(t.id)}">
 <span class="tb-icon ${t.state === 'completed' ? 'tb-green' : t.actions.some((a) => ['accept', 'ack', 'approve', 'confirm'].includes(a)) ? 'tb-attention' : ''}" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${t.state === 'completed' ? '<circle cx="12" cy="12" r="10"/><path d="m7 12 3 3 7-7"/>' : '<rect x="4" y="5" width="16" height="17" rx="3"/><rect x="9" y="2" width="6" height="5" rx="1" fill="var(--paper)"/><path d="M8 12h8M8 16h6"/>'}</svg></span>
 <span><strong>${safe(t.current.description)}</strong><small>${safe(t.current.name)} · ${states[t.state]} · v${t.current.version}</small><small>${safe(taskStatus(t))}</small></span><span aria-hidden="true">›</span></button>`,
   )
   .join('')}</div>
 ${!items.length ? `<section>${filtered || f.waiting || f.offset ? 'Žádný úkol neodpovídá výběru.' : 'Zatím tu nejsou žádné úkoly. První můžeš nabídnout přes Nový úkol.'}</section>` : ''}
 <div class="tb-row">${f.offset ? btn('prev', '← Předchozí') : ''}${more ? btn('next', 'Další →') : ''}</div>`;
}
const version = (v, heading) =>
  `<h3>${heading} · v${v.version}</h3><span class="tb-chip">${safe(v.name)}</span><div class="tb-text">${safe(v.description)}</div><b>Podmínky splnění</b><div class="tb-text">${safe(v.conditions || 'Bez dalších podmínek')}</div>`;
function detailPage(t) {
  const actions = (...names) =>
    `<div class="tb-actions">${names
      .filter((a) => t.actions.includes(a))
      .map((a) =>
        btn(
          a,
          a === 'change' && t.pending ? 'Nahradit návrh' : labels[a],
          ['report', 'approve', 'accept', 'confirm', 'ack'].includes(a)
            ? 'primary'
            : a === 'cancel'
              ? 'tb-danger'
              : '',
        ),
      )
      .join('')}</div>`;
  const last = t.history.at(-1);
  // A dismissed proposal is absent from the resulting revision.
  const historyVersion = (h, index) => {
    if (h.action === 'change') return h.pending;
    if (['reject', 'withdraw'].includes(h.action))
      return t.history[t.history.length - index - 2]?.pending ?? h.version;
    return h.version;
  };
  return `${btn('back', '← Přehled úkolů', 'tb-link')}
 <div class="tb-row"><h2>${states[t.state]}</h2><b>${safe(taskStatus(t))}</b></div>
 <p>Zadává ${safe(title(t.issuer))} · Příjemce ${safe(title(t.assignee))}</p>
 <div class="tb-columns"><div>
 <section>${version(t.current, t.completed ? 'Splněné zadání' : t.state === 'offered' ? 'Nabídnuté zadání' : ['accepted', 'reported'].includes(t.state) ? 'Platné zadání' : 'Poslední zadání')}
 ${t.completed ? `<p>Oba potvrdili splnění · ${date(t.completed)}</p>` : ''}
 ${t.cancelledBy ? `<p>Zrušení · ${safe(title(t.cancelledBy))}${t.acknowledged ? ' · vzato na vědomí ' + date(t.acknowledged) : ''}</p>` : ''}
 ${last.action === 'return' ? `<p>Vráceno k doplnění</p><div class="tb-text">${safe(last.note)}</div>` : ''}
 ${t.report ? `<div class="tb-box"><b>Hlášení splnění · v${t.report.version}</b><p>${date(t.report.at)}</p><div class="tb-text">${safe(t.report.note)}</div></div>` : ''}
 ${t.pending && t.actions.includes('confirm') ? '<p>Potvrzením splnění původní verze se návrh změny uzavře.</p>' : ''}
 ${actions('accept', 'decline', 'report', 'confirm', 'return', 'ack')}</section>
 ${t.pending ? `<section class="tb-proposal">${version(t.pending, 'Návrh změny')}<p>Do přijetí platí verze ${t.current.version}.${t.report ? ' Přijetím změny přestane platit dosavadní hlášení splnění.' : ''}</p>${actions('approve', 'reject', 'withdraw')}</section>` : ''}
 ${actions('change', 'cancel')}</div>
 <section><h3>Historie</h3>${[...t.history]
   .reverse()
   .map(
     (h, index) =>
       `<div class="tb-event"><b>${events[h.action]} · v${historyVersion(h, index)}</b><small>${safe(title(h.actor))} · ${date(h.at)}</small><div class="tb-text">${safe(h.note)}</div></div>`,
   )
   .join('')}
 <details><summary>Všechny verze (${t.versions.length})</summary>${t.versions.map((v) => version(v, 'Zadání')).join('')}</details></section></div>`;
}

function categoryPage(cats) {
  const row = (
    c,
  ) => `<form class="tb-tools" data-form="${c ? 'category_update' : 'category_create'}" data-id="${safe(c?.id)}">
 <input aria-label="${c ? 'Název kategorie' : 'Nová kategorie'}" name="name" required maxlength="80" placeholder="Nová kategorie" value="${safe(c?.name)}">
 <button class="${c ? '' : 'primary'}">${c ? 'Uložit' : 'Přidat'}</button>${c ? `<button name="toggle">${c.active ? 'Archivovat' : 'Obnovit'}</button>` : ''}</form>`;
  return `${btn('back', '← Přehled úkolů', 'tb-link')}<section><h2>Kategorie</h2><p>Kategorie jsou společné. Původní zadání si zachovají svůj název kategorie i po přejmenování nebo archivaci.</p>${row()}${cats.map(row).join('')}</section>`;
}
function editor(op, t, cats, role) {
  const v = t?.pending || t?.current;
  const active = cats.filter((c) => c.active);
  const proposal = op === 'offer' || op === 'change';
  return `${btn(t ? 'detail' : 'back', '← Zpět', 'tb-link', t?.id)}
 <section><h2>${op === 'change' && t.pending ? 'Nahradit návrh' : labels[op]}</h2>
 <p>${t ? `Platná verze ${t.current.version} · ${safe(t.current.description)}` : `Příjemce · ${role === 'Daniel' ? 'Gabriela' : 'Daniel'}`}</p>
 ${
   proposal && !active.length
     ? `<p>Nejdřív přidej nebo obnov kategorii.</p>${btn('categories', 'Kategorie')}`
     : `<form data-form="${op}">${
         proposal
           ? `
 <label>Kategorie<select required name="category"><option value="">Vyber kategorii</option>${categoryOptions(active, v?.category ?? (active.length === 1 ? active[0].id : ''))}</select></label>
 <label>Popis úkolu<textarea required name="description" rows="4" maxlength="4000">${safe(v?.description)}</textarea></label>
 <label>Podmínky splnění<textarea name="conditions" rows="3" maxlength="4000">${safe(v?.conditions)}</textarea></label>
 ${t ? '<p>Do přijetí změny zůstává v platnosti původní verze.</p>' : ''}`
           : `<label>Poznámka (nepovinná)<textarea name="note" rows="4" maxlength="2000"></textarea></label>`
       }
 <button class="primary">${labels[op]}</button></form>`
 }</section>`;
}
function createTaskBoard(auth, onChange, browser) {
  const api = createTasks(auth.rpc),
    root = $('taskBoard');
  const rewards = createRewardBoard(auth, browser, onChange);
  let cats = [],
    filters = {},
    task = null,
    screen = 'list',
    serial = 0,
    retry = null,
    dirty = false;
  function clear() {
    rewards.clear();
    serial++;
    root.hidden = true;
    root.inert = false;
    root.replaceChildren();
    cats = [];
    filters = {};
    task = null;
    screen = 'list';
    retry = null;
    dirty = false;
  }
  function paint(html) {
    rewards.clear();
    dirty = false;
    retry = null;
    root.innerHTML = `<div class="tb-message" role="alert"></div>${html}`;
    root.querySelector('h2')?.setAttribute('tabindex', '-1');
    root.querySelector('h2')?.focus({ preventScroll: true });
    if (!root.hidden) window.scrollTo(0, 0);
  }
  function message(text, button = '') {
    const box = root.querySelector('.tb-message');
    box.innerHTML = safe(text) + button;
    if (!root.hidden) box.scrollIntoView({ block: 'nearest' });
  }
  async function load(id = null, mode = 'list') {
    const key = ++serial;
    screen = mode;
    task = id ? { id } : null;
    if (mode === 'earned') {
      paint(
        `<div class="tb-row"><h2>Moje odměny</h2>${btn('back', '← Úkoly', 'tb-link')}</div>${tabs('earned')}`,
      );
      rewards.mount(root, null);
      return;
    }
    paint('<p role="status">Načítám úkoly…</p>');
    root.inert = false;
    try {
      const [categories, data] = await Promise.all([
        api.categories(),
        id ? api.get(id) : mode === 'list' ? api.list(filters) : null,
      ]);
      if (key !== serial) return;
      cats = categories.items;
      task = id ? data : null;
      paint(
        id
          ? detailPage(task)
          : mode === 'categories'
            ? categoryPage(cats)
            : listPage(data, cats, filters),
      );
      if (task) rewards.mount(root, task);
    } catch (e) {
      if (key !== serial) return;
      retry = () => load(id, mode);
      message(
        e.reason ||
          (e.code === 'PGRST202'
            ? 'Úkoly zatím nejsou na serveru dostupné.'
            : 'Úkoly se nepodařilo načíst.'),
        btn('retry', 'Zkusit znovu') + btn('all', 'Přehled'),
      );
    }
  }
  function canOpen() {
    return (
      !root.inert &&
      (!dirty || confirm('Zahodit rozepsané změny?')) &&
      (!$('ideaForm') || $('board').hidden || confirm('Opustit rozepsaný nápad?'))
    );
  }
  function open(id, checked = false) {
    if (!checked && !canOpen()) return;
    if (location.hash === '#plany')
      history.replaceState(null, '', location.pathname + location.search);
    $('board').hidden = document.querySelector('main').hidden = true;
    root.hidden = false;
    for (const name of ['showCal', 'showPlans']) {
      $(name).classList.remove('chosen');
      $(name).removeAttribute('aria-current');
    }
    $('showTasks').classList.add('chosen');
    $('showTasks').setAttribute('aria-current', 'page');
    $('pageTitle').textContent = 'Úkoly';
    document.title = document.querySelector('.brand').textContent.trim() + ' · Úkoly';
    return load(id, id ? 'detail' : 'list');
  }
  async function send(command, category) {
    const key = ++serial;
    root.inert = true;
    message('Ukládám…');
    try {
      const result = await command();
      if (key !== serial) return;
      onChange();
      await load(category ? null : result.id, category ? 'categories' : 'detail');
    } catch (e) {
      if (key !== serial) return;
      root.inert = false;
      if (e.status >= 400 && e.status < 500) {
        retry = null;
        message(e.reason || 'Změnu se nepodařilo uložit.', btn('reload', 'Načíst znovu'));
      } else {
        retry = () => send(command, category);
        root.querySelectorAll('form, .tb-columns').forEach((el) => {
          el.inert = true;
        });
        message(
          'Výsledek uložení není známý. Ověř ho opakováním stejného požadavku.',
          btn('retry', 'Opakovat požadavek') + btn('reload', 'Načíst znovu'),
        );
      }
    }
  }
  const refresh = () => canOpen() && load(task?.id, screen);
  root.oninput = (e) => {
    if (e.target.form?.dataset.form !== 'filters') dirty = true;
  };
  root.onsubmit = (e) => {
    e.preventDefault();
    if (root.inert || retry) return;
    const form = e.target,
      op = form.dataset.form,
      fields = Object.fromEntries(new FormData(form));
    if (op === 'filters') {
      filters = {
        side: fields.side || null,
        state: fields.state || null,
        category: fields.category || null,
        query: fields.query.trim(),
        waiting: filters.waiting,
        offset: 0,
      };
      return load();
    }
    if ((fields.description ?? fields.name ?? 'x').trim() === '')
      return message('Vyplň prosím i text.');
    const category = op.startsWith('category_');
    const item = category ? cats.find((c) => c.id === form.dataset.id) : task;
    if (item && category)
      fields.active = e.submitter?.name === 'toggle' ? !item.active : item.active;
    if (fields.category) fields.category = cats.find((c) => c.id === fields.category);
    return send(api.prepare(op, item, fields), category);
  };
  root.onclick = (e) => {
    const b = e.target.closest('button[data-action]');
    if (!b || root.inert) return;
    const { action: a, id } = b.dataset;
    if (a === 'retry') {
      root.querySelectorAll('form, .tb-columns').forEach((el) => {
        el.inert = false;
      });
      return retry?.();
    }
    if (a === 'reload') return refresh();
    if (retry && a !== 'all') return;
    if (!canOpen()) return;
    if (a === 'detail') return load(id, 'detail');
    if (a === 'back') return load();
    if (a === 'earned') return load(null, 'earned');
    if (a === 'categories') return load(null, 'categories');
    if (['all', 'waiting', 'done', 'prev', 'next'].includes(a)) {
      if (a === 'next' || a === 'prev')
        filters.offset = Math.max(0, (filters.offset || 0) + (a === 'next' ? 30 : -30));
      else
        filters = a === 'waiting' ? { waiting: true } : a === 'done' ? { state: 'completed' } : {};
      return load();
    }
    if (a === 'new') return paint(editor('offer', null, cats, auth.role));
    if (!task?.actions.includes(a)) return;
    if (['change', 'report', 'return'].includes(a)) return paint(editor(a, task, cats, auth.role));
    const prompts = {
      cancel: 'Zrušit úkol okamžitě? Druhá strana dostane oznámení.',
      decline: 'Odmítnout tento úkol?',
      approve: task.report ? 'Přijmout změnu a zrušit dosavadní hlášení splnění?' : null,
      confirm:
        `Potvrdit splnění verze ${task.current.version} a uzavřít úkol?` +
        (task.pending ? ' Návrh změny tím zanikne.' : ''),
    };
    if (!prompts[a] || confirm(prompts[a])) return send(api.prepare(a, task), false);
  };
  return { open, canOpen, clear, refresh, reward: rewards.open };
}
