import { periodText, validPeriod } from './calendar-transfer.js';
import { wall } from './time.js';
import { offerBody } from './offer-draft.js';

export const sourceKey = x => [x.kind, x.id, x.rev?.offer, x.rev?.change, x.rev?.content, x.rev?.rev, x.occurrence_rev,
  x.start, x.end, x.state].join('|');

export function collisionBody(range, offered, version, ideas, mode, booking, sources, result, ids) {
  const body = offerBody(range, offered, version, ideas);
  Object.assign(body.fields, {
    scope: mode, category: booking?.id ?? '', place: result.place, note: result.where,
    description: result.custom, name: result.start, title: result.end,
  });
  body.answers = [
    ...sources.map(x => 'source:' + sourceKey(x)),
    ...ids.map(id => 'checked:' + id),
    ...result.ids.map(id => 'activity:' + id),
    ...result.ideas.map(key => 'idea:' + key),
  ];
  return body;
}

function unpack(saved) {
  const { fields, answers } = saved.body;
  if (!Array.isArray(answers) || !answers.every(x => typeof x === 'string') ||
      !(saved.kind === 'merge' ? ['offer_merge','booking_merge'] : ['alternative']).includes(fields.scope))
    throw new Error('invalid_draft');
  const get = prefix => answers.filter(x => x.startsWith(prefix)).map(x => x.slice(prefix.length));
  return { old: get('source:'), data: {
    mode: fields.scope, booking: fields.category, selected: get('checked:'),
    start: fields.name, end: fields.title, place: fields.place, where: fields.note,
    custom: fields.description, ids: get('activity:'), ideas: get('idea:'),
  } };
}

export function parseCollision(saved, sources) {
  const { old, data } = unpack(saved);
  const keys = new Set(sources.map(sourceKey));
  if (keys.size !== old.length || new Set(old).size !== old.length || old.some(key => !keys.has(key)))
    throw { changed: true, reason: 'Termíny se mezitím změnily. Koncept zůstává uložený. Zkontroluj aktuální překryvy.' };
  return data;
}

const period = x => [x.start, x.end].map(t => wall(t).replace(' ', 'T'));
const identity = x => x.kind + ':' + x.id;

export function overlapChanges(old, sources) {
  if (!Array.isArray(old) || old.some(key => typeof key !== 'string')) throw new Error('invalid_draft');
  const prior = new Map();
  for (const key of old) {
    const parts = key.split('|');
    const [kind,id,,,,,,start,end,state] = parts;
    const x = {kind,id,start,end,state,key};
    if (parts.length !== 10 || !id || prior.has(identity(x)) || ![start,end].every(t => Number.isFinite(Date.parse(t))))
      throw new Error('invalid_draft');
    prior.set(identity(x), x);
  }
  const live = new Map(sources.map(x => [identity(x), x]));
  const sections = [];
  for (const key of new Set([...prior.keys(), ...live.keys()])) {
    const a = prior.get(key), b = live.get(key);
    if (a && b && a.key === sourceKey(b)) continue;
    const label = { offer:'Nabídka', booking:'Rezervace', plan:'Plán' }[(a || b).kind] || 'Termín';
    const state = x => ({open:'volná', confirmed:'potvrzeno', suspended:'pozastaveno',
      past:'minulost', protected:'chráněno', blocked:'blokováno'}[x.state] || x.state);
    const describe = x => periodText(period(x)) + ' · ' + state(x);
    sections.push({ title: label + (a && b ? ' · změna' : a ? ' · mimo překryv' : ' · nový překryv'),
      note: a && b && describe(a) === describe(b)
        ? describe(b) + '. Změnila se verze termínu. Čas a stav zůstaly stejné.'
        : 'Původně: ' + (a ? describe(a) : 'bez překryvu') + '. Teď: ' +
        (b ? describe(b) : 'mimo výběr') + '.' });
  }
  return { sections, prior };
}

export function compareCollision(saved, sources, items, pool) {
  const { old, data } = unpack(saved);
  const { sections, prior } = overlapChanges(old, sources);
  const relevant = sources.filter(x => x.hits.includes(1) && prior.has(identity(x)) &&
    Date.parse(x.start) > Date.now() && !x.series && (
      data.mode === 'offer_merge' ? x.kind === 'offer' && x.state === 'open' &&
        (!data.selected.length || data.selected.includes(x.id)) :
      x.state === 'confirmed' && (data.mode === 'booking_merge' ?
        x.kind === 'booking' && x.id === data.booking : ['booking','plan'].includes(x.kind))));
  if (!relevant.length || sources.some(x => x.series && x.hits.includes(1)))
    throw { reason: 'Původní překryv už není dostupný nebo patří do série. Koncept zůstává uložený.' };
  const ids = data.ids.filter(id => items.some(i => i.active && i.id === id));
  const custom = items.some(i => i.active && i.custom) ? data.custom : '';
  if (ids.length !== data.ids.length || custom !== data.custom)
    sections.push({title:'Aktivity výsledku', note:'Nedostupné aktivity se nepřenesou. Zkontroluj výběr v editoru.'});

  const local = [data.start, data.end];
  const target = relevant.length === 1 ? relevant[0] : null;
  const before = target && period(prior.get(identity(target)));
  const current = target && period(target);
  const fields = [];
  if (target && String(before) !== String(current) && String(local) !== String(current) && validPeriod(current)) {
    fields.push({ label:'Čas výsledku', before:periodText(before), current:periodText(current),
      local:periodText(local), conflict:true, selectable:true });
  }
  const ideas = new Set(pool.map(i => i.id + ':' + (i.version ?? i.content_rev)));
  const retained = data.ideas.filter(key => ideas.has(key));
  sections.push({title:'Výsledek z konceptu', fields,
    note: periodText(local) + ' · ' + (data.place === 'Jiné' ? data.where : data.place || 'bez místa') +
      (data.mode === 'offer_merge' ? '. Nabídky ke sloučení vyber znovu.' : '') +
      (retained.length !== data.ideas.length ? ' Změněné nebo nedostupné nápady se nepřenesou.' : '')});
  return { sections, build() {
    const [name,title] = fields.length && !fields[0].take ? current : local;
    return { ...saved.body, fields:{ ...saved.body.fields, name, title, description:custom },
      answers:[...sources.map(x => 'source:' + sourceKey(x)), ...ids.map(id => 'activity:' + id),
        ...retained.map(key => 'idea:' + key)] };
  } };
}
