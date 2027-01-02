import { draftRefLabels } from './draft-differences.js';
import { draftBody } from './drafts.js';
import { bookingSource } from './booking-draft.js';
import { parseOffer } from './offer-draft.js';
import { readSeries } from './series-draft.js';
import { readSeriesCollision } from './series-collision-draft.js';

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const requireMatch = ok => { if (!ok) throw new Error('incompatible_drafts'); };
const fixed = values => requireMatch(values.every(v => same(v,values[0])));
const text = values => values.flat().filter(Boolean).join(' · ') || 'Nevyplněno';
const time = values => values.map(v => v?.replace('T',' ') || 'Nevyplněno').join(' – ');
const interval = ['date','startTime','until','endTime'];

// Keep complete intervals, selections and their free-text details together.
// Only draft data is combined. No calendar action is generated here.
export function calendarMerge(kind, base, local, account, ref = draftRefLabels()) {
  requireMatch(base && ['offer','booking','series','merge','replacement'].includes(kind));
  const bodies = [base,local,account].map(b => draftBody(b.step,b));
  const fields = bodies.map(b => b.fields);
  const out = structuredClone(bodies[2]);
  const changes = [], apply = [];
  function group(label, [before,left,right], write, format = text) {
    if (same(left,right)) return;
    const conflict = !same(left,before) && !same(right,before);
    const field = {label, before:format(before), local:format(left), current:format(right),
      selectable:true, conflict, take:conflict ? undefined : same(before,right)};
    changes.push(field);
    apply.push(() => {
      requireMatch(typeof field.take === 'boolean');
      write(structuredClone(field.take ? left : right));
    });
  }
  function keys(objects, target, names, label, format) {
    group(label,objects.map(o => names.map(k => o[k])),values =>
      names.forEach((k,i) => { target[k] = values[i]; }),format);
  }
  const activities = ids => ids.map(x => ref('activity',x.replace(/^activity:/,''))).join(', ') || 'Žádné';
  const ideasText = ids => ids.map(x => {
    const [id,rev] = x.replace(/^idea:/,'').split(':');
    return ref('idea',id) + (rev && /^\d+$/.test(rev) ? ' · verze ' + rev : '');
  }).join(', ') || 'Žádné';
  fixed(fields.map(f => f.mode));
  if (kind !== 'offer') fixed(bodies.map(b => b.refs));
  if (kind === 'offer' || kind === 'booking') {
    keys(fields,out.fields,interval,'Celý termín',([d,a,e,b]) => time([d+'T'+a,e+'T'+b]));
    // UTC bounds are derived from the same complete interval.
    apply.push(() => {
      const match = bodies.find(b => interval.every(k => b.fields[k] === out.fields[k]));
      for (const k of ['start','end']) {
        if (match[k]) out[k] = match[k];
        else delete out[k];
      }
    });
  }
  if (kind === 'offer') {
    const ranges = bodies.map(parseOffer);
    const extra=['note','rule','frequency','count'];
    group('Možnosti nabídky',bodies.map(b=>[...extra.map(k=>b.fields[k]??null),b.answers||[]]),values=>{
      extra.forEach((k,i)=>{if(values[i]===null)delete out.fields[k];else out.fields[k]=values[i];});
      out.answers=values[4];
    });
    requireMatch(new Set(ranges.flatMap(r => r.activities.map(a => a.rev))).size <= 1);
    const refs = structuredClone(ranges[2]);
    for (const [key,label] of [['activities','Aktivity'],['ideas','Nápady']]) {
      group(label,ranges.map(r => r[key]),v => { refs[key]=v; },
        list => list.map(r => ref(r.type,r.id) + ' · verze ' + r.rev).join(', ') || 'Žádné');
    }
    apply.push(() => { out.refs = [...refs.activities,...refs.ideas]; });
  } else if (kind === 'booking') {
    bodies.forEach(bookingSource);
    fixed(fields.map(f => [f.rule,f.branch]));
    keys(fields,out.fields,['place','note'],'Místo');
    const choices = bodies.map(({fields:f,answers}) => {
      const map = new Map();
      for (let i=f.count;i<answers.length;i+=2) {
        requireMatch(!map.has(answers[i]) && [null,'skip','include'].includes(answers[i+1]));
        map.set(answers[i],answers[i+1]);
      }
      return map;
    });
    fixed(choices.map(m => [...m.keys()].sort()));
    const decisions = new Map(choices[2]);
    let activities = out.answers.slice(0,out.fields.count);
    group('Aktivity',bodies.map(b => [b.answers.slice(0,b.fields.count),b.fields.description]),
      ([ids,desc]) => { activities=ids; out.fields.description=desc; });
    for (const id of choices[1].keys()) {
      group(ref('idea',id),choices.map(m => m.get(id)),v => decisions.set(id,v),
        v => v === 'include' ? 'Zahrnout' : v === 'skip' ? 'Vynechat' : 'Bez rozhodnutí');
    }
    apply.push(() => {
      out.fields.count=activities.length;
      out.answers=[...activities,...[...decisions].flat()];
    });
  } else if (kind === 'series') {
    bodies.forEach(b => readSeries(b,b.refs));
    fixed(fields.map(f => [f.scope,f.branch,f.rule,f.frequency,f.interval,f.count,f.history.length]));
    if (out.fields.mode === 'new') {
      // Generated rows have no persistent IDs. A new seed changes what each position means.
      if (out.answers.length) fixed(fields.map(f => [f.startTime,f.endTime,f.place]));
      keys(fields,out.fields,['startTime','endTime'],'Čas série',time);
      keys(fields,out.fields,['place'],'Místo série');
    }
    for (let i=0;i<out.answers.length;i+=3) {
      const label='Výskyt č. '+(i/3+1);
      const answers=bodies.map(b => b.answers);
      keys(answers,out.answers,[i,i+1],label+' · čas',time);
      keys(answers,out.answers,[i+2],label+' · místo');
    }
    out.fields.history = [...out.fields.history].map((flag,i) =>
      flag === '1' || fields[1].history[i] === '1' ? '1' : '0').join('');
  } else {
    fixed(fields.map(f => [f.scope,f.category,f.branch,f.history,f.rule,...interval.map(k => f[k])]));
    if (out.fields.scope === 'series_collision') {
      const lists = bodies.map(body => readSeriesCollision({kind,body}).rows);
      fixed(lists.map(rows => rows.map(r => [r.id,r.rev,r.baseline,r.join,r.extra])));
      const result = structuredClone(lists[2]);
      result.forEach((target,i) => {
        const rows=lists.map(list => list[i]);
        const label=ref('slot',target.id)+' · ';
        if (target.join) { fixed(rows); return; }
        keys(rows,target,['start','end'],label+'čas',time);
        keys(rows,target,['place','where'],label+'místo');
        keys(rows,target,['ids','custom'],label+'aktivity',([ids,custom]) => text([activities(ids),custom]));
        keys(rows,target,['ideas'],label+'nápady',([ids]) => ideasText(ids));
      });
      apply.push(() => { out.answers=result.map(r => JSON.stringify(r)); });
    } else {
      bodies.forEach(parseOffer);
      requireMatch(kind === 'merge' ? ['offer_merge','booking_merge'].includes(out.fields.scope) :
        out.fields.scope === 'alternative');
      const fixedAnswers = b => b.answers.filter(x => !x.startsWith('activity:') && !x.startsWith('idea:'));
      fixed(bodies.map(fixedAnswers));
      keys(fields,out.fields,['name','title'],'Výsledný čas',time);
      keys(fields,out.fields,['place','note'],'Místo');
      const selected = (b,key) => b.answers.filter(x => x.startsWith(key+':'));
      let ids=selected(out,'activity'), ideas=selected(out,'idea');
      group('Aktivity',bodies.map(b => [selected(b,'activity'),b.fields.description]),
        ([next,desc]) => { ids=next; out.fields.description=desc; },
        ([items,desc]) => text([activities(items),desc]));
      group('Nápady',bodies.map(b => selected(b,'idea')),v => { ideas=v; },ideasText);
      apply.push(() => { out.answers=[...fixedAnswers(out),...ids,...ideas]; });
    }
  }
  requireMatch(changes.length);
  return { merge:true, sections:[{title:'Výběr pro novou kopii',fields:changes}], build() {
    apply.forEach(fn => fn());
    return draftBody(out.step,out);
  } };
}
