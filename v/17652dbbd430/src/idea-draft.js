import { iconField } from './icon-picker.js';

const invalid = () => { throw new Error('invalid_draft'); };
const controls = form => [...form.elements].filter(el => /^v\d+c?$/.test(el.name));

export function readIdeaForm(form, list) {
  const { title, kind, usage, icon, memo } = form.elements;
  return {
    fields: {
      title: title.value, kind: kind.value, usage: usage.value, icon: icon.value,
      ...(list.private ? { memo: memo.value } : {}),
    },
    answers: controls(form).map(el => el.value),
    refs: [{ type: list.private ? 'personal_list' : 'list', id: list.id, rev: list.rev }],
  };
}

export function ideaDestination({ refs, fields }, lists, defs) {
  const ref = refs?.[0];
  if (refs?.length !== 1 || !['list', 'personal_list'].includes(ref.type)) invalid();
  const personal = ref.type === 'personal_list';
  if (personal ? typeof fields.memo !== 'string' : Object.hasOwn(fields, 'memo')) invalid();
  const list = lists.find(l => l.id === ref.id && l.private === personal);
  if (!list) throw new Error(personal ? 'private_list' : 'missing_list');
  if (!defs.some(d => d.kind + '@' + d.version === fields.kind && (personal || !d.private)))
    throw new Error('missing_template');
  // Never silently upgrade a stale destination to a different revision.
  return { ...list, rev: ref.rev };
}

export function restoreIdeaForm(form, { fields, answers }) {
  function restore(el, value) {
    if (!el || typeof value !== 'string') invalid();
    el.value = value;
    if (el.value !== value) invalid();
  }
  restore(form.elements.kind, fields.kind);
  form.elements.kind.onchange();
  for (const name of ['title', 'usage', 'memo'])
    if (name in fields) restore(form.elements[name], fields[name]);
  if (typeof fields.icon !== 'string') invalid();
  form.elements.icon.closest('.icon-field').outerHTML = iconField(fields.icon);
  const items = controls(form);
  if (items.length !== answers?.length) invalid();
  items.forEach((el, i) => restore(el, answers[i]));
  if (answers.some(Boolean)) form.querySelector('[data-fields]').dataset.dirty = '1';
}

// Draft answers are positional. They have meaning only in the original schema.
export function ideaRecoveryPlan(body, lists, defs) {
  const ref = body.refs?.[0];
  const personal = ref?.type === 'personal_list';
  const targets = lists.filter(l => l.private === personal);
  const types = defs.filter(d => personal || !d.private);
  const list = targets.find(l => l.id === ref?.id);
  const exact = types.find(d => d.kind + '@' + d.version === body.fields.kind);
  try {
    ideaDestination(body, targets, types);
    if (list.rev === ref.rev) return { list };
  } catch (error) {
    if (!['private_list', 'missing_list', 'missing_template'].includes(error.message)) throw error;
  }
  return { personal, targets, types, list, exact, needsReview: true };
}

export function copyIdeaDraft(body, plan, targetId, templateKey) {
  const list = plan.targets.find(l => l.id === targetId);
  const type = plan.types.find(d => d.kind + '@' + d.version === templateKey);
  if (!list || !type || (plan.exact && type !== plan.exact)) invalid();
  const copy = structuredClone(body);
  copy.step = 0;
  copy.refs[0] = { ...copy.refs[0], id: list.id, rev: list.rev };
  copy.fields.kind = templateKey;
  if (!plan.exact) copy.answers = type.fields.flatMap(f => f.type === 'money' ? ['', 'CZK'] : ['']);
  ideaDestination(copy, [list], [type]);
  return copy;
}
