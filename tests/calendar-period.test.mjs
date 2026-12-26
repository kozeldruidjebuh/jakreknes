import test from 'node:test';
import assert from 'node:assert/strict';
import {
  period,
  alternativesFor,
  badges,
  localRange,
  coversDate,
  dayIndex,
  renderMonth,
} from '../src/calendar-period.js';
import { dateKey } from '../src/time.js';

test('Čtvrtletí používá obě hranice v Praze včetně podzimní hodiny', () => {
  const q = period('2030-11-20', true);
  assert.deepEqual(q.months.map(dateKey), ['2030-10-01', '2030-11-01', '2030-12-01']);
  assert.deepEqual(q.span, {
    p_from: '2030-09-30T22:00:00.000Z',
    p_to: '2030-12-31T23:00:00.000Z',
  });
  assert.equal(period('2030-03-31', true).span.p_to, '2030-03-31T22:00:00.000Z');
  assert.equal(period('2032-02-29', false).months.length, 1);
});
test('Přestupný kvartál zobrazí 91 jedinečných dní', () => {
  const rows = period('2032-02-29', true)
    .months.map((m) =>
      renderMonth(m, true, '2032-02-29', '2032-02-29', () => ({
        list: [],
        cancelled: [],
        previews: [],
      })),
    )
    .join('');
  const ids = [...rows.matchAll(/data-day="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 91);
  assert.equal(new Set(ids).size, 91);
  assert.equal(ids.at(-1), '2032-03-31');
});
test('Přesah přes půlnoc a konec na hranici dne', () => {
  const r = localRange('2030-01-31T22:00Z', '2030-01-31T23:00Z');
  assert.ok(coversDate(r, '2030-01-31'));
  assert.ok(!coversDate(r, '2030-02-01'));
  assert.ok(coversDate({ ...r, end: '00:15' }, '2030-02-01'));
});
const key = '2030-01-15';
const offer = (id, start, end) => ({
  id,
  date: key,
  endDate: key,
  start,
  end,
  allowed: ['<test>'],
});
test('Jen skutečný průnik nabídek vytváří alternativy', () => {
  const list = [
    offer('a', '10:00', '13:00'),
    offer('b', '11:00', '11:15'),
    offer('c', '11:30', '12:00'),
    offer('d', '13:00', '15:00'),
  ];
  assert.deepEqual(alternativesFor(list, key), new Set(['a', 'b', 'c']));
  assert.doesNotMatch(dayIndex(list, [], alternativesFor(list, key)), /<test>/);
});
test('Všechny stavy mohou být na jediném dni, přesun se nezapočítá dvakrát', () => {
  const list = [
    offer('a', '10:00', '13:00'),
    offer('b', '11:00', '12:00'),
    offer('c', '14:00', '15:00'),
    { booked: true, id: 'd', record: { proposal: {} } },
  ];
  const states = badges(list, [{ mine: false, ack: false }], [{ id: 'd' }], key);
  assert.deepEqual(
    states.map((s) => [s.kind, s.n]),
    [
      ['available', 1],
      ['alternative', 2],
      ['confirmed', 1],
      ['proposed', 1],
      ['cancelled', 1],
    ],
  );
  assert.equal(badges([], [{ mine: false, ack: true }], [], key).length, 0);
});
