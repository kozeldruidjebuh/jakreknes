import test from 'node:test';
import assert from 'node:assert/strict';
import { createGoals, goalCommand } from '../src/goals.js';
const request = crypto.randomUUID(),
  tree = { id: crypto.randomUUID(), rev: 4, editable: true },
  node = { id: crypto.randomUUID(), layout: 3 };
const body = {
  title: 'Example',
  description: 'Complete together',
  icon: 'star',
  rule: { kind: 'manual' },
};
const fields = {
  node,
  body,
  position: { x: -2, y: 51 },
  parents: [crypto.randomUUID()],
  side: true,
  gate: 'any',
};
test('moving a node cannot change conditions or dependencies', () => {
  const cmd = goalCommand('move', tree, fields, request);
  assert.deepEqual(cmd.p_data, {
    request,
    tree: tree.id,
    node: node.id,
    layout: 3,
    position: fields.position,
  });
  assert.throws(() => goalCommand('move', tree, { ...fields, position: { x: 1.2, y: 1 } }));
  assert.throws(() => goalCommand('move', { ...tree, editable: false }, fields));
});
test('dependency and rule edits are separate, no duplicate inputs or self edges', () => {
  assert.deepEqual(goalCommand('links', tree, fields, request).p_data, {
    request,
    tree: tree.id,
    node: node.id,
    rev: 4,
    parents: fields.parents,
    gate: 'any',
  });
  assert.deepEqual(goalCommand('edit', tree, fields, request).p_data, {
    request,
    tree: tree.id,
    node: node.id,
    rev: 4,
    body,
  });
  for (const parents of [[node.id], [...fields.parents, ...fields.parents]])
    assert.throws(() => goalCommand('links', tree, { ...fields, parents }));
});
test('a guest can propose a new branch without supplying author or ownership', () => {
  const d = goalCommand(
    'add',
    { ...tree, editable: false },
    { ...fields, owner: 'other', approved: true },
  ).p_data;
  assert.equal(d.side, true);
  assert.equal(d.rev, 4);
  for (const key of ['node', 'owner', 'approved', 'author']) assert.ok(!(key in d));
});
test('counting requires a source, positive threshold, participant and explicit history', () => {
  const rule = { kind: 'format', source: 'film', count: 3, participant: 'pair', history: false };
  const edit = (rule) => goalCommand('edit', tree, { node, body: { ...body, rule } });
  assert.deepEqual(edit(rule).p_data.body.rule, rule);
  for (const patch of [{ source: '' }, { count: 0 }, { history: null }, { participant: null }])
    assert.throws(() => edit({ ...rule, ...patch }));
});
test('only the reviewer can accept the exact pending revision', () => {
  const proposal = {
    id: crypto.randomUUID(),
    tree: tree.id,
    rev: 4,
    mine: false,
    decision: null,
    stale: false,
  };
  assert.equal(goalCommand('accept', tree, { proposal }).p_data.id, proposal.id);
  for (const patch of [
    { mine: true },
    { stale: true },
    { rev: 3 },
    { decision: 'reject' },
    { tree: node.id },
  ])
    assert.throws(() => goalCommand('accept', tree, { proposal: { ...proposal, ...patch } }));
  assert.equal(
    goalCommand('withdraw', tree, { proposal: { ...proposal, mine: true, rev: 2, stale: true } })
      .p_data.rev,
    2,
  );
});
test('retries preserve graph and request identity', async () => {
  const calls = [];
  const api = createGoals(async (name, c) => {
    assert.equal(name, 'goals');
    calls.push(structuredClone(c));
    c.p_data.parents.pop();
  });
  const draft = structuredClone(fields);
  const send = api.prepare('add', tree, draft);
  draft.parents = [];
  await send();
  await send();
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0].p_data.parents, fields.parents);
});
test('only reviewed shared references are sent for promises', () => {
  const idea = { id: crypto.randomUUID(), content_rev: 4, private: false, memo: 'not sent' };
  const promise = () =>
    goalCommand('promise', tree, { node, items: [{ visibility: 'hidden', idea }] });
  assert.deepEqual(promise().p_data.items, [{ visibility: 'hidden', idea: idea.id, version: 4 }]);
  idea.private = true;
  assert.throws(promise);
  assert.throws(() => goalCommand('complete', tree, { node }));
});

test('tree creation requires an explicit shared scheme for either ownership mode', () => {
  for (const scope of ['personal', 'shared']) {
    for (const scheme of ['map', 'rpg']) {
      const fields = { scope, name: 'Test', scheme };
      assert.deepEqual(goalCommand('create', null, fields, request).p_data, { request, ...fields });
    }
    for (const scheme of [null, undefined, 'tree', 'constructor', ['map']])
      assert.throws(() => goalCommand('create', null, { scope, name: 'Test', scheme }, request));
  }
});

test('only an editable and empty unassigned tree can receive its first scheme', () => {
  const empty = { ...tree, scheme: null, nodes: [], pending: [] };
  const choose = (t) => goalCommand('scheme', t, { scheme: 'map' }, request);
  assert.deepEqual(choose(empty).p_data, { request, tree: tree.id, rev: 4, scheme: 'map' });
  for (const patch of [{ scheme: 'rpg' }, { editable: false }, { nodes: [node] }, { pending: [{}] }])
    assert.throws(() => choose({ ...empty, ...patch }));
});
