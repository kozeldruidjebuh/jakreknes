import test from 'node:test';
import assert from 'node:assert/strict';
import { signature, occurrenceLabel } from '../src/occurrences.js';

const row = {
  id: 'a',
  rev: 4,
  status: 'pending',
  ready: true,
  mine: false,
  other: true,
  selected: ['activity.1'],
  note: 'Kino',
  options: [{ key: 'activity.1' }, { key: 'activity.2' }],
};

test('a second signature copies only the reviewed version and selection', () => {
  const data = signature({ ...row, actor: 'ignored', status: 'pending' }, undefined, 'b');
  assert.deepEqual(data, {
    p_action: 'confirm',
    p_data: {
      request: 'b',
      id: 'a',
      rev: 4,
      selected: ['activity.1'],
      note: 'Kino',
      signed: true,
      missed: false,
    },
  });
  assert.notEqual(data.p_data.selected, row.selected);
});
test('a single member cannot finish or repeat a completed report', () => {
  for (const patch of [
    { mine: true },
    { other: false },
    { ready: false },
    { status: 'verified' },
    { status: 'planned' },
    { status: 'cancelled' },
  ])
    assert.throws(() => signature({ ...row, ...patch }));
});
test('a missed event needs an explicit choice without performed activities', () => {
  const input = { selected: [], missed: true, note: '' };
  assert.equal(signature(row, input).p_data.missed, true);
  assert.throws(() => signature(row, { ...input, missed: false }));
  assert.throws(() => signature(row, { ...input, selected: ['activity.1'] }));
});
test('corrections require review and reject duplicate and unknown options', () => {
  const choice = { selected: ['activity.2'], missed: false, note: 'Změna' };
  assert.equal(signature(row, choice).p_action, 'report');
  for (const selected of [['outside'], ['activity.1', 'activity.1']])
    assert.throws(() => signature(row, { ...choice, selected }));
  assert.equal(occurrenceLabel({ status: 'verified' }), 'Uskutečněno');
});
