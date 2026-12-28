import test from 'node:test';
import assert from 'node:assert/strict';
import { lineage, mapSummary, stop, trail } from '../src/goal-map.js';

const node = {
  id: 'a',
  body: { title: '<img src=x>' },
  side: true,
  parents: ['b', 'c'],
  gate: 'all',
  p: { state: 'open', target: 4, amount: 1 },
};
const render = (n) => mapSummary([n]) + stop(n, 'Probíhá', '');

test('map output escapes names and is independent of undisclosed rewards', () => {
  const html = render(node);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
  assert.equal(
    html,
    render({
      ...node,
      rewards: ['secret'],
      body: { ...node.body, reward: 'secret' },
      p: { ...node.p, rewards: 5 },
    }),
  );
});
test('side branches retain the actual gate and progress', () => {
  assert.match(render(node), /Odbočka · Všechny/);
  assert.match(render(node), /stroke-dasharray="25 100"/);
  assert.match(render({ ...node, gate: 'any' }), /Odbočka · Stačí jeden/);
  assert.doesNotMatch(render({ ...node, parents: ['b'] }), /Všechny|Stačí jeden/);
  assert.match(
    render({ ...node, p: { state: 'achieved', target: 4, amount: 6 } }),
    /stroke-dasharray="100 100"/,
  );
});
test('routes connect disc centres even when reversed or coincident', () => {
  for (const point of [
    { x: 0, y: 0 },
    { x: -420, y: 33 },
    { x: 0, y: 340 },
    { x: 96, y: -281 },
  ]) {
    const d = trail({ x: 0, y: 0 }, point);
    assert.ok(d.startsWith('M102 46 '));
    assert.ok(d.endsWith(' ' + (point.x + 102) + ' ' + (point.y + 46)));
    assert.doesNotMatch(d, /NaN|Infinity/);
  }
});

test('RPG shows the same gate, counts and progress without hints about rewards', () => {
  const view = (n) => mapSummary([n], true) + stop(n, 'Probíhá', '', true);
  assert.equal(view(node), view({ ...node, rewards: ['secret'], p: { ...node.p, rewards: 3 } }));
  assert.match(view(node), /RPG strom/);
  assert.match(view(node), /Vedlejší · Všechny/);
  assert.match(view({ ...node, gate: 'any' }), /Vedlejší · Stačí jeden/);
  assert.match(view(node), /stroke-dasharray="25 100"/);
  assert.doesNotMatch(view(node), /<img/);
  assert.match(view({ ...node, p: { ...node.p, state: 'locked' } }), /Zamčeno 1/);
});
test('straight RPG links join the same anchors even for coincident nodes', () => {
  for (const end of [
    { x: 220, y: -160 },
    { x: 0, y: 0 },
    { x: -220, y: 170 },
  ]) {
    const path = lineage({ x: 0, y: 0 }, end);
    assert.ok(path.startsWith('M102 46 L'));
    assert.ok(path.endsWith('L' + (102 + end.x) + ' ' + (46 + end.y)));
    assert.doesNotMatch(path, /NaN|Infinity|C/);
  }
});
