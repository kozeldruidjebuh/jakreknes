import { safe, plain } from './ui.js';
import { sceneKey } from './tree-scenes.js';
import { stop } from './goal-map.js';
import { mark } from './marks.js';

// Topological levels keep all predecessors above the goal, even after wrapping.
export function rowsFor(nodes) {
  const next = new Map(nodes.map((n) => [n.id, []])),
    left = new Map();
  for (const n of nodes) {
    left.set(n.id, n.parents.length);
    for (const id of n.parents) next.get(id).push(n);
  }
  const rows = [];
  let layer = nodes.filter((n) => !n.parents.length),
    seen = 0;
  while (layer.length) {
    const following = [];
    layer.sort(
      (a, b) => a.position.y - b.position.y || a.position.x - b.position.x || a.id.localeCompare(b.id),
    );
    for (let i = 0; i < layer.length; i += 5) rows.push(layer.slice(i, i + 5));
    for (const n of layer) {
      seen++;
      for (const child of next.get(n.id)) {
        left.set(child.id, left.get(child.id) - 1);
        if (!left.get(child.id)) following.push(child);
      }
    }
    layer = following;
  }
  if (seen !== nodes.length) throw { reason: 'Zkontroluj návaznosti cílů.' };
  return rows;
}
const glyphs = {
  gallery: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  menu: 'M5 12h.2M12 12h.2M19 12h.2',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  up: 'M5 15l7-7 7 7',
  down: 'M5 9l7 7 7-7',
  close: 'M5 5l14 14M19 5L5 19',
};
const key = (id, label) =>
  `<button type="button" data-tree="${id}" title="${label}" aria-label="${label}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="${id === 'menu' ? 4 : 2}" aria-hidden="true"><path d="${glyphs[id]}"/></svg></button>`;
const count = (items) =>
  items.filter((n) => (n.p || n).state === 'achieved').length + ' / ' + items.length;
const sheet = (name, label, body) =>
  `<dialog class="jr-sheet tr-sheet" data-panel="${name}" aria-label="${label}"><div class="tr-top"><strong>${label}</strong>${key('close', 'Zavřít')}</div>${body}</dialog>`;
