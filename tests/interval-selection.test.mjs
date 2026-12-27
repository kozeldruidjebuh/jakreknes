import test from 'node:test';
import assert from 'node:assert/strict';
import { selection, stepAt } from '../src/interval-selection.js';

test('Na stupnici se volí nejbližší čtvrthodina včetně krajů', () => {
  for (const width of [211, 320, 800]) {
    for (const [offset, steps] of [
      [0, 96],
      [64, 32],
      [80, 32],
    ]) {
      for (let i = 0; i <= steps; i++)
        assert.equal(stepAt(12 + (width * i) / steps, 12, width, offset, steps), offset + i);
    }
  }
  assert.equal(stepAt(-1, 0, 320, 64, 32), 64);
  assert.equal(stepAt(330, 0, 320, 64, 32), 96);
});
test('Směr tažení nerozhoduje, nulová délka a začátek v dalším dni jsou neplatné', () => {
  const day = '2030-01-15';
  assert.deepEqual(selection(day, 73, 72), { start: '18:00', end: '18:15', endDate: day });
  assert.deepEqual(selection(day, 72, 73), selection(day, 73, 72));
  assert.equal(selection(day, 72, 72), null);
  assert.equal(selection(day, 96, 98), null);
});
test('Přesná půlnoc a přesah do dalšího roku', () => {
  const day = '2030-12-31';
  assert.deepEqual(selection(day, 95, 96), { start: '23:45', end: '00:00', endDate: '2031-01-01' });
  assert.deepEqual(selection(day, 102, 93), {
    start: '23:15',
    end: '01:30',
    endDate: '2031-01-01',
  });
});
test('Neexistující i dvojznačný pražský čas se odmítne na obou koncích', () => {
  for (const day of ['2030-03-31', '2030-10-27']) {
    for (const [a, b] of [
      [10, 12],
      [4, 9],
    ])
      assert.throws(
        () => selection(day, a, b),
        (e) => e.reason.includes('změně času'),
      );
    assert.equal(selection(day, 4, 12).end, '03:00');
  }
  assert.throws(
    () => selection('2030-03-30', 94, 106),
    (e) => e.reason.includes('změně času'),
  );
});
