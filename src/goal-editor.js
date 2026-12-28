import { schemes } from './goals.js';
import { iconField, iconLabel } from './icon-picker.js';
import { safe, title } from './ui.js';

const kinds = {
  manual: 'Ruční potvrzení oběma',
  format: 'Typ nápadu',
  activity: 'Aktivita',
  idea: 'Společný nápad',
  task: 'Kategorie úkolu',
};
const gates = { all: 'Všechny předchozí cíle', any: 'Alespoň jeden z nich' };
const paths = { main: 'Hlavní cesta', side: 'Vedlejší větev' };
export const options = (entries, active) =>
  Object.entries(entries)
    .map(
      ([v, label]) =>
        `<option value="${safe(v)}" ${active === v ? 'selected' : ''}>${safe(label)}</option>`,
    )
    .join('');
const select = (label, name, entries, active) =>
  `<label>${label}<select name="${name}" required>${options(entries, active)}</select></label>`;
export const schemeChoice = select('Schéma stromu', 'scheme', { '': 'Vyber schéma', ...schemes }) +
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

export async function sources(rpc, kind, id) {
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
      for (const row of rows) if (row.private === false) result[row.id] = row.title;
      offset += rows.length;
      if (!rows.length || offset >= count) return result;
    }
  }
  if (kind === 'format') {
    const defs = await rpc('templates', { p_action: 'list', p_data: {} });
    return Object.fromEntries(defs.filter((d) => d.private === false).map((d) => [d.kind, d.name]));
  }
  const { items } =
    kind === 'task'
      ? await rpc('tasks', { p_action: 'categories', p_data: {} })
      : await rpc('activities', {});
  return Object.fromEntries(items.filter((c) => c.active).map((c) => [c.id, c.name || c.label]));
}

