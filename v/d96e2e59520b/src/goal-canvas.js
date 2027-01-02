import {gateLabel,presentGoals,visibilityControl} from './goal-visibility.js';
import {editAppearance} from './tree-appearance.js';
import { mark as icon } from './marks.js';
import { treeScreen } from './goal-rows.js';
import { iconSvg } from './icon-picker.js';
import { goalWorkflow } from './goal-workflow.js';
import { play } from './goal-play.js';
import { createRewardBoard } from './reward-board.js';
import { editor } from './goal-editor.js';
import { $, safe, title, showPage } from './ui.js';
import { createGoals } from './goals.js';
import { createProgress } from './progress.js';

export { createGoalCanvas, project, unproject, fit, zoomAt, combine, edge, card };

const W = 204,
  H = 144;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
function project({ x, y }, vertical) {
  return vertical ? { x: y * 1.14, y: x * (vertical === 'up' ? -0.74 : 0.74) } : { x, y };
}
function unproject({ x, y }, vertical) {
  const round = (n) => clamp(Math.round(n), -1000000, 1000000);
  return {
    x: round(vertical ? y / (vertical === 'up' ? -0.74 : 0.74) : x),
    y: round(vertical ? x / 1.14 : y),
  };
}
function fit(points, width, height) {
  const left = Math.min(...points.map((p) => p.x)),
    right = Math.max(...points.map((p) => p.x)) + W;
  const top = Math.min(...points.map((p) => p.y)),
    bottom = Math.max(...points.map((p) => p.y)) + H;
  const scale = Math.min(
    1,
    Math.max(1, width - 32) / (right - left),
    Math.max(1, height - 90) / (bottom - top),
  );
  return {
    scale,
    x: (width - (left + right) * scale) / 2,
    y: (height - 52 - (top + bottom) * scale) / 2,
  };
}
function zoomAt(view, from, to, scale) {
  return {
    scale,
    x: to.x - ((from.x - view.x) * scale) / view.scale,
    y: to.y - ((from.y - view.y) * scale) / view.scale,
  };
}
function edge(a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const horizontal = Math.abs(dx) / W >= Math.abs(dy) / H;
  const sx = horizontal ? Math.sign(dx) : 0,
    sy = horizontal ? 0 : Math.sign(dy);
  const x = a.x + (W * (1 + sx)) / 2,
    y = a.y + (H * (1 + sy)) / 2;
  const u = b.x + (W * (1 - sx)) / 2,
    v = b.y + (H * (1 - sy)) / 2;
  const cx = (x + u) / 2,
    cy = (y + v) / 2;
  return `M${x} ${y} C${horizontal ? cx : x} ${horizontal ? y : cy} ${horizontal ? cx : u} ${horizontal ? v : cy} ${u} ${v}`;
}
const labels = { open: 'Probíhá', achieved: 'Splněno', locked: 'Zamčeno', pending: 'K potvrzení' };
function combine(tree, progress) {
  const byId = new Map(progress.items.map((p) => [p.id, p]));
  if (tree.id !== progress.tree || tree.rev !== progress.rev || tree.nodes.length !== byId.size)
    return null;
  const nodes = [];
  for (const n of tree.nodes) {
    const p = byId.get(n.id);
    if (
      !p ||
      n.version !== p.version ||
      !Object.hasOwn(labels, p.state) ||
      n.parents.some((id) => !byId.has(id))
    )
      return null;
    nodes.push({ ...n, p });
  }
  return nodes;
}
const meter = (p) =>
  `<progress max="${p.target}" value="${Math.min(p.target, p.amount)}" aria-label="Postup"></progress>`;
const badge = (n) =>
  `<span class="gc-icon ${n.p.state === 'achieved' ? 'gc-done' : n.side ? 'gc-side' : ''}">${iconSvg(n.body.icon)}</span>`;
