import { choosePreset, listMarkup, setupForm } from './list-setup.js';
import { completion } from './list-presets.js';
import { attachSheet } from './sheet.js';
import { mark, seal } from './marks.js';
import { recovery } from './idea-recovery.js';
import { ideaRecoveryPlan, copyIdeaDraft, readIdeaForm, restoreIdeaForm } from './idea-draft.js';
import { createDraftStore } from './drafts.js';
import { createWorkflows, workflowModal } from './workflows.js';
import { iconSvg } from './icon-picker.js';
import { showOccurrence, occurrenceLabel } from './occurrences.js';
import { safe } from './ui.js';
import { createIdeas } from './ideas.js';
import {
  button,
  editor,
  syncTiles,
  iconSelect,
  input,
  readIdea,
  saveButton,
  select,
  usages,
} from './idea-fields.js';

const states = {
  open: 'Otevřené',
  done: 'Splněné',
  missed: 'Neproběhlo',
  scheduled: 'Naplánované',
  archived: 'Archiv',
  declined: 'Odmítnuté',
};
const votes = { yes: 'Mám zájem', no: 'Nemám zájem', pending: 'Čeká na reakci' };
const visibility = (x) => (x.private ? 'Jen pro mě' : 'Společné');
const label = (x) => x.name + (x.private ? ' · jen pro mě' : '');
const byId = (rows) => Object.fromEntries(rows.map((x) => [x.id, label(x)]));
const target = (x) => ({ parent: x.id, parent_rev: x.rev });
const ref = (x) => ({ id: x.id, rev: x.rev });
const errorText = (e) =>
  e?.reason || 'Změnu se nepodařilo ověřit. Obnov přehled a zkontroluj výsledek.';
function stance(row, compact = false, mine, index) {
  if (row.private) return compact ? '' : 'Jen pro mě';
  return ['daniel', 'gabriela'].map((key) => {
    const name = key === 'daniel' ? 'Daniel' : 'Gabriela';
    const state = Object.hasOwn(votes, row[key]) ? row[key] : 'pending';
    const label = name + ' · ' + votes[state];
    if (!compact) return `<span class="ib-vote ${state}">${label}</span>`;
    const editable = key === mine && row.state === 'open' && !row.starts_at && !row.ends_at;
    const badge = `<span class="jr-person" title="${label}"><span aria-hidden="true">${name[0]}</span>${seal(state)}<span class="ib-sr">${label}</span></span>`;
    return editable ? `<button class="ib-mine" data-do="react" data-index="${index}" aria-label="${label} · Změnit reakci">${badge}</button>` : badge;
  }).join('');
}
const lookup = (defs, r) =>
  defs.find((d) => d.kind === r.profile.kind && d.version === r.profile.version);
