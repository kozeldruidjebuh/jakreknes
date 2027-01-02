export const modes = { fog: 'Postupně', full: 'Ukázat vše', secret: 'Tajné' };
export function required(gate, total) {
  if (gate === 'all') return total;
  if (gate === 'any') return Math.min(1, total);
  if (total >= 2 && /^min:[1-9][0-9]{0,8}$/.test(gate) && Number(gate.slice(4)) <= total)
    return Number(gate.slice(4));
  throw new TypeError('Neplatný počet cílů');
}
export function gateLabel(gate, total) {
  return gate === 'all'
    ? 'Všechny předchozí cíle'
    : gate === 'any'
      ? 'Stačí jeden'
      : 'Alespoň ' + required(gate, total) + ' z ' + total;
}
// A goal is near if finishing already unlocked predecessors can unlock it.
export function presentGoals(tree, nodes) {
  const available = new Set(nodes.filter((n) => n.p.state !== 'locked').map((n) => n.id));
  return nodes.map((n) => {
    if (n.p.state !== 'locked') return n;
    const mode = tree.overrides?.[n.id] ?? tree.visibility ?? 'fog';
    if (
      mode === 'full' ||
      (mode === 'fog' &&
        n.parents.filter((id) => available.has(id)).length >= required(n.gate, n.parents.length))
    )
      return n;
    return {
      ...n,
      veil: mode,
      body: { title: mode === 'secret' ? 'Tajný cíl' : 'Cíl v mlze', description: '', icon: 'lock' },
      p: { state: 'locked', amount: 0, target: 1 },
    };
  });
}
export function visibilityControl(root, tree, auth, reload) {
  if (!tree.editable || !Number.isSafeInteger(tree.visibilityRev)) return () => {};
  function mount(host, node) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.visibility = node ? 'node' : 'tree';
    button.textContent = node ? 'Viditelnost cíle' : 'Zamčené cíle';
    host.append(button);
    button.onclick = () => {
      const parent = host.closest('dialog');
      const options = node ? { inherit: 'Podle stromu', ...modes } : modes;
      const initial = node ? (tree.overrides?.[node.id] ?? 'inherit') : tree.visibility;
      const dlg = document.createElement('dialog');
      dlg.className = 'jr-sheet tr-sheet gv-dialog';
      dlg.setAttribute('aria-label', button.textContent);
      dlg.innerHTML =
        '<h3>' +
        button.textContent +
        '</h3><div class="gv-choices">' +
        Object.entries(options)
          .map(([v, label]) => '<button data-mode="' + v + '">' + label + '</button>')
          .join('') +
        '</div><p role="status"></p><p role="alert"></p><div class="ta-actions"><button>Zrušit</button><button class="primary">Uložit</button></div>';
      root.append(dlg);
      let selected,
        busy = false;
      const info = {
        fog: 'Nejbližší cíle uvidíš. Vzdálenější zůstanou v mlze.',
        full: 'Názvy a podmínky uvidíš i před odemčením.',
        secret: 'Do odemčení uvidíš jen zámek.',
      };
      function choose(v) {
        selected = v;
        for (const b of dlg.querySelectorAll('[data-mode]'))
          b.setAttribute('aria-pressed', String(b.dataset.mode === v));
        dlg.querySelector('[role=status]').textContent = info[v === 'inherit' ? tree.visibility : v];
      }
      for (const b of dlg.querySelectorAll('[data-mode]')) b.onclick = () => choose(b.dataset.mode);
      choose(initial);
      dlg.onclose = () => dlg.remove();
      dlg.oncancel = (e) => {
        if (busy) e.preventDefault();
      };
      dlg.querySelector('.ta-actions button').onclick = () => dlg.close();
      dlg.querySelector('.primary').onclick = async () => {
        if (busy) return;
        if (selected === initial) return dlg.close();
        busy = dlg.inert = true;
        try {
          const result = await auth.rpc('tree_visibility', {
            p_tree: tree.id,
            p_node: node?.id ?? null,
            p_expected: tree.visibilityRev,
            p_mode: selected,
          });
          if (
            result?.id !== tree.id ||
            (node ? (result.overrides?.[node.id] ?? 'inherit') : result.visibility) !== selected
          )
            throw Error();
          if (!dlg.isConnected) return;
          dlg.close();
          parent.close();
          if (!root.hidden) reload(node?.id);
        } catch (e) {
          dlg.querySelector('[role=alert]').textContent =
            e.reason || 'Uložení se nepodařilo ověřit. Obnov strom.';
        } finally {
          busy = dlg.inert = false;
        }
      };
      dlg.showModal();
    };
  }
  mount(root.querySelector('.ge-tools'));
  return mount;
}
