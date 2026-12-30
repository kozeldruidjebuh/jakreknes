import { arrow, mapSummary, route, scenery, stop } from './goal-map.js';
import { iconSvg } from './icon-picker.js';
import { goalWorkflow } from './goal-workflow.js';
import { play } from './goal-play.js';
import { createRewardBoard } from './reward-board.js';
import { editor, allowedParents } from './goal-editor.js';
import { $, safe, title, showPage } from './ui.js';
import { createGoals, schemes } from './goals.js';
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
const paths = {
  achieved: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 6-6',
  open: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  locked: 'M4 10h16v11H4zM7 10V7a5 5 0 0 1 10 0v3',
  pending: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  fit: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
};
const icon = (k) =>
  `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${Object.hasOwn(paths, k) ? paths[k] : paths.open}"/></svg>`;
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
 ${n.parents.length ? `<h4>${n.parents.length === 1 ? 'Vyžaduje' : n.gate === 'all' ? 'Vyžaduje všechny cíle' : 'Stačí jeden z cílů'}</h4>${n.parents.map((id) => `<button class="gc-parent" data-parent="${safe(id)}">${icon(index.get(id).p.state)}${safe(index.get(id).body.title)}</button>`).join('')}` : ''}`;
}
function createGoalCanvas(auth, notify, browser) {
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
    if (location.hash === '#plany')
      history.replaceState(null, '', location.pathname + location.search);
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
              open(
                id,
                node,
                msg,
                op === 'create' || op === 'add' || op === 'links' || op === 'edit',
              );
          },
          () => saving || token !== serial,
          async (op, initial) => {
            const active = () => token === serial && !root.hidden;
            if (launching || saving || !active()) return;
            launching = true;
            root.querySelector('.gw-error')?.remove();
            try {
              const result = await goalWorkflow(
                auth,
                browser,
                api,
                tree,
                nodes,
                op,
                initial,
                active,
              );
              if (result && active())
                open(result.tree, result.node, result.message, result.editing);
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
      const rpg = graph.scheme === 'rpg';
      const themed = (graph.scheme === 'map' || rpg) && nodes.length > 0;
      const unassigned = graph.scheme === null;
      if (unassigned && (nodes.length || graph.pending.length))
        throw { reason: 'Strom se změnil. Před volbou schématu je nutná kontrola.' };
      root.innerHTML = `<div class="gc-bar"><select id="gc-tree" aria-label="Strom úspěchů">${items.map((t) => `<option value="${safe(t.id)}" ${t.id === selected ? 'selected' : ''}>${safe(t.name)} · ${t.owner ? safe(title(t.owner)) : 'Společný'}</option>`).join('')}</select>
 ${nodes.length ? `<div class="gc-mode"><button aria-pressed="true" data-mode="view">Prohlížet</button><button aria-pressed="false" data-mode="move">${graph.editable ? 'Upravit' : 'Navrhovat'}</button></div>` : ''}</div>
 ${themed ? mapSummary(nodes, rpg) : Object.hasOwn(schemes, graph.scheme) ? `<p class="gc-scheme">${schemes[graph.scheme]} · společné schéma</p>` : ''}
 <div class="ge-tools"><button data-ge="create">＋ Nový strom</button>
 ${graph.pending.length ? `<button data-ge="proposals">Návrhy (${graph.pending.length})</button>` : ''}
 <button data-ge="add" ${nodes.length || unassigned ? 'hidden' : ''}>${graph.editable ? '＋ Přidat cíl' : '＋ Navrhnout cíl'}</button></div>
 ${notice ? `<p role="status" class="ge-notice">${safe(notice)}</p>` : ''}
 ${
   nodes.length
     ? `<div class="gc-grid"><div class="gc-stage${rpg ? ' gm-map gm-rpg' : themed ? ' gm-map' : ''}" tabindex="0" role="group" aria-label="${rpg ? 'RPG strom cílů' : 'Mapa cílů'}" aria-describedby="gc-help">
 ${themed && !rpg ? scenery : ''}
 <div class="gc-status" role="status"></div>
 <div class="gc-world"><svg class="gc-links" aria-hidden="true" width="1" height="1"><defs><marker id="gc-tip" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5 0 10Z"/></marker>${themed ? arrow : ''}</defs></svg>${nodes.map((n) => (themed ? stop(n, labels[n.p.state], icon(n.p.state), rpg) : card(n))).join('')}</div>
 <div class="gc-controls">${[
   ['minus', 'Oddálit'],
   ['plus', 'Přiblížit'],
   ['fit', 'Zobrazit celý strom'],
 ]
   .map(
     ([key, text]) =>
       `<button data-zoom="${key}" aria-label="${text}" title="${text}">${icon(key)}</button>`,
   )
   .join('')}<output aria-label="Zvětšení"></output></div></div>
 <aside class="gc-detail" aria-label="Detail cíle"></aside></div>
 <p id="gc-help"></p>`
     : unassigned
       ? `<section class="gc-empty"><h2>${safe(graph.name)}</h2>
          ${graph.editable ? '<p>Než přidáš první cíl, vyber pro oba pevné schéma.</p><button class="primary" data-ge="scheme">Vybrat schéma</button>' : '<p>Schéma vybere vlastník stromu.</p>'}</section>`
       : '<section class="gc-empty">V tomto stromu zatím nejsou žádné cíle.</section>'
 }`;
      $('gc-tree').onchange = (e) => open(e.target.value);
      const edit = attach(graph, nodes);
      if (nodes.length) dispose = scene(graph, nodes, token, edit, focus, editing);
      if (focus && !editing && nodes.length && matchMedia('(max-width: 1000px)').matches)
        root.querySelector('.gc-detail').scrollIntoView({ block: 'start' });
      if (proposal) edit.review(graph.pending.find((p) => p.id === proposal.id) || proposal);
    } catch (e) {
      if (token !== serial) return;
      root.innerHTML = `<section>${safe(e.reason || (e.code === 'PGRST202' ? 'Úspěchy zatím nejsou na serveru dostupné.' : 'Stromy se nepodařilo načíst.'))} <button>Zkusit znovu</button></section>`;
      root.querySelector('button').onclick = () => open();
    }
  }
  function scene(tree, nodes, token, edit, focus, editing) {
    const q = (s) => root.querySelector(s),
      stage = q('.gc-stage'),
      world = q('.gc-world'),
      links = q('.gc-links'),
      aside = q('.gc-detail'),
      status = q('.gc-status');
    const index = new Map(nodes.map((n) => [n.id, n]));
    const finder = q('[data-find-goal]');
    const rpg = tree.scheme === 'rpg';
    const themed = tree.scheme === 'map' || rpg;
    const buttons = new Map([...world.querySelectorAll('button')].map((b) => [b.dataset.node, b]));
    let chosen = index.get(focus) || nodes.find((n) => n.p.state === 'open' && !n.side) || nodes[0],
      moving = false,
      vertical = false,
      view,
      minScale,
      drag = null,
      stale = false;
    const points = new Map();
    const edges = nodes.flatMap((n) =>
      n.parents.map((parent) => {
        if (themed) return route(links, n, index.get(parent), rpg);
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        if (n.side) path.setAttribute('stroke-dasharray', '5 5');
        path.setAttribute('marker-end', 'url(#gc-tip)');
        links.append(path);
        return { parent, child: n.id, draw: (a, b) => path.setAttribute('d', edge(a, b)) };
      }),
    );
    const ports = nodes.map((n) => {
      const b = document.createElement('button');
      b.className = 'ge-port';
      b.dataset.port = n.id;
      b.textContent = '+';
      b.setAttribute('aria-label', 'Navázat na ' + n.body.title);
      b.title = 'Přidat navazující cíl nebo táhnout na další cíl';
      b.onclick = (e) => {
        if (!e.detail && !saving && !stale) edit.form('add', { parent: n });
      };
      world.append(b);
      return b;
    });
    const preview = document.createElementNS(links.namespaceURI, 'path');
    preview.setAttribute('stroke-dasharray', '4 4');
    preview.classList.add('ge-preview');

    const portOffset = () =>
      rpg ? { x: 151, y: 20 } : vertical ? { x: 102, y: 144 } : { x: 204, y: 72 };
    const coords = (n) => project(n.position, vertical);
    function draw() {
      for (const n of nodes) {
        const { x, y } = coords(n);
        buttons.get(n.id).style.transform = `translate(${x}px,${y}px)`;
      }
      for (const b of ports) {
        const { x, y } = coords(index.get(b.dataset.port));
        b.style.transform = `translate(${x + portOffset().x - 18}px,${y + portOffset().y - 18}px)`;
      }
      for (const e of edges) e.draw(coords(index.get(e.parent)), coords(index.get(e.child)));
    }
    function render() {
      world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.scale})`;
      if (!themed) stage.style.backgroundPosition = `${view.x}px ${view.y}px`;
      q('output').textContent = Math.round(view.scale * 100) + ' %';
    }
    function reset(initial = false) {
      if (!stage.clientWidth) return;
      cancel();
      vertical = rpg ? 'up' : stage.clientWidth < 610;
      draw();
      view = fit(nodes.map(coords), stage.clientWidth, stage.clientHeight);
      minScale = Math.min(0.35, view.scale);
      if (themed && initial && view.scale < 0.42) return center(chosen);
      render();
    }
    function center(n) {
      const { x, y } = coords(n);
      view.scale = Math.max(0.85, view.scale);
      view.x = stage.clientWidth / 2 - (x + W / 2) * view.scale;
      view.y = (stage.clientHeight - 52) / 2 - (y + H / 2) * view.scale;
      render();
    }
    function select(n, reveal = false) {
      chosen = n;
      if (finder) finder.value = n.id;
      for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(n.id === id));
      rewards.clear();
      aside.innerHTML = details(n, index);
      if (!moving) {
        play(aside, progress, auth.rpc, tree, n, () => {
          if (token === serial && !root.hidden) open(tree.id, n.id, 'Aktuální stav cíle');
        });
        rewards.mount(aside, {
          achievement: true,
          id: n.id,
          title: n.body.title,
          allow: n.p.state !== 'achieved' && (!tree.owner || !tree.editable),
          promise: (items) => api.prepare('promise', tree, { node: n, items }),
        });
      }
      if (moving) {
        aside.insertAdjacentHTML(
          'beforeend',
          `<div class="ge-actions"><button data-follow>${tree.editable ? 'Přidat navazující cíl' : 'Navrhnout navazující cíl'}</button>
 ${tree.editable && n.p.state !== 'achieved' ? '<button data-edit-goal>Upravit zadání</button><button data-links>Upravit návaznosti</button>' : ''}</div>`,
        );
        q('[data-follow]').onclick = () => {
          if (!saving && !stale) edit.form('add', { parent: n });
        };
        if (q('[data-links]')) {
          q('[data-links]').onclick = () => {
            if (!saving && !stale) edit.form('links', { node: n });
          };
          q('[data-edit-goal]').onclick = () => {
            if (!saving && !stale) edit.form('edit', { node: n });
          };
        }
      }
      if (reveal && !moving && view.scale < 0.8) center(n);
      if (reveal && matchMedia('(max-width: 1000px)').matches && !moving) {
        aside.scrollIntoView({ block: 'nearest' });
      }
    }
    if (finder)
      finder.onchange = () => {
        const n = index.get(finder.value);
        center(n);
        select(n);
        buttons.get(n.id).focus({ preventScroll: true });
        stage.scrollIntoView({ block: 'nearest' });
      };
    aside.onclick = (e) => {
      const b = e.target.closest('[data-parent]');
      if (!b) return;
      const n = index.get(b.dataset.parent);
      center(n);
      select(n);
      buttons.get(n.id).focus({ preventScroll: true });
      stage.scrollIntoView({ block: 'nearest' });
    };
    function setMode(edit) {
      cancel();
      moving = edit;
      q('[data-ge=add]').hidden = !moving;
      for (const b of ports) b.hidden = !moving;
      select(chosen);
      stage.classList.toggle('gc-moving', moving);
      for (const b of root.querySelectorAll('[data-mode]'))
        b.setAttribute('aria-pressed', String((b.dataset.mode === 'move') === moving));
      $('gc-help').textContent = moving
        ? tree.editable
          ? 'Přesuň cíl tažením nebo šipkami. Přetáhni + na další cíl pro změnu vazby nebo na volné místo pro nový cíl.'
          : 'Vyber + u cíle a navrhni pokračování. O přijetí rozhodne vlastník.'
        : 'Táhni plochu, přibližuj dvěma prsty nebo vyber cíl pro podrobnosti. Přerušované čáry vedou k vedlejším cílům.';
    }
    for (const b of root.querySelectorAll('[data-mode]'))
      b.onclick = () => setMode(b.dataset.mode === 'move');
    function lock(on) {
      saving = on;
      $('gc-tree').disabled = on;
      for (const b of root.querySelectorAll('[data-mode]')) b.disabled = on;
    }
    async function save(
      n,
      old,
      send = api.prepare('move', tree, { node: n, position: n.position }),
    ) {
      lock(true);
      status.textContent = 'Ukládám polohu…';
      try {
        const result = await send();
        if (serial !== token) return;
        n.layout = result.layout;
        stale = false;
        status.textContent = 'Poloha uložena.';
      } catch (e) {
        if (serial !== token) return;
        stale = true;
        const conflict = e.status >= 400 && e.status < 500;
        if (conflict) {
          n.position = old;
          draw();
        }
        status.innerHTML = `${safe(e.reason || 'Uložení polohy se nepodařilo ověřit.')} ${conflict ? '' : '<button data-retry>Opakovat</button>'} <button data-refresh>Načíst znovu</button>`;
        const retry = q('[data-retry]');
        if (retry) retry.onclick = () => save(n, old, send);
        q('[data-refresh]').onclick = () => open();
      } finally {
        if (serial === token) lock(false);
      }
    }
    const zoom = (
      factor,
      from = { x: stage.clientWidth / 2, y: (stage.clientHeight - 52) / 2 },
      to = from,
    ) => {
      view = zoomAt(view, from, to, clamp(view.scale * factor, minScale, 2.5));
      render();
    };
    const local = (e) => {
      const r = stage.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    for (const b of stage.querySelectorAll('[data-zoom]'))
      b.onclick = () =>
        b.dataset.zoom === 'fit' ? reset() : zoom(b.dataset.zoom === 'plus' ? 1.25 : 0.8);
    stage.onwheel = (e) => {
      if (!points.size) {
        e.preventDefault();
        zoom(Math.exp(-clamp(e.deltaY, -150, 150) * 0.002), local(e));
      }
    };
    function cancel() {
      if (drag?.node && drag.moved) {
        drag.node.position = drag.old;
        draw();
      }
      preview.remove();
      drag = null;
      points.clear();
    }
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    function pinch() {
      const [a, b] = points.values();
      return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, span: Math.max(1, distance(a, b)) };
    }
    // Pointer-up may scroll to the details or open a dialog. Suppress the
    // follow-up touch click at the old coordinates, leaving native controls alone.
    stage.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable && e.target.closest('.gc-node, .ge-port')) e.preventDefault();
      },
      { passive: false },
    );
    stage.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest('.gc-controls, .gc-status') || points.size >= 2)
        return;
      const at = local(e);
      stage.setPointerCapture(e.pointerId);
      points.set(e.pointerId, at);
      if (points.size === 2) {
        preview.remove();
        if (drag?.node) {
          drag.node.position = drag.old;
          draw();
        }
        drag = null;
        return;
      }
      const hit = index.get(e.target.closest('[data-node]')?.dataset.node);
      const port = index.get(e.target.closest('[data-port]')?.dataset.port);
      if (port && moving && !saving && !stale) {
        status.textContent = '';
        drag = { port, at };
        return;
      }
      const node = moving && tree.editable && !saving && !stale ? hit : null;
      drag = { hit, node, old: node?.position, at, view: { ...view } };
    };
    stage.onpointermove = (e) => {
      if (!points.has(e.pointerId)) return;
      const before = points.size === 2 ? pinch() : null,
        at = local(e);
      points.set(e.pointerId, at);
      if (before) {
        const after = pinch();
        zoom(after.span / before.span, before.mid, after.mid);
        return;
      }
      if (!drag || (!drag.moved && distance(drag.at, at) < 5)) return;
      drag.moved = true;
      const dx = at.x - drag.at.x,
        dy = at.y - drag.at.y;
      if (drag.port) {
        if (!preview.isConnected) links.append(preview);
        const { x, y } = coords(drag.port);
        preview.setAttribute(
          'd',
          `M${x + portOffset().x} ${y + portOffset().y} L${(at.x - view.x) / view.scale} ${(at.y - view.y) / view.scale}`,
        );
      } else if (drag.node) {
        const origin = project(drag.old, vertical);
        drag.node.position = unproject(
          { x: origin.x + dx / view.scale, y: origin.y + dy / view.scale },
          vertical,
        );
        draw();
      } else {
        view.x = drag.view.x + dx;
        view.y = drag.view.y + dy;
        render();
      }
    };
    stage.onpointerup = (e) => {
      if (!points.delete(e.pointerId)) return;
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.port) {
        preview.remove();
        if (stale || saving) return;
        const target = document.elementFromPoint(e.clientX, e.clientY);
        if (!stage.contains(target) || target.closest('.gc-controls,.gc-status')) return;
        const n = index.get(target.closest('[data-node]')?.dataset.node);
        if (d.moved && n) {
          if (
            !tree.editable ||
            n.p.state === 'achieved' ||
            !allowedParents(nodes, n, n.side).includes(d.port)
          ) {
            status.textContent = 'Tuto vazbu nelze vytvořit.';
            return;
          }
          edit.form('links', { node: n, parent: d.port });
        } else {
          const p = local(e);
          const point = d.moved
            ? unproject(
                { x: (p.x - view.x) / view.scale - W / 2, y: (p.y - view.y) / view.scale - H / 2 },
                vertical,
              )
            : null;
          edit.form('add', { parent: d.port, point });
        }
        return;
      }
      if (!d.moved && d.hit) select(d.hit, true);
      if (d.moved && d.node) {
        select(d.node);
        save(d.node, d.old);
      }
    };
    stage.onlostpointercapture = stage.onpointercancel = (e) => {
      if (points.has(e.pointerId)) cancel();
    };
    world.onclick = (e) => {
      const b = e.target.closest('[data-node]');
      if (b && e.detail === 0) select(index.get(b.dataset.node), true);
    };
    world.onfocusin = (e) => {
      const n = index.get(e.target.dataset.node || e.target.dataset.port);
      if (!n || !view || points.size) return;
      const p = coords(n),
        x = p.x * view.scale + view.x,
        y = p.y * view.scale + view.y;
      if (
        x < 0 ||
        y < 0 ||
        x + W * view.scale > stage.clientWidth ||
        y + H * view.scale > stage.clientHeight - 50
      )
        center(n);
    };
    stage.onkeydown = (e) => {
      if (e.target.closest('.gc-controls, .gc-status')) return;
      if (e.key === 'Escape') {
        cancel();
        return;
      }
      if (e.key === '0') return reset();
      if (e.key === '+' || e.key === '=') return zoom(1.25);
      if (e.key === '-') return zoom(0.8);
      const step = e.shiftKey ? 50 : 10;
      const delta = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[e.key];
      if (!delta) return;
      e.preventDefault();
      const [dx, dy] = delta,
        n = index.get(e.target.dataset.node);
      if (moving && tree.editable && n) {
        if (!saving && !stale && !points.size) {
          const old = n.position,
            p = coords(n);
          n.position = unproject({ x: p.x + dx, y: p.y + dy }, vertical);
          draw();
          select(n);
          save(n, old);
        }
      } else {
        view.x -= dx;
        view.y -= dy;
        render();
      }
    };
    reset(true);
    setMode(editing);
    const observer = new ResizeObserver(() => reset(true));
    observer.observe(stage);
    return () => {
      observer.disconnect();
      cancel();
    };
  }
  return {
    open,
    reward: rewards.open,
    async resume(row) {
      const identity = auth.current;
      const result = await goalWorkflow(auth, browser, api, null, [], 'resume', row,
        () => auth.current === identity);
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
