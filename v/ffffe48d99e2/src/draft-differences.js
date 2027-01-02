import { wall } from './time.js';
import { readSeriesCollision } from './series-collision-draft.js';

const labels = {
  title:'Název', kind:'Šablona', usage:'Použití', icon:'Ikona', memo:'Soukromá poznámka',
  date:'Datum začátku', until:'Datum konce', startTime:'Začátek', endTime:'Konec',
  place:'Místo', note:'Jiné místo', description:'Vlastní aktivita', scope:'Rozsah',
  frequency:'Opakování', interval:'Interval', count:'Počet výskytů', mode:'Typ návrhu',
};
const values = {
  usage:{once:'Jednorázově',repeat:'Opakovaně',regular:'Pravidelně'},
  frequency:{week:'Týdně',day:'Denně',month:'Měsíčně'},
  scope:{one:'Jeden výskyt',following:'Od výskytu',future:'Všechny budoucí',offer_merge:'Sloučení nabídek',
    booking_merge:'Sloučení s rezervací',alternative:'Alternativa',series_collision:'Překryv série'},
  mode:{new:'Nová série',edit:'Úprava série',catalog:'Nabídka',reservation:'Rezervace'},
};
const types = {task:'Úkol',tree:'Strom',goal:'Cíl',category:'Kategorie',format:'Typ nápadu',gift:'Dárek',activity:'Aktivita',idea:'Nápad',list:'Seznam',personal_list:'Soukromý seznam',
  offer:'Nabídka',slot:'Výskyt',booking:'Rezervace',plan:'Plán',revision:'Verze nabídky',snapshot:'Podklad'};
const dateText = value => String(value).replace(/^(\d{4})-(\d\d)-(\d\d)(?:T|$)/, '$3. $2. $1 ').trim();
const timeKeys = ['date','until','startTime','endTime'];
const empty = 'Nevyplněno';

// Use one numbering scheme across all three snapshots. Never show storage IDs,
// serialized row history, source signatures or the underlying private records.
export function draftRefLabels() {
  const numbers = new Map();
  return function ref(type,id) {
    if (!numbers.has(type)) numbers.set(type,new Map());
    const ids = numbers.get(type);
    if (!ids.has(id)) ids.set(id,ids.size + 1);
    return (types[type] || 'Položka') + ' č. ' + ids.get(id);
  };
}