export function createBrowser(auth, legacy) {
  const api = createIdeas(auth),
    lib = api.library;
  let includePrivate = false,
    board,
    sequence = 0,
    editing,
    active,
    defs = [],
    groupId,
    listId;
  async function page(scope, { parent = null, id = null, offset = 0, query = '', filters = {} } = {}) {
    const epoch = sequence;
    const session = auth.current;
    const result = await auth.rpc('browser_v2', {
      p_scope: scope, p_id: id, p_query: query, p_offset: offset,
      p_include_private: includePrivate && filters.private !== false,
      p_filters: parent ? { ...filters, group_id: parent } : filters,
    });
    if (epoch !== sequence || session !== auth.current) throw new Error('View changed');
    return result;
  }
  async function all(scope, parent, filters, id) {
    const rows = [];
    for (;;) {
      const result = await page(scope, { parent, offset: rows.length, filters, id });
      rows.push(...result.rows);
      if (!result.rows.length || rows.length >= result.count) return rows;
    }
  }
  async function definition(row) {
    const session = auth.current;
    const epoch = sequence;
    const { kind, version } = row.profile;
    const d = lookup(defs, row) || (await page('templates', { filters: { kind, version } })).rows[0];
    if (
      epoch !== sequence || session !== auth.current ||
      !session ||
      !d ||
      d.kind !== row.profile.kind ||
      d.version !== row.profile.version
    )
      throw { reason: 'Tuto verzi šablony se nepodařilo načíst.' };
    if (!lookup(defs, row)) defs.push(d);
    return d;
  }
  function close() {
    if (active) {
      const d = active;
      active = null;
      d.close();
      d.remove();
    }
    lib.clear();
  }
  function modal(title) {
    close();
    const d = document.createElement('dialog');
    active = d;
    d.className = 'ib ib-modal';
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="ib-head"><h2>${safe(title)}</h2><button type="button" aria-label="Zavřít">×</button></div><div class="ib-body"></div><p role="alert"></p>`;
    d.querySelector('button').onclick = close;
    d.oncancel = (e) => {
      e.preventDefault();
      if (!d.inert) close();
    };
    document.body.append(d);
    attachSheet(d);
    d.showModal();
    return d.querySelector('.ib-body');
  }
  async function run(root, fn, lock = true) {
    if (!root?.isConnected || root.inert) return;
    const alert =
      root.querySelector('[role=alert]') || root.closest('.ib')?.querySelector('[role=alert]');
    if (alert) alert.textContent = '';
    if (lock) root.inert = true;
    try {
      await fn();
    } catch (e) {
      if (root.isConnected && alert) {
        alert.textContent = errorText(e);
        alert.scrollIntoView({ block: 'nearest' });
      }
    } finally {
      root.inert = false;
    }
  }
  function formDialog(title, markup, callback) {
    const body = modal(title);
    body.innerHTML = '<form>' + markup + '</form>';
    const form = body.querySelector('form');
    form.onsubmit = (e) => {
      e.preventDefault();
      run(active, () => callback(Object.fromEntries(new FormData(form)), form));
    };
    return form;
  }
  async function done(promise, message = 'Uloženo.') {
    const d = active;
    await promise;
    if (d !== active || !d?.isConnected) return;
    close();
    await display(message);
  }
  function actions(el, handlers) {
    el.onclick = (e) => {
      const b = e.target.closest('[data-do]');
      if (!b) return;
      const fn = handlers[b.dataset.do];
      if (fn) run(el.closest('dialog') || el, () => fn(b));
    };
  }
  const latest = () =>
    defs.filter((d) => !defs.some((o) => o.kind === d.kind && o.version > d.version));
  function previousAnswers(answers) {
    const box = document.createElement('details');
    box.className = 'wf-review';
    const heading = document.createElement('summary');
    heading.textContent = 'Původní odpovědi v pořadí staré šablony';
    box.append(heading);
    answers.forEach((value, i) => {
      if (!value) return;
      const line = document.createElement('p');
      line.textContent = (i + 1) + '. ' + value;
      box.append(line);
    });
    return box;
  }
  async function reviewIdea(body, plan, signal) {
    const ui = workflowModal('Obnovit nápad do kopie', createDraftStore(auth));
    signal.addEventListener('abort', () => ui.close(), { signal: ui.signal });
    const { targets, types, list, exact, personal } = plan;
    ui.content.className = 'wf-idea-repair';
    const note = text => {
      const p = document.createElement('p');
      p.textContent = text;
      ui.content.append(p);
    };
    note(body.fields.title || 'Nápad bez názvu');
    if (!list) note('Původní seznam už není dostupný.');
    else if (list.rev !== body.refs[0].rev) note('Cílový seznam se změnil. Zkontroluj jeho aktuální název a umístění.');
    note(personal ? 'Vybíráš jen ze soukromých seznamů.' : 'Vybíráš jen ze společných seznamů.');
    const key = d => d.kind + '@' + d.version;
    if (targets.length) ui.content.insertAdjacentHTML('beforeend', select('target', 'Cílový seznam',
      { '': 'Vyber seznam', ...Object.fromEntries(targets.map(l => [l.id, [l.group_name, l.name].filter(Boolean).join(' / ')])) },
      list?.id || ''));
    else note('Nejdřív vytvoř seznam se stejnou viditelností.');
    if (!exact) {
      note('Původní verze šablony není dostupná. Odpovědi vyplň znovu podle nových polí.');
      if (body.answers?.some(Boolean)) ui.content.append(previousAnswers(body.answers));
      if (types.length) ui.content.insertAdjacentHTML('beforeend', select('template', 'Nová šablona',
        { '': 'Vyber šablonu', ...Object.fromEntries(types.map(d => [key(d), label(d) + ' · v' + d.version])) }, ''));
      else note('Nejdřív přidej dostupnou šablonu.');
    }
    note('Původní koncept zůstane zachovaný. Kopii uvidíš jen ty, dokud nápad výslovně neuložíš.');
    if (targets.length && types.length) ui.button(ui.actions, 'Otevřít kopii', () => {
      const target = ui.content.querySelector('[name=target]').value;
      const template = exact ? key(exact) : ui.content.querySelector('[name=template]').value;
      if (!target || !template) {
        ui.alert.textContent = !target ? 'Vyber cílový seznam.' : 'Vyber novou šablonu.';
        return;
      }
      ui.close(copyIdeaDraft(body, plan, target, template));
    }, true);
    ui.dialog.showModal();
    return ui.result;
  }
  async function edit(list, row, onCreated, destinations, resume, title = '') {
    const d = row ? await definition(row) : null;
    close();
    const epoch = sequence;
    editing = new AbortController();
    let previous;
    const idea = {
      signal: editing.signal,
      title: row ? 'Upravit nápad' : 'Nový nápad',
      steps: ['Název', 'Podrobnosti', 'Ikona a použití'],
      quickCreate: !row,
      prefilled: !!title,
      submitLabel: row ? 'Uložit změny' : 'Uložit nápad',
      async restore(body, original) {
        previous = null;
        if (body.refs?.[0]?.type === 'personal_list' && !includePrivate) throw new Error('private_list');
        if (navigator.onLine && !resume) {
          [destinations, defs] = await Promise.all([all('lists'), all('templates')]);
        }
        const plan = ideaRecoveryPlan(body, destinations, latest());
        if (!plan.needsReview) {
          list = plan.list;
          return;
        }
        if (!navigator.onLine) throw new Error('idea_offline');
        const copy = await reviewIdea(body, plan, idea.signal);
        if (!copy) return false;
        if (!navigator.onLine) throw new Error('idea_offline');
        if (original.slot) {
          if (!await (await recovery(auth)).matches(original)) throw new Error('idea_changed');
        } else {
          const fresh = await createDraftStore(auth).get(original.id, true);
          if (fresh.rev !== original.rev || fresh.submission_id !== original.submission_id)
            throw new Error('idea_changed');
        }
        const [lists, types] = await Promise.all([all('lists'), all('templates')]);
        defs = types;
        const checked = ideaRecoveryPlan(copy, lists, latest());
        if (checked.needsReview || idea.signal.aborted) throw new Error('idea_changed');
        list = checked.list;
        if (!plan.exact) previous = body.answers;
        return { copy };
      },
      mount({ panels, body }) {
        const form = document.createElement('form');
        form.className = 'ib ib-editor';
        form.noValidate = true;
        form.onsubmit = (e) => e.preventDefault();
        const selectedList = body && list.setup ? { ...list, setup: { ...list.setup, icons:list.setup?.icons || [],
          kind:body.fields.kind.split('@')[0] } } : list;
        const collect = editor(form, latest(), selectedList, row, d, (draft, changeTemplate) =>
          ({ draft, changeTemplate }), panels);
        if (body) restoreIdeaForm(form, body);
        else if (title) form.elements.title.value = title;
        syncTiles(form);
        if (previous?.some(Boolean)) panels[1].prepend(previousAnswers(previous));
        const standalone = !row && !onCreated;
        if (standalone && navigator.onLine) recovery(auth).catch(() => {});
        let command;
        return {
          ...(standalone ? {
            atomicDraft: true,
            apply(body) {
              delete form.querySelector('[data-fields]').dataset.dirty;
              restoreIdeaForm(form, body);
              syncTiles(form);
            },
            read: () => readIdeaForm(form, list),
            async submit({ request, draftId }) {
              try {
                command ??= collect().draft;
                const result = await api.createOnce(list, command, request, draftId);
                if (result?.status !== 'ok') throw new Error('unknown_result');
                return { confirmed: true, value: true };
              } catch (error) {
                if (error?.reason || error instanceof TypeError && !command ||
                    error?.status >= 400 && error.status < 500 && error.status !== 408) {
                  command = null;
                  return { confirmed: false, reason: errorText(error) };
                }
                throw error;
              }
            },
          } : {}),
          summary() {
            const lines = [label(list)];
            for (const el of form.elements) {
              if (!el.name || !el.value) continue;
              if (el.name === 'icon') lines.push(el.nextElementSibling.textContent.trim());
              else lines.push(el.closest('label').firstChild.textContent + ' · ' +
                (el.selectedOptions?.[0]?.textContent ?? el.value));
            }
            return lines.join('\n');
          },
          commit: standalone ? undefined : async () => {
            let input;
            try {
              input = collect();
            } catch (error) {
              return { reason: errorText(error) };
            }
            if (!input) return;
            try {
              const { draft, changeTemplate } = input;
              if (row) await api.edit(row, draft, { changeTemplate });
              else {
                const created = await api.create(list, draft);
                if (onCreated) {
                  if (!created?.id || !Number.isSafeInteger(created.rev) || created.rev < 1)
                    return { unknown: true };
                  return {
                    confirmed: true,
                    value: { ...ref(created), content_rev: created.content_rev, title: draft.title.trim() },
                  };
                }
              }
              return { confirmed: true, value: true };
            } catch (error) {
              if (error?.status >= 400 && error.status < 500 && error.status !== 408)
                return { reason: errorText(error) };
              return { unknown: true };
            }
          },
        };
      },
    };
    const flow = createWorkflows(auth, { idea }, close);
    const saved = await (resume ? flow.resume(resume) : destinations ? flow.browse('idea') : flow.start('idea'));
    if (!saved || sequence !== epoch) return;
    if (onCreated) onCreated(saved);
    else if (board?.isConnected) await display('Uloženo.');
  }
  function templates() {
    const body = modal('Šablony nápadů');
    const custom = latest().filter((d) => !d.builtin && !d.managed);
    body.innerHTML =
      '<p>Každý nápad má název. Další pole můžeš přidat do vlastní šablony.</p>' +
      button('new', '+ Nová šablona', true) +
      custom
        .map(
          (d, i) =>
            `<button type="button" data-do="edit" data-index="${i}">${safe(label(d))} · v${d.version}</button>`,
        )
        .join('');
    actions(body, {
      new: () => templateForm(),
      edit: (b) => templateForm(custom[b.dataset.index]),
    });
  }
  function templateForm(original) {
    const fieldTypes = {
      text: 'Krátký text',
      memo: 'Poznámka',
      number: 'Číslo',
      url: 'Odkaz',
      choice: 'Výběr',
      boolean: 'Ano/ne',
      money: 'Částka',
    };
    const form = formDialog(
      original ? 'Upravit šablonu' : 'Nová šablona',
      input('name', 'Název šablony', original?.name, 'maxlength="60" required') +
        (original
          ? '<p>' + visibility(original) + ' · Starší nápady si ponechají původní verzi.</p>'
          : select('visibility', 'Kdo uvidí definici', { private: 'Jen já', shared: 'Oba' })) +
        '<div data-fields></div>' +
        button('field', '+ Přidat pole') +
        saveButton(),
      (data) => {
        const fields = [...box.children].map((el) => {
          const type = el.querySelector('select').value;
          const options = el
            .querySelector('textarea')
            .value.split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          return {
            key: el.dataset.key,
            label: el.querySelector('input').value.trim(),
            type,
            required: el.querySelector('input[type=checkbox]').checked,
            ...(type === 'choice' ? { options } : {}),
          };
        });
        return done(
          original
            ? api.reviseTemplate({ ...original, name: data.name, fields })
            : api.createTemplate({
                name: data.name,
                private: data.visibility === 'private',
                fields,
              }),
        );
      },
    );
    const box = form.querySelector('[data-fields]');
    function add(field = {}) {
      const el = document.createElement('fieldset');
      el.dataset.key = field.key || 'f' + crypto.randomUUID().replaceAll('-', '').slice(0, 20);
      el.innerHTML =
        input('label', 'Název pole', field.label, 'required maxlength="80"') +
        select('type', 'Druh pole', fieldTypes, field.type) +
        `<label>Možnosti · každá na nový řádek<textarea>${safe(field.options?.join('\n'))}</textarea></label><label><input type="checkbox" ${field.required ? 'checked' : ''}> Povinné</label>` +
        button('up', 'Výš') +
        button('down', 'Níže') +
        button('remove', 'Odebrat');
      const type = el.querySelector('select'),
        area = el.querySelector('textarea');
      type.onchange = () => {
        area.parentElement.hidden = type.value !== 'choice';
        area.required = type.value === 'choice';
      };
      type.onchange();
      box.append(el);
    }
    original?.fields.forEach(add);
    actions(form, {
      field: () => {
        if (box.children.length < 30) add();
      },
      up: (b) => {
        const el = b.closest('fieldset');
        el.previousElementSibling?.before(el);
      },
      down: (b) => {
        const el = b.closest('fieldset');
        el.nextElementSibling?.after(el);
      },
      remove: (b) => b.closest('fieldset').remove(),
    });
  }
  function groupForm(group) {
    formDialog(
      group ? 'Upravit skupinu' : 'Nová skupina',
      input('name', 'Název skupiny', group?.name, 'maxlength="60" required') +
        (group
          ? ''
          : select('privacy', 'Kdo ji uvidí', { private: 'Jen já', shared: 'Oba' }, 'private')) +
        saveButton(),
      async (data) => {
        const result = await lib.organize(
          group ? 'rename_group' : 'group',
          group
            ? { ...ref(group), name: data.name }
            : { name: data.name, private: data.privacy === 'private' },
        );
        if (!active) return;
        groupId = result.id;
        if (!group) { listId = null; includePrivate = data.privacy === 'private'; }
        close();
        await display();
      },
    );
  }
  function listForm(groups, group, list, preset) {
    if (!list && !preset) return choosePreset(modal('Vyber seznam'), p => listForm(groups, group, null, p));
    const choices = groups.filter(g=>g.private===group.private);
    const def = list?.setup && latest().find(d=>d.kind===list.setup.kind);
    if (list?.setup && !def) throw {reason:'Původní šablona není dostupná.'};
    let read;
    const form = formDialog(list ? 'Upravit seznam' : preset.name,
      listMarkup(choices, group, list, preset), async data => {
        const parent = choices.find(g=>g.id===data.group);
        const payload = {
          ...(list ? ref(list) : {}), ...target(parent), name:data.name,
          icon:form.querySelector('[name=icon]').value || null,
        };
        const dialog=active;
        const result = read ? await auth.rpc('list_setup',{p_data:{...payload,setup:read()}})
          : await lib.organize('edit_list',payload);
        if (dialog!==active) return;
        lib.clear();
        groupId=parent.id;
        listId=result.id;
        close();
        await display();
      });
    if (preset || list.setup) {
      read=setupForm(form,preset,list,def);
      syncTiles(form);
    }
    else {
      const bind=document.createElement('button');
      bind.type='button';
      bind.textContent='Přiřadit šablonu';
      bind.onclick=()=>choosePreset(modal('Vyber šablonu'),p=>listForm(groups,group,list,p));
      form.querySelector('[type=submit]').before(bind);
    }
  }
  async function review(request) {
    const body = modal('Kontrola před sdílením');
    body.textContent = 'Načítám náhled…';
    await run(active, async () => {
      const view = await lib.preview(request).catch((e) => {
        body.textContent = 'Náhled není k dispozici.';
        throw e;
      });
      const missing = new Map();
      for (const r of view.items)
        if (!lookup(defs, r)) missing.set(r.profile.kind + '@' + r.profile.version, r);
      await Promise.all([...missing.values()].map(definition));
      if (!body.isConnected) return;
      const mode = { copy: 'Kopie nápadu', move: 'Přesun nápadu', list: 'Odtajnění seznamu' }[
        view.mode
      ];
      body.innerHTML =
        `<small>${mode} · ${view.items.length} ${view.items.length === 1 ? 'položka' : view.items.length >= 2 && view.items.length <= 4 ? 'položky' : 'položek'}</small><h3>${safe(view.group_name)} › ${safe(view.name)}</h3><p>Druhý uvidí následující obsah. ${view.mode === 'copy' ? 'Originál zůstane soukromý.' : 'Původní obsah se odebere ze soukromého seznamu.'}</p>` +
        view.items.map((r) => readIdea(r, lookup(defs, r), false)).join('') +
        button('publish', 'Potvrdit sdílení', true) +
        button('cancel', 'Zrušit');
      actions(body, {
        publish: async (b) => {
          b.disabled = true;
          await done(lib.confirm(view), 'Obsah je sdílený.');
        },
        cancel: async () => {
          try {
            await lib.cancel(view);
          } finally {
            close();
          }
        },
      });
    });
  }
  function prepare(groups, list) {
    const shared = groups.filter((g) => !g.private);
    const current = shared.find((g) => g.id === list.target && g.rev === list.target_rev);
    const body = modal('Odtajnění seznamu');
    body.innerHTML =
      '<p>Výběrem skupiny zatím nic nezveřejníš.</p>' +
      select(
        'dest',
        'Společná skupina',
        { '': 'Vyber skupinu', ...byId(shared) },
        current?.id || '',
      ) +
      button('set', 'Uložit cíl') +
      (list.target ? button('unset', 'Zrušit cíl') : '') +
      (current
        ? input('publicName', 'Nový společný název', '', 'required maxlength="60"') +
          button('review', 'Zkontrolovat obsah', true)
        : list.target
          ? '<p>Cíl se změnil. Vyber jej znovu.</p>'
          : '');
    const field = body.querySelector('select');
    field.onchange = () => {
      const b = body.querySelector('[data-do=review]');
      if (b) b.disabled = field.value !== current.id;
    };
    actions(body, {
      set: () => {
        const g = shared.find((g) => g.id === field.value);
        if (!g) throw { reason: 'Vyber společnou skupinu.' };
        return done(
          lib.organize('target', { ...ref(list), ...target(g) }),
          'Cíl uložen. Seznam je stále tajný.',
        );
      },
      unset: () => done(lib.organize('clear_target', ref(list))),
      review: () => {
        const name = body.querySelector('input');
        if (name.reportValidity() && field.value === current.id)
          return review({ mode: 'list', source: list.id, revision: list.rev, name: name.value });
      },
    });
  }
  async function transfer(list, row, copy) {
    const groups = await all('groups', null, !row.private && !copy ? { private: false } : {});
    const form = formDialog(
      copy ? 'Kopírovat nápad' : 'Přesunout nápad',
      select('group', 'Cílová skupina', { '': 'Vyber skupinu', ...byId(groups) }, '') +
        '<div data-dest></div><div data-mode></div>' +
        saveButton('Pokračovat'),
      (data) => {
        const dest = lists.find((l) => l.id === data.list);
        if (!dest || !group || group.id !== data.group || dest.group_id !== group.id)
          throw { reason: 'Vyber cílový seznam.' };
        if (row.private && !dest.private)
          return review({
            mode: copy ? 'copy' : 'move',
            source: list.id,
            revision: list.rev,
            item: row.id,
            destination: dest.id,
            destination_rev: dest.rev,
            group_rev: group.rev,
          });
        return done(
          copy
            ? api.duplicate(row, dest, data.usage)
            : lib.organize(row.private ? 'move_private' : 'move_shared', {
                ...ref(row),
                ...target(dest),
              }),
          copy ? 'Kopie uložena.' : 'Nápad přesunut.',
        );
      },
    );
    let group,
      lists = [],
      serial = 0;
    const field = form.elements.group,
      box = form.querySelector('[data-dest]'),
      mode = form.querySelector('[data-mode]'),
      submit = form.querySelector('button');
    submit.disabled = true;
    field.onchange = () =>
      run(
        form,
        async () => {
          const n = ++serial;
          group = groups.find((g) => g.id === field.value);
          lists = [];
          submit.disabled = true;
          box.replaceChildren();
          mode.replaceChildren();
          if (!group) return;
          const rows = await all('lists', group.id, { private: group.private });
          if (n !== serial || !form.isConnected) return;
          lists = rows.filter((l) => copy || l.id !== list.id);
          box.innerHTML = lists.length
            ? select('list', 'Cílový seznam', { '': 'Vyber seznam', ...byId(lists) }, '')
            : '<p>V této skupině není dostupný cílový seznam.</p>';
          if (!lists.length) return;
          const sharing = row.private && !group.private;
          mode.innerHTML = sharing
            ? '<p>Před sdílením ještě zkontroluješ obsah.</p>'
            : copy
              ? select('usage', 'Použití kopie', usages, 'once')
              : '';
          submit.textContent = sharing
            ? 'Zkontrolovat sdílení'
            : copy
              ? 'Vytvořit kopii'
              : 'Přesunout';
          box.querySelector('select').onchange = (e) => {
            submit.disabled = !e.target.value;
          };
        },
        false,
      );
  }
  async function detail(list, row, pick, scheduled = false) {
    if (pick && (row.private || (row.state !== 'open' && !(scheduled && row.state === 'scheduled')) || row.list_id !== list.id))
      throw { reason: 'Vyber znovu dostupný společný nápad.' };
    const def = await definition(row);
    const body = modal(pick ? 'Vybrat nápad' : 'Detail nápadu');
    const timed = row.starts_at || row.ends_at;
    const canEdit = row.private || (!timed && row.state === 'open');
    const mine = row[auth.role.toLowerCase()];
    const action = (key, title, icon) =>
      `<button type="button" data-do="${key}" aria-label="${title}" title="${title}">${icon}</button>`;
    const pencil = '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 16 17 3l4 4L8 20l-5 1ZM14 6l4 4"/></svg>';
    body.classList.add('ib-detail');
    body.innerHTML =
      `<small>${safe(label(list))}</small>` +
      readIdea(row, def) +
      (completion(row) ? '<p>Uskutečněno · '+safe(completion(row))+'</p>' : '') +
      (timed
        ? '<p>' +
          [row.starts_at, row.ends_at]
            .filter(Boolean)
            .map((t) => new Date(t).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }))
            .join(' – ') +
          '</p>'
        : '') +
      '<div class="ib-row">' +
      stance(row) +
      '</div>' +
      (pick
        ? button('pick', 'Vybrat tento nápad', true)
        : '<div class="ib-shortcuts">' +
          (canEdit && !row.private
            ? (mine !== 'yes' ? action('yes',votes.yes,mark('yes')) : '') +
              (mine !== 'no' ? action('no',votes.no,mark('no')) : '') +
              (mine === 'yes' || mine === 'no' ? action('withdraw','Vzít zpět','<svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 3 10l6 6M4 10h10a6 6 0 0 1 0 12"/></svg>') : '')
            : '') +
          (canEdit ? action('edit','Upravit',pencil) : '') +
          (row.has_occurrences ? action('occurrence','Termíny a uskutečnění',iconSvg('calendar-check')) : '') +
          '<button type="button" aria-expanded="false" aria-label="Další možnosti" data-do="more">⋯</button></div>' +
          '<div class="ib-secondary" hidden>' +
          button('copy', 'Kopírovat') +
          (row.state !== 'scheduled' ? button('move', 'Přesunout') : '') +
          button('history', 'Historie') +
          (row.legacy ? button('legacy', 'Plánování termínu') : '') +
          (!row.private && row.state === 'open' && !timed ? button('archive', 'Archivovat') : '') +
          '</div>');
    actions(body, {
      more: b => {
        const panel = body.querySelector('.ib-secondary');
        panel.hidden = !panel.hidden;
        b.setAttribute('aria-expanded', String(!panel.hidden));
        if (!panel.hidden) panel.scrollIntoView({ block: 'nearest' });
      },
      pick: () => {
        close();
        pick(row);
      },
      occurrence: () => occurrenceList(row.id),
      withdraw: () => done(api.withdraw(row)),
      yes: () => done(api.interest(row, true)),
      no: () => done(api.interest(row, false)),
      edit: () => edit(list, row),
      move: () => transfer(list, row, false),
      copy: () => transfer(list, row, true),
      legacy: () => {
        reset();
        legacy(row);
      },
      archive: () => {
        if (confirm('Přesunout do společného archivu?'))
          return done(auth.rpc('plans', { action: 'archive', data: ref(row) }));
      },
      history: async () => {
        const rows = await all('history', null, { private: row.private }, row.id);
        const types = await Promise.all(rows.map((x) => definition(x.content)));
        modal('Historie obsahu').innerHTML = rows
          .map(
            (x, i) =>
              '<small>Verze ' +
              x.version +
              ' · ' +
              new Date(x.at).toLocaleString('cs-CZ') +
              '</small>' +
              readIdea(x.content, types[i]),
          )
          .join('');
      },
    });
    return body;
  }
  function chooseList(choices, onCreated) {
    const body = modal('Nový nápad');
    const showGroups = new Set(choices.map(l => l.group_id)).size > 1;
    body.innerHTML = input('title', 'Název', '', 'maxlength="120" autocomplete="off"') +
      (onCreated ? '<small>Nápad zůstane uložený i bez termínu.</small>' : '') +
      `<h3>${choices[0]?.private ? 'Jen pro mě' : 'Společné seznamy'}</h3>` +
      '<div class="ib-targets">' + choices.map((l,i) =>
        `<button type="button" data-do="target" data-index="${i}">${iconSvg(l.icon || 'lightbulb')}
          <span>${safe(l.name)}</span>${showGroups ? '<small>' + safe(l.group_name) + '</small>' : ''}</button>`).join('') + '</div>';
    const title = body.querySelector('input');
    actions(body, { target: b => edit(choices[b.dataset.index], null, onCreated, null, null, title.value) });
    title.focus();
  }
  async function createForOffer(onCreated) {
    const body = modal('Nový nápad');
    body.textContent = 'Načítám společné seznamy…';
    await run(active, async () => {
      const [lists, types] = await Promise.all(['lists', 'templates'].map(
        (scope) => all(scope, null, { private: false })));
      if (!body.isConnected) return;
      const shared = lists.filter((l) => l.private === false);
      defs = types.filter((t) => !t.private);
      if (!shared.length || !defs.length) {
        body.textContent = 'Pro vytvoření nápadu potřebuješ společný seznam a dostupnou šablonu.';
        return;
      }
      chooseList(shared, onCreated);
    }, false);
  }
  async function browse(root, { pick, scheduled = false, exclude = [], message = '', focus } = {}) {
    const shared = pick ? { private: false } : {};
    const [available, lists, types] = await Promise.all([
      all('groups', null, shared), all('lists', null, { private: !pick && includePrivate }), all('templates', null, shared),
    ]);
    if (!root.isConnected) return;
    const personal = !pick && includePrivate;
    const groups = available.filter(g => g.private === personal);
    defs = types;
    const main = root.querySelector('.ib-main');
    const side = root.querySelector('.ib-side');
    const selected = (rows, id) => rows.find((r) => r.id === id);
    let group = !pick && selected(groups, groupId);
    let list = !pick && selected(lists, listId);
    if (group && list?.group_id !== group.id) list = null;
    let request = 0, timer, offset = 0, rows = [];
    const scope = (items, allLabel) => ({ '': allLabel, ...byId(items) });
    const inGroup = () => lists.filter((l) => !group || group.id === l.group_id);
    const listNames = (items) => Object.fromEntries(items.map((l) =>
      [l.id, (group ? '' : l.group_name + ' / ') + label(l)]));
    side.hidden = !pick;
    side.innerHTML =
      select('groups', 'Skupina', scope(groups, 'Všechny skupiny'), group?.id || '') +
      '<div class="ib-lists"></div>' +
      (pick ? '' : '<div class="ib-row">' + button('drafts', 'Koncepty') + button('addList', '+ Seznam') +
        button('addGroup', '+ Skupina') + '</div><details><summary>Správa a šablony</summary><div class="ib-row">' +
        button('rename', 'Upravit skupinu') + button('list', 'Upravit seznam') +
        button('templates', 'Šablony') + button('legacy', 'Samostatné plánování') + '</div></details><div class="ib-share"></div>');
    const filters = select('kind', 'Typ nápadu', { '': 'Všechny typy', ...Object.fromEntries(types.filter(t=>!t.managed).map(t => [t.kind, label(t)])) }, '') +
      (scheduled ? select('state', 'Stav', { open: 'Otevřené', scheduled: 'Naplánované' }, 'open') : pick || personal ? '' : select('state', 'Stav', { '': 'Aktuální', ...states, done:'Historie uskutečnění', all:'Všechny stavy' }, '')) +
      (personal ? [] : ['daniel', 'gabriela']).map((k) =>
        select(k, k === 'daniel' ? 'Daniel' : 'Gabriela', { '': 'Všechny postoje', ...votes }, ''),
      ).join('');
    const sorts = { ...(personal ? {} : { votes: 'Podle reakcí' }), new: 'Nejnovější', title: 'Abecedně' };
    const tool = (cls, title, glyph, attrs = '') =>
      `<button class="${cls}" type="button" aria-label="${title}" title="${title}" ${attrs}>${glyph}</button>`;
    const path = d => `<svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
    main.innerHTML =
      (pick ? '<div class="ib-head"><div class="ib-scope"></div>' +
      '</div>' : '') +
      '<div class="ib-tools">' +
      '<input type="search" autocomplete="off" maxlength="120" placeholder="Hledat…" aria-label="Hledat v nápadech">' +
      (pick ? '<button type="button" aria-expanded="false" class="ib-toggle">Filtry</button>' :
        tool('ib-toggle', 'Filtry a řazení', path('M3 7h3m5 0h10M3 17h10m5 0h3M6 4h5v6H6zM13 14h5v6h-5z'), 'aria-expanded="false"') +
        tool('ib-gear', 'Nastavení nápadů', '<svg width="22" height="22" aria-hidden="true"><use href="./v/151f5beb6fef/src/phosphor.svg#gear"/></svg>', 'aria-expanded="false"') +
        tool('primary', 'Nový nápad', mark('plus'), 'data-do="add"')) +
      '<div class="ib-filters" hidden>' + (pick ? '' : select('sort','Řazení', sorts)) + filters + '</div></div>' +
      (pick ? '' : '<div class="ib-strip"><div class="ib-tiles"></div>' +
        tool('ib-expand','Všechny seznamy',path('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'),'aria-expanded="false"') +
        tool('ib-private', personal ? 'Jen pro mě · přepnout na společné' : 'Společné · přepnout na soukromé',
          personal ? '<svg width="22" height="22" aria-hidden="true"><use href="./v/151f5beb6fef/src/phosphor.svg#lock-key"/></svg>' : path('M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4q6 3 0 7m1 3q5 1 4 7'),
          `aria-pressed="${personal}"`) +
        '<div class="ib-scroll-nav" hidden>' +
        tool('ib-left','Předchozí seznamy',path('M15 5l-7 7 7 7')) +
        tool('ib-right','Další seznamy',path('M9 5l7 7-7 7')) + '</div></div>' + (personal ? '<small>Jen pro mě</small>' : '')) +
      '<div class="ib-results" aria-live="polite"></div>';
    const box = main.querySelector('.ib-results');
    const search = main.querySelector('input');
    const toggle = main.querySelector('.ib-toggle');
    const filtersBox = main.querySelector('.ib-filters');
    toggle.onclick = () => {
      filtersBox.hidden = !filtersBox.hidden;
      toggle.setAttribute('aria-expanded', String(!filtersBox.hidden));
    };
    const strip = main.querySelector('.ib-strip');
    const rail = strip?.querySelector('.ib-tiles');
    const nav = strip?.querySelector('.ib-scroll-nav');
    function syncScroll() {
      // Rounded scroll metrics can leave a phantom remainder at fractional zoom.
      const bounds = rail.getBoundingClientRect();
      const hasLeft = rail.firstElementChild?.getBoundingClientRect().left < bounds.left - 2;
      const hasRight = rail.lastElementChild?.getBoundingClientRect().right > bounds.right + 2;
      nav.hidden = strip.classList.contains('expanded') || !(hasLeft || hasRight);
      nav.querySelector('.ib-left').hidden = !hasLeft;
      nav.querySelector('.ib-right').hidden = !hasRight;
    }
    if (rail) {
      rail.addEventListener('scroll', syncScroll, { passive: true });
      rail.addEventListener('scrollend', syncScroll);
      const observer = new ResizeObserver(() => {
        if (!rail.isConnected) observer.disconnect();
        else syncScroll();
      });
      observer.observe(rail);
      function slide(direction) {
        const step = rail.children[1].offsetLeft - rail.children[0].offsetLeft;
        rail.scrollBy({ left: direction * step,
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      }
      nav.querySelector('.ib-left').onclick = () => slide(-1);
      nav.querySelector('.ib-right').onclick = () => slide(1);
    }
    const sort = filtersBox.querySelector('[name=sort]');
    const sortKey = () => ['jr.sort',auth.role,personal,list?.id || 'all'].join('.');
    if (sort) sort.onchange = () => {
      try { localStorage.setItem(sortKey(), sort.value); } catch { /* blocked storage */ }
    };
    function updateScope() {
      if (!pick) {
        groupId = group?.id;
        listId = list?.id;
        side.querySelector('[data-do=rename]').hidden = !group;
        side.querySelector('[data-do=list]').hidden = !list;
        side.querySelector('[data-do=addList]').disabled = !groups.length;
        main.querySelector('[data-do=add]').disabled = !inGroup().length;
        sort.value = Object.keys(sorts)[0];
        try {
          const value = localStorage.getItem(sortKey());
          if (Object.hasOwn(sorts,value)) sort.value = value;
        } catch { /* blocked storage */ }
        const tiles = main.querySelector('.ib-tiles');
        tiles.innerHTML = [null,...inGroup()].map(item =>
          `<button type="button" aria-pressed="${item ? item.id === list?.id : !list}" title="${item ? safe(item.group_name+' / '+item.name) : 'Vše'}">
           ${iconSvg(item ? item.icon || 'lightbulb' : 'books')}<span>${safe(item?.name || (group ? 'Vše · '+group.name : 'Vše'))}</span></button>`).join('');
        syncScroll();
        if (list && !strip.classList.contains('expanded')) {
          const chosen=tiles.querySelector('[aria-pressed=true]');
          const bounds=tiles.getBoundingClientRect();
          const item=chosen.getBoundingClientRect();
          if (item.right>bounds.right+1 || item.left<bounds.left-1)
            tiles.scrollLeft += item.left-bounds.left;
        }
        requestAnimationFrame(() => { if (rail.isConnected) syncScroll(); });
        [...tiles.children].forEach((tile,i) => {
          tile.onclick = () => {
            list = i ? inGroup()[i-1] : null;
            listMenu();
            updateScope();
            reload();
            tiles.children[i].focus({preventScroll:true});
            tiles.children[i].scrollIntoView({block:'nearest',inline:'nearest'});
          };
        });
      } else main.querySelector('.ib-scope').innerHTML =
        `<small>${list ? safe(list.group_name) : group ? visibility(group) : scheduled ? 'Společné nápady' : 'Společné · otevřené'}</small>
         <h2>${iconSvg(list?.icon)} ${safe(list?.name ?? group?.name ?? 'Vše')}</h2>`;
      if (!pick) side.querySelector('.ib-share').innerHTML = list?.private
        ? button('prepare', list.target ? 'Odtajnit nebo změnit cíl' : 'Připravit odtajnění') : '';
    }
    function listMenu() {
      const area = side.querySelector('.ib-lists');
      area.innerHTML = select('lists', 'Seznam', { '': 'Všechny seznamy', ...listNames(inGroup()) }, list?.id || '');
      area.querySelector('select').onchange = (e) => {
        list = selected(inGroup(), e.target.value);
        updateScope();
        reload();
      };
    }
    side.querySelector('[name=groups]').onchange = (e) => {
      group = selected(groups, e.target.value);
      list = null;
      listMenu();
      updateScope();
      reload();
    };
    if (!pick) {
      const gear = main.querySelector('.ib-gear');
      main.querySelector('.ib-tools').after(side);
      gear.onclick = () => {
        side.hidden = !side.hidden;
        gear.setAttribute('aria-expanded', String(!side.hidden));
      };
      const expand = main.querySelector('.ib-expand');
      expand.onclick = () => {
        const open = main.querySelector('.ib-strip').classList.toggle('expanded');
        expand.setAttribute('aria-expanded', String(open));
        syncScroll();
        if (!open) main.querySelector('.ib-tiles [aria-pressed=true]').scrollIntoView({block:'nearest',inline:'nearest'});
      };
      main.querySelector('.ib-private').onclick = () => {
        clearTimeout(timer);
        reset();
        includePrivate = !personal;
        display();
      };
      actions(side, {
        addGroup: () => groupForm(),
        addList: () => listForm(groups, group || selected(groups, list?.group_id) || groups[0]),
        rename: () => groupForm(group),
        list: () => listForm(groups, selected(groups, list.group_id), list),
        templates: () => templates(),
        legacy: () => { reset(); return legacy(); },
      });
    }
    async function load(start = 0) {
      const n = ++request;
      const params = Object.fromEntries([...filtersBox.querySelectorAll('select')]
        .filter((s) => s.value).map((s) => [s.name, s.value]));
      const count = Object.keys(params).filter(k => k !== 'sort').length;
      if (!pick) {
        params.private = personal;
        if (!personal && !params.state) params.active = true;
        if (params.state === 'all') delete params.state;
        toggle.classList.toggle('filtered', !!count);
        toggle.setAttribute('aria-label', count ? 'Filtry a řazení · ' + count : 'Filtry a řazení');
      } else toggle.textContent = count ? 'Filtry · ' + count : 'Filtry';
      if (group) params.group_id = group.id;
      if (list) params.list_id = list.id;
      if (pick) Object.assign(params, { private: false, state: scheduled && params.state === 'scheduled' ? 'scheduled' : 'open' });
      box.textContent = 'Načítám…';
      try {
        const data = await page('items', { query: search.value.trim(), filters: params, offset: start });
        if (n !== request || !root.isConnected) return;
        if (data.rows.some(row => row.private !== personal)) throw new Error('Visibility mismatch');
        const missing = new Map();
        for (const r of data.rows)
          if (!lookup(defs, r)) missing.set(r.profile.kind + '@' + r.profile.version, r);
        await Promise.all([...missing.values()].map(definition));
        if (n !== request || !root.isConnected) return;
        rows = data.rows;
        if (start && start >= data.count) return load(Math.max(0,start-40));
        offset = start;
        const more = start + rows.length < data.count;
        box.innerHTML =
          `<div class="ib-page${!pick && !start && !more && data.count ? ' ib-sr' : ''}"><small>${data.count ? start + 1 + '–' + (start + rows.length) + ' z ' + data.count : 'Žádné výsledky'}</small>${start ? button('prev', 'Zpět') : ''}${more ? button('next', 'Další') : ''}</div>` +
          rows.map((r, i) => {
            const type = lookup(defs, r);
            const icon = r.profile.icon || { film: 'film', experience: 'map', wish: 'gift' }[r.profile.kind] || 'star';
            const disabled = exclude.includes(r.id);
            if (!pick) return `<div class="ib-card">
              <button data-do="detail" data-index="${i}"><span class="ib-icon">${iconSvg(r.profile.icon || lists.find(l=>l.id===r.list_id)?.icon || icon)}</span>
              <span class="ib-text"><strong>${safe(r.title)}</strong><small>${safe(r.list_name)}${completion(r) ? ' · '+safe(completion(r)) : ''}${r.state && r.state !== 'open' ? ' · '+states[r.state] : ''}</small></span></button>
              ${stance(r,true,auth.role.toLowerCase(),i)}</div>`;
            return `<button class="ib-card" data-do="detail" data-index="${i}" ${disabled ? 'disabled' : ''}>
              <span class="ib-icon">${iconSvg(icon)}</span><span class="ib-text">
              <small>${r.private ? '<b>Jen pro mě · </b>' : ''}${safe(type.name)}${r.state ? ' · ' + states[r.state] : ''}${disabled ? ' · Připojeno' : ''}</small>
              <strong>${safe(r.title)}</strong><small>${safe(r.group_name)} / ${safe(r.list_name)}</small>
              ${r.private ? '' : '<span class="ib-row jr-people">' + stance(r, true) + '</span>'}</span><span aria-hidden="true">›</span></button>`;
          }).join('') + (more && rows.length > 8 ? button('next', 'Další stránka') : '');
        if (start || box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' });
      } catch (error) {
        if (n !== request || !root.isConnected) return;
        box.textContent = 'Výsledky nejsou dostupné.';
        throw error;
      }
    }
    function reload(delay = 0) {
      clearTimeout(timer);
      request++;
      box.replaceChildren();
      timer = setTimeout(() => run(root, () => load(), false), delay);
    }
    search.oninput = () => reload(220);
    filtersBox.onchange = () => reload();
    function destination() {
      if (list) return edit(list);
      chooseList(inGroup());
    }
    actions(main, {
      react: b => {
        const row = rows[b.dataset.index];
        const mine = row[auth.role.toLowerCase()];
        const body = modal('Moje reakce');
        body.innerHTML = `<strong>${safe(row.title)}</strong><div class="ib-choices">` +
          ['yes','no'].map(key => tool('',votes[key],mark(key),`data-do="${key}" aria-pressed="${key === mine}" ${key === mine ? 'disabled' : ''}`)).join('') +
          '</div>' + (mine === 'yes' || mine === 'no' ? button('withdraw','Vzít zpět') : '');
        const change = async promise => {
          await promise;
          if (!body.isConnected || !root.isConnected) return;
          close();
          await load(offset);
        };
        actions(body, {
          yes: () => change(api.interest(row,true)),
          no: () => change(api.interest(row,false)),
          withdraw: () => change(api.withdraw(row)),
        });
      },
      add: destination,
      drafts: () => edit(null, null, null, lists),
      prepare: () => prepare(available, list),
      detail: (b) => {
        const row = rows[b.dataset.index];
        const source = lists.find((l) => l.id === row.list_id && l.private === row.private);
        if (!source) throw { reason: 'Seznam se změnil. Obnov přehled.' };
        return detail(source, row, pick, scheduled);
      },
      next: () => load(offset + 40),
      prev: () => load(offset - 40),
    });
    listMenu();
    updateScope();
    await load();
    if (!root.isConnected) return;
    root.querySelector('[role=status]').textContent = message;
    if (focus && list?.id === focus.list_id) return detail(list, focus);
  }
  function shell(root) {
    root.innerHTML =
      '<div role="alert"></div><div role="status"></div><section class="ib-side"></section><section class="ib-main"></section>';
    root.onclick = (e) => e.stopPropagation();
  }
  async function display(message = '', focus) {
    if (!auth.current) return;
    const pane = document.getElementById('board');
    const root = document.createElement('div');
    root.className = 'ib ib-browser';
    pane.replaceChildren(root);
    board = root;
    shell(root);
    await run(root, () => browse(root, { message, focus }), false);
  }
  // Shared picker for calendar attachments and future rewards. The caller
  // receives the exact revision reviewed and must submit that revision.
  async function pick(onPick, existing = [], scheduled = false) {
    const body = modal('Vybrat nápad');
    shell(body);
    await run(body, () => browse(body, { pick: onPick, exclude: existing, scheduled }), false);
  }
  async function open(id, show) {
    reset();
    const n = sequence;
    const row = (await page('items', { id })).rows[0];
    if (!row || n !== sequence) return false;
    const list = (await page('lists', { id: row.list_id })).rows[0];
    if (!list || n !== sequence) return false;
    groupId = list.group_id;
    listId = list.id;
    show();
    await display('', row);
    return !!active;
  }
  async function occurrenceList(id, offset = 0) {
    const rows = await auth.rpc('occurrence', { p_action: 'idea', p_data: { id, offset } });
    const root = modal('Termíny a uskutečnění');
    root.innerHTML =
      rows
        .slice(0, 20)
        .map((r, index) => {
          const date = new Date(r.starts_at).toLocaleString('cs-CZ', {
            timeZone: 'Europe/Prague',
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          const state =
            r.status === 'planned'
              ? 'Bez potvrzení průběhu'
              : r.status === 'verified' && !r.performed
                ? 'Nápad vynechán'
                : occurrenceLabel(r);
          return (
            '<button class="oc-entry" type="button" data-do="open" data-index="' +
            index +
            '">' +
            safe(date) +
            '<small>' +
            safe(state) +
            '</small></button>'
          );
        })
        .join('') +
      (offset ? button('prev', 'Předchozí') : '') +
      (rows.length > 20 ? button('next', 'Další') : '');
    if (!rows.length) root.textContent = 'Žádné dostupné termíny.';
    actions(root, {
      open: (b) => occurrence(rows[b.dataset.index].id),
      prev: () => occurrenceList(id, offset - 20),
      next: () => occurrenceList(id, offset + 20),
    });
  }
  function occurrence(id, focus) {
    return showOccurrence(
      {
        auth,
        modal,
        run,
        definition,
        changed(row) {
          document.dispatchEvent(
            new CustomEvent('occurrencechange', { detail: { id: row.id, status: row.status, mine: row.mine, other: row.other, ready: row.ready } }),
          );
          if (!document.getElementById('board').hidden) display();
        },
      },
      id,
      focus,
    );
  }
  function reset() {
    includePrivate = false;
    sequence++;
    editing?.abort();
    editing = null;
    close();
    board?.remove();
    board = null;
    defs = [];
    groupId = listId = null;
  }
  return {
    display,
    occurrence,
    reset,
    clear: reset,
    pick,
    createForOffer,
    async resume(saved) {
      const personal = saved.body.refs?.[0]?.type === 'personal_list';
      if (personal && !confirm('Otevřít soukromý koncept včetně tajných údajů?')) return;
      includePrivate = personal;
      const [lists, types] = await Promise.all([all('lists'), all('templates')]);
      defs = types;
      return edit(null, null, null, lists, saved);
    },
    open,
    async describe(row) {
      return readIdea(row, await definition(row), false);
    },
    async attachment(row) {
      const body = modal('Sjednaný obsah');
      await run(body, async () => {
        body.innerHTML = readIdea(row, await definition(row));
      });
    },
  };
}
