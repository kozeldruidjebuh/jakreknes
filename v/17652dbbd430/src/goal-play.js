import { treeScheme } from './goals.js';
import { safe, title } from './ui.js';
import { sources } from './goal-editor.js';
import { createProgress } from './progress.js';

export function starterCommand(spec, version, role, fields, request = crypto.randomUUID()) {
  const personal = spec.scope === 'personal';
  if (
    !fields.name.trim() ||
    !fields.source ||
    !(personal ? fields.kind === 'task' : ['format', 'activity'].includes(fields.kind)) ||
    !['after', 'all'].includes(fields.history)
  )
    throw new TypeError();
  return {
    p_action: 'create',
    p_data: {
      request,
      version,
      id: spec.id,
      scheme: treeScheme(fields.scheme),
      name: fields.name.trim(),
      participant: personal ? role.toLowerCase() : 'pair',
      kind: fields.kind,
      source: fields.source,
      history: fields.history === 'all',
    },
  };
}

export function decisions(claim) {
  if (!claim) return ['manual'];
  if (claim.decision !== null) return [];
  return claim.mine ? ['withdraw'] : ['confirm', 'reject'];
}
const actions = {
  manual: 'Potvrdit splnění',
  participation: 'Potvrdit účast',
  confirm: 'Souhlasím',
  reject: 'Odmítnout',
  withdraw: 'Stáhnout potvrzení',
};
function controls(panel, progress, fields, ops, refresh, description) {
  const line = document.createElement('div'),
    status = document.createElement('p');
  line.className = 'gp-actions';
  status.setAttribute('role', 'status');
  panel.append(line, status);
  for (const op of ops) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.progress = op;
    b.textContent = actions[op];
    line.append(b);
    b.onclick = () => {
      if (!confirm(actions[op] + '?\n' + description)) return;
      const send = progress.prepare(op, { ...fields, signed: true });
      async function attempt() {
        line.replaceChildren();
        status.textContent = 'Ukládám…';
        try {
          await send();
          if (panel.isConnected) refresh();
        } catch (e) {
          status.textContent = e.reason || 'Výsledek se nepodařilo ověřit.';
          const retry = !e.status || e.status >= 500 || e.status === 408;
          b.textContent = retry ? 'Opakovat' : 'Načíst znovu';
          b.onclick = retry ? attempt : refresh;
          line.append(b);
        }
      }
      attempt();
    };
  }
}
export function play(aside, progress, rpc, tree, node, refresh) {
  const panel = document.createElement('div');
  panel.className = 'gp-play';
  aside.append(panel);
  const {
    p,
    body: { rule: r },
  } = node;
  if (!p.manual) {
    const source = document.createElement('p');
    source.textContent = 'Načítám zdroj…';
    panel.append(source);
    sources(rpc, r.kind, r.source)
      .then((list) => {
        source.textContent = 'Zdroj · ' + (list[r.source] || 'Už není dostupný');
      })
      .catch(() => {
        source.textContent = 'Zdroj nelze načíst.';
      });
  }
  if (p.state === 'achieved') {
    panel.insertAdjacentHTML(
      'beforeend',
      `<p>Splněno ${new Date(p.achieved).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague' })}</p>`,
    );
  } else if (p.manual && p.state !== 'locked') {
    const claim = p.claim;
    panel.innerHTML = `<p>${!claim ? 'Po tvém potvrzení musí splnění potvrdit i druhý.' : claim.mine ? 'Čeká na potvrzení druhého.' : 'Druhý už splnění potvrdil. Souhlasíš?'}</p>`;
    controls(
      panel,
      progress,
      { tree: { tree: tree.id, items: [p] }, node, claim },
      decisions(claim),
      refresh,
      node.body.title,
    );
  } else if (p.state === 'open' && r.participant !== 'pair' && r.kind !== 'task') {
    panel.insertAdjacentHTML(
      'beforeend',
      '<small>U potvrzeného termínu otevři průběh a potvrďte oba účast na konkrétní položce.</small>',
    );
  }
}
export function participation(body, auth, row, changed, focus) {
  const progress = createProgress(auth.rpc);
  const box = document.createElement('div');
  body.append(box);
  async function draw() {
    const { items } = await progress.participants(row.id);
    if (!box.isConnected) return;
    box.innerHTML =
      '<h4>Účast pro osobní cíle</h4><small>Účast na každé položce potvrzujete oba zvlášť.</small>';
    for (const item of row.options.filter((x) => row.selected.includes(x.key))) {
      const section = document.createElement('div');
      section.className = 'gp-people';
      section.innerHTML = '<strong>' + safe(item.body?.title || item.label) + '</strong>';
      box.append(section);
      for (const participant of ['daniel', 'gabriela']) {
        const claim = items.find((c) => c.key === item.key && c.participant === participant);
        const panel = document.createElement('div');
        panel.innerHTML = `<span>${title(participant)}${claim ? (claim.decision === 'confirm' ? ' · potvrzeno' : claim.mine ? ' · čeká na druhého' : ' · čeká na tebe') : ''}</span>`;
        section.append(panel);
        if (focus?.key === item.key && focus.participant === participant) {
          panel.className = 'gp-focus';
          requestAnimationFrame(() => panel.scrollIntoView({ block: 'center' }));
        }
        controls(
          panel,
          progress,
          { occurrence: row, key: item.key, participant, claim },
          claim ? decisions(claim) : ['participation'],
          () => {
            changed(row);
            load();
          },
          title(participant) + ' · ' + (item.body?.title || item.label),
        );
      }
    }
  }
  function load() {
    draw().catch(() => {
      box.textContent = 'Účast se nepodařilo načíst.';
    });
  }
  load();
}
