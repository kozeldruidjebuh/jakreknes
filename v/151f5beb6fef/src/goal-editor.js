import {gateLabel} from './goal-visibility.js';
import { schemes } from './goals.js';
import { iconLabel } from './icon-picker.js';
import { safe, title } from './ui.js';

export const kinds = {
  manual: 'Ruční potvrzení oběma',
  format: 'Typ nápadu',
  activity: 'Aktivita',
  idea: 'Společný nápad',
  task: 'Kategorie úkolu',
};
export const gates = { all: 'Všechny', any: 'Stačí jeden', min:'Určitý počet' };
export const paths = { main: 'Hlavní cesta', side: 'Vedlejší větev' };
export const options = (entries, active) =>
  Object.entries(entries)
    .map(
      ([v, label]) =>
        `<option value="${safe(v)}" ${active === v ? 'selected' : ''}>${safe(label)}</option>`,
    )
    .join('');
export const select = (label, name, entries, active) =>
  `<label>${label}<select name="${name}" required>${options(entries, active)}</select></label>`;
export const schemeChoice =
  select('Schéma stromu', 'scheme', { '': 'Vyber schéma', ...schemes }) +
  '<p>Herní mapa vede po trase s odbočkami. RPG strom ukazuje větve cílů. Oba uvidíte stejné schéma a později ho nepůjde změnit.</p>';
const action = (id, label) => `<button type="button" data-ge="${id}">${label}</button>`;

export function allowedParents(nodes, node, side) {
  const excluded = new Set(node ? [node.id] : []);
  if (node) {
    const children = new Map();
    for (const n of nodes)
      for (const id of n.parents) {
        if (!children.has(id)) children.set(id, []);
        children.get(id).push(n.id);
      }
    for (const id of excluded) for (const child of children.get(id) || []) excluded.add(child);
  }
  return nodes.filter((n) => !excluded.has(n.id) && (side || !n.side));
}

export function placement(nodes, parents, point) {
  const base = nodes
    .filter((n) => parents.includes(n.id))
    .sort((a, b) => b.position.x - a.position.x)[0]?.position;
  const start = point || (base ? { x: base.x + 270, y: base.y } : { x: 0, y: 0 });
  for (let i = 0; i <= nodes.length; i++) {
    const y = start.y + (start.y > 0 ? -1 : 1) * i * 220;
    if (
      Math.abs(y) <= 1000000 &&
      Math.abs(start.x) <= 1000000 &&
      !nodes.some((n) => Math.abs(n.position.x - start.x) < 224 && Math.abs(n.position.y - y) < 164)
    )
      return { x: start.x, y };
  }
  if (start.x !== 0 || start.y !== 0) return placement(nodes, [], { x: 0, y: 0 });
  throw new Error('No room');
}

export async function sources(rpc, kind, id, revisions = new Map()) {
  if (kind === 'manual') return {};
  if (kind === 'idea') {
    const result = {};
    for (let offset = 0; ;) {
      const { rows, count } = await rpc('browser', {
        p_scope: 'items',
        ...(id ? { p_id: id } : {}),
        p_offset: offset,
        p_filters: { private: false },
      });
      for (const row of rows)
        if (row.private === false) {
          result[row.id] = row.title;
          revisions.set(row.id, row.rev);
        }
      offset += rows.length;
      if (!rows.length || offset >= count) return result;
    }
  }
  if (kind === 'format') {
    const defs = await rpc('templates', { p_action: 'list', p_data: {} });
    for (const d of defs)
      if (!d.private) revisions.set(d.kind, Math.max(revisions.get(d.kind) || 0, d.version));
    return Object.fromEntries(defs.filter((d) => d.private === false).map((d) => [d.kind, d.name]));
  }
  const { items, version } =
    kind === 'task'
      ? await rpc('tasks', { p_action: 'categories', p_data: {} })
      : await rpc('activities', {});
  for (const c of items) revisions.set(c.id, kind === 'task' ? c.rev : version);
  return Object.fromEntries(items.filter((c) => c.active).map((c) => [c.id, c.name || c.label]));
}

