import { recovery, protectDraft } from './idea-recovery.js';
import { createDraftStore, draftBody } from './drafts.js';
import { dateKey, day, now, utc } from './time.js';

export function offerBody(range, ids, version, ideas, options) {
  const { date, endDate, start, end } = range;
  const data = {
    fields: { mode: 'catalog', date, until: endDate, startTime: start, endTime: end },
    refs: [
      ...ids.map(id => ({ type: 'activity', id, rev: version })),
      ...ideas.map(({ id, rev }) => ({ type: 'idea', id, rev })),
    ],
  };
  if(options){
    data.fields.note=options.note;
    data.fields.rule=options.keep?'keep':'withdraw';
    data.fields.frequency=options.frequency;
    data.fields.count=options.count;
    data.answers=options.dates;
  }
  // An incomplete interval may be saved but cannot be sent.
  try {
    const a = utc(date, start), b = utc(endDate, end);
    if (date && endDate) Object.assign(data, { start: a, end: b });
  } catch { /* Keep the original Prague wall times for correction. */ }
  return draftBody(0, data);
}

export function parseOffer({ fields, refs = [] }) {
  const { date, until, startTime, endTime, mode } = fields;
  const validDay = d => d === '' || (/^\d{4}-\d\d-\d\d$/.test(d) && dateKey(day(d)) === d);
  const time = /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/;
  if (mode !== 'catalog' || !validDay(date) || !validDay(until) || !time.test(startTime) ||
      !(endTime === '24:00' || time.test(endTime)) ||
      refs.some(r => !['activity', 'idea'].includes(r.type)) ||
      new Set(refs.map(r => r.type + r.id)).size !== refs.length) throw new Error('invalid_draft');
  return {
    date, endDate: until, start: startTime, end: endTime,
    activities: refs.filter(r => r.type === 'activity'),
    ideas: refs.filter(r => r.type === 'idea'),
  };
}

export async function resolveIdeas(auth, refs) {
  const identity = auth.current;
  const result = [];
  for (const ref of refs) {
    if (auth.current !== identity) throw new Error('expired');
    const page = await auth.rpc('browser_v2', {
      p_scope: 'items', p_id: ref.id, p_query: '', p_offset: 0,
      p_include_private: false, p_filters: { private: false },
    });
    const row = page.rows.find(r => r.id === ref.id && r.private === false &&
      r.rev === ref.rev && r.state === 'open' && !r.starts_at);
    result.push(row ?? null);
  }
  return result;
}

export const offerControls = `
  <div data-offer-issues></div>
  <div class="offer-actions"><button type="button" data-save-offer>Uložit koncept</button>
  <button type="button" data-offer-list>Koncepty nabídek</button>
  <button type="button" hidden data-revert-offer>Vrátit ruční verzi</button>
  <button type="button" hidden data-copy-offer>Uložit jako kopii</button></div>
  <p role="status" data-offer-status></p>`;