export function draftDifferences(kind, local, account, base, ref = draftRefLabels()) {
  function project(body) {
    const {fields:f, refs = [], answers = []} = body;
    const rows = new Map();
    const put = (label, value) => rows.set(label, value == null || value === '' ? empty : String(value));
    if (kind === 'task') {
      put('Zadání',f.description);
      put('Podmínky splnění',f.conditions);
      put('Typ zadání',f.mode === 'change' ? 'Změna úkolu' : 'Nový úkol');
      for (const r of refs) put(ref(r.type,r.id),'Verze ' + r.rev);
      return rows;
    }
    if (kind === 'tree' || kind === 'goal') {
      const [tree, rev, node, x, y, ...parents] = answers;
      if (kind === 'tree') {
        put('Název stromu',f.name);
        put('Vlastnictví',f.scope === 'personal' ? 'Osobní' : 'Společný');
        put('Schéma',f.branch === 'map' ? 'Herní mapa' : f.branch === 'rpg' ? 'RPG strom' : '');
        if (f.rule) put('Šablona',ref('template',f.rule) + ' · verze ' + f.count);
      } else {
        put('Strom',ref('tree',tree) + ' · verze ' + rev);
        if (node) put('Cíl',ref('goal',node));
        if (x != null) put('Umístění',[x,y].join(', '));
        if (f.mode !== 'links') {
          put('Název',f.title);
          put('Popis podmínky',f.description);
          put('Ikona',f.icon);
        }
        if (f.mode === 'add') put('Větev',f.branch === 'side' ? 'Vedlejší' : 'Hlavní');
        if (f.mode !== 'edit') {
          put('Předchozí cíle',parents.map(id => ref('goal',id)).join(', '));
          if (parents.length > 1) put('Odemknutí',f.gate === 'any' ? 'Alespoň jeden' : 'Všechny');
        }
      }
      if (f.kind) put('Podmínka',f.kind);
      if (f.kind && f.kind !== 'manual') {
        if (kind === 'goal') {
          put('Počet',f.count);
          put('Účastník',f.participants);
        }
        put('Období',f.history === 'all' ? 'Včetně historie' : f.history === 'after' ? 'Od odemknutí' : '');
        for (const r of refs) if (!['goal','tree'].includes(r.type))
          put('Zdroj',ref(r.type,r.id) + ' · verze ' + r.rev);
      }
      return rows;
    }
    if (kind === 'gift') {
      const [id, rev, active, idea, version] = answers;
      put('Dárek',ref('gift',id));
      put('Verze dárku',rev || 'Nový dárek');
      put('Dostupnost',active ? 'Aktivní' : 'Neaktivní');
      put('Ikona',f.icon);
      put('Zdroj',f.mode === 'idea' ? 'Společný nápad' : 'Vlastní dárek');
      if (f.mode === 'idea') {
        if (idea) put('Nápad',ref('idea',idea) + ' · verze ' + version);
      } else {
        put('Název',f.title);
        put('Poznámka',f.note);
      }
      return rows;
    }
    const collision = kind === 'merge' || kind === 'replacement';
    for (const [key,label] of Object.entries(labels)) {
      if (!Object.hasOwn(f,key) || (kind === 'booking' && key === 'count') || (collision && key === 'title')) continue;
      const value = f[key];
      put(label, timeKeys.includes(key) ? dateText(value || '') :
        values[key] && Object.hasOwn(values[key], value) ? values[key][value] : value);
    }
    for (const r of refs) {
      const label = ref(r.type,r.id);
      put(label, typeof r.rev === 'number' ? 'Verze ' + r.rev : ref('revision',r.rev));
    }
    function occurrence(label,start,end,place) {
      put(label + ' · začátek',dateText(start));
      put(label + ' · konec',dateText(end));
      put(label + ' · místo',place);
    }
    function selection(prefix,ids,ideas) {
      for (const id of ids) put(prefix + ref('activity',id),'Vybráno');
      for (const key of ideas) {
        const [id,rev] = key.split(':');
        put(prefix + ref('idea',id),rev && /^\d+$/.test(rev) ? 'Verze ' + rev : 'Vybráno');
      }
    }
    function source(signature,prefix = 'Překryv · ') {
      const parts = signature.split('|');
      const [type,id,,,,,,start,end,state] = parts;
      if (parts.length !== 10 || !['booking','offer','plan'].includes(type) ||
          ![start,end].every(t => Number.isFinite(Date.parse(t)))) throw new Error('invalid_draft');
      const label = prefix + ref(type,id);
      const states = {confirmed:'Potvrzeno',open:'Dostupná nabídka',protected:'Chráněno',
        blocked:'Blokováno',past:'Minulost',suspended:'Pozastaveno'};
      const stamp = t => dateText(wall(t).replace(' ','T'));
      put(label,[stamp(start) + ' – ' + stamp(end), Object.hasOwn(states,state) && states[state],
        ref('snapshot',signature)].filter(Boolean).join(' · '));
    }
    if (kind === 'idea') {
      answers.forEach((value,i) => put('Odpověď č. ' + (i+1) + ' · ' + f.kind,value));
    } else if (kind === 'booking') {
      if (!Number.isInteger(f.count) || f.count < 0 || f.count > answers.length ||
          (answers.length-f.count)%2) throw new Error('invalid_draft');
      put('Aktivity',answers.slice(0,f.count).sort().join(', '));
      for (let i=f.count; i<answers.length; i+=2) {
        const answer = answers[i+1];
        put(ref('idea',answers[i]),answer === 'include' ? 'Zahrnout' : answer === 'skip' ? 'Vynechat' : 'Bez rozhodnutí');
      }
    } else if (kind === 'series') {
      if (f.mode === 'edit') put('Výchozí výskyt',ref('slot',f.branch));
      for (let i=0; i<answers.length; i+=3) {
        const n = i/3;
        const label = f.mode === 'edit' ? ref('slot',refs[n].id) : 'Výskyt č. ' + (n+1);
        occurrence(label,...answers.slice(i,i+3));
      }
    } else if (collision && f.scope === 'series_collision') {
      const state = readSeriesCollision({kind,body});
      for (const key of JSON.parse(f.history)) source(key);
      for (const s of state.scopes) put(ref('slot',s.anchor) + ' · rozsah',values.scope[s.mode]);
      for (const r of state.rows) {
        const label = ref('slot',r.id);
        put(label,'Verze ' + r.rev);
        put(label + ' · spojení',r.join ? ref('slot',r.join) : 'Samostatně');
        occurrence(label,r.start,r.end,r.place);
        put(label + ' · jiné místo',r.where);
        put(label + ' · vlastní aktivita',r.custom);
        selection(label + ' · ',r.ids,r.ideas);
        for (const x of r.extra) source(x.signature,label + ' · připojeno · ');
      }
    } else if (collision) {
      put('Začátek výsledku',dateText(f.name || ''));
      put('Konec výsledku',dateText(f.title || ''));
      if (f.category) put('Sloučit s rezervací',ref('booking',f.category));
      const get = prefix => answers.filter(x => x.startsWith(prefix)).map(x => x.slice(prefix.length));
      for (const key of get('source:')) source(key);
      for (const id of get('checked:')) put('Sloučit · ' + ref('offer',id),'Vybráno');
      selection('Výsledek · ',get('activity:'),get('idea:'));
    }
    return rows;
  }
  const left = project(local), right = project(account), prior = base && project(base);
  const changes = [];
  for (const label of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(label), b = right.get(label), before = prior?.get(label);
    if (a === b) continue;
    const source = !prior ? null : a === before ? 'Změna v účtu' :
      b === before ? 'Místní změna' : 'Změna na obou stranách';
    changes.push({label,source,local:a ?? 'Chybí',account:b ?? 'Chybí'});
  }
  return changes;
}
