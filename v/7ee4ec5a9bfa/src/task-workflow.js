import { recovery } from './idea-recovery.js';
import { safe } from './ui.js';
import { createWorkflows } from './workflows.js';

const ref = (type, { id, rev }) => ({ type, id, rev });
const active = (cats) => cats.filter((c) => c.active);
const label = (task) =>
  task ? (task.pending ? 'Nahradit návrh' : 'Navrhnout změnu') : 'Nabídnout úkol';

export function taskDraft(task, cats) {
  const version = task?.pending ?? task?.current;
  const options = active(cats);
  const category = version
    ? options.find((c) => c.id === version.category)
    : options.length === 1
      ? options[0]
      : null;
  return {
    fields: {
      mode: task ? 'change' : 'offer',
      description: version?.description ?? '',
      conditions: version?.conditions ?? '',
    },
    refs: [...(task ? [ref('task', task)] : []), ...(category ? [ref('category', category)] : [])],
  };
}

export function parseTaskDraft({ fields, refs = [] }) {
  const task = refs.find((r) => r.type === 'task');
  const category = refs.find((r) => r.type === 'category');
  if (
    fields.mode !== (task ? 'change' : 'offer') ||
    refs.length !== Number(!!task) + Number(!!category) ||
    [fields.description, fields.conditions].some((s) => typeof s !== 'string' || s.length > 4000)
  )
    throw new Error('invalid_draft');
  return { task, category };
}

export function mergeTasks(base, local, remote, prefer) {
  if (!base || [local, remote].some(body => body.fields.mode !== base.fields.mode ||
      JSON.stringify(body.refs) !== JSON.stringify(base.refs))) return null;
  const result = structuredClone(local);
  for (const key of ['description', 'conditions']) {
    const a = base.fields[key], b = local.fields[key], c = remote.fields[key];
    if (b === c || a === c) continue;
    if (a === b || prefer === 'remote') result.fields[key] = c;
    else if (prefer !== 'local') return null;
  }
  return result;
}