function card(n) {
  return `<button type="button" class="gc-node" data-node="${safe(n.id)}" aria-label="${safe(n.body.title)} · ${labels[n.p.state]} · ${Math.min(n.p.target, n.p.amount)} z ${n.p.target}">
 <span class="gc-line">${badge(n)}${n.side ? '<small>Vedlejší</small>' : ''}${icon(n.p.state)}</span>
 <strong>${safe(n.body.title)}</strong><small>${labels[n.p.state]} · ${Math.min(n.p.target, n.p.amount)}/${n.p.target}</small>${meter(n.p)}</button>`;
}
function details(n, index) {
  const r = n.body.rule,
    p = n.p;
  const source = {
    task: 'Splněné úkoly',
    idea: 'Uskutečnění nápadu',
    format: 'Uskutečnění daného typu',
    activity: 'Potvrzené aktivity',
  };
  return `<div class="gc-title">${badge(n)}<h3>${safe(n.body.title)}</h3></div>
 <span class="gc-tag">${n.side ? 'Vedlejší cíl' : 'Hlavní cesta'}</span>
 <h4>${labels[p.state]} · ${Math.min(p.target, p.amount)} z ${p.target}</h4>${meter(p)}
 <p>${safe(n.body.description)}</p><small>${p.manual ? 'Potvrzují oba' : `${source[r.kind]} · ${r.participant === 'pair' ? 'oba' : safe(title(r.participant))} · ${r.history ? 'včetně historie' : 'od odemknutí'}`}</small>
 ${n.parents.length ? `<h4>${n.parents.length === 1 ? 'Vyžaduje' : gateLabel(n.gate,n.parents.length)}</h4>${n.parents.map((id) => `<button class="gc-parent" data-parent="${safe(id)}">${icon(index.get(id).p.state)}${safe(index.get(id).body.title)}</button>`).join('')}` : ''}`;
}
function createGoalCanvas(auth, notify, browser, showChallenge) {
  const rewards = createRewardBoard(auth, browser, notify),
    root = $('goalBoard'),
    api = createGoals(auth.rpc),
    progress = createProgress(auth.rpc);
  let serial = 0,
    selected = null,
    dispose = () => {},
    saving = false;
  function clear() {
    serial++;
    dispose();
    rewards.clear();
    saving = false;
    selected = null;
    root.hidden = true;
    root.replaceChildren();
  }
  async function open(preferred = selected, focus, notice = '', editing = false, proposal) {
    if (saving) return;
    const token = ++serial;
    dispose();
    rewards.clear();
    if (location.hash === '#plany') history.replaceState(null, '', location.pathname + location.search);
    showPage('showGoals');
    window.scrollTo(0, 0);
    root.innerHTML = '<p role="status">Načítám stromy…</p>';
    try {
      const { items } = await api.list();
      if (token !== serial || root.hidden) return;
      let launching = false;
      const attach = (tree, nodes) => {
        (root.querySelector('.ge-tools') || root.querySelector('.gc-empty')).insertAdjacentHTML(
          'beforeend',
          '<button data-ge="starter" data-starter>Ze šablony</button><button data-ge="drafts">Koncepty</button>',
        );
        return editor(
          root,
          api,
          auth.rpc,
          tree,
          nodes,
          (id, node, msg, op) => {
            if (token === serial && !root.hidden)
              open(id, node, msg, op === 'create' || op === 'add' || op === 'links' || op === 'edit');
          },
          () => saving || token !== serial,
          async (op, initial) => {
            const active = () => token === serial && !root.hidden;
            if (launching || saving || !active()) return;
            launching = true;
            root.querySelector('.gw-error')?.remove();
            try {
              const result = await goalWorkflow(auth, browser, api, tree, tree && !tree.editable ? presentGoals(tree,nodes) : nodes, op, initial, active);
              if (result && active()) open(result.tree, result.node, result.message, result.editing);
            } catch {
              if (active())
                root.insertAdjacentHTML(
                  'afterbegin',
                  '<p class="gw-error" role="alert">Editor se nepodařilo otevřít. Zkus to znovu.</p>',
                );
            } finally {
              launching = false;
            }
          },
        );
      };
      if (!items.length) {
        root.innerHTML = `<section class="gc-empty">${iconSvg('star')}<h2>Zatím tu nejsou žádné stromy</h2><p>Tady uvidíš společné i osobní cíle a jejich postup.</p><button class="primary" data-ge="create">Vytvořit strom</button></section>`;
        attach(null, []);
        return;
      }
      const storageKey = 'jr.tree.' + auth.role;
      try {
        preferred ??= localStorage.getItem(storageKey);
      } catch {}
      selected = items.find((t) => t.id === preferred)?.id || items[0].id;
      let graph, nodes;
      for (let i = 0; i < 2; i++) {
        const [tree, snapshot] = await Promise.all([api.get(selected), progress.tree(selected)]);
        if (token !== serial || root.hidden) return;
        graph = tree;
        nodes = combine(tree, snapshot);
        if (nodes) break;
      }
      if (!nodes) throw { reason: 'Strom se mezitím změnil. Načti ho znovu.' };
      notify();
      if (graph.scheme === null && (nodes.length || graph.pending.length))
        throw { reason: 'Zkontroluj schéma stromu.' };
      try {
        localStorage.setItem(storageKey, graph.id);
      } catch {}
      const originals=nodes;
      nodes=presentGoals(graph,nodes);
      const view = treeScreen(root, items, graph, nodes, labels, notice, open, progress);
      dispose = view.dispose;
      editAppearance(root,graph,auth,()=>{if(token===serial)open(graph.id)});
      view.visibility=visibilityControl(root,graph,auth,id=>{if(token===serial)open(graph.id,id)});
      view.originals=new Map(originals.map(n=>[n.id,n]));
      const edit = attach(graph, originals);
      if (nodes.length) scene(graph, nodes, token, edit, proposal ? null : focus, editing, view);
      if (proposal) edit.review(graph.pending.find((p) => p.id === proposal.id) || proposal);
    } catch (e) {
      if (token !== serial) return;
      root.innerHTML = `<section>${safe(e.reason || (e.code === 'PGRST202' ? 'Úspěchy zatím nejsou na serveru dostupné.' : 'Stromy se nepodařilo načíst.'))} <button>Zkusit znovu</button></section>`;
      root.querySelector('button').onclick = () => open();
    }
  }
  function scene(tree, nodes, token, edit, focus, editing, view) {
    const index = new Map(nodes.map((n) => [n.id, n]));
    const dlg = view.panel('node'),
      aside = dlg.querySelector('aside');
    const toggle = root.querySelector('[data-toggle]');
    function mode() {
      toggle.textContent = editing
        ? 'Ukončit úpravy'
        : tree.editable
          ? 'Upravit strom'
          : 'Navrhovat cíle';
      view.stage.classList.toggle('tr-edit', editing);
      view.editSlots(editing,parent=>edit.form('add',{parent}));
    }
    toggle.onclick = () => {
      aside.replaceChildren();
      editing = !editing;
      mode();
    };
    mode();
    function select(id, reveal = false) {
      const n = editing&&tree.editable?view.originals.get(id):index.get(id);
      if (!n) return;
      if (reveal) view.reveal(id);
      for (const b of view.buttons) b.setAttribute('aria-pressed', String(b.dataset.node === id));
      rewards.clear();
      aside.innerHTML = n.veil?'<div class="gv-hidden">'+icon('locked')+'<h3>'+n.body.title+'</h3><p>'+(n.veil==='secret'?'Obsah se ukáže po odemčení.':'Pokračuj v předchozích cílech.')+'</p></div>':
        details(n, index) +
        '<div class="ge-actions"><button data-follow>＋ ' +
        (tree.editable ? 'Navázat cíl' : 'Navrhnout cíl') +
        '</button>' +
        (tree.editable && n.p.state !== 'achieved'
          ? '<button data-edit-goal>Upravit zadání</button><button data-links>Upravit návaznosti</button>'
          : '') +
        '</div>';
      if(n.p.state==='locked')view.visibility(aside,n);
      aside.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.parent) return select(b.dataset.parent, true);
        const op = b.hasAttribute('data-follow')
          ? 'add'
          : b.hasAttribute('data-links')
            ? 'links'
            : b.hasAttribute('data-edit-goal')
              ? 'edit'
              : null;
        if (op) {
          dlg.close();
          edit.form(op, op === 'add' ? { parent: n } : { node: n });
        }
      };
      if (!editing && !n.veil) {
        play(aside, progress, auth.rpc, tree, n, () => {
          if (token === serial && !root.hidden) open(tree.id, n.id, 'Aktuální stav cíle');
        });
        if (showChallenge && n.p.manual && n.p.state !== 'locked') {
          const link = document.createElement('button');
          link.dataset.goalChallenge = '';
          link.textContent = 'Výzvy';
          link.onclick = () => {
            dlg.close();
            showChallenge(n.id);
          };
          aside.querySelector('.ge-actions').prepend(link);
        }
        rewards.mount(aside, {
          achievement: true,
          id: n.id,
          title: n.body.title,
          allow: n.p.state !== 'achieved' && (!tree.owner || !tree.editable),
          promise: (items) => api.prepare('promise', tree, { node: n, items }),
        });
      }
      if (!dlg.open) dlg.showModal();
      dlg.scrollTop = 0;
    }
    view.bind(select);
    if (focus) select(focus, true);
  }
  return {
    open,
    reward: rewards.open,
    async resume(row) {
      const identity = auth.current;
      const result = await goalWorkflow(
        auth,
        browser,
        api,
        null,
        [],
        'resume',
        row,
        () => auth.current === identity,
      );
      if (result && !root.hidden && auth.current === identity)
        await open(result.tree, result.node, result.message, result.editing);
    },
    async event(kind, id) {
      const token = serial;
      const target =
        kind === 'progress.achieved'
          ? { ...(await auth.rpc('starter', { p_action: 'node', p_data: { node: id } })), node: id }
          : await progress.claim(id);
      if (token !== serial) return;
      if (target.occurrence) return browser.occurrence(target.occurrence, target);
      await open(target.tree, target.node);
    },
    async proposal(id) {
      const token = serial;
      const p = await api.proposal(id);
      if (token === serial) await open(p.tree, p.node, '', false, p);
    },
    clear,
    get selected() {
      return selected;
    },
  };
}
