import {challengePage,watchDay} from './challenges.js';
import {householdRows,householdDetail,createHousehold} from './household.js';
import { attachSheet } from './sheet.js';
import { groups, taskView, needsDecision, dueLabel, dueDay } from './task-view.js';
import { mark, seal } from './marks.js';
import { taskDraft, taskWorkflow } from './task-workflow.js';
import { iconSvg } from './icon-picker.js';
import { showPage, $, safe, title } from './ui.js';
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
function taskMark(t) {
  if (t.state === 'completed') return 'achieved';
  if (t.actions.some((a) => ['accept', 'ack', 'approve', 'confirm'].includes(a))) return 'attention';
  if (['declined', 'cancelled'].includes(t.state)) return 'no';
  return t.pending || ['offered', 'reported'].includes(t.state) ? 'pending' : '';
}
function taskStatus(t) {
  if(t.h)return t.status || states[t.state];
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
    ['all', 'Aktivní'],
    ['waiting', 'Čeká na mě'],
    ['done', 'Splněné'],
  ]
    .map(
      ([key, text]) =>
        `<button data-action="${key}" aria-pressed="${key === active}">${text}</button>`,
    )
    .join('')}</div>
`;
}
function listPage(view, f, group) {
  const filtered = f.category || f.side || f.query || (f.state && f.state!=='completed');
  const tool=(action,label,svg,cls='')=>`<button type="button" class="${cls}" data-action="${action}" title="${label}" aria-label="${label}">${svg}</button>`;
  const sliders='<svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 7h3m5 0h10M3 17h10m5 0h3M6 4h5v6H6zM13 14h5v6h-5z"/></svg>';
  const card=({t,day,rank})=>{
    const action=needsDecision(t);
    const status=t.status || (t.h?.mode==='joint'&&t.state==='accepted'?'Společně':null) || (t.pending ? 'Změna zadání' : states[t.state]);
    const when=group==='date' && rank===1 ? '' : dueLabel(day);
    const text=[t.h?.recurrence?'↻':'',when,group!=='category' && t.current.name].filter(Boolean).join(' · ');
    const body=`<button type="button" class="tb-card" data-action="detail" data-id="${safe(t.id)}">
      <span class="tb-icon" aria-hidden="true">${iconSvg(t.current.icon || (action?'checks':'clipboard-text'))}${seal(taskMark(t))}</span>
      <span><strong>${safe(t.current.description)}</strong><small>${safe(text)}${text?' · ':''}<span class="${action?'tb-urgent':''}">${safe(status)}</span></small>
      <span class="ib-sr">${safe(taskStatus(t))}</span></span>
      <span class="tb-avatar" aria-hidden="true">${t.assignee==='oba'?'Oba':safe(title(t.assignee)[0])}</span>
      <span class="ib-sr">Příjemce ${safe(title(t.assignee))}</span></button>`;
    if(!t.h || !t.actions.includes('mark'))return body;
    return `<div class="hh-row">${body}<button class="hh-check" data-action="quick" data-id="${safe(t.id)}" aria-label="Splnit · ${safe(t.current.description)}">✓</button></div>`;
  };
  return `<div class="tb-overview">
    <div class="tb-bar">
      ${tabs(f.waiting?'waiting':f.state==='completed'?'done':!f.state?'all':'')}
      ${tool('new','Nový úkol',mark('plus'),'primary')}
    </div>
    <div class="tb-bar tb-options">
      <button type="button" data-action="filters" class="tb-filter ${filtered?'tb-applied':''}" aria-haspopup="dialog">
      ${sliders}<span>${safe(f.query || groups[group])}${filtered?' · filtr':''}</span></button>
      <button type="button" data-action="challenges" class="ch-entry">${iconSvg('trophy')} Výzvy</button>
      ${tool('drafts','Koncepty',iconSvg('notebook'))}
      ${tool('categories','Kategorie','<svg aria-hidden="true" width="21" height="21"><use href="./v/151f5beb6fef/src/phosphor.svg#gear"/></svg>')}
    </div>
    ${view.sections.map(s=>`<h3 class="tb-group">${safe(s.label)}</h3><div class="tb-list">${s.rows.map(card).join('')}</div>`).join('')}
    ${!view.sections.length?`<p class="tb-empty">${filtered?'Žádný úkol neodpovídá výběru.':f.waiting?'Nic nečeká na tvoji reakci.':f.state?'Zatím žádné splněné úkoly.':'Žádné aktivní úkoly.'}</p>`:''}
    <div class="tb-row">${view.start?btn('prev','← Předchozí'):''}${view.more?btn('next','Další →'):''}</div>
  </div>`;
}
function filterPanel(root,cats,f,group,role) {
  const dialog=document.createElement('dialog');
  dialog.className='tb-filter-panel';
  dialog.setAttribute('aria-label','Zobrazení a filtry');
  const choices=(key,label,options,selected)=>`<fieldset><legend>${label}</legend><div class="tb-pills">
    ${Object.entries(options).map(([v,name])=>`<label><input type="radio" name="${key}" value="${safe(v)}" ${v===(selected||'')?'checked':''}>
      ${key==='side' && v?`<span class="tb-avatar">${safe(name[0])}</span>`:''}${safe(name)}</label>`).join('')}
    </div></fieldset>`;
  const dan=role.toLowerCase()==='daniel';
  dialog.innerHTML=`<div class="tb-row"><h2>Zobrazení a filtry</h2><button type="button" aria-label="Zavřít">×</button></div>
    <form data-form="filters">
    <input type="search" name="query" aria-label="Hledat" maxlength="150" value="${safe(f.query)}" placeholder="Hledat v zadání">
    ${choices('group','Seskupit podle',groups,group)}
    ${choices('side','Kdo plní',{'':'Všichni',received:dan?'Daniel':'Gabriela',sent:dan?'Gabriela':'Daniel'},f.side)}
    ${choices('state','Stav',{'':'Aktivní',waiting:'Čeká na mě',...states,any:'Všechny stavy'},f.waiting?'waiting':f.state)}
    ${choices('category','Kategorie',{'':'Všechny',...Object.fromEntries(cats.map(c=>[c.id,c.name+(c.active?'':' (archiv)')]))},f.category)}
    <div class="tb-row">${btn('all','Vymazat filtry')}<button class="primary">Použít</button></div></form>`;
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  root.append(dialog);
  attachSheet(dialog);
  dialog.showModal();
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
 ${dueDay(t)?`<p>Termín · ${safe(new Date(dueDay(t)).toLocaleDateString("cs-CZ",{timeZone:"Europe/Prague"}))}</p>`:""}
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
function editor(op, t) {
  return `${btn('detail', '← Zpět', 'tb-link', t.id)}
 <section><h2>${labels[op]}</h2>
 <p>Platná verze ${t.current.version} · ${safe(t.current.description)}</p>
 <form data-form="${op}">
 <label>Poznámka (nepovinná)<textarea name="note" rows="4" maxlength="2000"></textarea></label>
 <button class="primary">${labels[op]}</button></form></section>`;
}
function createTaskBoard(auth, onChange, browser, visitGoal) {
  const api = createTasks(auth.rpc),
    root = $('taskBoard');
  const rewards = createRewardBoard(auth, browser, onChange);
  const viewKey=()=> 'jr.task.group.'+auth.role;
  const remembered=new Map();
  function grouping(){
    let value=remembered.get(viewKey());
    try { value ??= localStorage.getItem(viewKey()); } catch {}
    return Object.hasOwn(groups,value)?value:'date';
  }
  let rows=[],house=[],available=false;
  async function householdList(key){
    try{
      const data=await auth.rpc('household',{p_action:'list',p_data:{}});
      if(key===serial){house=data.items;available=true;}
    }catch(e){
      if(e.code!=='PGRST202')throw e;
      if(key===serial){house=[];available=false;}
    }
  }
  async function householdWrite(action,h){
    if(action==='stop'&&!confirm('Ukončit opakování? Tento úkol zůstane v seznamu.'))return;
    if(action==='mark'&&h.mode==='joint'&&!confirm('Dokončili jste úkol společně?'))return;
    if(root.inert)return;
    const key=++serial,top=window.scrollY;
    root.inert=true;
    const data=action==='create'?h:{id:h.id,rev:h.rev};
    try{
      await auth.rpc('household',{p_action:action,p_data:data});
    }catch(e){
      if(key!==serial)return;
      root.inert=false;
      retry=()=>householdWrite(action,h);
      return message(e.reason||'Změnu se nepodařilo ověřit.',btn('reload','Načíst znovu')+btn('retry','Zkusit znovu'));
    }
    if(key!==serial)return;
    root.inert=false;
    if(action==='create')filters={};
    onChange();
    await load();
    if(serial!==key+1||retry)return;
    if(action!=='create')window.scrollTo(0,top);
    if(action==='mark'){
      const bar=document.createElement('div');
      bar.className='hh-toast';
      bar.setAttribute('role','status');
      bar.innerHTML=(h.review?'K potvrzení':h.mode==='each'&&!Object.keys(h.marks).length?'Splněno 1/2':'Splněno')+'<button>Zpět</button>';
      bar.querySelector('button').onclick=()=>householdWrite('undo',{id:h.id,rev:h.rev+1});
      root.append(bar);
      setTimeout(()=>bar.remove(),6500);
    }
  }
  async function overview(key) {
    const all=[];
    await householdList(key);
    if(key!==serial)return [];
    const request={...filters,state:filters.state==='any'?null:filters.state};
    for (;;) {
      const page=await api.list({...request,offset:all.length});
      if(key!==serial)return [];
      all.push(...page.items);
      if(!page.more)return all;
      if(!page.items.length)throw Error('Empty task page');
    }
  }
  function drawList() {
    const group=grouping();
    const view=taskView(rows,group,filters);
    filters.offset=view.start;
    paint(listPage(view,filters,group));
  }
  let cats = [],
    filters = {},
    task = null,
    screen = 'list',
    serial = 0,
    retry = null,
    dirty = false;
  let stopDay=()=>{};
  function clear() {
    stopDay();
    rewards.clear();
    serial++;
    root.hidden = true;
    root.inert = false;
    root.querySelector('dialog[open]')?.close();
    root.replaceChildren();
    cats = [];
    rows = []; house=[]; available=false;
    filters = {};
    task = null;
    screen = 'list';
    retry = null;
    dirty = false;
  }
  function paint(html) {
    stopDay();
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
  async function challenges(past=false,feedback=null,node=null){
    const key=++serial;
    screen=past?'challengeHistory':'challenges';
    task=null;
    paint('<section class="tb-overview ch-view"><p role="status">Načítám výzvy…</p></section>');
    try{
      const data=await auth.rpc('challenges',{p_action:'list',p_data:{}});
      if(key!==serial)return;
      if(data.sources?.tasks.some(t=>!t.name)){
        const names=(await api.categories()).items;
        if(key!==serial)return;
        for(const t of data.sources.tasks)t.name ||= names.find(x=>x.id===t.id)?.name || 'Kategorie';
      }
      async function write(action,d,history){
        if(key!==serial||root.inert)return;
        root.inert=true;
        try{
          const result=await auth.rpc('challenges',{p_action:action,p_data:d});
          if(result?.id!==d.id)throw Error();
          if(key===serial){
            if(d.signed)onChange();
            return challenges(history,{action,id:d.id,signed:d.signed});
          }
        }catch(e){
          if(key!==serial)return;
          const uncertain=!e.status||e.status>=500||e.status===408;
          retry=uncertain?()=>write(action,d,history):null;
          root.querySelector('.ch-view').inert=true;
          message(e.reason||'Zápis se nepodařilo ověřit.',(uncertain?btn('retry','Zkusit znovu'):'')+btn('reload','Obnovit'));
        }finally{if(!root.hidden)root.inert=false}
      }
      challengePage(root,data,auth.role,write,past,feedback,value=>{screen=value?'challengeHistory':'challenges'},visitGoal,node);
      stopDay=watchDay(root,data.day,()=>{if(key===serial&&!retry)challenges(screen==='challengeHistory')});
    }catch(e){
      if(key!==serial)return;
      paint('<div class="tb-row">'+btn('back','Běžné úkoly')+btn('reload','Obnovit')+'</div>');
      message(e.reason||'Výzvy se nepodařilo načíst.');
    }
  }
  async function load(id = null, mode = 'list') {
    const key = ++serial;
    screen = mode;
    task = id ? { id } : null;
    paint('<p role="status">Načítám úkoly…</p>');
    root.inert = false;
    try {
      const [categories, data] = await Promise.all([
        api.categories(),
        id ? api.get(id) : mode === 'list' ? overview(key) : null,
      ]);
      if (key !== serial) return;
      cats = categories.items;
      task = id ? data : null;
      if (!id && mode==='list') { rows=data.concat(householdRows(house,auth.role,cats,filters)); return drawList(); }
      paint(
        id
          ? detailPage(task)
          : categoryPage(cats),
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
  async function proposal(action) {
    const key = serial;
    const target = action === 'change' ? task : null;
    if (action !== 'drafts' && !cats.some((c) => c.active))
      return message('Nejdřív přidej nebo obnov kategorii.', btn('categories', 'Kategorie'));
    const flow = taskWorkflow(auth, api, browser, cats, target);
    const id = await (action === 'drafts'
      ? flow.browse('task')
      : flow.start('task', taskDraft(target, cats)));
    if (!id || key !== serial) return;
    onChange();
    await load(id, 'detail');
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
    showPage('showTasks');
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
  const refresh = () => canOpen() && (screen.startsWith('challenge') ? challenges(screen==='challengeHistory') : load(task?.id, screen));
  root.oninput = (e) => {
    if(e.target.closest('.hh-panel'))return;
    if (e.target.form?.dataset.form !== 'filters') dirty = true;
  };
  root.onsubmit = (e) => {
    e.preventDefault();
    if (root.inert || retry) return;
    const form = e.target,
      op = form.dataset.form,
      fields = Object.fromEntries(new FormData(form));
    if (op === 'filters') {
      remembered.set(viewKey(),fields.group);
      try { localStorage.setItem(viewKey(),fields.group); } catch {}
      form.closest('dialog').close();
      filters = {
        side: fields.side || null,
        state: fields.state==='waiting'?null:fields.state || null,
        category: fields.category || null,
        query: fields.query.trim(),
        waiting: fields.state==='waiting',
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
    if (a === 'challenges')return challenges();
    if (a === 'filters') return filterPanel(root,cats,filters,grouping(),auth.role);
    const local=rows.find(t=>t.h&&t.id===id);
    if(a==='quick'&&local)return householdWrite('mark',local.h);
    if(a==='detail'&&local)return householdDetail(root,local,householdWrite);
    if(a==='new'&&available&&cats.some(c=>c.active))return createHousehold(root,cats,house,householdWrite,()=>proposal('new'));
    if (a === 'detail') return load(id, 'detail');
    if (a === 'back') return load();
    if (a === 'categories') return load(null, 'categories');
    if (['all', 'waiting', 'done', 'prev', 'next'].includes(a)) {
      if (a === 'next' || a === 'prev') {
        filters.offset = Math.max(0, (filters.offset || 0) + (a === 'next' ? 30 : -30));
        return drawList();
      }
      filters = a === 'waiting' ? { waiting: true } : a === 'done' ? { state: 'completed' } : {};
      return load();
    }
    if (a === 'new' || a === 'drafts') return proposal(a);
    if (!task?.actions.includes(a)) return;
    if (a === 'change') return proposal(a);
    if (['report', 'return'].includes(a)) return paint(editor(a, task));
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
  return { open, canOpen, clear, refresh, reward: rewards.open,
    forGoal(node) {
      if (!canOpen()) return;
      showPage('showTasks');
      return challenges(false,null,node);
    },
    refreshAfterDecision(id) {
      if (root.querySelector('dialog[open]') || root.hidden || dirty || retry || root.inert || root.querySelector('form:not([data-form="filters"])')) return;
      if (screen.startsWith('challenge')) {
        void challenges(screen === 'challengeHistory');
        return;
      }
      if (screen === 'list' || (screen === 'detail' && task?.id === id)) void load(task?.id, screen);
    },
    refreshList() {
      if(screen.startsWith('challenge')&&!root.querySelector('dialog[open]')&&!root.inert&&!retry){
        challenges(screen==='challengeHistory');return true;
      }
      if (root.querySelector('dialog[open]') || screen !== 'list' || task || dirty || retry || root.inert || !root.querySelector('.tb-tabs')) return false;
      load();
      return true;
    },
    async resume(row) {
      const result = await taskWorkflow(auth, api, browser, [], null).resume(row);
      if (result) {
        onChange();
        if (!root.hidden) await refresh();
      }
    },
  };
}
