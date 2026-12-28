import test from 'node:test';
import assert from 'node:assert/strict';
import { project, unproject, fit, zoomAt, combine, edge, card } from '../src/goal-canvas.js';

test('layout coordinates survive a change of orientation', () => {
  for (const vertical of [true, false, 'up']) {
    for (const point of [
      { x: -7, y: 3 },
      { x: 0, y: 0 },
      { x: 1000000, y: -1000000 },
    ]) {
      assert.deepEqual(unproject(project(point, vertical), vertical), point);
    }
  }
});
test('fit includes all corners and leaves the controls clear', () => {
  const points = [
    { x: -900, y: -50 },
    { x: 600, y: 800 },
  ];
  for (const [w, h] of [
    [288, 330],
    [1200, 850],
  ]) {
    const v = fit(points, w, h);
    for (const p of points) {
      assert.ok(v.x + p.x * v.scale >= 15.99 && v.y + p.y * v.scale >= 18.99);
      assert.ok(
        v.x + (p.x + 204) * v.scale <= w - 15.99 && v.y + (p.y + 144) * v.scale <= h - 70.99,
      );
    }
  }
});
test('zoom keeps the world point under the moving pinch center', () => {
  const v = zoomAt({ x: -10, y: 15, scale: 0.5 }, { x: 10, y: 20 }, { x: 30, y: 10 }, 2);
  assert.equal(40 * v.scale + v.x, 30);
  assert.equal(10 * v.scale + v.y, 10);
});
test('connectors meet facing borders in both orientations', () => {
  const p = { x: 0, y: 0 };
  assert.equal(edge(p, { x: 300, y: 0 }), 'M204 72 C252 72 252 72 300 72');
  assert.equal(edge(p, { x: 0, y: -200 }), 'M102 0 C102 -28 102 -28 102 -56');
});
const node = {
  id: 'a',
  version: 2,
  parents: [],
  body: { title: '"><img src=x>', icon: 'unknown' },
};
const tree = { id: 't', rev: 3, nodes: [node] };
const item = { id: 'a', version: 2, state: 'achieved', target: 1, amount: 5 };
const snapshot = { tree: 't', rev: 3, items: [item] };
test('reject mixed snapshots and missing parents', () => {
  for (const change of [
    { tree: 'other' },
    { rev: 4 },
    { items: [] },
    { items: [{ ...item, version: 3 }] },
    { items: [{ ...item, state: 'other' }] },
  ]) {
    assert.equal(combine(tree, { ...snapshot, ...change }), null);
  }
  assert.equal(combine({ ...tree, nodes: [{ ...node, parents: ['b'] }] }, snapshot), null);
});
test('card escapes titles and caps the displayed count without changing evidence', () => {
  const html = card(combine(tree, snapshot)[0]);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /1\/1/);
  assert.equal(item.amount, 5);
});
