import { calendarWork, calendarRequest, submitCalendar, uncertain } from './calendar-work.js';
import { reviewTransfer } from './calendar-transfer.js';
import { compareSeries, seriesBody, readSeries, parseSeries } from './series-draft.js';
import { calendarReferences } from './calendar-references.js';
import { navigate, numberAt, differs, readRows } from './series-editor.js';
import { safe } from './ui.js';
import { utc } from './time.js';

const units = { day: 'den', week: 'týden', month: 'měsíc' };
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const stamp = (s) => s.slice(0, 10).split('-').reverse().join('.') + ' ' + s.slice(11);
const button = (key, title, primary = false) =>
  `<button type="button" data-series="${safe(key)}" class="${primary ? 'primary' : ''}">${safe(title)}</button>`;

export function expand({ start, end, unit, step, count, place }) {
  const base = Date.parse(start.slice(0, 10) + 'T00:00Z');
  const span = Date.parse(end.slice(0, 10) + 'T00:00Z') - base;
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 52 ||
    !Number.isInteger(step) ||
    step < 1 ||
    step > 12 ||
    !Object.hasOwn(units, unit) ||
    start >= end ||
    !Number.isFinite(span)
  )
    throw { reason: 'Zkontroluj čas, rytmus a počet termínů.' };
  return Array.from({ length: count }, (_, i) => {
    const t = new Date(base);
    if (unit === 'month') {
      const day = t.getUTCDate();
      t.setUTCDate(1);
      t.setUTCMonth(t.getUTCMonth() + step * i);
      const month = iso(t).slice(0, 7);
      t.setUTCDate(day);
      if (day !== t.getUTCDate())
        return {
          start: '',
          end: '',
          place,
          issue: `V měsíci ${month} není ${day}. den. Zvol náhradní datum.`,
        };
    } else t.setUTCDate(t.getUTCDate() + i * step * (unit === 'week' ? 7 : 1));
    const row = {
      start: iso(t) + start.slice(10),
      end: iso(t.getTime() + span) + end.slice(10),
      place,
    };
    try {
      utc(...row.start.split('T'));
      utc(...row.end.split('T'));
    } catch {
      row.issue = 'Změna času · vyber jednoznačnou hodinu.';
    }
    return row;
  });
}
function line(r) {
  return `<strong>${safe(stamp(r.start))} – ${safe(r.end.slice(0, 10) === r.start.slice(0, 10) ? r.end.slice(11) : stamp(r.end))}</strong><br>${safe(r.place)}`;
}
function times(row) {
  return (
    ['start', 'end']
      .map(
        (k, i) =>
          `<label>${i ? 'Do' : 'Od'}<input name="${k}" type="datetime-local" value="${safe(row[k])}" step="900" required></label>`,
      )
      .join('') +
    `<label>Místo<input required name="place" maxlength="150" value="${safe(row.place)}"></label>`
  );
}
function summary(d, live = d) {
  const every = { day: 'Denně', week: 'Týdně', month: 'Měsíčně' };
  const frequency =
    Number(d.step) === 1 ? every[d.unit] : 'Interval ' + d.step + ' × ' + units[d.unit];
  const rhythm =
    d.mode === 'new'
      ? `${safe(frequency)} · ${safe(d.label)}`
      : d.mode === 'cancel'
        ? 'Zrušení bez obnovení'
        : 'Změna termínů';
  const issues = live.rows.filter(r => r.error).length;
  const overlaps = live.rows.filter(r => r.overlaps > 0).length;
  const changed = d.mode === 'edit' ? d.rows.filter((r, i) => differs(r, d.source[i])).length : 0;
  return (
    `<h3>${rhythm}</h3><p>${d.rows.length}× · místní čas v Praze</p>` +
    (d.mode === 'edit' ? `<p>Změněný čas nebo místo · ${changed} z ${d.rows.length}</p>` : '') +
    (d.mode === 'cancel' ? '<p>Po potvrzení se termíny zruší oběma partnerům bez dalšího schvalování.</p>' : '') +
    (issues ? `<p class="series-error" role="status">Výskyty k opravě · ${issues}</p>` : '') +
    (overlaps ? `<p>Výskyty s překryvem nabídek · ${overlaps}. Po přijetí přestanou tyto nabídky platit.</p>` : '') +
    (d.ideaBody ? button('idea', d.ideaBody.title + ' ↗') : '') +
    '<ol>' +
    d.rows
      .map((r, i) => {
        const previous = d.source?.[i],
          check = live.rows[i];
        const change =
          r.a &&
          r.b &&
          new Date(r.b) - new Date(r.a) !== Date.parse(r.end + 'Z') - Date.parse(r.start + 'Z');
        return (
          '<li value="' + numberAt(d, i) + '">' +
          (previous
            ? '<small>' +
              safe(
                previous.body.activities
                  .map((x) => (x === 'Jiné' ? previous.body.custom : x))
                  .concat(previous.body.ideas.map((x) => x.title))
                  .join(' · '),
              ) +
              '</small><br>'
            : '') +
          (previous && d.mode === 'edit'
            ? '<small>Původně</small><br>' + line(previous) + '<br><small>Navrženo</small><br>'
            : '') +
          line(r) +
          (change
            ? '<p>V průběhu se mění čas. Skutečná délka v minutách · ' +
              (Date.parse(r.b) - Date.parse(r.a)) / 60000 +
              '</p>'
            : '') +
          (check.error ? '<p class="series-error">' + safe(check.error) + '</p>' + (d === live && d.mode !== 'cancel' ? button('fix-' + i, 'Opravit výskyt ' + numberAt(d, i)) : '') : '') +
          (check.overlaps
            ? '<p>Po přijetí přestanou platit celé překrývající se nabídky. Počet · ' +
              check.overlaps +
              '</p>'
            : '') +
          '</li>'
        );
      })
      .join('') +
    '</ol>'
  );
}
export function seriesBar(data, offer) {
  if (!data) return '';
  return (
    '<div class="series-bar">' +
    (offer ? button('new', '＋ Pravidelná série') : '') +
    data.pending
      .map((p) =>
        button(
          'review-' + p.id,
          (p.mine ? 'Odesláno' : 'K posouzení') +
            ' · ' +
            (p.mode === 'edit' ? 'Změna série' : 'Série') +
            ' · ' +
            p.count +
            '× od ' +
            stamp(p.start),
        ),
      )
      .join('') +
    '</div><div class="series-editor" hidden></div>'
  );
}
export function seriesMember(data, s) {
  const n = data?.members[s.id];
  return n && Date.parse(s.exportData.start) > Date.now()
    ? button('member-' + s.id, 'Série · výskyt ' + n)
    : '';
}
export function bindSeries(box, { auth, rpc, browser, catalog, selected, series, refresh, browse }) {
  const root = box.querySelector('.series-editor');
  if (!root) return;
  const call = (p_action, p_data) => rpc('series', { p_action, p_data });
  let draft,
    idea,
    plan,
    request,
    navigation,
    changed = new Set(),
    locked = false;
  let work, pending, rule, form, message = '', manual = false;
  const close = () => {
    work?.close();
    pending = work = form = undefined;
    message = '';
    manual = false;
  };
  function status(text, available) {
    message = text;
    manual = available;
    const label = root.querySelector('[data-series-status]');
    if (label) label.textContent = text;
    const undo = root.querySelector('[data-series=undo]');
    if (undo) undo.hidden = !available;
  }
  function read() {
    const list = form.hasAttribute('data-list');
    return seriesBody(list ? rule : Object.fromEntries(new FormData(form)),
      list ? { ...draft, rows: readRows(form) } : null, catalog, idea, changed,
      list ? +form.querySelector('[data-index]').value : 0);
  }
  function start(saved) {
    if (!auth) return;
    work = calendarWork(auth, 'series', saved, read, status, body => {
      const state = parseSeries(body, catalog, draft?.source);
      render(state, idea);
    });
  }
  function bindForm() {
    form = root.querySelector('form');
    if (!work) return;
    form.insertAdjacentHTML('beforeend', '<div>' + button('save','Uložit koncept série') +
      button('undo','Vrátit ruční verzi') + button('fork','Uložit jako kopii') +
      '</div><p role="status" data-series-status></p>');
    status(message, manual);
    form.addEventListener('input', () => work?.edit());
    form.addEventListener('change', () => work?.edit());
  }
  function render(state, linked) {
    changed = state.changed;
    idea = linked;
    rule = state.rule;
    draft = state.draft;
    if (draft) return edit(state.index);
    if (state.rows.length) {
      draft = { mode: 'new', step: rule.step, unit: rule.unit, activity: rule.activity,
        idea: idea?.id, version: idea?.content_rev, rows: state.rows };
      return edit(state.index);
    }
    setup();
    for (const [key,value] of Object.entries(rule)) form.elements[key].value = value;
    if (idea) form.querySelector('[data-series=pick]').textContent = idea.title;
  }
  async function restore(saved) {
    const f = saved.body.fields;
    const identity = auth.current;
    const load = () => call('scope', { anchor: f.branch, scope: f.scope });
    const source = f.mode === 'edit' ? await load() : null;
    let state, linked, copied = false, nextCatalog = catalog;
    if (f.mode === 'new' && navigator.onLine) {
      // Validate the saved structure before looking up or replacing any references.
      readSeries(saved.body);
      const links = await calendarReferences(auth, saved.body, true);
      if (auth.current !== identity || !root.isConnected || locked) throw new Error('expired');
      if (links.changed) {
        saved = await reviewTransfer(auth, saved, links.review(), async () =>
          await links.verify() && root.isConnected && !locked);
        if (!saved) return false;
        copied = true;
      }
      nextCatalog = links.catalog;
      linked = links.ideas[0];
    }
    try { state = parseSeries(saved.body, nextCatalog, source); }
    catch (error) {
      if (error.message !== 'changed_series' || f.mode !== 'edit' || !source?.length) throw error;
      if (auth.current !== identity || !root.isConnected || locked) throw new Error('expired');
      const review = compareSeries(saved.body, source);
      const signature = rows => JSON.stringify(rows?.map(x => [x.id,x.rev,x.start,x.end,x.place]));
      saved = await reviewTransfer(auth, saved, review, async () =>
        signature(await load()) === signature(source) && root.isConnected && !locked);
      if (!saved) return false;
      copied = true;
      state = parseSeries(saved.body, catalog, source);
    }

    if (state.ideaRef && linked?.profile?.usage !== 'regular') throw new Error('changed_series');
    if (auth.current !== identity || !root.isConnected || locked) throw new Error('expired');
    if (work && !work.safe() && !confirm('Nahradit dosud neuložené změny série?')) return false;
    close();
    catalog = nextCatalog;
    start(saved);
    render(state, linked);
    status(copied ? 'Kopie uložena. Před odesláním zkontroluj termíny.'
      : 'Koncept obnoven. Před odesláním zkontroluj termíny.', !!saved.manual);
    return true;
  }
  const show = (html) => {
    root.hidden = false;
    root.innerHTML = button('close', 'Zavřít') + html + '<p role="alert"></p>';
    root.scrollIntoView({ block: 'start' });
  };
  function edit(index = 0) {
    show(
      '<h3>Termíny a výjimky</h3><p>Čas v Praze. Každý termín můžeš upravit zvlášť.</p><form data-list novalidate>' +
        '<label>Přejít na výskyt<select data-index>' +
        draft.rows.map((r,i) => `<option value="${i}">Výskyt ${numberAt(draft,i)} · ${r.start ? safe(stamp(r.start)) : 'Doplnit datum'}</option>`).join('') +
        '</select></label>' +
        draft.rows.map((r,i) =>
          `<fieldset tabindex="-1"><legend>Výskyt ${numberAt(draft,i)}</legend>${r.issue ? '<p class="series-error">' + safe(r.issue) + '</p>' : ''}${times(r)}</fieldset>`
        ).join('') +
        '<div class="series-nav">' + button('previous','Zpět') + '<span data-position role="status"></span>' + button('next','Další') + '</div>' +
        (draft.rows.length > 1 ? button('copy', 'Přenést čas a místo prvního výskytu…') + '<div data-targets></div>' : '') +
        '<button class="primary">Zkontrolovat termíny</button></form>',
    );
    bindForm();
    navigation = navigate(root.querySelector('form'), draft, index, changed);
    if (index) navigation.go(index);
  }
  async function preview() {
    if (!navigator.onLine) throw { reason: 'Kontrola termínů vyžaduje připojení.' };
    if (form) form.inert = true;
    try {
      plan = await call('preview', draft);
    } finally {
      if (form) form.inert = false;
    }
    const unchanged = plan.mode === 'edit' &&
      plan.rows.every((row, i) => !differs(row, plan.source[i]));
    show(
      summary(plan) +
        (draft.mode !== 'cancel' ? button('edit', 'Upravit termíny') : '') +
        (unchanged && plan.valid
          ? '<p>Čas i místo zůstávají stejné. Uprav alespoň jeden výskyt.</p>'
          : plan.valid
          ? button(
              'send',
              draft.mode === 'cancel'
                ? 'Zrušit vybrané termíny bez obnovení'
                : 'Odeslat návrh série',
              true,
            )
          : '<p>Oprav označené termíny. Série se zatím neuložila.</p>'),
    );
  }
  async function run(fn) {
    if (locked) return;
    locked = true;
    try {
      const alert = root.querySelector('[role=alert]');
      if (alert) alert.textContent = '';
      await fn();
    } catch (e) {
      const msg = e.reason || 'Akce se nezdařila. Obnov kalendář.';
      if (!root.querySelector('[role=alert]') || root.hidden) show('');
      const alert = root.querySelector('[role=alert]');
      alert.textContent = msg;
      alert.scrollIntoView({ block: 'nearest' });
    } finally {
      locked = false;
    }
  }
  root.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    run(async () => {
      if (form.hasAttribute('data-list')) {
        if (!navigation.validate()) return;
        draft.rows = readRows(form);
        await preview();
        return;
      }
      const data = Object.fromEntries(new FormData(form));
      rule = data;
      const rows = expand({ ...data, count: +data.count, step: +data.step });
      draft = {
        mode: 'new',
        step: data.step,
        unit: data.unit,
        activity: data.activity,
        idea: idea?.id,
        version: idea?.content_rev,
        rows,
      };
      edit();
      work?.edit();
    });
  };
  function setup() {
      show(`<h3>Pravidelná série</h3><form>${times({ start: selected + 'T18:00', end: selected + 'T19:00', place: '' })}
 <label>Aktivita<select name="activity" required>${catalog.items
   .filter((x) => x.active && !x.custom)
   .map((x) => `<option value="${safe(x.id)}">${safe(x.label)}</option>`)
   .join('')}</select></label>
 <label>Opakování<select name="unit"><option value="day">Denně</option><option value="week" selected>Týdně</option><option value="month">Měsíčně</option></select></label>
 <label>Interval opakování (1 až 12)<input name="step" required type="number" min="1" max="12" value="1"></label>
 <label>Počet termínů včetně prvního (2 až 52)<input name="count" required type="number" min="2" max="52" value="4"></label>
 ${button('pick', 'Připojit pravidelný nápad')}<button class="primary">Vytvořit seznam termínů</button></form>`);
    bindForm();
  }
  async function sendSeries() {
    if (!navigator.onLine) throw { reason: 'K ověření potřebuješ připojení.' };
    let result;
    try {
      result = await submitCalendar(rpc, pending);
    } catch (error) {
      if (uncertain(error)) {
        show('<p>Výsledek odeslání není známý. Ověření zopakuje stejný požadavek.</p>' +
          button('retry', 'Ověřit odeslání série', true));
        return;
      }
      pending = undefined;
      show(button('edit', 'Upravit termíny'));
      throw error;
    }
    close();
    show('<p>Návrh byl odeslán. Obnovuji kalendář…</p>');
    await refresh(result);
  }
  async function action(key) {
    if (key === 'retry' && pending) return sendSeries();
    if (key === 'drafts') { browse(); return; }
    if (['close','new'].includes(key) || key.startsWith('member-') || key.startsWith('review-')) {
      if (work && !work.safe() && !confirm('Opustit dosud neuložené změny série?')) return;
      close();
    }
    if (key === 'close') {
      root.replaceChildren();
      root.hidden = true;
      return;
    }
    if (key === 'new') {
      changed.clear();
      idea = null;
      draft = rule = undefined;
      start();
      setup();
    } else if (key === 'save' || key === 'fork') {
      await work.save(key === 'fork');
    } else if (key === 'undo') {
      try { work.revert(); }
      catch { throw { reason: 'Výběr se změnil. Před návratem zkontroluj aktivitu a nápad.' }; }
    } else if (key === 'copy') navigation.choose();
    else if (key === 'apply') { navigation.apply(); work?.edit(); }
    else if (key === 'previous' || key === 'next') { navigation.move(key === 'next' ? 1 : -1); work?.edit(); }
    else if (key.startsWith('fix-')) edit(Number(key.slice(4)));
    else if (key === 'pick') {
      await browser.pick((row) => {
        if (row.profile?.usage !== 'regular') {
          root.querySelector('[role=alert]').textContent =
            'Vyber nápad s použitím Pravidelně. Můžeš také vytvořit jeho kopii v Nápadech.';
          return;
        }
        idea = row;
        work?.edit();
        root.querySelector('[data-series=pick]').textContent = row.title;
        root.querySelector('[role=alert]').textContent = '';
      });
    } else if (key === 'idea') await browser.attachment(plan.ideaBody);
    else if (key.startsWith('member-')) {
      changed.clear();
      draft = { anchor: key.slice(7) };
      show(
        '<h3>Rozsah série</h3><label>Vyber výskyty<select name="scope"><option value="one">Tento výskyt</option><option value="following">Tento a následující</option><option value="future">Všechny budoucí</option></select></label>' +
          button('change', 'Upravit čas a místo') +
          button('cancel', 'Náhled zrušení'),
      );
    } else if (key === 'change' || key === 'cancel') {
      draft.scope = root.querySelector('[name=scope]').value;
      draft.mode = key === 'cancel' ? 'cancel' : 'edit';
      draft.source = await call('scope', draft);
      if (!draft.source?.length) throw { reason: 'V rozsahu už není žádný plánovaný výskyt.' };
      draft.rows = draft.source;
      if (key === 'cancel') await preview();
      else { idea = null; start(); edit(); }
    } else if (key === 'edit') edit();
    else if (key.startsWith('review-')) {
      request = key.slice(7);
      const mine = series.pending.find((p) => p.id === request).mine;
      const exit = mine
        ? button('withdraw', 'Stáhnout návrh')
        : button('decline', 'Odmítnout sérii');
      show(exit);
      plan = null;
      const response = await call('review', { id: request });
      plan = response.plan;
      show(
        summary(plan, response.current) +
          (response.ready
            ? !response.mine
              ? button('accept', 'Přijmout všechny termíny', true)
              : ''
            : '<p>Podmínky se změnily. Je potřeba nový návrh.</p>') +
          exit,
      );
    } else {
      const sending = key === 'send';
      const op = sending ? (draft.mode === 'cancel' ? 'cancel' : 'submit') : key;
      if (!navigator.onLine) throw { reason: 'K potvrzení potřebuješ připojení. Změny zůstávají v editoru.' };
      if (op === 'cancel' && !confirm('Ihned zrušit zobrazené termíny pro oba partnery? Počet · ' + plan.rows.length)) return;
      if (op === 'decline' && !confirm('Odmítnout celý návrh série? Partner dostane oznámení.')) return;
      if (op === 'withdraw' && !confirm('Stáhnout celý návrh série?')) return;
      if (['submit','accept'].includes(op) && plan.rows.some(r => r.overlaps > 0) &&
          !confirm('Po přijetí přestanou platit celé překrývající se nabídky. Pokračovat?')) return;
      if (op === 'submit' && work) {
        const version = await work.flush();
        if (!version) throw { reason: 'Nejdřív ulož koncept série.' };
        pending = calendarRequest(version, plan);
        return sendSeries();
      }
      let result;
      try {
        result = await call(op, sending ? plan : { id: request, plan });
      } catch (error) {
        if (error?.status >= 400 && error.status < 500 && error.status !== 408) throw error;
        show('<p>Výsledek není známý. Před dalším pokusem obnov kalendář a ověř stav série.</p>');
        return;
      }
      show('<p>Změna byla potvrzena. Obnovuji kalendář…</p>');
      await refresh(result);
    }
  }
  if (browse) box.querySelector('.series-bar').insertAdjacentHTML('beforeend', button('drafts','Koncepty sérií'));
  box.onclick = (e) => {
    const key = e.target.closest('[data-series]')?.dataset.series;
    if (key) run(() => action(key));
  };
  return { close, restore };
}
