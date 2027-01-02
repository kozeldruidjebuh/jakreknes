import { resolveIdeas } from './offer-draft.js';

// A new series requires one non-custom activity. Collision drafts can be incomplete.
export async function calendarReferences(auth, body, series = false) {
  const identity = auth.current;
  const activities = (body.refs || []).filter(r => r.type === 'activity');
  const links = (body.refs || []).filter(r => r.type === 'idea');
  const load = async () => {
    const catalog = await auth.rpc('activities', { p_action:'read' });
    if (identity !== auth.current) throw new Error('expired');
    const resolved = await resolveIdeas(auth, links);
    if (identity !== auth.current) throw new Error('expired');
    const ideas = resolved.map(i => !series || i?.profile?.usage === 'regular' ? i : null);
    return { catalog, ideas };
  };
  const state = await load();
  const { catalog, ideas } = state;
  const available = catalog.items.filter(i => i.active && (!series || !i.custom));
  const kept = activities.map(r => available.find(i => i.id === r.id)).filter(Boolean);
  const sections = [];
  if (activities.some(r => r.rev !== catalog.version) || kept.length !== activities.length) {
    const missing = activities.length - kept.length;
    const section = { title:'Změny aktivit', note:[
      kept.length && 'V kopii zůstanou tyto aktivity: ' + kept.map(i => i.label).join(', ') + '.',
      missing && 'Počet nedostupných aktivit: ' + missing + '.',
    ].filter(Boolean).join(' ') };
    if (series && !kept.length) {
      if (!available.length) throw new Error('changed_series');
      section.choice = { label:'Náhradní aktivita pro celou sérii', options:available };
    }
    sections.push(section);
  }
  ideas.forEach((idea,i) => {
    if (!idea) sections.push({ title:'Nápad č. ' + (i+1),
      note:'Nápad se změnil nebo už není dostupný pro tento návrh. Do kopie se nepřenese.' });
  });
  const retained = ideas.filter(Boolean);
  const signature = s => JSON.stringify([s.catalog.version,
    s.catalog.items.map(i => [i.id,i.active,i.label,i.custom]),
    s.ideas.map(i => i && [i.id,i.rev,i.content_rev])]);
  return {
    catalog, ideas:retained, offered:kept.map(i => i.id), changed:!!sections.length,
    verify:async () => signature(await load()) === signature(state),
    review(other) {
      return { sections:[...sections,...(other?.sections || [])], build() {
        const ids = kept.map(i => i.id);
        if (series && !ids.length) {
          const selected = sections[0].choice.value;
          if (!available.some(i => i.id === selected)) throw new Error('invalid_draft');
          ids.push(selected);
        }
        return { ...(other ? other.build() : body), refs:[
          ...ids.map(id => ({type:'activity', id, rev:catalog.version})),
          ...retained.map(i => ({type:'idea', id:i.id, rev:i.rev})),
        ] };
      } };
    },
  };
}
