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
const stance = (r) =>
  r.private
    ? 'Jen pro mě'
    : ['daniel', 'gabriela']
        .map(
          (k) =>
            `<span class="ib-vote ${r[k]}">${k === 'daniel' ? 'Daniel' : 'Gabriela'} ${{ yes: '✓', no: '×', pending: '…' }[r[k]]}<span class="ib-sr"> ${votes[r[k]]}</span></span>`,
        )
        .join('');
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
  async function edit(list, row, onCreated, destinations, resume) {
    const d = row ? await definition(row) : null;
    close();
    const epoch = sequence;
    editing = new AbortController();
    let previous;
    const idea = {
      signal: editing.signal,
      title: row ? 'Upravit nápad' : 'Nový nápad',
      steps: ['Typ a název', 'Podrobnosti', 'Použití a ikona'],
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
        const collect = editor(form, latest(), list, row, d, (draft, changeTemplate) =>
          ({ draft, changeTemplate }), panels);
        if (body) restoreIdeaForm(form, body);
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
    const custom = latest().filter((d) => !d.builtin);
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
        if (!group) listId = null;
        close();
        await display();
      },
    );
  }
  function listForm(groups, group, list) {
    const choices = groups.filter((g) => g.private === group.private);
    formDialog(
      list ? 'Upravit seznam' : 'Nový seznam',
      `<p>${visibility(group)}</p>` +
        select('group', 'Skupina', byId(choices), group.id) +
        input('name', 'Název seznamu', list?.name, 'maxlength="60" required') +
        iconSelect(list?.icon) +
        saveButton(),
      async (data) => {
        const parent = choices.find((g) => g.id === data.group);
        const result = await lib.organize(list ? 'edit_list' : 'list', {
          ...(list ? ref(list) : {}),
          ...target(parent),
          name: data.name,
          icon: data.icon || null,
        });
        if (!active) return;
        groupId = parent.id;
        listId = result.id;
        close();
        await display();
      },
    );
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
    body.innerHTML =
      `<small>${safe(label(list))}</small>` +
      readIdea(row, def) +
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
        : (canEdit && !row.private
            ? '<p>Zájem sám o sobě nevytvoří termín.</p><div class="ib-row">' +
              (mine !== 'yes' ? button('yes', 'Mám zájem') : '') +
              (mine !== 'no' ? button('no', 'Nemám zájem') : '') +
              '</div>'
            : '') +
          '<div class="ib-row">' +
          (canEdit ? button('edit', 'Upravit') : '') +
          button('copy', 'Kopírovat') +
          (row.state !== 'scheduled' ? button('move', 'Přesunout') : '') +
          button('history', 'Historie') +
          (row.has_occurrences ? button('occurrence', 'Termíny a uskutečnění') : '') +
          (row.legacy ? button('legacy', 'Plánování termínu') : '') +
          (!row.private && row.state === 'open' && !timed ? button('archive', 'Archivovat') : '') +
          '</div>');
    actions(body, {
      pick: () => {
        close();
        pick(row);
      },
      occurrence: () => occurrenceList(row.id),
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
  function chooseList(choices, names, onCreated) {
    const form = formDialog('Kam nápad uložit?',
      (onCreated ? '<p>Vyber společný seznam. Nápad se uloží i při zrušení nabídky.</p>' : '') +
      select('target', 'Seznam', { '': 'Vyber seznam', ...names }, '') +
      saveButton('Pokračovat'), ({ target }) => {
        const list = choices.find((l) => l.id === target);
        if (list) return edit(list, null, onCreated);
      });
    form.querySelector('select').required = true;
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
      chooseList(shared, Object.fromEntries(shared.map((l) =>
        [l.id, l.group_name + ' / ' + l.name])), onCreated);
    }, false);
  }
  async function browse(root, { pick, scheduled = false, exclude = [], message = '', focus } = {}) {
    const shared = pick ? { private: false } : {};
    const [groups, lists, types] = await Promise.all([
      all('groups', null, shared), all('lists', null, shared), all('templates', null, shared),
    ]);
    if (!root.isConnected) return;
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
    side.innerHTML =
      (!pick ? `<label class="ib-private"><input type="checkbox" autocomplete="off" ${includePrivate ? 'checked' : ''}> Zobrazit moje tajné nápady</label>` : '') +
      select('groups', 'Skupina', scope(groups, 'Všechny skupiny'), group?.id || '') +
      '<div class="ib-lists"></div>' +
      (pick ? '' : '<div class="ib-row">' + button('addList', '+ Seznam') +
        button('addGroup', '+ Skupina') + '</div><details><summary>Správa a šablony</summary><div class="ib-row">' +
        button('rename', 'Upravit skupinu') + button('list', 'Upravit seznam') +
        button('templates', 'Šablony') + button('legacy', 'Samostatné plánování') + '</div></details>');
    const filters = select('kind', 'Typ nápadu', { '': 'Všechny typy', ...Object.fromEntries(types.map(t => [t.kind, label(t)])) }, '') +
      (scheduled ? select('state', 'Stav', { open: 'Otevřené', scheduled: 'Naplánované' }, 'open') : pick ? '' : select('state', 'Stav', { '': 'Všechny stavy', ...states }, '')) +
      ['daniel', 'gabriela'].map((k) =>
        select(k, k === 'daniel' ? 'Daniel' : 'Gabriela', { '': 'Všechny postoje', ...votes }, ''),
      ).join('');
    main.innerHTML =
      '<div class="ib-head"><div class="ib-scope"></div>' +
      (pick ? '' : button('drafts', 'Koncepty nápadů') + button('add', '+ Nový nápad', true)) + '</div>' +
      '<div class="ib-share"></div><div class="ib-tools">' +
      '<input type="search" autocomplete="off" maxlength="120" placeholder="Hledat v nápadech…" aria-label="Hledat v nápadech">' +
      '<button type="button" aria-expanded="false" class="ib-toggle">Filtry</button>' +
      '<div class="ib-filters" hidden>' + filters + '</div></div>' +
      '<div class="ib-results" aria-live="polite"></div>';
    const box = main.querySelector('.ib-results');
    const search = main.querySelector('input');
    const toggle = main.querySelector('.ib-toggle');
    const filtersBox = main.querySelector('.ib-filters');
    toggle.onclick = () => {
      filtersBox.hidden = !filtersBox.hidden;
      toggle.setAttribute('aria-expanded', String(!filtersBox.hidden));
    };
    function updateScope() {
      if (!pick) {
        groupId = group?.id;
        listId = list?.id;
        side.querySelector('[data-do=rename]').hidden = !group;
        side.querySelector('[data-do=list]').hidden = !list;
        side.querySelector('[data-do=addList]').disabled = !groups.length;
        main.querySelector('[data-do=add]').disabled = !inGroup().length;
      }
      main.querySelector('.ib-scope').innerHTML =
        `<small>${list ? safe(list.group_name) : group ? visibility(group) : pick ? (scheduled ? 'Společné nápady' : 'Společné · otevřené') : includePrivate ? 'Společné a moje tajné' : 'Společné nápady'}</small>
         <h2>${iconSvg(list?.icon)} ${safe(list?.name ?? group?.name ?? 'Vše')}</h2>`;
      main.querySelector('.ib-share').innerHTML = list?.private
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
      side.querySelector('.ib-private input').onchange = (e) => {
        clearTimeout(timer);
        reset();
        includePrivate = e.target.checked;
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
      const count = Object.keys(params).length;
      toggle.textContent = count ? 'Filtry · ' + count : 'Filtry';
      if (group) params.group_id = group.id;
      if (list) params.list_id = list.id;
      if (pick) Object.assign(params, { private: false, state: scheduled && params.state === 'scheduled' ? 'scheduled' : 'open' });
      box.textContent = 'Načítám…';
      try {
        const data = await page('items', { query: search.value.trim(), filters: params, offset: start });
        if (n !== request || !root.isConnected) return;
        const missing = new Map();
        for (const r of data.rows)
          if (!lookup(defs, r)) missing.set(r.profile.kind + '@' + r.profile.version, r);
        await Promise.all([...missing.values()].map(definition));
        if (n !== request || !root.isConnected) return;
        rows = data.rows;
        offset = start;
        const more = start + rows.length < data.count;
        box.innerHTML =
          `<div class="ib-page"><small>${data.count ? start + 1 + '–' + (start + rows.length) + ' z ' + data.count : 'Žádné výsledky'}</small>${start ? button('prev', 'Zpět') : ''}${more ? button('next', 'Další') : ''}</div>` +
          rows.map((r, i) => {
            const type = lookup(defs, r);
            const icon = r.profile.icon || { film: 'film', experience: 'map', wish: 'gift' }[r.profile.kind] || 'star';
            const disabled = exclude.includes(r.id);
            return `<button class="ib-card" data-do="detail" data-index="${i}" ${disabled ? 'disabled' : ''}>
              <span class="ib-icon">${iconSvg(icon)}</span><span class="ib-text">
              <small>${r.private ? '<b>Jen pro mě · </b>' : ''}${safe(type.name)}${r.state ? ' · ' + states[r.state] : ''}${disabled ? ' · Připojeno' : ''}</small>
              <strong>${safe(r.title)}</strong><small>${safe(r.group_name)} / ${safe(r.list_name)}</small>
              <span class="ib-row">${stance(r)}</span></span><span aria-hidden="true">›</span></button>`;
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
      chooseList(inGroup(), listNames(inGroup()));
    }
    actions(main, {
      add: destination,
      drafts: () => edit(null, null, null, lists),
      prepare: () => prepare(groups, list),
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
            new CustomEvent('occurrencechange', { detail: { id: row.id, status: row.status } }),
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
