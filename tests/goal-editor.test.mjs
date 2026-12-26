import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedParents, placement } from '../src/goal-editor.js';
import { project } from '../src/goal-canvas.js';
const node = (id, parents, side, x, y) => ({ id, parents, side, position: { x, y } });
const a = node('a', [], false, 0, 0),
  b = node('b', ['a'], false, 270, 0),
  c = node('c', ['b'], false, 540, 0),
  d = node('d', ['a'], true, 270, 220),
  e = node('e', ['c', 'd'], true, 810, 220);
const nodes = [e, c, d, b, a];
const ids = (child, side) => allowedParents(nodes, child, side).map((n) => n.id);
test('exclude self and indirect descendants, independent of order', () => {
  assert.deepEqual(ids(a, false), []);
  assert.deepEqual(ids(b, false), ['a']);
  assert.deepEqual(ids(d, true), ['c', 'b', 'a']);
});
test('optional branches cannot become mandatory on the main path', () => {
  assert.deepEqual(ids(null, false), ['c', 'b', 'a']);
  assert.deepEqual(
    ids(null, true),
    nodes.map((n) => n.id),
  );
});
test('start after the furthest selected parent', () => {
  assert.deepEqual(placement(nodes, ['b', 'c']), { x: 810, y: 0 });
  assert.deepEqual(placement([], []), { x: 0, y: 0 });
});
test('honor drop coordinates and resolve collisions in both orientations', () => {
  const free = { x: -400, y: -200 };
  assert.deepEqual(placement(nodes, [], free), free);
  const p = placement(nodes, ['a']);
  for (const v of [true, false]) {
    const point = project(p, v);
    for (const n of nodes) {
      const existing = project(n.position, v);
      assert.ok(Math.abs(existing.x - point.x) >= 204 || Math.abs(existing.y - point.y) >= 144);
    }
  }
});
test('place within server bounds even at the edge', () => {
  const edge = node('edge', [], false, 1000000, 1000000);
  assert.deepEqual(placement([edge], ['edge']), { x: 0, y: 0 });
});
