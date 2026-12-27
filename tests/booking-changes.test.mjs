import test from 'node:test';
import assert from 'node:assert/strict';
import { changePanel, changeData } from '../src/booking-changes.js';
const body = {
  start: '2097-01-15T17:00Z',
  end: '2097-01-15T18:00Z',
  place: 'Braník',
  activities: ['Film'],
  ideas: [{ id: 'one', title: '<test>' }],
};
const record = {
  id: 'a',
  body,
  allowed: ['Film'],
  state: 'pending',
  proposal: { ...body, place: 'Jiné', where: 'Park' },
};
test('Partner vidí obě verze, sám autor nemůže změnu přijmout', () => {
  const html = changePanel(record, true);
  for (const t of ['Park', 'Braník', '&lt;test>', 'data-change="accept"'])
    assert.ok(html.includes(t));
  const mine = changePanel({ ...record, mine: true }, true);
  assert.doesNotMatch(mine, /data-change="accept"|<test>/);
  assert.match(mine, /withdraw/);
});
test('Vzetí na vědomí a obnovení jsou samostatné volby', () => {
  const c = { ...record, state: 'cancelled', owner: true, restore: 'requested' };
  assert.match(changePanel(c, true), /data-change="ack"/);
  assert.doesNotMatch(changePanel(c, false), /data-change="restore"/);
  assert.match(changePanel({ ...c, ack: true }, true), /data-change="restore"/);
  assert.doesNotMatch(changePanel({ ...c, ack: true }, true), /data-change="ack"/);
  assert.doesNotMatch(changePanel({ ...c, mine: true, owner: false }, true), /data-change=/);
});
test('Český čas přes půlnoc a odmítnutí nejednoznačného času', () => {
  const data = new URLSearchParams({
    start: '2030-01-15T23:00',
    end: '2030-01-16T02:00',
    activities: 'Film',
    place: 'Braník',
  });
  const d = changeData(data, [{ id: 'a', version: 2, title: 'x' }]);
  assert.equal(d.end, '2030-01-16T01:00:00.000Z');
  assert.deepEqual(d.ideas, [{ id: 'a', version: 2 }]);
  data.set('start', '2030-10-27T02:30');
  data.set('end', '2030-10-27T04:00');
  assert.throws(() => changeData(data, []));
});
