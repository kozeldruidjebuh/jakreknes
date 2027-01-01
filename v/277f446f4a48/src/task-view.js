import { title } from './ui.js';

const prague = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Prague', year:'numeric', month:'2-digit', day:'2-digit' });
export function dayKey(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : prague.format(d);
}
export const dueDay = t => dayKey(t.current.due_on || t.current.due_at);
export const groups = { date:'Termín', person:'Osoba', category:'Kategorie' };
export const needsDecision = t => t.actions.some(a=>['accept','ack','approve','confirm'].includes(a));
export function taskView(rows, group, {state, waiting, offset=0}, now=new Date()) {
  const today=dayKey(now);
  const buckets=['Po termínu','Dnes','Nadcházející','Bez termínu'];
  const sorted=rows.filter(t=>state || waiting || !['completed','declined','cancelled'].includes(t.state) || needsDecision(t))
    .map(t=>{
      const day=dueDay(t);
      const rank=!day?3:day<today?0:day===today?1:2;
      const label=group==='category'?t.current.name:group==='person'?title(t.assignee):buckets[rank];
      return { t,day,rank,label };
    }).sort((a,b)=>
      (group==='date'?0:a.label.localeCompare(b.label,'cs')) ||
      a.rank-b.rank || Number(needsDecision(b.t))-Number(needsDecision(a.t)) ||
      a.day.localeCompare(b.day));
  const start=Math.min(offset,Math.max(0,Math.floor((sorted.length-1)/30)*30));
  const sections=[];
  for(const row of sorted.slice(start,start+30)){
    if(sections.at(-1)?.label!==row.label) sections.push({label:row.label,rows:[]});
    sections.at(-1).rows.push(row);
  }
  return {sections,start,more:start+30<sorted.length};
}
export function dueLabel(day) {
  return day ? new Date(day).toLocaleDateString('cs-CZ',{timeZone:'Europe/Prague',day:'numeric',month:'numeric'}) : '';
}
