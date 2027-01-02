import {required} from './goal-visibility.js';
import { promiseItem } from './rewards.js';

export const schemes = Object.freeze({ map: 'Herní mapa', rpg: 'RPG strom' });
export function treeScheme(value) {
  if (typeof value !== 'string' || !Object.hasOwn(schemes, value))
    throw new TypeError('Choose a tree scheme');
  return value;
}

const id = (value) => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new TypeError('Invalid identifier');
  return value.toLowerCase();
};
function revision(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new TypeError('Revision required');
  return value;
}
function position({ x, y }) {
  if (![x, y].every((v) => Number.isInteger(v) && Math.abs(v) <= 1000000))
    throw new TypeError('Invalid position');
  return { x, y };
}
function body({ title, description = '', icon, rule }) {
  if (!title?.trim() || !icon || !rule?.kind) throw new TypeError('Incomplete goal');
  const { kind, count, participant, source, history } = rule;
  if (kind === 'manual') {
    if (!description.trim()) throw new TypeError('Describe the manual goal');
    return { title, description, icon, rule: { kind } };
  }
  if (
    !['task', 'idea', 'format', 'activity'].includes(kind) ||
    typeof history !== 'boolean' ||
    !participant ||
    !source ||
    revision(count) > 999999
  )
    throw new TypeError('Incomplete rule');
  return {
    title,
    description,
    icon,
    rule: { kind, count, participant, history, source: kind === 'format' ? source : id(source) },
  };
}
function links({ parents, gate }, node) {
  if (!Array.isArray(parents))
    throw new TypeError('Invalid dependencies');
  required(gate,parents.length);
  const ids = parents.map(id);
  if (new Set(ids).size !== ids.length || ids.includes(node))
    throw new TypeError('Duplicate or self reference');
  return { parents: ids, gate };
}
// Tree revisions guard meaning, layout revisions guard geometry. A decision
// always uses the revision reviewed by the proposer, even for withdrawal.
export function goalCommand(op, tree, fields = {}, request = crypto.randomUUID()) {
  const d = { request: id(request) };
  if (op === 'create') {
    if (!['personal', 'shared'].includes(fields.scope) || !fields.name?.trim())
      throw new TypeError('Invalid tree');
    d.scope = fields.scope;
    d.scheme = treeScheme(fields.scheme);
    d.name = fields.name;
  } else {
    d.tree = id(tree.id);
    if (op === 'scheme') {
      if (tree.scheme !== null || !tree.editable || tree.nodes.length || tree.pending.length)
        throw new TypeError('Tree scheme is fixed');
      d.rev = revision(tree.rev);
      d.scheme = treeScheme(fields.scheme);
    } else if (['accept', 'reject', 'withdraw'].includes(op)) {
      const p = fields.proposal;
      if (
        p.tree !== d.tree ||
        p.decision !== null ||
        p.mine !== (op === 'withdraw') ||
        (op === 'accept' && (p.stale || p.rev !== tree.rev))
      )
        throw new TypeError('Decision unavailable');
      d.rev = revision(p.rev);
      d.id = id(p.id);
    } else if (op === 'move') {
      if (!tree.editable) throw new TypeError('Read only layout');
      d.node = id(fields.node.id);
      d.layout = revision(fields.node.layout);
      d.position = position(fields.position);
    } else {
      d.rev = revision(tree.rev);
      if (op === 'add') {
        if (typeof fields.side !== 'boolean') throw new TypeError('Choose a branch type');
        Object.assign(d, links(fields), {
          body: body(fields.body),
          position: position(fields.position),
          side: fields.side,
        });
      } else {
        d.node = id(fields.node.id);
        if (op === 'promise') {
          if (!Array.isArray(fields.items) || !fields.items.length || fields.items.length > 30)
            throw new TypeError('Invalid promises');
          d.items = fields.items.map(promiseItem);
        } else if (!tree.editable) throw new TypeError('Read only tree');
        else if (op === 'edit') d.body = body(fields.body);
        else if (op === 'links') Object.assign(d, links(fields, d.node));
        else throw new TypeError('Action unavailable');
      }
    }
  }
  return { p_action: op, p_data: d };
}
export function createGoals(rpc) {
  const read = (p_action, p_data = {}) => rpc('goals', { p_action, p_data });
  return {
    list: () => read('list'),
    get: (tree) => read('get', { tree: id(tree) }),
    proposal: (value) => read('proposal', { id: id(value) }),
    history: (tree, node) => read('history', { tree: id(tree), node: id(node) }),
    prepare(...args) {
      const command = structuredClone(goalCommand(...args));
      return () => rpc('goals', structuredClone(command));
    },
  };
}
