import { compareValue, periodText, validPeriod } from './calendar-transfer.js';
import { overlapChanges, sourceKey } from './collision-draft.js';
import { offerBody } from './offer-draft.js';

const invalid = () => { throw new Error('invalid_draft'); };
const stale = () => { throw { reason: 'Rozsah nebo verze výskytů se změnily. Koncept zůstává uložený.' }; };

export function seriesCollisionBody(range, offered, version, ideas, sources, mode, scopes, rows) {
  const body = offerBody(range, offered, version, ideas);
  Object.assign(body.fields, {
    scope: 'series_collision', branch: mode,
    rule: JSON.stringify(scopes.map(({ anchor, mode }) => ({ anchor, mode }))),
    history: JSON.stringify(sources.map(sourceKey).sort()),
  });
  // Only form values and version references, never the full preview or the source bodies.
  body.answers = rows.map(({ id, rev, baseline, join, start, end, place, where, custom, ids, ideas, extra }) =>
    JSON.stringify({ id, rev, baseline, join, start, end, place, where, custom, ids, ideas,
      extra: extra.map(({ kind, id, signature }) => ({ kind, id, signature })) }));
  return body;
}

export function parseSeriesCollision(saved, sources) {
  const state = readSeriesCollision(saved);
  if (saved.body.fields.history !== JSON.stringify(sources.map(sourceKey).sort())) stale();
  return state;
}

export function readSeriesCollision(saved) {
  const { fields, answers } = saved.body;
  const mode = fields.branch;
  if (fields.scope !== 'series_collision' ||
      !((mode === 'merge' && saved.kind === 'merge') ||
        (mode === 'alternative' && saved.kind === 'replacement')) ||
      !Array.isArray(answers) || !answers.length) invalid();

  let scopes, rows;
  try {
    scopes = JSON.parse(fields.rule);
    rows = answers.map(x => JSON.parse(x));
  } catch { invalid(); }
  if (!Array.isArray(scopes) || !scopes.length || scopes.some(s => !s ||
      !['one','following','future'].includes(s.mode) || typeof s.anchor !== 'string')) invalid();
  const ids = new Set(rows.map(r => r?.id));
  if (ids.size !== rows.length || rows.some(r => !r || !Number.isSafeInteger(r.rev) ||
      [r.id,r.join,r.start,r.end,r.place,r.where,r.custom].some(x => typeof x !== 'string') ||
      (r.baseline !== undefined && (!Array.isArray(r.baseline) || r.baseline.length !== 3 ||
        r.baseline.some(x => typeof x !== 'string'))) ||
      (r.join && (r.join === r.id || !ids.has(r.join))) ||
      [r.ids,r.ideas].some(list => !Array.isArray(list) || list.some(x => typeof x !== 'string')) ||
      !Array.isArray(r.extra) || r.extra.some(x => !x || typeof x.signature !== 'string'))) invalid();
  return { mode, scopes, rows };
}

export function matchOccurrences(rows, all) {
  const byId = new Map(rows.map(r => [r.id, r]));
  if (byId.size !== all.length || new Set(all.map(x => x.id)).size !== all.length ||
      all.some(x => byId.get(x.id)?.rev !== x.rev)) stale();
  return all.map(x => byId.get(x.id));
}

export const baseline = x => [x.start, x.end, x.place || ''];

export function compareSeriesCollision(saved, sources, all, items, pool) {
  const { rows, scopes } = readSeriesCollision(saved);
  const old = new Map(rows.map(r => [r.id, r]));
  const live = new Set(all.map(x => x.id));
  if (live.size !== all.length || scopes.some(s => !live.has(s.anchor) || !old.has(s.anchor))) stale();
  const { sections } = overlapChanges(JSON.parse(saved.body.fields.history), sources);
  const ideas = new Set([...pool, ...all.flatMap(x => x.body.ideas || [])]
    .map(i => i.id + ':' + (i.version ?? i.content_rev)));
  const active = new Set(items.filter(i => i.active).map(i => i.id));
  sections.push({ title:'Rozsah série', note:'Spojení výskytů a další připojené termíny vyber znovu.' });
  for (const r of rows) {
    if (!live.has(r.id)) sections.push({title:'Mimo aktuální rozsah',
      note:periodText(r.baseline || [r.start,r.end]) + '. Tento výskyt se nepřenese.'});
  }
  const builders = all.map(x => {
    const row = old.get(x.id);
    const base = {id:x.id, rev:x.rev, baseline:baseline(x), join:'', extra:[]};
    const current = [x.start,x.end];
    const title = 'Výskyt č. ' + x.number + ' · ' + periodText(current);
    if (!row) {
      sections.push({title, note:'Nový výskyt. Výsledek vyplň v editoru.'});
      return () => ({...base, start:'', end:'', place:'', where:'', custom:'', ids:[], ideas:[]});
    }
    const ids = row.ids.filter(id => active.has(id));
    const retained = row.ideas.filter(key => ideas.has(key));
    const custom = items.some(i => i.active && i.custom) ? row.custom : '';
    const removed = ids.length !== row.ids.length || retained.length !== row.ideas.length || custom !== row.custom;
    const before = row.baseline || (row.rev === x.rev ? baseline(x) : null);
    const local = [row.start,row.end];
    const time = compareValue('Čas výsledku', before?.slice(0,2), current, local, periodText, validPeriod(local));
    const place = row.place === 'Jiné' ? row.where : row.place;
    const location = compareValue('Místo', before?.[2], x.place || '', place, value => value);
    const changed = row.rev !== x.rev || !before || JSON.stringify(before) !== JSON.stringify(base.baseline);
    if (changed || removed || row.join || row.extra.length) {
      sections.push({title, fields:changed ? [time,location] : [],
        note:[removed && 'Nedostupné aktivity nebo nápady se nepřenesou.',
          row.join && 'Výskyt bude samostatný.', row.extra.length && 'Připojené termíny byly odebrány.']
          .filter(Boolean).join(' ')});
    }
    return () => {
      const result = {...row, ...base, ids, ideas:retained, custom};
      if (changed && !time.take) [result.start,result.end] = current;
      if (changed && !location.take) {
        const other = x.place && !['Braník','Vršovice'].includes(x.place);
        result.place = other ? 'Jiné' : x.place || '';
        result.where = other ? x.place : '';
      }
      return result;
    };
  });
  return {sections, build: () => ({...saved.body,
    fields:{...saved.body.fields, history:JSON.stringify(sources.map(sourceKey).sort())},
    answers:builders.map(build => JSON.stringify(build()))})};
}
