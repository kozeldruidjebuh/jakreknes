import test from 'node:test';
import assert from 'node:assert/strict';
import { goalDraft, goalTarget } from '../src/goal-workflow.js';
import { draftBody } from '../src/drafts.js';
import { sources } from '../src/goal-editor.js';

const id = (n) => '11111111-2222-4333-8444-' + String(n).padStart(12, '0');
const node = {
  id: id(2),
  side: true,
  parents: [id(3)],
  gate: 'any',
  version: 4,
  body: { title: 'Výlet', icon: 'flag', description: 'Společně', rule: { kind: 'manual' } },
  rewards: ['překvapení'],
};
const tree = { id: id(1), rev: 7, nodes: [node], editable: true };

test('goal drafts carry only editor values and stable placement, without rewards', () => {
  const data = draftBody(2, goalDraft('add', tree, { parent: node, point: { x: -28, y: 34 } }));
  assert.equal(data.fields.branch, 'side');
  assert.deepEqual(goalTarget(data, tree), {
    node: undefined,
    parents: [node.id],
    stale: false,
    point: { x: -28, y: 34 },
  });
  assert.doesNotMatch(JSON.stringify(data), /překvapení|Výlet/);
});
test('restoring an edit checks tree identity, revision and edit rights', () => {
  const data = draftBody(1, goalDraft('edit', tree, { node }));
  assert.equal(goalTarget(data, { ...tree, rev: 8 }).stale, true);
  for (const change of [{ id: id(5) }, { editable: false }, { nodes: [] }])
    assert.throws(() => goalTarget(data, { ...tree, ...change }), /invalid_draft/);
  assert.doesNotMatch(JSON.stringify(data), /překvapení/);
});
test('shared sources expose only the public item and its revision', async () => {
  const versions = new Map();
  const list = await sources(
    async () => ({
      rows: [
        { id: id(6), private: true, title: 'Tajné', rev: 9 },
        { id: id(7), private: false, title: 'Film', rev: 5 },
      ],
      count: 2,
    }),
    'idea',
    null,
    versions,
  );
  assert.deepEqual(list, { [id(7)]: 'Film' });
  assert.deepEqual([...versions], [[id(7), 5]]);
});