export function bindOffer(auth, form, catalog, chosen, onSaved, browse) {
  const store = createDraftStore(auth);
  const status = form.querySelector('[data-offer-status]');
  const issues = form.querySelector('[data-offer-issues]');
  const copy = form.querySelector('[data-copy-offer]');
  const submit = form.querySelector('.primary');
  const live = () => store.active() && form.isConnected;
  const fresh = () => ({ id: crypto.randomUUID(), kind: 'offer', rev: 0 });
  let version = fresh(), busy = false, pending = null, locked, protection, controller, restoring = false;
  const revert = form.querySelector('[data-revert-offer]');
  if (navigator.onLine) recovery(auth).catch(() => {});
  const read = () => {
    const data = new FormData(form);
    return offerBody({ date: data.get('dateOd'), endDate: data.get('dateDo'),
      start: data.get('Od'), end: data.get('Do') }, data.getAll('offer'), catalog().version, chosen(),form.quick?.read());
  };
  function attach(initial) {
    controller?.abort();
    controller = new AbortController();
    protection = protectDraft({
      auth, store, initial, read, signal: controller.signal,
      status(text, manual) {
        if (!live() || pending) return;
        status.textContent = form.quick && /^(Uloženo v zařízení$|Synchronizováno · verze)/.test(text) ? '' : text;
        revert.hidden = !manual;
      },
      conflict(value) { copy.hidden = !value; },
      apply(body) {
        const range = parseOffer(body);
        form.elements.dateOd.value = range.date;
        form.elements.dateDo.value = range.endDate;
        form.elements.Od.value = range.start;
        form.elements.Do.value = range.end;
        form.quick?.restore(body);
      },
    });
  }
  function edit() {
    if (busy || pending || restoring || issues.childElementCount || !live()) return;
    if (!protection) attach(version);
    protection.edit();
  }
  revert.onclick = () => {
    try { protection.revert(); }
    catch { status.textContent = 'Výběr aktivit nebo nápadů se změnil. Před návratem zkontroluj vazby.'; }
  };
  function issue(text, label = 'Potvrdit vynechání') {
    const line = document.createElement('p');
    line.textContent = text + ' ';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = label;
    remove.onclick = () => { line.remove(); edit(); };
    line.append(remove);
    issues.append(line);
  }
  async function run(send, fork = false) {
    if (busy || !live()) return;
    if (send && !navigator.onLine) {
      status.textContent = 'Odeslání vyžaduje připojení.';
      return;
    }
    if (issues.childElementCount) {
      status.textContent = 'Nejdřív zkontroluj změněné položky.';
      issues.scrollIntoView({ block: 'nearest' });
      return;
    }
    busy = true;
    form.inert = true;
    try {
      if (!pending) {
        const body = read();
        if (send && (!body.start || !body.end || Date.parse(body.start) <= Date.now() ||
            Date.parse(body.end) <= Date.parse(body.start))) {
          status.textContent = 'Vyber platný budoucí termín.';
          return;
        }
        status.textContent = 'Ukládám soukromý koncept…';
        if (!protection) attach(version);
        if (send) {
          protection.edit();
          await protection.sync();
        } else await protection.save(fork);
        if (!live()) return;
        version = protection.version();
        if (protection.dirty()) {
          if (send) status.textContent = 'Nejdřív vyřeš synchronizaci konceptu.';
          return;
        }
        copy.hidden = true;
        status.textContent = 'Koncept uložen · verze ' + version.rev;
        if (!send) return;
        pending = { p_draft: version.id, p_expected: version.rev, p_request: version.submission_id };
      }
      status.textContent = 'Odesílám nabídku…';
      const result = await auth.rpc('offer_once', pending);
      if (typeof result !== 'string' || !result) throw new Error('unknown_result');
      if (!live()) return;
      submit.disabled = true;
      status.textContent = 'Nabídka uložena.';
      await onSaved();
    } catch (error) {
      if (!live()) return;
      if (pending && !(error.status >= 400 && error.status < 500 && error.status !== 408)) {
        locked ??= [...form.elements].filter(el => el !== submit && !el.disabled);
        for (const el of locked) el.disabled = true;
        submit.textContent = 'Ověřit odeslání';
        status.textContent = 'Výsledek není známý. Ověření zopakuje stejný požadavek.';
        return;
      }
      pending = null;
      if (locked) {
        for (const el of locked) el.disabled = false;
        locked = null;
        submit.textContent = form.quick?'Nabídnout':'Přidat termín';
      }
      if (error.message === 'conflict' || error.message === 'not_found') {
        copy.hidden = false;
        status.textContent = 'Koncept se mezitím změnil. Můžeš uložit samostatnou kopii.';
      } else status.textContent = error.reason || 'Uložení se nepodařilo ověřit. Zkus to znovu.';
    } finally {
      busy = false;
      form.inert = false;
    }
  }
  form.querySelector('[data-save-offer]').onclick = () => run(false);
  form.querySelector('[data-offer-list]').onclick = browse;
  copy.onclick = () => run(false, true);
  form.addEventListener('input', edit);
  form.addEventListener('change', edit);
  return {
    close() { controller?.abort(); },
    represents: row => !busy && !pending && protection?.represents(row),
    mayReplace() {
      if (busy) return false;
      if (pending) return confirm('Výsledek odeslání není známý. Opustit ověření a otevřít jiný koncept?');
      return !protection || protection.safe() || confirm('Nahradit neuložené změny otevřeným konceptem?');
    },
    send: () => run(true),
    intercept() {
      if (pending) { run(true); return true; }
      if (!navigator.onLine || issues.childElementCount) {
        status.textContent = navigator.onLine ? 'Zkontroluj změněné položky.' : 'Odeslání vyžaduje připojení.';
        return true;
      }
      return false;
    },
    restore(saved, range, ideas, add) {
      restoring = true;
      version = saved;
      const fields = form.elements;
      const past = !range.date || range.date < dateKey(now());
      fields.dateOd.readOnly = false;
      fields.dateOd.min = dateKey(now());
      fields.dateDo.min = fields.dateOd.min;
      fields.dateOd.value = range.date;
      fields.dateDo.value = range.endDate;
      fields.Od.value = range.start;
      fields.Do.value = range.end;
      const available = [...form.querySelectorAll('[name=offer]')];
      for (const el of available) el.checked = range.activities.some(r => r.id === el.value);
      const missing = range.activities.filter(r => !available.some(el => el.value === r.id));
      if (missing.length) issue('Nedostupné aktivity · ' + missing.length + '. Vyber náhradu nebo potvrď vynechání.');
      if (range.activities.some(r => r.rev !== catalog().version)) {
        issue('Katalog se změnil. Zkontroluj současný výběr aktivit.', 'Potvrdit výběr');
      }
      ideas.forEach((idea,i) => {
        if (idea && add) add(idea);
        else issue('Nápad č. ' + (i + 1) + ' se změnil nebo již není dostupný.');
      });
      form.quick?.restore(saved.body);
      restoring = false;
      attach(saved);
      status.textContent = past || saved.issues.some(i => i.code === 'check_time')
        ? 'Původní čas už nelze použít. Zvol nový termín.'
        : 'Koncept obnoven. Před odesláním znovu ověříme kolize.';
      form.scrollIntoView({ block: 'start' });
    },
  };
}
