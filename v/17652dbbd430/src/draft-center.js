import { calendarMerge } from './calendar-merge.js';
import { reviewTransfer } from './calendar-transfer.js';
import { draftDifferences, draftRefLabels } from './draft-differences.js';
import { createDraftStore, isDraftKind } from './drafts.js';
import { workflowModal } from './workflows.js';
import { recovery } from './idea-recovery.js';
import { syncClosed } from './draft-sync.js';

const labels = {
  idea: 'Nápad', task: 'Úkol', gift: 'Dárek', tree: 'Strom', goal: 'Cíl',
  offer: 'Nabídka', booking: 'Rezervace', merge: 'Sloučení',
  replacement: 'Náhrada', series: 'Série',
};
const date = value => new Date(value).toLocaleString('cs-CZ', {
  dateStyle: 'medium', timeStyle: 'short',
});

export function draftCenter(auth, editors, filter) {
  const store = createDraftStore(auth);
  const title = filter === 'series' ? 'Koncepty sérií' : filter === 'offer' ? 'Koncepty nabídek' : 'Moje koncepty';
  const ui = workflowModal(title, store);
  ui.content.className = 'wf-list';
  const groups = new Map();
  let trash = false, last;
  const switcher = ui.button(ui.actions, 'Koš', () => {
    trash = !trash;
    return reload();
  });
  const more = ui.button(ui.actions, 'Načíst další', load);
  ui.button(ui.actions, 'Obnovit přehled', reload);

  async function request(p_action, p_data) {
    if (!ui.live()) throw new Error('expired');
    const result = await auth.rpc('draft_center', { p_action, p_data });
    if (!ui.live()) throw new Error('expired');
    return result;
  }
  async function change(row, action) {
    if (action === 'remove' && !confirm('Přesunout koncept do koše? Do 30 dní ho můžeš obnovit.')) return;
    const result = await request(action, { id: row.id, expected: row.rev });
    await reload();
    if (result.status !== 'ok') {
      ui.alert.textContent = 'Koncept se mezitím změnil nebo už není dostupný. Zkontroluj přehled.';
    }
  }
  function offerUndo(row) {
    const panel = document.createElement('div');
    panel.className = 'wf-actions';
    panel.setAttribute('role', 'status');
    panel.textContent = (labels[row.kind] ?? 'Koncept') + ' · ' + date(row.updated_at) +
      ' · Místní změny zahozeny. Na vrácení máš 10 sekund.';
    ui.actions.before(panel);
    const deadline = Date.now() + 10000;
    const dismiss = () => {
      clearTimeout(timer);
      panel.remove();
      ui.signal.removeEventListener('abort', dismiss);
    };
    const timer = setTimeout(dismiss, 10000);
    ui.signal.addEventListener('abort', dismiss, { once:true });
    const undo = ui.button(panel, 'Vrátit zpět', async () => {
      if (Date.now() >= deadline) return dismiss();
      const result = await (await recovery(auth)).undoDiscard(row);
      if (!ui.live()) return;
      if (result !== 'ok') {
        ui.alert.textContent = 'Místní kopii nelze obnovit. Zkontroluj přehled.';
        return;
      }
      dismiss();
      trash = false;
      await reload(false);
    });
    undo.focus();
  }
  async function discard(row) {
    if (!confirm('Zahodit pouze tuto místní kopii? Verze v účtu zůstane beze změny. V otevřeném přehledu můžeš krok do 10 sekund vrátit.')) return;
    const result = await (await recovery(auth)).discard(row);
    if (!ui.live()) return;
    if (result !== 'ok') {
      ui.alert.textContent = result === 'busy'
        ? 'Kopie je otevřená nebo se synchronizuje. Zavři editor nebo počkej na dokončení.'
        : 'Kopie se mezitím změnila nebo už není v zařízení. Obnov přehled.';
      return;
    }
    offerUndo(row);
    const group = groups.get(row.id);
    group.rows = group.rows.filter(r => r.slot !== row.slot);
    renderGroup(group);
    if (!group.rows.length) groups.delete(row.id);
    if (!ui.content.childElementCount && more.hidden)
      ui.status.textContent = navigator.onLine ? 'Zatím nemáš žádné koncepty.' : 'V zařízení nejsou další koncepty.';
  }
  async function currentLocal(row) {
    const found = await (await recovery(auth)).matches(row);
    if (!found) ui.alert.textContent = 'Místní kopie se změnila. Obnov přehled.';
    return found && ui.live();
  }
  async function compare(row, account) {
    if (!navigator.onLine) {
      ui.alert.textContent = 'K porovnání s účtem potřebuješ připojení.';
      return;
    }
    const remote = await store.get(row.id,true);
    if (!ui.live() || !await currentLocal(row)) return;
    if (remote.rev !== account.rev || remote.kind !== row.kind) {
      ui.alert.textContent = 'Verze v účtu se mezitím změnila. Obnov přehled.';
      return;
    }
    const secret = [row.body,remote.body,row.base].some(body => body &&
      (Object.hasOwn(body.fields,'memo') || body.refs?.some(r => r.type.startsWith('personal_'))));
    if (secret && !confirm('Porovnat soukromý koncept včetně tajných údajů?')) return;
    const ref = draftRefLabels();
    const differences = draftDifferences(row.kind,row.body,remote.body,row.base,ref);
    const view = workflowModal('Porovnání konceptu',store);
    view.content.className = 'draft-diff';
    function add(parent,tag,text) {
      const node = document.createElement(tag);
      node.textContent = text;
      parent.append(node);
      return node;
    }
    const calendar = ['offer','booking','series','merge','replacement'].includes(row.kind);
    let mergeable = false;
    if (calendar && !secret && differences.length && row.base) {
      try {
        calendarMerge(row.kind,row.base,row.body,remote.body,ref);
        mergeable = true;
      } catch {
        add(view.content,'p','Verze nemají slučitelné podklady nebo rozsah. Otevři je samostatně.');
      }
    }
    add(view.content,'p', 'Místní kopie · účet ve verzi ' + remote.rev +
      (mergeable ? ' · sloučení vytvoří novou soukromou kopii' : ' · pouze ke čtení'));
    if (!differences.length) add(view.content,'p','Porovnávané údaje jsou stejné.');
    else {
      if (!row.base) add(view.content,'p','Výchozí verze chybí. Nelze určit, kde změna vznikla.');
      if (row.body.refs?.length || remote.body.refs?.length)
        add(view.content,'small','Čísla položek platí jen pro toto porovnání. Stejné číslo u stejného typu označuje stejnou položku.');
    }
    for (const diff of differences) {
      const card = add(view.content,'section','');
      add(card,'h3',diff.label);
      if (diff.source) add(card,'small',diff.source);
      const pair = add(card,'dl','');
      for (const [label,value] of [['V zařízení',diff.local],['V účtu',diff.account]]) {
        add(pair,'dt',label);
        add(pair,'dd',value);
      }
    }
    view.button(view.actions,'Zpět na přehled',() => view.close(),!mergeable);
    if (mergeable) view.button(view.actions,'Sloučit do kopie',async () => {
      const review = calendarMerge(row.kind,row.base,row.body,remote.body,ref);
      const copy = await reviewTransfer(auth,remote,review,() => currentLocal(row));
      if (copy && view.live()) view.close(copy);
    },true);
    view.dialog.showModal();
    const copy = await view.result;
    if (copy && ui.live()) {
      ui.status.textContent = 'Sloučená kopie je uložená v účtu. Obě původní verze zůstaly zachované.';
      await reload(false);
    }
  }
  function renderGroup(group) {
    const { rows, account, box } = group;
    box.replaceChildren();
    if (!rows.length) {
      if (account) show(account, box);
      else box.remove();
      return;
    }
    const conflict = account && rows.some(r => r.rev !== account.rev);
    if (conflict || rows.length > 1) {
      const note = document.createElement('strong');
      note.textContent = conflict ? 'Od začátku místních úprav se verze v účtu změnila.' : 'Více místních kopií';
      box.append(note);
    }
    rows.forEach((row,i) => show(row, box, conflict, rows.length > 1 ? i+1 : 0));
    if (conflict) show(account, box, true);
  }
  function show(row, parent = ui.content, conflict = false, number = 0) {
    const item = document.createElement('section');
    item.className = 'draft-entry';
    const title = document.createElement('strong');
    const info = document.createElement('small');
    const label = labels[row.kind] ?? 'Koncept';
    const location = number ? 'Místní kopie č. ' + number : 'V zařízení';
    title.textContent = row.slot ? label + ' · ' + location : conflict ? label + ' · V účtu' : label;
    const version = row.slot ? (row.rev ? 'Vychází z verze ' + row.rev : 'Nová místní kopie') : 'Verze ' + row.rev;
    info.textContent = trash ? 'Obnovit do ' + date(row.trash_until)
      : [version, date(row.updated_at), row.old ? 'Starší než 30 dní' : ''].filter(Boolean).join(' · ');
    item.append(title, info);
    parent.append(item);
    if (trash) {
      ui.button(item, 'Obnovit z koše', () => change(row, 'restore'));
      return;
    }
    const account = row.slot && groups.get(row.id)?.account;
    if (account) ui.button(item, 'Porovnat s účtem', () => compare(row, account));
    const resume = editors[row.kind];
    const action = conflict ? (row.slot ? 'Otevřít místní kopii' : 'Otevřít verzi v účtu') : 'Pokračovat';
    if (resume) ui.button(item, action, async () => {
      if (row.slot && !await currentLocal(row)) return;
      const saved = row.slot ? row : await store.get(row.id, isDraftKind(row.kind));
      if (!ui.live() || saved.kind !== row.kind) return;
      const opened = await resume(saved);
      if (['offer','booking','merge','replacement','series'].includes(row.kind) && opened) return ui.close();
      if (ui.live()) await reload();
    }, true);
    else info.textContent += ' · Editor zatím není dostupný';
    if (row.slot) ui.button(item, 'Zahodit místní změny', () => discard(row));
    else if (!conflict) {
      if (row.old) ui.button(item, 'Ponechat', () => change(row, 'keep'));
      ui.button(item, 'Do koše', () => change(row, 'remove'));
    }
  }
  async function load() {
    let displayed = false;
    do {
      const { items } = await request(trash ? 'trash' : 'active',
        last ? { before: last.updated_at, id: last.id } : {});
      last = items.at(-1);
      more.hidden = items.length < 30;
      for (const row of items) {
        if (filter && row.kind !== filter && !(filter === 'offer' && ['merge','replacement'].includes(row.kind) && editors[row.kind])) continue;
        const group = groups.get(row.id);
        if (group) {
          group.account = row;
          renderGroup(group);
        } else show(row);
        displayed = true;
      }
    } while (!more.hidden && !displayed);
    if (!ui.content.childElementCount)
      ui.status.textContent = trash ? 'Koš je prázdný.' : 'Zatím nemáš žádné koncepty.';
  }
  async function reload(sync = true) {
    last = null;
    more.hidden = true;
    groups.clear();
    ui.content.replaceChildren();
    ui.heading.textContent = trash ? 'Koš konceptů' : title;
    switcher.textContent = trash ? 'Zpět na koncepty' : 'Koš';
    if (!trash && (!filter || isDraftKind(filter))) {
      try {
        if (sync) await syncClosed(auth);
        if (!ui.live()) return;
        if (Object.keys(localStorage).some(k => k.startsWith('jr.work.'))) {
          for (const row of await (await recovery(auth)).list()) {
            if (!ui.live()) return;
            if (filter && row.kind !== filter && !(filter === 'offer' && ['merge','replacement'].includes(row.kind) && editors[row.kind])) continue;
            if (!groups.has(row.id)) {
              const box = document.createElement('div');
              box.className = 'draft-versions';
              ui.content.append(box);
              groups.set(row.id, { box, rows:[] });
            }
            groups.get(row.id).rows.push(row);
          }
          for (const group of groups.values()) renderGroup(group);
        }
      } catch {
        ui.alert.textContent = 'Místní změny se nepodařilo načíst.';
      }
    }
    if (!navigator.onLine) {
      ui.status.textContent = 'Offline · přehled účtu a koš vyžadují připojení.';
      return;
    }
    await load();
  }
  ui.dialog.showModal();
  ui.run(reload);
  return ui.result;
}
