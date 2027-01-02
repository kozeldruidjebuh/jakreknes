import { attachSheet } from './sheet.js';
import { seal } from './marks.js';
import { openGiftStock } from './gift-stock.js';
import { iconSvg } from './icon-picker.js';
import { createRewards } from './rewards.js';
import { safe } from './ui.js';
import { utc, wall } from './time.js';
export { createRewardBoard, sourceProblem, rewardRows, rewardStatus, activityInfo };

const gift = iconSvg('gift');
const labels = { open: 'Otevřená', surprise: 'Přiznané překvapení', hidden: 'Úplné překvapení' };
const modes = {
  idea: 'Uskutečnění zdrojového nápadu',
  existing: 'Už potvrzená aktivita',
  separate: 'Samostatné využití',
};
const stamp = (t) =>
  new Date(t).toLocaleString('cs-CZ', {
    timeZone: 'Europe/Prague',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
const button = (act, text, primary = false, id = '') =>
  `<button type="button" class="${primary ? 'primary' : ''}" data-rw="${act}" data-id="${safe(id)}">${safe(text)}</button>`;
const pending = (c) => c.claim?.decision === null;
function rewardMark(c) {
  if (c.used) return 'achieved';
  if (pending(c)) return c.claim.mine ? 'pending' : 'attention';
  return c.earned ? 'earned' : '';
}
function rewardStatus(c) {
  if (c.wrapped)
    return c.mine ? 'Čeká na rozbalení' : (c.origin === 'task' ? 'Za úkol' : 'Za cíl') + ' · K rozbalení';
  if (c.used) return 'Využito';
  if (pending(c)) return c.claim.mine ? 'Čeká na druhé potvrzení' : 'Čeká na tebe';
  if (c.earned) return c.mine ? 'Předáno k využití' : 'Získáno · k využití';
  return labels[c.visibility];
}
const concealed = (c) => c.wrapped && !c.mine;
const parcel = `<svg class="rw-parcel" aria-hidden="true" viewBox="0 0 200 170">
  <ellipse cx="100" cy="148" rx="66" ry="9" fill="currentColor" opacity=".12"/>
  <path d="M43 69h114v64q0 11-11 11H54q-11 0-11-11Z" fill="var(--ridge)"/>
  <path d="M43 76h92v68H54q-11 0-11-11Z" fill="var(--tint)"/>
  <path d="M43 78h114v13H43z" fill="#192130" opacity=".14"/>
  <path d="M80 76h21v68H80z" fill="#c6553c"/>
  <g class="rw-lid">
    <path d="M92 59C50 59 42 17 67 21Q84 22 92 59ZM92 59C99 13 142 14 128 39Q118 55 92 59Z" fill="none" stroke="#df7353" stroke-width="10" stroke-linejoin="round"/>
    <rect x="34" y="55" width="132" height="28" rx="7" fill="var(--ridge)"/>
    <rect x="34" y="55" width="106" height="28" rx="7" fill="var(--soft)"/>
    <rect x="78" y="49" width="25" height="34" rx="4" fill="#ed865e"/>
    <path d="M41 59h92" stroke="#fff" opacity=".35" stroke-width="3" stroke-linecap="round"/>
  </g>
</svg>`;
function rewardRows(items) {
  return items
    .map(
      (c) =>
        `<button type="button" class="rw-card${concealed(c) ? ' rw-wrapped' : ''}" data-rw="open" data-id="${safe(c.id)}"><span class="rw-icon ${c.used ? 'rw-used' : ''}">${concealed(c) ? gift : iconSvg(c.promise?.icon) || gift}${seal(rewardMark(c))}</span><span><strong>${concealed(c) ? 'Překvapení' : safe(c.promise?.title ?? 'Překvapení')}</strong><small>${rewardStatus(c)}</small></span><span aria-hidden="true">›</span></button>`,
    )
    .join('');
}
function sourceProblem(s) {
  if (!s) return '';
  const reasons = [];
  if (s.state === 'missing') return 'Zdroj už není dostupný.';
  if (s.changed) reasons.push('Obsah nápadu se změnil.');
  if (s.state === 'archived') reasons.push('Nápad je v archivu.');
  if (s.state === 'declined') reasons.push('Nápad byl odmítnut.');
  if (s.scheduled || s.state === 'scheduled') reasons.push('Nápad už má termín.');
  if (s.performed && s.once) reasons.push('Jednorázový nápad už proběhl.');
  return reasons.join(' ');
}
function activityInfo(o) {
  if (o.status !== 'verified') throw { reason: 'Vyber oboustranně potvrzenou aktivitu.' };
  return `<div class="rw-box"><b>${safe(
    o.options
      .filter((x) => o.selected.includes(x.key))
      .map((x) => x.label)
      .join(' · '),
  )}</b><small>${stamp(o.start)} – ${stamp(o.end)} · Praha</small><div class="tb-text">${safe(o.place)}</div><div class="tb-text">${safe(o.note)}</div></div>`;
}
export function useInterval(fields, now = Date.now()) {
  const start = utc(...fields.start.split('T')),
    end = utc(...fields.end.split('T'));
  if (end <= start) throw { reason: 'Konec musí být po začátku.' };
  if (Date.parse(end) > now) throw { reason: 'Aktivita ještě neskončila.' };
  return { start, end };
}
// The same dialog can be opened from tasks, goals, gifts or the bell.
const reconnectors = new WeakMap();
export function reconnectReward(valid) {
  const active = document.querySelector('.rw-dialog[open]');
  return reconnectors.get(active)?.(valid);
}
function createRewardBoard(auth, browser, onChange) {
  const api = createRewards(auth.rpc);
  let panel,
    dialog,
    task,
    offset = 0,
    seq = 0,
    card,
    stock,
    dirty = false,
    retry,
    usage;
  const occurrence = (id) => auth.rpc('occurrence', { p_action: 'read', p_data: { id } });
  function close() {
    dialog?.close();
    dialog?.remove();
    dialog = null;
    card = stock = retry = usage = null;
    dirty = false;
  }
  function clear() {
    seq++;
    close();
    panel?.remove();
    panel = task = null;
    offset = 0;
  }
  async function refresh() {
    if (!panel?.isConnected) return;
    const token = ++seq;
    const add = task?.achievement
      ? task.allow
      : task?.mine && ['accepted', 'offered', 'reported'].includes(task.state);
    try {
      const { items, more } = await api.list({
        target: task.id,
        origin: task.achievement ? 'achievement' : 'task',
        offset,
      });
      if (token !== seq || !panel.isConnected) return;
      panel.hidden = !add && !items.length && !offset;
      panel.innerHTML = panel.hidden
        ? ''
        : `<div class="rw-line"><h3>Odměny</h3>${add ? button('add', '+ Přidat odměnu') : ''}</div>
 <div class="rw-list">${rewardRows(items)}</div><div class="rw-line">${offset ? button('prev', '← Zpět') : ''}${more ? button('next', 'Další →') : ''}</div>`;
    } catch (e) {
      if (token !== seq) return;
      panel.hidden = false;
      panel.innerHTML = `<p>${e.code === 'PGRST202' ? 'Odměny zatím nejsou na serveru dostupné.' : 'Odměny se nepodařilo načíst.'}</p>${button('reload', 'Zkusit znovu')}`;
    }
  }
  function mount(root, item) {
    task = item;
    panel = document.createElement('section');
    panel.className = 'rw-panel';
    panel.hidden = true;
    if (item?.achievement) root.append(panel);
    else root.querySelector('.tb-columns>div>section').after(panel);
    panel.onclick = (e) => {
      const b = e.target.closest('[data-rw]');
      if (!b) return;
      const { rw, id } = b.dataset;
      if (rw === 'open') return open(id);
      if (rw === 'add') {
        start();
        return editor();
      }
      if (rw === 'prev') offset = Math.max(0, offset - 30);
      if (rw === 'next') offset += 30;
      refresh();
    };
    refresh();
  }
  function dismiss() {
    if (!dialog.inert && (!dirty || confirm('Zavřít a zahodit rozepsané změny?'))) close();
  }
  function start() {
    close();
    dialog = document.createElement('dialog');
    dialog.className = 'rw-dialog';
    reconnectors.set(dialog, reconnect);
    dialog.setAttribute('aria-labelledby', 'rw-heading');
    dialog.innerHTML = `<div class="rw-line"><span class="rw-icon">${gift}</span><h2 tabindex="-1" id="rw-heading">Odměna</h2><button type="button" aria-label="Zavřít" data-rw="close">×</button></div><div class="rw-alert" role="alert"></div><div class="rw-content"></div>`;
    dialog.oncancel = (e) => {
      e.preventDefault();
      dismiss();
    };
    dialog.onclick = (e) => {
      const b = e.target.closest('[data-rw]');
      if (!b) return;
      const { rw, id } = b.dataset;
      if (rw === 'close') return dismiss();
      if (dialog.dataset.stale) {
        if (rw !== 'reload' || !confirm('Načíst aktuální dárek a zahodit rozepsané hlášení?')) return;
        return run(async () => {
          const current = dialog;
          await detail(card.id);
          if (current === dialog) delete current.dataset.stale;
        });
      }
      run(() => action(rw, id));
    };
    dialog.oninput = (e) => {
      dirty = true;
      if (!usage) return;
      const { name, value } = e.target;
      if (name === 'note') usage.note = value;
      if (name === 'start' || name === 'end') usage.times[name] = value;
    };
    dialog.onchange = (e) => {
      if (usage && e.target.name === 'month') {
        usage.month = e.target.value;
        usage.page = 0;
        find('.rw-dates').replaceChildren();
      }
    };
    dialog.onsubmit = (e) => {
      e.preventDefault();
      if (dialog.dataset.stale) return;
      const fields = Object.fromEntries(new FormData(e.target));
      if (e.target.hasAttribute('data-times')) {
        try {
          const interval = useInterval(fields);
          Object.assign(usage, interval, { times: fields });
          review();
        } catch (error) {
          e.target.querySelector('[role=alert]').textContent = error.reason || 'Zkontroluj čas.';
        }
        return;
      }
      run(() => submit(fields));
    };
    document.body.append(dialog);
    attachSheet(dialog);
    dialog.showModal();
  }
  const find = (selector) => dialog.querySelector(selector);
  function draw(title, body) {
    find('h2').textContent = title;
    find('.rw-content').innerHTML = body;
    dialog.scrollTop = 0;
  }
  async function run(fn) {
    if (!dialog || dialog.inert) return;
    const current = dialog;
    current.inert = true;
    find('.rw-alert').replaceChildren();
    try {
      await fn();
    } catch (e) {
      if (dialog !== current) return;
      find('.rw-alert').innerHTML =
        safe(e.reason || 'Akci se nepodařilo dokončit. Zkontroluj údaje a připojení.') +
        (retry ? button('retry', 'Opakovat stejný požadavek') : card ? button('reload', 'Načíst znovu') : '');
      current.scrollTop = 0;
    } finally {
      if (dialog === current) current.inert = false;
    }
  }
  function editor() {
    draw(
      'Přidat odměnu',
      `<p>Za ${task.achievement ? 'cíl' : 'úkol'} „${safe(task.achievement ? task.title : task.current.description)}“</p><form>
 <label>Viditelnost<select name="visibility">${Object.entries(labels)
   .map(([v, t]) => `<option value="${v}">${t}</option>`)
   .join('')}</select></label>
 <small>Otevřená ukáže obsah hned. U přiznaného překvapení je vidět jen příslib. Úplné překvapení se zobrazí až po splnění.</small>
 <div class="rw-selection" role="status"></div>
 ${button('stock', 'Vybrat ze zásoby')}
 ${button('create', 'Vytvořit nový dárek')}
 <small>Nový dárek zůstane v tvojí zásobě, i když přidělení zrušíš.</small>
 <small>Uložený příslib už nepůjde změnit.</small>
 <button class="primary" disabled>Přislíbit odměnu</button></form>`,
    );
  }
  function preview() {
    find('.rw-selection').innerHTML = stock
      ? `<div class="rw-box"><span class="rw-icon">${iconSvg(stock.icon) || gift}</span>
         <b>${safe(stock.title)}</b><small>Verze ${stock.rev}${stock.include_inactive ? ' · Neaktivní' : ''}</small>
         ${button('remove', 'Zrušit výběr')}</div>`
      : '';
    find('form button.primary').disabled = !stock;
  }
  async function description(body) {
    if (!body.profile) return `<h3>${safe(body.title)}</h3><div class="tb-text">${safe(body.note)}</div>`;
    return browser.describe(body);
  }
  async function reconnect(valid) {
    if (!card || dialog.inert || retry) return false;
    const current = dialog;
    await run(async () => {
      const row = await api.get(card.id);
      if (current !== dialog || !valid()) return;
      if (usage) {
        const changed = row.rev !== card.rev || row.used || row.wrapped ||
          JSON.stringify(row.source ?? null) !== JSON.stringify(card.source ?? null);
        if (changed || current.dataset.stale) {
          current.dataset.stale = 'true';
          for (const b of find('.rw-content').querySelectorAll('button')) b.disabled = true;
          find('.rw-alert').innerHTML =
            'Dárek se změnil. Rozepsané údaje zůstaly k revizi. Odeslání je zablokované.' +
            button('reload', 'Načíst aktuální dárek');
          current.scrollTop = 0;
        }
      } else {
        await detail(row.id, '', false, row);
      }
      if (current !== dialog || !valid()) return;
      refresh();
      onChange();
    });
    return true;
  }
  async function detail(id, success = '', justOpened = false, snapshot) {
    const current = dialog;
    const row = snapshot ?? await api.get(id);
    if (current !== dialog) return;
    card = row;
    if (concealed(row)) {
      find('.rw-line .rw-icon').innerHTML = gift;
      return draw(
        'Překvapení',
        `<section class="rw-package">${parcel}
        <p>${row.origin === 'task' ? 'Za splněný úkol' : 'Za dosažený cíl'}</p>
        ${button('unwrap', 'Rozbalit dárek', true)}</section>`,
      );
    }
    if (justOpened && row.promise && !row.used && !pending(row)) {
      find('.rw-line .rw-icon').innerHTML = gift;
      return draw(
        'Rozbaleno',
        `<section class="rw-package rw-reveal" role="status">
        <span class="rw-prize">${iconSvg(row.promise.icon) || gift}</span>
        <h3>${safe(row.promise.title)}</h3>
        ${button('reload', 'Detail dárku', true)}</section>`,
      );
    }
    find('.rw-line .rw-icon').innerHTML = iconSvg(row.promise?.icon) || gift;
    usage = null;
    dirty = false;
    const s = row.source;
    const problem = sourceProblem(s);
    const active = pending(row);
    const info = row.claim?.details;
    const recorded = row.occurrence || (active && info.occurrence);
    const summary = row.promise
      ? await description(row.promise)
      : '<p>Obsah se odhalí po potvrzeném splnění.</p>';
    if (current !== dialog) return;
    const changed = s?.changed ? await description(s.body) : '';
    if (current !== dialog) return;
    const actual = recorded ? activityInfo(await occurrence(recorded)) : '';
    if (current !== dialog) return;
    const alert = active && JSON.stringify(info.source ?? null) !== JSON.stringify(s ?? null);
    const original = active && alert && info.source?.body ? await description(info.source.body) : '';
    if (current !== dialog) return;
    draw(
      rewardStatus(row),
      ` ${success ? `<p class="rw-ok">${safe(success)}</p>` : ''}${summary}
 ${row.earned && !active && !row.used ? `<p>Získáno ${stamp(row.earned)}</p>` : ''}
 ${row.used ? `<p>Využití potvrzeno ${stamp(row.used)}</p>` : ''}
 ${s && !row.used && !active ? `<div class="rw-box"><b>Zdrojový nápad</b><p>${safe(problem || (s.once ? 'Jednorázový' : 'Opakovatelný'))}</p>${changed ? `<details><summary>Aktuální obsah</summary>${changed}</details>` : ''}</div>` : ''}
 ${active || row.used ? `<h3>${modes[info.mode]}</h3>${info.mode === 'idea' && info.source?.body?.title && info.source.body.title !== row.promise?.title ? '<p>' + safe(info.source.body.title) + '</p>' : ''}${actual || `<p>${stamp(info.start)} – ${stamp(info.end)} · Praha</p>`}${!row.used || info.mode === 'existing' ? '<div class="tb-text">' + safe(info.note) + '</div>' : ''}` : ''}
 ${
   active
     ? `${alert ? '<p>Zdroj se od hlášení změnil. Před novým hlášením toto stáhni nebo odmítni.</p>' + original : ''}
 ${row.claim.mine ? button('withdraw', 'Stáhnout hlášení') : (!alert ? button('confirm', 'Potvrdit využití', true) : '') + button('reject', 'Odmítnout využití')}`
     : row.earned && !row.used && !row.wrapped
       ? `${row.claim ? `<p>${row.claim.decision === 'reject' ? 'Hlášení bylo odmítnuto.' : 'Hlášení bylo staženo.'}</p>` : ''}${button('use', 'Nahlásit využití', true)}`
       : ''
 }`,
    );
  }
  async function open(id) {
    start();
    card = { id };
    draw('Odměna', '<p>Načítám…</p>');
    await run(() => detail(id));
  }

  function use() {
    usage ??= { note: '', month: wall(Date.now()).slice(0, 7), page: 0, times: {} };
    const s = card.source;
    const tile = (mode, icon, text) =>
      `<button type="button" class="rw-tile" data-rw="mode" data-id="${mode}"><span class="rw-icon">${iconSvg(icon)}</span><strong>${text}</strong><span aria-hidden="true">›</span></button>`;
    draw(
      'Jak jste dárek využili?',
      `<h3>${safe(card.promise.title)}</h3>
      ${tile('existing', 'calendar-check', 'Potvrzená aktivita')}
      ${s?.state === 'open' && !sourceProblem(s) ? tile('idea', 'lightbulb', 'Uskutečnit nápad') : ''}
      ${tile('separate', 'gift', 'Samostatné využití')}
      ${sourceProblem(s) ? '<p>' + safe(sourceProblem(s)) + '</p>' : ''}
      ${button('exit-use', 'Zpět')}`,
    );
  }
  function modeChanged(mode) {
    usage.mode = mode;
    if (mode === 'existing') {
      draw(
        'Potvrzená aktivita',
        `${card.source?.id ? '' : `<label>Měsíc<input name="month" type="month" value="${safe(usage.month)}"></label>${button('month', 'Vyhledat termíny')}`}
      <div class="rw-dates"></div>${button('use', 'Zpět')}`,
      );
      return candidates(usage.page);
    }
    draw(
      'Kdy to bylo?',
      `<form data-times>
      <label>Začátek<input type="datetime-local" name="start" required></label>
      <label>Konec<input type="datetime-local" name="end" required></label>
      <small>Čas v Praze</small>
      <p role="alert"></p><button class="primary">Další</button>${button('use', 'Zpět')}</form>`,
    );
    for (const k of ['start', 'end']) find('[name=' + k + ']').value = usage.times[k] || '';
  }
  function review() {
    const existing = usage.mode === 'existing';
    const effect = existing
      ? 'Použije se stávající záznam.'
      : usage.mode === 'idea'
        ? 'Po potvrzení se zapíše i uskutečnění nápadu.'
        : 'Po potvrzení vznikne samostatná aktivita.';
    draw(
      'Zkontrolovat využití',
      `<h3>${safe(card.promise.title)}</h3>
      ${existing ? activityInfo(usage.activity) : `<div class="rw-box"><b>${modes[usage.mode]}</b><small>${stamp(usage.start)} – ${stamp(usage.end)} · Praha</small></div>`}
      ${
        usage.mode === 'idea' && card.source?.body?.title && card.source.body.title !== card.promise.title
          ? '<p>Nápad · ' + safe(card.source.body.title) + '</p>'
          : ''
      }
      <p>${effect}</p>
      <form data-review><details ${usage.note ? 'open' : ''}><summary>Poznámka</summary><textarea aria-label="Poznámka" name="note" rows="2" maxlength="1000"></textarea></details>
      <button class="primary">Odeslat k potvrzení</button>${button('mode', 'Zpět', false, usage.mode)}</form>`,
    );
    find('[name=note]').value = usage.note;
  }
  async function candidates(start) {
    const box = find('.rw-dates');
    usage.page = start;
    box.textContent = 'Načítám…';
    let rows,
      more = false;
    if (card.source?.id) {
      const all = await auth.rpc('occurrence', {
        p_action: 'idea',
        p_data: { id: card.source.id, offset: start },
      });
      more = all.length > 20;
      rows = all.slice(0, 20).filter((r) => r.performed && r.status === 'verified');
    } else {
      const month = find('[name=month]').value;
      if (!/^\d{4}-\d\d$/.test(month)) throw { reason: 'Vyber měsíc.' };
      const next = new Date(month + '-01T00:00Z');
      next.setUTCMonth(next.getUTCMonth() + 1);
      const data = await auth.rpc('calendar_v3', {
        p_from: utc(month + '-01', '00:00'),
        p_to: utc(next.toISOString().slice(0, 10), '00:00'),
      });
      const entries = [...data.slots, ...data.agenda];
      rows = (data.occurrences || [])
        .filter((o) => o.status === 'verified')
        .map((o) => ({ ...o, starts_at: entries.find((e) => e.id === o.source)?.starts_at }));
    }
    if (!box.isConnected) return;
    box.innerHTML =
      (rows.length
        ? rows
            .map((r) => button('select', r.starts_at ? stamp(r.starts_at) : 'Detail aktivity', false, r.id))
            .join('')
        : '<p>Žádná odpovídající potvrzená aktivita.</p>') +
      (start ? button('page', 'Novější', false, start - 20) : '') +
      (more ? button('page', 'Starší', false, start + 20) : '');
  }
  async function save(command) {
    const current = dialog;
    let result;
    try {
      result = await command();
    } catch (e) {
      if (current !== dialog) return;
      if (!(e.status >= 400 && e.status < 500) || e.status === 408) {
        retry = () => save(command);
        find('.rw-content').inert = true;
        throw { reason: 'Výsledek uložení není známý.' };
      }
      retry = null;
      find('.rw-content').inert = false;
      throw e;
    }
    if (current !== dialog) return;
    dirty = false;
    retry = null;
    find('.rw-content').inert = false;
    offset = 0;
    refresh();
    onChange();
    const id = result.ids?.[0] || result.id;
    card = { id };
    draw('Uloženo', '<p>Načítám aktuální údaje…</p>');
    await detail(id, result.ids ? 'Odměna je přislíbená.' : '', !!result.opened);
  }
  function submit(fields) {
    if (!card) {
      if (!stock) throw { reason: 'Vyber dárek.' };
      const items = [{ visibility: fields.visibility, stock }];
      return save(task.achievement ? task.promise(items) : api.prepare('promise', task, { items }));
    }
    const { mode, activity, start, end } = usage;
    return save(
      api.prepare('report', card, {
        mode,
        occurrence: activity?.id,
        start,
        end,
        note: fields.note,
        signed: true,
      }),
    );
  }
  async function action(a, id) {
    if (a === 'stock' || a === 'create') {
      const current = dialog;
      const selected = await openGiftStock(auth, browser, { pick: true, create: a === 'create' });
      if (current !== dialog || !selected) return;
      stock = selected;
      dirty = true;
      preview();
      return;
    }
    if (a === 'remove') {
      stock = null;
      preview();
    }
    if (a === 'unwrap' && card && concealed(card)) {
      const rewardId = card.id;
      return save(() => api.unwrap(rewardId));
    }
    if (a === 'reload' && usage && dirty && !confirm('Zahodit rozepsané hlášení?')) return;
    if (a === 'reload') return detail(card.id);
    if (a === 'retry') return retry();
    if (a === 'use') return use();
    if (a === 'exit-use') {
      if (!dirty || confirm('Zahodit rozepsané hlášení?')) return detail(card.id);
      return;
    }
    if (a === 'mode') return modeChanged(id);
    if (a === 'month' || a === 'page') return candidates(Number(id));
    if (a === 'select') {
      const current = dialog;
      const row = await occurrence(id);
      if (current !== dialog) return;
      if (row.id !== id || row.status !== 'verified') throw { reason: 'Aktivita už není potvrzená.' };
      usage.activity = row;
      review();
      return;
    }
    if (['withdraw', 'reject'].includes(a)) {
      const withdrawing = a === 'withdraw';
      return draw(
        withdrawing ? 'Stáhnout hlášení?' : 'Odmítnout využití?',
        `<h3>${safe(card.promise.title)}</h3><p>Dárek zůstane k využití.</p>${button('decide', withdrawing ? 'Stáhnout hlášení' : 'Odmítnout využití', true, a)}${button('reload', 'Zpět')}`,
      );
    }
    if (a === 'decide' && ['withdraw', 'reject'].includes(id)) return save(api.prepare(id, card));
    if (a === 'confirm') return save(api.prepare('confirm', card, { signed: true }));
  }
  return { mount, open, clear };
}
