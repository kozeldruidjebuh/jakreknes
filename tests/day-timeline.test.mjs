import test from 'node:test';
import assert from 'node:assert/strict';
import { layout, collisionRows } from '../src/day-timeline.js';

const key = '2030-01-15';
const span = (id, a, b) => ({ id, startAt: key + 'T' + a + 'Z', endAt: key + 'T' + b + 'Z' });

test('Vnořené a shodné časy mají vlastní sloupec, navazující ho uvolní', () => {
  const groups = layout(key, [
    span(1, '12:00', '13:00'),
    span(2, '11:00', '14:00'),
    span(3, '11:00', '14:00'),
    span(4, '13:00', '14:00'),
    span(5, '14:00', '15:00'),
  ]);
  assert.deepEqual(
    groups.map((g) => g.lanes.length),
    [3, 1],
  );
  assert.deepEqual(
    groups[0].items.map((e) => e.column),
    [0, 1, 2, 2],
  );
});
test('Přesah čtvrtletí zachová jednu identitu a půlnoc patří jen novému dni', () => {
  const e = { id: 'a', startAt: '2030-03-31T21:15Z', endAt: '2030-03-31T23:15Z' };
  const a = layout('2030-03-31', [e])[0].items[0],
    b = layout('2030-04-01', [e])[0].items[0];
  assert.equal(a.id, b.id);
  assert.equal(a.b, b.a);
  assert.equal(a.b - a.a, 45 * 60000);
  assert.equal(b.b - b.a, 75 * 60000);
  assert.deepEqual(layout('2030-04-01', [{ ...e, endAt: '2030-03-31T22:00Z' }]), []);
});
test('Pražská změna času zachová 23 i 25 hodin a odliší dvě půl třetí', () => {
  const all = [{ startAt: '2030-01-01T00:00Z', endAt: '2030-12-01T00:00Z' }];
  for (const [date, h] of [
    ['2030-03-31', 23],
    ['2030-10-27', 25],
  ]) {
    const [e] = layout(date, all)[0].items;
    assert.equal(e.b - e.a, h * 3600000);
  }
  assert.equal(
    layout(
      '2030-10-27',
      [0, 1].map((n) => ({
        startAt: '2030-10-27T0' + n + ':30Z',
        endAt: '2030-10-27T0' + n + ':45Z',
      })),
    ).length,
    2,
  );
});
test('Pozastavený zdroj a oba výskyty vedou na stejný návrh série', () => {
  const row = {
    start: '2030-01-15T11:00Z',
    end: '2030-01-15T12:00Z',
    body: { activities: ['Kino'] },
    sources: [],
  };
  const series = [
    {
      id: 'p',
      plan: {
        rows: [
          { ...row, sources: [{ ...row, kind: 'offer' }] },
          { ...row, start: '2030-01-16T11:00Z', end: '2030-01-16T12:00Z' },
        ],
      },
    },
  ];
  const rows = collisionRows([], [], series);
  assert.deepEqual(
    rows.map((x) => x.type),
    ['suspended', 'series_collision', 'series_collision'],
  );
  assert.ok(rows.every((x) => x.link.id === 'p' && x.link.name === 'series_collision'));
});
