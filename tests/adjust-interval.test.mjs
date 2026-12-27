import test from 'node:test';
import assert from 'node:assert/strict';
import { shift, editable, seriesRows } from '../src/adjust-interval.js';

const source = { start: '2090-02-01T22:45:00.000Z', end: '2090-02-02T00:00:00.000Z' };
test('Posun zachová délku i přes půlnoc, hranice se mění samostatně', () => {
  const moved = shift(source, 'move', 2);
  assert.equal(moved.start, '2090-02-01T23:15:00.000Z');
  assert.equal(moved.end, '2090-02-02T00:30:00.000Z');
  assert.equal(shift(source, 'start', 1).end, source.end);
  assert.equal(shift(source, 'end', 1).start, source.start);
  assert.throws(() => shift(source, 'end', -5));
  assert.throws(() => shift(source, 'start', 6));
});
test('Jen vlastní dostupné nabídky, žádné zámky a čekající změny', () => {
  const slot = { exportData: source, own: true, booked: false, version: 'v' };
  const rights = { offer: true, book: true };
  assert.equal(editable(slot, rights), true);
  assert.equal(editable({ ...slot, own: false }, rights), false);
  assert.equal(editable(slot, { offer: false, book: true }), false);
  const booking = { ...slot, booked: true, record: { rev: 1 } };
  assert.equal(editable(booking, rights), true);
  assert.equal(editable(booking, { offer: false, book: false }), false);
  assert.equal(editable({ ...booking, record: { proposal: {} } }, rights), false);
  assert.equal(editable({ ...booking, occurrence: { status: 'verified' } }, rights), false);
});
test('Změna série zachovává odchylky a kontroluje změnu pražského času', () => {
  const row = { start: '2030-03-30T01:45', end: '2030-03-30T04:30', place: 'Braník' };
  const moved = shift(source, 'move', 1);
  assert.deepEqual(seriesRows([row], source, moved), [
    { ...row, start: '2030-03-30T02:00', end: '2030-03-30T04:45' },
  ]);
  assert.throws(() =>
    seriesRows([{ ...row, start: '2030-03-31T01:45', end: '2030-03-31T04:30' }], source, moved),
  );
});