export function taskWorkflow(auth, api, browser, cats, task) {
  const spec = {
    title: task ? label(task) : 'Nový úkol',
    draftLabel: 'Zadání úkolu',
    submitLabel: label(task),
    steps: ['Zadání', 'Podmínky splnění'],
    async restore(body) {
      const saved = parseTaskDraft(body);
      if (!navigator.onLine) {
        task = null;
        spec.title = saved.task ? 'Změna úkolu · offline' : 'Nový úkol';
        spec.submitLabel = label(null);
        return;
      }
      const identity = auth.current;
      const [list, current] = await Promise.all([
        api.categories(),
        saved.task ? api.get(saved.task.id) : null,
      ]);
      if (identity !== auth.current) throw new Error('expired');
      if (saved.task && current?.id !== saved.task.id) throw new Error('not_found');
      cats = list.items;
      task = current;
      spec.title = task ? label(task) : 'Nový úkol';
      spec.submitLabel = label(task);
    },
    mount({ panels: [first, second], body }) {
      const saved = parseTaskDraft(body);
      if (navigator.onLine) recovery(auth).catch(() => {});
      const options = active(cats);
      const offlineChange = !task && !!saved.task;
      if (!navigator.onLine && saved.category && !options.some(c => c.id === saved.category.id))
        options.push({ ...saved.category, name: 'Uložená kategorie · čeká na ověření' });
      const selected = options.find(
        (c) => c.id === saved.category?.id && c.rev === saved.category.rev,
      );
      const blocked = task && !task.actions.includes('change');
      const stale = task && task.rev !== saved.task.rev;
      const context = offlineChange ? 'Po připojení znovu otevři koncept a ověř aktuální zadání.' : task
        ? `Platná verze ${task.current.version} · ${task.current.description}\n${task.pending ? 'Nahradíš čekající návrh. ' : ''}Do přijetí změny platí původní zadání.`
        : 'Příjemce · ' + (auth.role === 'Daniel' ? 'Gabriela' : 'Daniel');
      first.className = second.className = 'tb-step';
      first.insertAdjacentHTML(
        'beforeend',
        `<p>${safe(context)}</p>
        ${blocked ? '<p role="alert">Tento úkol už nelze změnit. Text si můžeš zkopírovat.</p>' : stale ? '<label><input type="checkbox" required> Úkol se mezitím změnil. Chci upravit aktuální verzi.</label>' : ''}
        ${!options.length ? '<p role="alert">V přehledu úkolů přidej nebo obnov kategorii.</p>' : saved.category && !selected ? '<p role="alert">Vyber znovu kategorii.</p>' : ''}
        <label>Kategorie<select required name="category"><option value="">Vyber kategorii</option>
        ${options.map((c) => `<option value="${safe(c.id)}" ${c === selected ? 'selected' : ''}>${safe(c.name)}</option>`).join('')}</select></label>
        <label>Popis úkolu<textarea required name="description" rows="5" maxlength="4000"></textarea></label>`,
      );
      second.insertAdjacentHTML(
        'beforeend',
        `<label>Co je potřeba splnit? (nepovinné)<textarea name="conditions" rows="5" maxlength="4000"></textarea></label>
        <p>Odměnu můžeš přidat v detailu úkolu.</p>`,
      );
      if (blocked) {
        const warning = document.createElement('p');
        warning.setAttribute('role', 'alert');
        warning.textContent = 'Tento úkol už nelze změnit.';
        second.append(warning);
      }
      const category = first.querySelector('select'),
        description = first.querySelector('textarea'),
        conditions = second.querySelector('textarea'),
        accept = first.querySelector('input');
      description.value = body.fields.description;
      conditions.value = body.fields.conditions;
      description.oninput = () =>
        description.setCustomValidity(description.value.trim() ? '' : 'Vyplň popis úkolu.');
      description.oninput();
      const choice = () => options.find((c) => c.id === category.value);
      function read() {
        const c = choice();
        return {
          fields: {
            mode: body.fields.mode,
            description: description.value,
            conditions: conditions.value,
          },
          refs: [
            ...(saved.task ? [accept?.checked ? ref('task', task) : saved.task] : []),
            ...(c ? [ref('category', c)] : []),
          ],
        };
      }
      return {
        read,
        atomicDraft: true,
        merge: mergeTasks,
        apply(next) {
          parseTaskDraft(next);
          description.value = next.fields.description;
          conditions.value = next.fields.conditions;
          description.oninput();
        },
        validate: (index) => index !== 1 || !blocked,
        summary: () =>
          [
            context,
            'Kategorie · ' + (choice()?.name || 'Bez kategorie'),
            'Zadání · ' + description.value.trim(),
            conditions.value.trim() ? 'Podmínky · ' + conditions.value : 'Bez dalších podmínek',
          ].join('\n'),
        submit: offlineChange ? undefined : async ({ body: sent, request, draftId, rev }) => {
          const links = parseTaskDraft(sent);
          const c = choice();
          if (
            !draftId || !rev || !c ||
            c.id !== links.category?.id ||
            c.rev !== links.category.rev ||
            task?.id !== links.task?.id ||
            task?.rev !== links.task?.rev ||
            blocked ||
            sent.fields.description !== description.value ||
            sent.fields.conditions !== conditions.value
          )
            return { confirmed: false, reason: 'Zkontroluj zadání a ulož koncept znovu.' };
          try {
            const result = await auth.rpc('task_once', {
              p_draft: draftId, p_expected: rev, p_request: request,
            });
            if (!result?.id) throw new Error('unknown_result');
            return { confirmed: true, value: result.id };
          } catch (error) {
            if (error.status >= 400 && error.status < 500)
              return {
                confirmed: false,
                reason: error.reason || 'Zadání se změnilo. Ulož koncept a znovu ho otevři.',
              };
            throw error;
          }
        },
      };
    },
  };
  return createWorkflows(auth, { task: spec }, () => browser.reset());
}