export function editor(root, api, rpc, tree, nodes, reload, busy, form) {
  const dlg = document.createElement('dialog');
  dlg.className = 'ge-dialog';
  dlg.setAttribute('aria-labelledby', 'ge-title');
  root.append(dlg);
  const q = (s) => dlg.querySelector(s);
  const index = new Map(nodes.map((n) => [n.id, n]));
  let writing = false;
  dlg.oncancel = (e) => {
    if (writing) e.preventDefault();
  };
  function modal(heading, content, submit, handler) {
    if (writing || busy()) return;
    dlg.innerHTML = `<form><div class="ge-head"><h2 id="ge-title">${heading}</h2><button type="button" aria-label="Zavřít" data-close>×</button></div>
 <fieldset>${content}</fieldset><p role="alert"></p><div class="ge-foot">${action('cancel', 'Zrušit')}${submit ? `<button class="primary">${submit}</button>` : ''}</div></form>`;
    q('[data-close]').onclick = q('[data-ge=cancel]').onclick = () => dlg.close();
    q('form').onsubmit = (e) => {
      e.preventDefault();
      if (!handler || writing) return;
      try {
        const [op, data] = handler(new FormData(e.target));
        write(op, data);
      } catch {
        q('[role=alert]').textContent = 'Zkontroluj název, podmínku a výběr zdroje.';
      }
    };
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    q('input:not([type=checkbox]),select,button[data-decision]')?.focus({ preventScroll: true });
  }
  function write(op, data) {
    if (writing || busy()) return;
    const send = api.prepare(op, tree, data),
      alert = q('[role=alert]'),
      foot = q('.ge-foot');
    async function attempt() {
      writing = true;
      q('fieldset').disabled = true;
      q('[data-close]').disabled = true;
      foot.replaceChildren();
      alert.textContent = 'Ověřuji změnu…';
      try {
        const result = await send();
        if (!dlg.isConnected) return;
        dlg.close();
        reload(
          result.id || tree.id,
          result.node,
          result.proposal
            ? 'Návrh čeká na rozhodnutí.'
            : { accept: 'Návrh přijat.', reject: 'Návrh odmítnut.', withdraw: 'Návrh stažen.' }[
                op
              ] || 'Změna uložena.',
          op,
        );
      } catch (e) {
        if (!dlg.isConnected) return;
        const uncertain = !e.status || e.status >= 500 || e.status === 408 || e.status === 429;
        alert.textContent =
          e.reason ||
          (uncertain ? 'Výsledek se nepodařilo ověřit.' : 'Změnu se nepodařilo uložit.');
        alert.scrollIntoView({ block: 'center' });
        foot.innerHTML =
          action('refresh', 'Načíst znovu') + (uncertain ? action('retry', 'Opakovat') : '');
        q('[data-ge=refresh]').onclick = () => {
          dlg.close();
          reload(tree?.id);
        };
        if (uncertain) q('[data-ge=retry]').onclick = attempt;
      } finally {
        writing = false;
        if (dlg.isConnected) q('[data-close]').disabled = false;
      }
    }
    attempt();
  }
  function proposals() {
    modal(
      'Návrhy ke stromu',
      tree.pending
        .map(
          (p, i) =>
            `<button type="button" class="ge-proposal" data-proposal="${i}"><strong>${safe(p.candidate.body.title)}</strong><small>${p.mine ? 'Tvůj návrh' : 'Od partnera'} · ${p.stale ? 'Neaktuální' : operations[p.operation]}</small></button>`,
        )
        .join(''),
      null,
    );
    for (const b of dlg.querySelectorAll('[data-proposal]'))
      b.onclick = () => review(tree.pending[b.dataset.proposal]);
  }
  const operations = { add: 'Nový cíl', links: 'Změna návazností', edit: 'Změna zadání' };
  function review(p) {
    const current = index.get(p.node);
    function summary(n) {
      const { rule: r } = n.body;
      return `<div class="ge-summary"><strong>${safe(n.body.title)}</strong><p>${safe(n.body.description)}</p>
 ${n.side ? paths.side : paths.main} · ${safe(iconLabel(n.body.icon))}
 <p>${kinds[r.kind]}${r.kind === 'manual' ? '' : ` · <span data-source>Načítám…</span> · ${r.count}× · ${r.participant === 'pair' ? 'oba' : safe(title(r.participant))} · ${r.history ? 'včetně historie' : 'od odemknutí'}`}</p>
 ${n.parents.length ? safe(gateLabel(n.gate,n.parents.length)) + '<ul>' + n.parents.map((id) => '<li>' + safe(index.get(id)?.body.title) + '</li>').join('') + '</ul>' : 'Bez předchozích cílů'}</div>`;
    }
    const result = { accept: 'Přijato', reject: 'Odmítnuto', withdraw: 'Staženo' }[p.decision];
    const canAccept = !p.mine && !p.stale && !result && current?.p.state !== 'achieved';
    modal(
      operations[p.operation],
      (current && !result ? '<h3>Aktuální zadání</h3>' + summary(current) : '') +
        '<h3>Návrh</h3>' +
        summary(p.candidate) +
        (result
          ? `<p>${result}</p>`
          : `${p.stale ? '<p>Strom se mezitím změnil. Návrh už nelze přijmout.</p>' : ''}<div class="ge-decisions">${p.mine ? action('withdraw', 'Stáhnout návrh') : action('reject', 'Odmítnout') + (canAccept ? action('accept', 'Přijmout') : '')}</div>`),
      null,
    );
    if (!result) q('.ge-foot').replaceChildren(q('.ge-decisions'));
    for (const b of dlg.querySelectorAll('.ge-decisions button'))
      b.onclick = () => write(b.dataset.ge, { proposal: p });
    const accept = q('[data-ge=accept]');
    if (accept) accept.disabled = true;
    const blocks = dlg.querySelectorAll('.ge-summary');
    Promise.all(
      (current && !result ? [current, p.candidate] : [p.candidate]).map(async (n, i) => {
        const r = n.body.rule;
        if (r.kind === 'manual') return true;
        const label = blocks[i].querySelector('[data-source]');
        try {
          const items = await sources(rpc, r.kind, r.source);
          label.textContent = items[r.source] || 'Zdroj už není dostupný';
          return Object.hasOwn(items, r.source) || n !== p.candidate;
        } catch {
          label.textContent = 'Načtení zdroje selhalo';
          return false;
        }
      }),
    ).then((flags) => {
      if (accept) accept.disabled = !flags.every(Boolean);
    });
  }
  for (const b of root.querySelectorAll('[data-ge]'))
    b.onclick = () => {
      if (busy()) return;
      if (['create', 'drafts', 'starter'].includes(b.dataset.ge)) form(b.dataset.ge);
      else if (b.dataset.ge === 'scheme')
        modal(
          'Schéma pro oba',
          `<strong>${safe(tree.name)}</strong>${schemeChoice}`,
          'Nastavit natrvalo',
          (d) => ['scheme', { scheme: d.get('scheme') }],
        );
      else if (b.dataset.ge === 'proposals') proposals();
      else form('add');
    };
  return { form, review };
}