export function editor(root, api, rpc, tree, nodes, reload, busy) {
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
  function create() {
    modal(
      'Nový strom',
      `<label>Název stromu<input required maxlength="120" name="name" placeholder="Jak se bude strom jmenovat?"></label>${select('Pro koho', 'scope', { shared: 'Společný strom', personal: 'Můj osobní strom' })}<p>Strom uvidíte oba. U osobního stromu může druhý člen navrhovat cíle.</p>${schemeChoice}`,
      'Vytvořit',
      (d) => ['create', { name: d.get('name').trim(), scope: d.get('scope'), scheme: d.get('scheme') }],
    );
  }
  function form(op, { node, parent, point } = {}) {
    const add = op === 'add',
      links = op === 'links',
      body = node?.body,
      rule = body?.rule || { kind: 'manual' };
    const parents = new Set(node?.parents || []);
    if (parent) parents.add(parent.id);
    const side = node?.side || parent?.side;
    const participants = tree.owner
      ? { [tree.owner]: title(tree.owner) }
      : { pair: 'Oba', daniel: 'Daniel', gabriela: 'Gabriela' };
    const direct = add && tree.editable;
    const label = links
      ? 'Upravit návaznosti'
      : add
        ? direct
          ? 'Přidat cíl'
          : 'Navrhnout cíl'
        : 'Upravit cíl';
    const content = links
      ? `<h3>${safe(body.title)}</h3>`
      : `
 <label>Název cíle<input name="title" maxlength="120" required value="${safe(body?.title)}"></label>
 <div class="ge-row">${iconField(body?.icon, true)}
 ${add ? select('Větev', 'branch', paths, side ? 'side' : 'main') : ''}</div>
 ${select('Podmínka', 'kind', kinds, rule.kind)}
 <div class="ge-auto"><label>Zdroj<select required name="source"></select></label>
 <div class="ge-row"><label>Počet<input name="count" type="number" min="1" max="999999" required value="${rule.count || 1}"></label>
 ${select('Účastník', 'participant', participants, rule.participant)}</div>
 ${select('Započítat', 'history', { '': 'Vyber období', after: 'Od odemknutí cíle', all: 'Včetně potvrzené historie' }, rule.history === undefined ? '' : rule.history ? 'all' : 'after')}</div>
 <label>Popis podmínky<textarea maxlength="4000" rows="3" name="description">${safe(body?.description)}</textarea></label>`;
    modal(
      label,
      content +
        (op === 'edit'
          ? ''
          : `<div class="ge-parents"></div>${select('Pro odemknutí splnit', 'gate', gates, node?.gate)}`) +
        (!direct ? '<p>Změna začne platit až po schválení druhým členem.</p>' : ''),
      direct ? 'Přidat cíl' : 'Odeslat návrh',
      (d) => {
        const fields = { node };
        if (!links) {
          const kind = d.get('kind');
          fields.body = {
            title: d.get('title').trim(),
            icon: d.get('icon'),
            description: d.get('description').trim(),
            rule:
              kind === 'manual'
                ? { kind }
                : {
                    kind,
                    count: Number(d.get('count')),
                    history: d.get('history') === 'all',
                    participant: d.get('participant'),
                    source: d.get('source'),
                  },
          };
        }
        if (op !== 'edit') {
          fields.parents = d.getAll('parent');
          fields.gate = fields.parents.length > 1 ? d.get('gate') : 'all';
        }
        if (add) {
          fields.side = d.get('branch') === 'side';
          fields.position = placement(nodes, fields.parents, point);
        }
        return [op, fields];
      },
    );
    const field = (name) => q('[name="' + name + '"]');
    if (!links) {
      let generation = 0;
      async function change() {
        const key = ++generation,
          kind = field('kind').value,
          manual = kind === 'manual',
          source = field('source');
        q('.ge-auto').hidden = manual;
        for (const el of q('.ge-auto').querySelectorAll('input,select')) el.disabled = manual;
        field('description').required = manual;
        if (manual) return;
        source.innerHTML = '<option value="">Načítám…</option>';
        try {
          const choices = await sources(rpc, kind);
          if (key !== generation) return;
          source.innerHTML = options(
            {
              '': Object.keys(choices).length ? 'Vyber zdroj' : 'Žádný dostupný zdroj',
              ...choices,
            },
            rule.kind === kind ? rule.source : '',
          );
        } catch {
          if (key === generation) source.innerHTML = '<option value="">Zdroj nelze načíst</option>';
        }
      }
      field('kind').onchange = change;
      change();
    }
    if (op !== 'edit') {
      const box = q('.ge-parents');
      const gate = () =>
        (field('gate').parentElement.hidden = box.querySelectorAll(':checked').length < 2);
      function update() {
        const list = allowedParents(nodes, node, add ? field('branch').value === 'side' : side);
        box.innerHTML = list.length
          ? '<strong>Předchozí cíle</strong><small>Bez výběru se cíl odemkne hned.</small><div>' +
            list
              .map(
                (n) =>
                  `<label><input type="checkbox" name="parent" value="${safe(n.id)}" ${parents.has(n.id) ? 'checked' : ''}>${safe(n.body.title)}${n.side ? ' · vedlejší' : ''}</label>`,
              )
              .join('') +
            '</div>'
          : '';
        gate();
      }
      box.onchange = (e) => {
        if (e.target.checked) parents.add(e.target.value);
        else parents.delete(e.target.value);
        gate();
      };
      if (add) field('branch').onchange = update;
      update();
    }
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
 ${n.parents.length ? safe(gates[n.gate]) + '<ul>' + n.parents.map((id) => '<li>' + safe(index.get(id)?.body.title) + '</li>').join('') + '</ul>' : 'Bez předchozích cílů'}</div>`;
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
      if (b.dataset.ge === 'create') create();
      else if (b.dataset.ge === 'scheme')
        modal('Schéma pro oba', `<strong>${safe(tree.name)}</strong>${schemeChoice}`,
          'Nastavit natrvalo', (d) => ['scheme', { scheme: d.get('scheme') }]);
      else if (b.dataset.ge === 'proposals') proposals();
      else form('add');
    };
  return { form, review };
}
