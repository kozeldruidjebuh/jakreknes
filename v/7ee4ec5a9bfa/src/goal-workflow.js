import {appearance,goalTiles} from './tree-appearance.js';
import {scenes} from './tree-scenes.js';
import { createWorkflows } from './workflows.js';
import { safe, title } from './ui.js';
import { iconField, iconLabel } from './icon-picker.js';
import {
  allowedParents,
  placement,
  select,
  options,
  sources,
  kinds,
  gates,
  paths,

} from './goal-editor.js';
import { recovery } from './idea-recovery.js';
import { createProgress } from './progress.js';

const periods = {
  '': 'Vyber období',
  after: 'Od odemknutí cíle',
  all: 'Včetně potvrzené historie',
};
const sourceTypes = { format: 'format', idea: 'idea', task: 'category', activity: 'activity' };
const scopes = { shared: 'Společný strom', personal: 'Můj osobní strom' };
const append = (panel, html) => panel.insertAdjacentHTML('beforeend', html);
const invalid = () => {
  throw new Error('invalid_draft');
};

export function goalDraft(mode, tree, { node, parent, point } = {}) {
  const b = node?.body,
    r = b?.rule;
  const parents = new Set(node?.parents);
  if (parent) parents.add(parent.id);
  return {
    fields: {
      mode,
      title: b?.title || '',
      description: b?.description || '',
      icon: b?.icon || 'star',
      branch: node?.side || parent?.side ? 'side' : 'main',
      gate: node?.gate || 'all',
      kind: r?.kind || 'manual',
      count: String(r?.count || 1),
      participants: r?.participant || tree.owner || 'pair',
      history: r?.history === undefined ? '' : r.history ? 'all' : 'after',
      category: r?.source || '',
    },
    // Keep the drop point and ordered parent IDs, never their labels or rewards.
    answers: [tree.id, tree.rev, node?.id || null, point?.x ?? null, point?.y ?? null, ...parents],
  };
}

export function goalTarget(body, tree) {
  const [id, rev, nodeId, x, y, ...parents] = body.answers || [];
  const op = body.fields.mode;
  if (
    !['add', 'links', 'edit'].includes(op) ||
    id !== tree.id ||
    !Number.isSafeInteger(rev) ||
    !(
      (x === null && y === null) ||
      [x, y].every((v) => Number.isInteger(v) && Math.abs(v) <= 1000000)
    )
  )
    invalid();
  const node = tree.nodes.find((n) => n.id === nodeId);
  if (op === 'add' ? nodeId !== null : !node || !tree.editable) invalid();
  return { node, parents, stale: rev !== tree.rev, point: x === null ? null : { x, y } };
}

function configure(spec, op, tree) {
  const add = op === 'add',
    direct = add && tree.editable;
  const names = {
    create: 'Nový strom',
    starter: 'Strom ze šablony',
    add: direct ? 'Přidat cíl' : 'Navrhnout cíl',
    edit: 'Upravit cíl',
    links: 'Upravit návaznosti',
  };
  spec.title = names[op];
  spec.steps = {
    create: ['Název a vlastník', 'Vzhled'],
    starter: ['Šablona a název', 'Vzhled', 'Zdroj a období'],
    add: ['Cíl a větev', 'Podmínka', 'Návaznosti'],
    edit: ['Zadání cíle', 'Podmínka'],
    links: ['Návaznosti'],
  }[op];
  spec.submitLabel = ['create', 'starter'].includes(op)
    ? 'Vytvořit strom'
    : direct
      ? 'Přidat cíl'
      : 'Odeslat návrh';
}

// Never combine two different rule sets, template versions or parent selections.
export function mergeGoals(base, local, remote, prefer) {
  if (!base) return null;
  const keys = ['create', 'starter'].includes(base.fields.mode) ? ['name'] : ['title', 'description', 'icon'];
  const structure = body => JSON.stringify([body.answers, body.refs,
    Object.entries(body.fields).filter(([k]) => !keys.includes(k)).sort()]);
  if ([local, remote].some(body => structure(body) !== structure(base))) return null;
  const result = structuredClone(local);
  for (const key of keys) {
    const a = base.fields[key], b = local.fields[key], c = remote.fields[key];
    if (b === c || a === c) continue;
    if (a === b || prefer === 'remote') result.fields[key] = c;
    else if (prefer !== 'local') return null;
  }
  return result;
}

