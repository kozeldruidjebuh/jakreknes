import { createDraftStore } from './drafts.js';
import { workflowModal } from './workflows.js';
import { utc } from './time.js';

export const periodText = ([a,b]) => [a,b].map(x => {
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)$/.exec(x);
  return match ? match[3] + '. ' + match[2] + '. ' + match[1] + ' ' + match[4] : 'nevyplněno';
}).join(' – ');

export function validPeriod([start,end]) {
  try {
    const time = x => Date.parse(utc(...x.split('T')));
    return time(start) > Date.now() && time(end) > time(start);
  } catch { return false; }
}

export function originalValues(fields) {
  if (fields.rule === undefined) return null;
  try { return JSON.parse(fields.rule); }
  catch { throw new Error('invalid_draft'); }
}

// One time interval is a single choice. Never combine endpoints from different revisions.
export function compareValue(label, before, current, local, format, valid = true) {
  const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const differs = !equal(current, local);
  const conflict = differs && valid && !equal(before, current) && !equal(before, local);
  return {
    label, before: before == null ? 'Původní hodnota není uložená' : format(before),
    current: format(current), local: format(local), conflict,
    selectable: differs && valid && !equal(before, local),
    take: differs && valid && equal(before, current),
    invalid: differs && !valid,
  };
}

function add(parent, tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}

export function reviewTransfer(auth, saved, review, verify) {
  const { kind } = saved;
  const store = createDraftStore(auth);
  const titles = { series: 'Změny v sérii', merge: 'Změny před sloučením', replacement: 'Změny před nahrazením' };
  const merging = review.merge === true;
  const ui = workflowModal(merging ? 'Sloučení verzí konceptu' : titles[kind] || 'Změny v nabídce', store);
  ui.content.className = 'wf-transfer';
  add(ui.content, 'p', merging
    ? 'Nezávislé změny jsou předvolené. U sporných údajů vyber verzi. Obě původní verze zůstanou zachované. Před odesláním znovu zkontroluj termíny a výběr položek.'
    : 'Vyber, které úpravy přenést do nové soukromé kopie. Původní koncept zůstane uložený.');
  const required = [];
  for (const section of review.sections) {
    const card = add(ui.content, 'article', '');
    add(card, 'h3', section.title);
    if (section.note) add(card, 'p', section.note);
    if (section.choice) {
      const choice = section.choice;
      const select = add(add(card, 'label', choice.label), 'select', '');
      select.add(new Option('Vyber…',''));
      for (const item of choice.options) select.add(new Option(item.label, item.id));
      select.dataset.missing = 'Vyber náhradní aktivitu.';
      select.onchange = () => { choice.value = select.value; };
      required.push(select);
    }
    for (const field of section.fields || []) {
      const group = add(card, 'fieldset', '');
      add(group, 'legend', field.label);
      for (const [label,text] of [['Původně',field.before],[merging ? 'V účtu' : 'Teď',field.current],[merging ? 'V zařízení' : 'Koncept',field.local]]) {
        const row = add(group, 'p', '');
        add(row, 'strong', label + ' ');
        row.append(text || 'nevyplněno');
      }
      if (field.invalid) add(group, 'p', 'Tuto hodnotu nelze převzít. Zůstane aktuální hodnota.');
      if (!field.selectable) continue;
      const label = add(group, 'label', field.conflict ? 'Vyber verzi' : 'Do kopie přenést');
      const select = add(label, 'select', '');
      if (field.conflict) {
        select.add(new Option('Vyber…',''));
        required.push(select);
      }
      select.add(new Option(merging ? 'Verzi z účtu' : 'Aktuální hodnotu','current'));
      select.add(new Option(merging ? 'Verzi ze zařízení' : 'Hodnotu z konceptu','local'));
      if (field.take) select.value = 'local';
      select.onchange = () => { field.take = select.value === 'local'; };
    }
  }
  const id = crypto.randomUUID();
  ui.button(ui.actions, merging ? 'Zpět na porovnání' : 'Ponechat původní koncept', () => ui.close());
  ui.button(ui.actions, 'Vytvořit kopii', async () => {
    const missing = required.find(s => !s.value);
    if (missing) {
      ui.alert.textContent = missing.dataset.missing || 'U každého rozdílu vyber verzi.';
      missing.focus();
      return;
    }
    if (!navigator.onLine) throw new Error('transfer_changed');
    if (!saved.slot) {
      const current = await store.get(saved.id, true);
      if (current.rev !== saved.rev || current.submission_id !== saved.submission_id)
        throw new Error('transfer_changed');
    }
    if (!ui.live() || !await verify()) throw new Error('transfer_changed');
    if (!ui.live()) return;
    const body = review.build();
    const version = await store.save({ id, kind, rev: 0 }, body.step, body, 'manual');
    ui.close({ ...version, body, manual: body, issues: [] });
  }, true);
  ui.dialog.showModal();
  return ui.result;
}