export function treeScreen(root, items, tree, nodes, labels, notice, open, progress) {
  const rows = rowsFor(nodes),
    idx = items.findIndex((t) => t.id === tree.id);
  const q = (s) => root.querySelector(s),
    btn = (id) => q('[data-tree=' + id + ']');
  root.innerHTML = `<div class="tr-top tr-head">${key('gallery', 'Galerie stromů')}<strong>${safe(tree.name)}<small> ${count(nodes)}</small></strong>${tree.pending.length ? '<button data-ge="proposals">Návrhy · ' + tree.pending.length + '</button>' : ''}${key('menu', 'Možnosti stromu')}</div>
 ${notice ? '<p role="status">' + safe(notice) + '</p>' : ''}
 <div class="tr-stage gm-map gm-rpg" data-scene="${sceneKey(tree.wallpaper)}" tabindex="0" role="group" aria-label="Strom úspěchů">
 ${
   rows.length
     ? '<div class="tr-track"><svg aria-hidden="true"></svg>' +
       rows
         .map(
           (row) =>
             `<div class="tr-row" data-size="${row.length}">${row.map((n) => stop(n, labels[n.p.state], mark(n.p.state), true)).join('')}</div>`,
         )
         .join('') +
       '</div>'
     : '<div class="tr-empty">' +
       (tree.scheme === null
         ? tree.editable
           ? '<button data-ge="scheme">Vybrat schéma</button>'
           : 'Schéma vybere vlastník stromu.'
         : '<button data-ge="add">＋ První cíl</button>') +
       '</div>'
 }
 </div>
 <div class="tr-nav">${key('prev', 'Předchozí strom')}${key('up', 'O řadu výš')}<output aria-live="polite"></output>${key('down', 'O řadu níž')}${key('next', 'Další strom')}</div>
 ${sheet('gallery', 'Stromy', '<div class="tr-list">' + items.map((t, i) => `<button data-index="${i}" aria-pressed="${i === idx}"><span class="tr-art gm-rpg" data-scene="${sceneKey(i === idx ? tree.wallpaper : t.wallpaper)}"></span><strong>${safe(t.name)}</strong><small>${i === idx ? count(nodes) : '…'}</small></button>`).join('') + '</div>')}
 ${sheet('menu', 'Možnosti stromu', '<div class="ge-tools"><button data-ge="create">＋ Nový strom</button>' + (nodes.length ? '<button data-ge="add">＋ Další cíl</button><button data-toggle>Upravit strom</button><button data-search>Najít cíl</button>' : '') + '</div>')}
 ${sheet('find', 'Najít cíl', '<input type="search" placeholder="Název cíle" aria-label="Název cíle"><div class="tr-results"></div>')}
 ${sheet('node', 'Detail cíle', '<aside class="gc-detail"></aside>')}`;
  const panel = (name) => q('[data-panel=' + name + ']');
  for (const d of root.querySelectorAll('.tr-sheet')) {
    d.querySelector('[data-tree=close]').onclick = () => d.close();
    d.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('[data-ge],[data-toggle],[data-search]')) d.close();
      },
      true,
    );
  }
  btn('menu').onclick = () => panel('menu').showModal();
  const gallery = panel('gallery');
  let loading = false;
  btn('gallery').onclick = async () => {
    gallery.showModal();
    if (loading) return;
    loading = true;
    for (const b of gallery.querySelectorAll('[data-index]')) {
      if (!gallery.open || !gallery.isConnected) break;
      const field = b.querySelector('small');
      if (field.textContent !== '…') continue;
      try {
        field.textContent = count((await progress.tree(items[b.dataset.index].id)).items);
      } catch {
        field.textContent = '—';
      }
    }
    loading = false;
  };
  gallery.onclick = (e) => {
    const b = e.target.closest('[data-index]');
    if (b) {
      gallery.close();
      if (+b.dataset.index !== idx) open(items[b.dataset.index].id);
    }
  };
  const stage = q('.tr-stage'),
    track = q('.tr-track'),
    out = q('.tr-nav output');
  const buttons = [...stage.querySelectorAll('[data-node]')];
  const spots = new Map();
  let extra = 0;
  const step = 138;
  const rowEls = [...stage.querySelectorAll('.tr-row')];
  function layout(editing, add) {
    for (const b of stage.querySelectorAll('.tr-plus,.tr-extra')) b.remove();
    extra = editing ? 1 : 0;
    const width = (r) => Math.min(5, r.length + extra);
    const xAt = (j, n) => 50 + (j - (n - 1) / 2) * Math.min(31, 96 / n);
    function plus(parent, x, el, i) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tr-plus';
      b.textContent = '＋';
      b.dataset.row = i;
      b.setAttribute('aria-label', parent ? 'Navázat na ' + parent.body.title : 'Nový výchozí cíl');
      b.style.left = x + '%';
      b.onclick = (e) => {
        if (!ignore || !e.detail) add(parent);
      };
      el.append(b);
    }
    rowEls.forEach((el, i) => {
      const r = rows[i];
      el.dataset.size = width(r);
      if (editing && r.length < 5)
        plus(
          nodes.find((n) => n.id === r.at(-1).parents[0]),
          xAt(r.length, width(r)),
          el,
          i,
        );
    });
    if (editing) {
      const el = document.createElement('div');
      el.className = 'tr-row tr-extra';
      track.append(el);
      const last = rows.at(-1);
      last.forEach((n, j) => plus(n, xAt(j, last.length), el, rows.length));
    }
    rows.forEach((row, i) =>
      row.forEach((n, j) => {
        const x = xAt(j, width(row));
        spots.set(n.id, { x, i });
      }),
    );
    for (const b of buttons) {
      const { x, i } = spots.get(b.dataset.node);
      b.style.left = x + '%';
      b.toggleAttribute('data-dense', width(rows[i]) >= 4);
    }
    if (track) {
      const svg = track.querySelector('svg');
      svg.replaceChildren();
      svg.setAttribute('viewBox', '0 0 100 ' + rows.length * step);
      svg.style.height = rows.length * step + 'px';
      svg.setAttribute('preserveAspectRatio', 'none');
      for (const n of nodes)
        for (const id of n.parents) {
          const a = spots.get(id),
            b = spots.get(n.id),
            y = a.i * step + 48,
            z = b.i * step + 48;
          const path = document.createElementNS(svg.namespaceURI, 'path');
          const rail = a.x + b.x < 100 ? 2 : 98;
          path.setAttribute(
            'd',
            `M${a.x} ${y}V${y + 82}` + (b.i > a.i + 1 ? `H${rail}V${z - 56}` : '') + `H${b.x}V${z}`,
          );
          path.setAttribute('vector-effect', 'non-scaling-stroke');
          if (n.side) path.setAttribute('stroke-dasharray', '4 5');
          svg.append(path);
        }
    }
  }
  layout(false);
  let row = 0;
  function move(to) {
    const visible = Math.max(1, Math.floor((stage.clientHeight + 18) / step)),
      end = Math.max(0, rows.length + extra - visible);
    row = Math.max(0, Math.min(end, to));
    if (track) track.style.transform = 'translateY(' + -row * step + 'px)';
    for (const b of buttons) {
      const i = spots.get(b.dataset.node).i;
      b.inert = i < row || i >= row + visible;
    }
    for (const b of stage.querySelectorAll('.tr-plus'))
      b.inert = +b.dataset.row < row || +b.dataset.row >= row + visible;
    btn('up').disabled = !row;
    btn('down').disabled = row === end;
    out.textContent = rows.length
      ? row + 1 + '–' + Math.min(rows.length + extra, row + visible) + ' / ' + (rows.length + extra)
      : 'Bez cílů';
  }
  btn('prev').disabled = idx <= 0;
  btn('next').disabled = idx >= items.length - 1;
  btn('prev').onclick = () => open(items[idx - 1].id);
  btn('next').onclick = () => open(items[idx + 1].id);
  btn('up').onclick = () => move(row - 1);
  btn('down').onclick = () => move(row + 1);
  const keys = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'prev', ArrowRight: 'next' };
  stage.onkeydown = (e) => {
    if (keys[e.key]) {
      e.preventDefault();
      btn(keys[e.key]).click();
      stage.focus();
    }
  };
  let start,
    ignore = false;
  stage.onpointerdown = (e) => {
    start = e.isPrimary ? [e.clientX, e.clientY] : null;
    ignore = false;
    if (start) (e.target.closest('button') || stage).setPointerCapture(e.pointerId);
  };
  stage.onpointercancel = () => (start = null);
  stage.onpointerup = (e) => {
    if (!start) return;
    const dx = e.clientX - start[0],
      dy = e.clientY - start[1];
    start = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return;
    ignore = true;
    if (Math.abs(dx) > Math.abs(dy) * 1.3 && Math.abs(dx) > 48) btn(dx < 0 ? 'next' : 'prev').click();
    else if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 28) move(row + Math.sign(-dy));
  };
  const observer = new ResizeObserver(() => move(row));
  observer.observe(stage);
  move(0);
  return {
    panel,
    buttons,
    stage,
    editSlots(editing, add) {
      layout(editing, add);
      move(row);
    },
    dispose: () => observer.disconnect(),
    reveal(id) {
      move(spots.get(id).i - 1);
    },
    bind(select) {
      stage.onclick = (e) => {
        const b = e.target.closest('[data-node]');
        if (b && (!ignore || !e.detail)) select(b.dataset.node);
      };
      if (!nodes.length) return;
      const search = panel('find'),
        input = search.querySelector('input'),
        results = q('.tr-results');
      q('[data-search]').onclick = () => {
        search.showModal();
        input.focus();
      };
      results.innerHTML = nodes.filter(n=>!n.veil)
        .map((n) => '<button data-result="' + safe(n.id) + '">' + safe(n.body.title) + '</button>')
        .join('');
      input.oninput = () => {
        for (const b of results.children)
          b.hidden = !plain(b.textContent).includes(plain(input.value.trim()));
      };
      results.onclick = (e) => {
        if (e.target.dataset.result) {
          search.close();
          select(e.target.dataset.result, true);
        }
      };
    },
  };
}