export async function goalWorkflow(auth, browser, api, current, nodes, action, initial, active) {
  const identity = auth.current;
  let tree = current,
    catalog;
  const treeSpec = {
    title: 'Strom',
    draftLabel: 'Strom',
    mount,
    async restore(body) {
      const op = body.fields.mode;
      if (!['create', 'starter'].includes(op)) invalid();
      if (op === 'starter') {
        if (!navigator.onLine) throw new Error('goal_online');
        catalog = await auth.rpc('starter', { p_action: 'list', p_data: {} });
        if (!catalog.items.length) throw new Error('not_found');
      }
      configure(treeSpec, op);
    },
  };
  const goalSpec = {
    title: 'Cíl',
    draftLabel: 'Cíl',
    mount,
    async restore(body) {
      if (!navigator.onLine) throw new Error('goal_online');
      const id = body.answers?.[0];
      const [graph, progress] = await Promise.all([api.get(id), createProgress(auth.rpc).tree(id)]);
      const { node } = goalTarget(body, graph);
      if (graph.rev !== progress.rev || graph.id !== progress.tree || graph.scheme === null)
        throw new Error('conflict');
      if (
        node &&
        !progress.items.some(
          (p) => p.id === node.id && p.version === node.version && p.state !== 'achieved',
        )
      )
        throw new Error('not_found');
      tree = graph;
      nodes = graph.nodes;
      configure(goalSpec, body.fields.mode, tree);
    },
  };
  const flow = createWorkflows(auth, { tree: treeSpec, goal: goalSpec }, () => browser.reset());
  if (action === 'resume') return flow.resume(initial);
  if (action === 'drafts') return flow.browse('goals');
  if (['create', 'starter'].includes(action)) {
    const draft = { fields: { mode: action } };
    await treeSpec.restore(draft);
    if (auth.current === identity && active()) return flow.start('tree', draft);
    return;
  }
  configure(goalSpec, action, tree);
  return flow.start('goal', goalDraft(action, tree, initial));

  function mount(args) {
    if (navigator.onLine) recovery(auth).catch(() => {});
    let form = build(args);
    return {
      atomicDraft: true,
      merge: mergeGoals,
      read: () => form.read(),
      summary: () => form.summary(),
      submit: data => form.submit(data),
      apply(body) {
        if (body.fields.mode !== args.body.fields.mode) invalid();
        const panels = args.panels.map(panel => {
          const fresh = panel.cloneNode(false);
          fresh.append(panel.querySelector('legend').cloneNode(true));
          return fresh;
        });
        const next = build({ ...args, panels, body });
        panels.forEach((panel, i) => {
          args.panels[i].replaceWith(panel);
          args.panels[i] = panel;
        });
        form = next;
      },
    };
  }

  function build({ panels, body, signal, refresh }) {
    const f = body.fields,
      op = f.mode,
      starter = op === 'starter',
      isTree = starter || op === 'create',
      add = op === 'add',
      links = op === 'links',
      withParents = links || add;
    const target = isTree ? {} : goalTarget(body, tree);
    const { node, stale } = target;
    const [first, second, third] = panels;
    for (const p of panels) p.classList.add('gw-step');
    const field = (name) => panels.map((p) => p.querySelector(`[name="${name}"]`)).find(Boolean);
    const value = (name) => field(name)?.value ?? '';
    const text = (name) => field(name)?.selectedOptions?.[0]?.textContent || '';
    const selected = () =>
      Array.from(panels.at(-1).querySelectorAll('[name=parent]:checked'), (el) => el.value);
    const sourcePanel = starter ? third : second;
    const sourceHtml = '<label>Zdroj<select required name="source"></select></label>';
    const participant = tree?.owner
      ? { [tree.owner]: title(tree.owner) }
      : { pair: 'Oba', daniel: 'Daniel', gabriela: 'Gabriela' };
    let template,
      generation = 0,
      revisions = new Map(),
      loading = false, unavailable = false;
    const choices = new Map([[f.kind, f.category]]);
    const reviewedSources = new Set();
    async function loadSources() {
      const key = ++generation,
        kind = value('kind'),
        source = field('source');
      const manual = kind === 'manual';
      if (!starter) {
        const group = second.querySelector('.gw-auto');
        group.hidden = manual;
        for (const el of group.querySelectorAll('input,select')) el.disabled = manual;
        field('description').required = manual;
        field('description').oninput();
      }
      unavailable = false;
      loading = !manual;
      if (manual) return;
      source.innerHTML = '<option value="">Načítám…</option>';
      const versions = new Map();
      try {
        const list = await sources(auth.rpc, kind, null, versions);
        if (signal.aborted || key !== generation) return;
        revisions = versions;
        const id = choices.get(kind);
        const old = body.refs?.find((r) => r.type === sourceTypes[kind] && r.id === id);
        const outdated = old && !reviewedSources.has(kind) && old.rev !== versions.get(id);
        source.innerHTML = options(
          {
            '': !Object.keys(list).length
              ? 'Žádný dostupný zdroj'
              : outdated
                ? 'Vyber znovu zdroj'
                : 'Vyber zdroj',
            ...list,
          },
          outdated ? '' : id,
        );
      } catch {
        if (key === generation) unavailable = true;
        if (key === generation) source.innerHTML = '<option value="">Zdroj nelze načíst</option>';
      } finally {
        if (key === generation && !signal.aborted) {
          loading = false;
          refresh();
        }
      }
    }
    function bindSources() {
      field('kind').onchange = loadSources;
      field('source').onchange = () => {
        reviewedSources.add(value('kind'));
        choices.set(value('kind'), value('source'));
      };
      const note = document.createElement('p');
      sourcePanel.append(note);
      const period = () =>
        (note.textContent =
          value('kind') !== 'manual' && value('history') === 'all'
            ? 'Dříve potvrzené záznamy mohou ihned splnit i více cílů.'
            : '');
      field('history').onchange = period;
      field('kind').addEventListener('change', period);
      period();
      loadSources();
    }
    function checkText(name) {
      const el = field(name);
      el.oninput = () =>
        el.setCustomValidity(el.required && !el.value.trim() ? 'Vyplň prosím text.' : '');
      el.oninput();
    }
    if (isTree) {
      if (starter)
        append(
          first,
          select(
            'Šablona',
            'template',
            Object.fromEntries(catalog.items.map((t) => [t.id, t.name])),
            f.rule,
          ) + '<div class="gw-preview"></div>',
        );
      append(first, '<label>Název stromu<input required maxlength="120" name="name"></label>');
      appearance(second,f.memo);
      if (!starter)
        append(
          first,
          select('Pro koho', 'scope', scopes, f.scope) +
            '<p>Strom uvidíte oba. U osobního stromu může druhý člen navrhovat cíle.</p>',
        );
      else {
        const preview = first.querySelector('.gw-preview');
        function choose(initial) {
          template = catalog.items.find((t) => t.id === value('template'));
          const personal = template.scope === 'personal';
          preview.textContent = [
            scopes[template.scope],
            template.steps.map(([name]) => name).join(' → '),
            'Vedlejší cíle · ' + template.branches.map((b) => b[1]).join(' · '),
          ].join('\n');
          if (!initial && value('name') === field('name').defaultValue)
            field('name').value = template.name;
          field('name').defaultValue = template.name;
          const types = personal
            ? { task: kinds.task }
            : { format: kinds.format, activity: kinds.activity };
          field('kind').innerHTML = options(types, initial ? f.kind : value('kind'));
          if (!initial) {
            field('name').oninput();
            loadSources();
          }
        }
        append(
          third,
          '<label>Co se počítá<select required name="kind"></select></label>' +
            sourceHtml +
            select('Započítat', 'history', periods, f.history ?? 'after') +
            '<p>Vedlejší cíle potvrzujete oba ručně. Odměny můžete doplnit později.</p>',
        );
        field('template').onchange = () => choose(false);
        choose(true);
        if (f.rule && (f.rule !== template.id || f.count !== catalog.version))
          append(
            first,
            '<label><input type="checkbox" required name="review"> Šablona se změnila. Potvrzuji nový výběr.</label>',
          );
        bindSources();
      }
      field('name').value = f.name ?? template?.name ?? '';
      checkText('name');
    } else {
      append(
        first,
        `<strong>${safe(tree.name)}${links && node.body.title!==tree.name ? ' · ' + safe(node.body.title) : ''}</strong>`,
      );
      if (stale)
        append(
          first,
          '<label><input type="checkbox" required name="review"> Strom se změnil. Potvrzuji aktuální zadání a znovu zkontroluji návaznosti.</label>',
        );
      if (!links) {
        append(
          first,
          `<label>Název cíle<input name="title" maxlength="120" required></label>${iconField(f.icon, true)}${add ? select('Větev', 'branch', paths, f.branch) : ''}`,
        );
        field('title').value = f.title;
        checkText('title');
        append(
          second,
          select('Podmínka', 'kind', kinds, f.kind) +
            `<div class="gw-auto">${sourceHtml}
 <label>Počet<input name="count" type="number" min="1" max="999999" required></label>
 ${select('Účastník', 'participant', participant, f.participants)}
 ${select('Započítat', 'history', periods, f.history)}</div>
 <label>Popis podmínky<textarea maxlength="4000" rows="3" name="description"></textarea></label>`,
        );
        field('count').value = f.count;
        field('description').value = f.description;
        checkText('description');
        bindSources();
      }
      if (withParents) {
        const last = panels.at(-1);
        append(
          last,
          '<div class="ge-parents"></div>' + select('Pro odemknutí splnit', 'gate', gates, f.gate?.startsWith('min:')?'min':f.gate)+
          '<div class="gv-count" hidden><button type="button" aria-label="Snížit počet">−</button><label>Alespoň <input name="minimum" type="number" step="1" min="1" required> <span></span></label><button type="button" aria-label="Zvýšit počet">＋</button></div>',
        );
        const box = last.querySelector('.ge-parents'),
          parents = new Set(target.parents);
        const minimum=field('minimum'),counter=minimum.closest('.gv-count');
        minimum.value=f.gate?.startsWith('min:')?f.gate.slice(4):'2';
        const [less,more]=counter.querySelectorAll('button');
        const gate = () => {
          const total=selected().length;
          field('gate').parentElement.hidden=total<2;
          counter.hidden=minimum.disabled=total<2||value('gate')!=='min';
          minimum.max=String(total);
          counter.querySelector('span').textContent='z '+total;
          less.disabled=+minimum.value<=1;
          more.disabled=+minimum.value>=total;
        };
        minimum.oninput=field('gate').onchange=gate;
        for(const [b,step] of [[less,-1],[more,1]])b.onclick=()=>{
          minimum.value=String(Math.max(1,Math.min(selected().length,+minimum.value+step)));
          minimum.dispatchEvent(new Event('input',{bubbles:true}));
        };
        function update() {
          const list = allowedParents(nodes, node, add ? value('branch') === 'side' : node.side).sort((a,b)=>Number(parents.has(b.id))-Number(parents.has(a.id)));
          box.innerHTML =
            '<strong>Předchozí cíle</strong><small>Bez výběru se cíl odemkne hned.</small><div>' +
            list
              .map(
                (n) =>
                  `<label><input type="checkbox" name="parent" value="${safe(n.id)}" ${parents.has(n.id) ? 'checked' : ''}>${safe(n.body.title)}${n.side ? ' · vedlejší' : ''}</label>`,
              )
              .join('') +
            '</div>';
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

    for(const key of ['scope','branch','gate','history','participant',...(starter?[]:['kind'])])goalTiles(field(key));
    const gateValue=()=>selected().length<2?'all':value('gate')==='min'?'min:'+Number(value('minimum')):value('gate');
    const approval = !isTree && (!add || !tree.editable);
    if (approval) append(panels.at(-1), '<p>Změna začne platit až po schválení druhým členem.</p>');
    function read() {
      const fields = { mode: op },
        refs = [];
      const data = { fields, refs };
      if (isTree) {
        Object.assign(fields, {
          name: value('name'),
          scope: template?.scope || value('scope'),
          branch: f.branch==='map'?'map':'rpg',memo:value('wallpaper'),
        });
        if (starter) {
          const reviewed = !field('review') || field('review').checked;
          Object.assign(fields, {
            rule: reviewed ? template.id : f.rule,
            count: reviewed ? catalog.version : f.count,
          });
        }
      } else {
        const reviewed = !stale || field('review').checked;
        const rev = reviewed ? tree.rev : body.answers[1];
        data.answers = [
          tree.id,
          rev,
          node?.id || null,
          body.answers[3],
          body.answers[4],
          ...(reviewed ? selected() : target.parents),
        ];
        // A partner can propose a goal but does not own the personal tree's draft reference.
        if (tree.editable) {
          refs.push({ type: 'tree', id: tree.id, rev });
          if (node) refs.push({ type: 'goal', id: node.id, rev: node.version });
        }
        if (!links)
          Object.assign(fields, {
            title: value('title'),
            description: value('description'),
            icon: value('icon'),
            participants: value('participant'),
            count: value('count'),
          });
        if (withParents) Object.assign(fields, { gate: gateValue(), branch: value('branch') });
      }
      if (field('kind')) {
        const kind = value('kind'),
          id = kind === 'manual' ? '' : (loading || unavailable) ? choices.get(kind) || '' : value('source');
        Object.assign(fields, { kind, category: id, history: value('history') });
        const rev = loading || unavailable
          ? body.refs?.find((r) => r.type === sourceTypes[kind] && r.id === id)?.rev
          : revisions.get(id);
        if (id && Number.isSafeInteger(rev)) refs.push({ type: sourceTypes[kind], id, rev });
      }
      return data;
    }
    function summary() {
      const parts = isTree
        ? [value('name'), scopes[template?.scope || value('scope')], scenes[value('wallpaper')], template?.name]
        : [
            tree.name,
            links ? node.body.title : value('title'),
            links ? '' : iconLabel(value('icon')),
            text('branch'),
          ];
      if (field('kind')) {
        parts.push(text('kind'));
        if (value('kind') !== 'manual')
          parts.push(
            text('source'),
            starter ? '' : value('count') + '× · ' + text('participant'),
            text('history'),
          );
        parts.push(value('description'));
      }
      if (withParents)
        parts.push(
          selected().length
            ? (selected().length > 1 ? (value('gate')==='min'?'Alespoň '+value('minimum')+' z '+selected().length:text('gate')) : 'Předchozí cíl') +
                ' · ' +
                selected()
                  .map((id) => nodes.find((n) => n.id === id).body.title)
                  .join(', ')
            : 'Bez předchozích cílů',
        );
      if (approval) parts.push('Změna čeká na schválení druhým členem.');
      return parts.filter(Boolean).join('\n');
    }
    let command;
    return {
      read,
      summary,
      async submit({ body: sent, request, draftId, rev }) {
        if (!command) {
          const now = read();
          if (
            Object.keys(now.fields).some((k) => now.fields[k] !== sent.fields[k]) ||
            JSON.stringify(now.answers) !== JSON.stringify(sent.answers)
          )
            return { confirmed: false, reason: 'Zkontroluj změněné údaje a ulož koncept znovu.' };
          command = { p_draft: draftId, p_expected: rev, p_request: request,
            p_position: add ? placement(nodes, sent.answers.slice(5), target.point) : null };
        }
        try {
          const result = await auth.rpc('goal_once', structuredClone(command));
          if (!(starter ? result?.tree : isTree ? result?.id : result?.node)) throw new Error('unknown_result');
          return {
            confirmed: true,
            value: {
              tree: starter ? result.tree : result.id || tree.id,
              node: result.node,
              message: result.proposal
                ? 'Návrh čeká na rozhodnutí.'
                : starter
                  ? 'Strom je připravený.'
                  : 'Změna uložena.',
              editing: !starter,
            },
          };
        } catch (error) {
          if (!error.status || error.status >= 500 || [408, 429].includes(error.status))
            throw error;
          command = null;
          return {
            confirmed: false,
            reason: error.reason || 'Změnu nelze uložit. Ulož koncept a znovu ho otevři.',
          };
        }
      },
    };
  }
}
