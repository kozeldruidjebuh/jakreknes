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
function rewardStatus(c) {
  if (c.wrapped) return c.mine ? 'Čeká na rozbalení' : 'Zabalený dárek';
  if (c.used) return 'Využito';
  if (pending(c)) return c.claim.mine ? 'Čeká na druhé potvrzení' : 'Čeká na tebe';
  if (c.earned) return c.mine ? 'Předáno k využití' : 'Získáno · k využití';
  return labels[c.visibility];
}
function rewardRows(items) {
  return items
    .map(
      (c) =>
        `<button type="button" class="rw-card" data-rw="open" data-id="${safe(c.id)}"><span class="rw-icon ${c.used ? 'rw-used' : ''}">${iconSvg(c.promise?.icon) || gift}</span><span><strong>${safe(c.promise?.title ?? 'Překvapení')}</strong><small>${rewardStatus(c)}</small></span><span aria-hidden="true">›</span></button>`,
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
    choice;
  const occurrence = (id) => auth.rpc('occurrence', { p_action: 'read', p_data: { id } });
  function close() {
    dialog?.close();
    dialog?.remove();
    dialog = null;
    card = stock = retry = choice = null;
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
      const { items, more } = await api.list(
        { target: task.id, origin: task.achievement ? 'achievement' : 'task', offset },
      );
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
      run(() => action(rw, id));
    };
    dialog.oninput = () => {
      dirty = true;
    };
    dialog.onchange = (e) => {
      if (e.target.name === 'month') {
        choice = null;
        find('.rw-selected').replaceChildren();
        find('.rw-dates').replaceChildren();
      }
      if (e.target.name === 'mode') run(() => modeChanged(e.target.value));
    };
    dialog.onsubmit = (e) => {
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(e.target));
      run(() => submit(fields));
    };
    document.body.append(dialog);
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
        (retry
          ? button('retry', 'Opakovat stejný požadavek')
          : card
            ? button('reload', 'Načíst znovu')
            : '');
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
    if (!body.profile)
      return `<h3>${safe(body.title)}</h3><div class="tb-text">${safe(body.note)}</div>`;
    return browser.describe(body);
  }
  async function detail(id, success = '') {
    const current = dialog;
    const row = await api.get(id);
    if (current !== dialog) return;
    card = row;
    find('.rw-line .rw-icon').innerHTML = iconSvg(row.promise?.icon) || gift;
    choice = null;
    dirty = false;
    if (row.wrapped) {
      draw(rewardStatus(row), row.mine ? '<p>Dárek může rozbalit obdarovaný.</p>' : button('unwrap','Rozbalit dárek',true));
      return;
    }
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
    const alert = active && JSON.stringify(info.source) !== JSON.stringify(s);
    const original =
      active && alert && info.source?.body ? await description(info.source.body) : '';
    if (current !== dialog) return;
    draw(
      rewardStatus(row),
      ` ${success ? `<p class="rw-ok">${safe(success)}</p>` : ''}${summary}
 ${row.earned ? `<p>Získáno ${stamp(row.earned)}</p>` : ''}
 ${row.used ? `<p>Využití potvrzeno ${stamp(row.used)}</p>` : ''}
 ${s && !row.used ? `<div class="rw-box"><b>Zdrojový nápad</b><p>${safe(problem || (s.once ? 'Jednorázový' : 'Opakovatelný'))}</p>${changed ? `<details><summary>Aktuální obsah</summary>${changed}</details>` : ''}</div>` : ''}
 ${active || row.used ? `<h3>${modes[info.mode]}</h3>${actual || `<p>${stamp(info.start)} – ${stamp(info.end)} · Praha</p>`}${!row.used || info.mode === 'existing' ? '<div class="tb-text">' + safe(info.note) + '</div>' : ''}` : ''}
 ${
   active
     ? `${alert ? '<p>Zdroj se od hlášení změnil. Před novým hlášením toto stáhni nebo odmítni.</p>' + original : ''}
 ${row.claim.mine ? button('withdraw', 'Stáhnout hlášení') : (!alert ? button('confirm', 'Potvrdit toto využití', true) : '') + button('reject', 'Odmítnout využití')}`
     : row.earned && !row.used
       ? `${row.claim ? `<p>${row.claim.decision === 'reject' ? 'Hlášení bylo odmítnuto.' : 'Hlášení bylo staženo.'}</p>` : ''}<p>Skutečné využití potvrďte oba.</p>${button('use', 'Nahlásit využití', true)}`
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
    const s = card.source;
    draw(
      'Nahlásit využití',
      `<h3>${safe(card.promise.title)}</h3><p>${safe(sourceProblem(s))}</p><form>
 <label>Co se uskutečnilo?<select name="mode" required><option value="">Vyber způsob využití</option>
 <option value="existing">Potvrzená aktivita</option>
 ${s?.state === 'open' && !sourceProblem(s) ? '<option value="idea">Uskutečnit nápad</option>' : ''}
 <option value="separate">Samostatné využití</option></select></label>
 <div class="rw-options"></div><label>Poznámka<textarea name="note" rows="2" maxlength="1000"></textarea></label>
 <button class="primary">Potvrzuji a posílám k ověření</button></form>`,
    );
  }
  async function modeChanged(mode) {
    choice = null;
    const box = find('.rw-options');
    box.replaceChildren();
    if (!mode) return;
    if (mode === 'existing') {
      box.innerHTML = `${card.source?.id ? '' : `<label>Měsíc v kalendáři<input name="month" type="month" value="${wall(Date.now()).slice(0, 7)}"></label>${button('month', 'Vyhledat termíny')}`}<div class="rw-dates"></div><div class="rw-selected"></div>`;
      return candidates(0);
    }
    box.innerHTML = `<small>${mode === 'idea' ? 'Obě potvrzení zapíšou i uskutečnění zdrojového nápadu.' : 'Vznikne samostatná aktivita bez vazby na nápad.'} Pokud už jste aktivitu potvrdili, vyber „Potvrzená aktivita“. Čas je v Praze.</small>
 <label>Začátek<input type="datetime-local" name="start" required></label>
 <label>Konec<input type="datetime-local" name="end" required></label>`;
  }
  async function candidates(start) {
    const box = find('.rw-dates');
    choice = null;
    find('.rw-selected').replaceChildren();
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
      rows = data.occurrences
        .filter((o) => o.status === 'verified')
        .map((o) => ({ ...o, starts_at: entries.find((e) => e.id === o.source)?.starts_at }));
    }
    if (!box.isConnected) return;
    box.innerHTML =
      (rows.length
        ? rows
            .map((r) =>
              button('select', r.starts_at ? stamp(r.starts_at) : 'Detail aktivity', false, r.id),
            )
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
    await detail(id, result.ids ? 'Odměna je přislíbená.' : '');
  }
  function submit(fields) {
    if (!card) {
      if (!stock) throw { reason: 'Vyber dárek.' };
      const items = [{ visibility: fields.visibility, stock }];
      return save(task.achievement ? task.promise(items) : api.prepare('promise', task, { items }));
    }
    if (fields.mode === 'existing') {
      if (!choice) throw { reason: 'Vyber potvrzenou aktivitu a zkontroluj její detail.' };
      fields.occurrence = choice;
    } else {
      for (const key of ['start', 'end']) fields[key] = utc(...fields[key].split('T'));
      if (fields.end <= fields.start || Date.parse(fields.end) > Date.now())
        throw { reason: 'Zkontroluj začátek a konec. Aktivita už musí být ukončená.' };
    }
    return save(api.prepare('report', card, { ...fields, signed: true }));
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
    if (a === 'unwrap' && card?.wrapped && !card.mine) {
      const rewardId = card.id;
      return save(() => api.unwrap(rewardId));
    }
    if (a === 'reload') return detail(card.id);
    if (a === 'retry') return retry();
    if (a === 'use') return use();
    if (a === 'month' || a === 'page') return candidates(Number(id));
    if (a === 'select') {
      const box = find('.rw-selected');
      choice = null;
      box.replaceChildren();
      const row = await occurrence(id);
      if (!box.isConnected) return;
      box.innerHTML = activityInfo(row);
      choice = id;
      box.scrollIntoView({ block: 'nearest' });
    }
    if (['confirm', 'withdraw', 'reject'].includes(a))
      return save(api.prepare(a, card, { signed: true }));
  }
  return { mount, open, clear };
}
