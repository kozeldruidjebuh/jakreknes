import { compareValue, originalValues, periodText, validPeriod } from './calendar-transfer.js';
import { draftBody } from './drafts.js';

export function seriesBody(rule, draft, catalog, idea, changed, index) {
  const rows = draft?.rows ?? [];
  const editing = draft?.mode === 'edit';
  const fields = editing ? { mode: 'edit', scope: draft.scope, branch: draft.anchor } : {
    mode: 'new', frequency: rule.unit, interval: rule.step, count: rule.count,
    startTime: rule.start, endTime: rule.end, place: rule.place,
  };
  if (editing) fields.rule = JSON.stringify(draft.source.map(r => [r.start, r.end, r.place]));
  fields.history = rows.map((r,i) => changed.has(i) || r.issue ? '1' : '0').join('');
  const refs = editing ? draft.source.map(({ id, rev }) => ({ type: 'slot', id, rev })) : [
    { type: 'activity', id: rule.activity, rev: catalog.version },
    ...(idea ? [{ type: 'idea', id: idea.id, rev: idea.rev }] : []),
  ];
  return draftBody(rows.length ? index + 1 : 0, {
    fields, refs, answers: rows.flatMap(r => [r.start, r.end, r.place]),
  });
}

export function readSeries(body, source) {
  const { fields: f, step, refs, answers } = draftBody(body.step, body);
  const invalid = () => { throw new Error('invalid_draft'); };
  const stale = () => { throw new Error('changed_series'); };
  if (!refs?.length || !answers || answers.length % 3 || answers.length > 156 ||
      answers.some(x => typeof x !== 'string') || typeof f.history !== 'string' ||
      !/^[01]*$/.test(f.history) || f.history.length * 3 !== answers.length ||
      step > f.history.length || (!step && answers.length)) invalid();
  const changed = new Set();
  const rows = Array.from(f.history, (flag,i) => {
    if (flag === '1') changed.add(i);
    const [start,end,place] = answers.slice(i*3,i*3+3);
    return { start,end,place };
  });
  const state = { changed, index: Math.max(0, step-1) };
  if (f.mode === 'edit') {
    if (!step || refs.length !== rows.length || !['one','following','future'].includes(f.scope) ||
        !refs.some(r => r.id === f.branch)) invalid();
    if (source) {
      if (source.length !== refs.length || refs.some((r,i) => r.type !== 'slot' ||
          source[i].id !== r.id || source[i].rev !== r.rev)) stale();
    } else stale();
    return { ...state, draft: { mode: 'edit', scope: f.scope, anchor: f.branch, source, rows } };
  }
  if (f.mode !== 'new' || !['week','day','month'].includes(f.frequency) ||
      refs[0].type !== 'activity' || refs.length > 2 || (refs[1] && refs[1].type !== 'idea') ||
      [f.interval,f.count,f.startTime,f.endTime,f.place].some(v => typeof v !== 'string') ||
      (step && (rows.length < 2 || rows.length !== +f.count))) invalid();
  const rule = { activity: refs[0].id, unit: f.frequency, step: f.interval, count: f.count,
    start: f.startTime, end: f.endTime, place: f.place };
  return { ...state, rule, ideaRef: refs[1], rows };
}

export function parseSeries(body, catalog, source) {
  const state = readSeries(body, source);
  if (state.rule && (catalog.version !== body.refs[0].rev ||
      !catalog.items.some(i => i.id === state.rule.activity && i.active && !i.custom)))
    throw new Error('changed_series');
  return state;
}

export function compareSeries(body, source) {
  if (!source?.length || !source.some(x => x.id === body.fields.branch) ||
      new Set(source.map(x => x.id)).size !== source.length) throw new Error('changed_series');
  const { draft, index } = parseSeries(body, null, body.refs);
  const base = originalValues(body.fields);
  if (base !== null && (!Array.isArray(base) || base.length !== body.refs.length ||
      base.some(row => !Array.isArray(row) || row.length !== 3 || row.some(x => typeof x !== 'string'))))
    throw new Error('invalid_draft');
  const prior = new Map(body.refs.map((ref,i) => [ref.id, i]));
  if (prior.size !== body.refs.length) throw new Error('invalid_draft');
  const sections = [];
  const values = source.map(row => {
    const i = prior.get(row.id);
    const title = 'Výskyt ' + row.number;
    const now = [row.start,row.end];
    if (i === undefined) {
      sections.push({ title, note: 'Nový výskyt zůstane beze změny. ' + periodText(now) + ' · ' + row.place });
      return () => ({ start: row.start, end: row.end, place: row.place });
    }
    const local = draft.rows[i];
    const old = base?.[i] ?? (body.refs[i].rev === row.rev ? [...now,row.place] : null);
    const time = [local.start,local.end];
    const interval = compareValue('Čas', old?.slice(0,2), now, time, periodText, validPeriod(time));
    const place = compareValue('Místo', old?.[2], row.place, local.place, String, !!local.place.trim());
    if (row.rev !== body.refs[i].rev || interval.selectable || place.selectable || interval.invalid || place.invalid)
      sections.push({ title, fields: [interval,place] });
    return () => {
      const [start,end] = interval.take ? time : now;
      return { start, end, place: place.take ? local.place : row.place };
    };
  });
  for (const [id,i] of prior) if (!source.some(x => x.id === id)) {
    const row = draft.rows[i];
    sections.push({ title: 'Mimo aktuální rozsah', note: periodText([row.start,row.end]) +
      ' · ' + row.place + '. Tento výskyt se nepřenese.' });
  }
  return { sections, build() {
    const rows = values.map(read => read());
    const changed = new Set();
    rows.forEach((row,i) => {
      if (['start','end','place'].some(k => row[k] !== source[i][k])) changed.add(i);
    });
    const pos = source.findIndex(r => r.id === body.refs[index].id);
    return seriesBody(null, { ...draft, source, rows }, null, null, changed, Math.max(0,pos));
  } };
}
