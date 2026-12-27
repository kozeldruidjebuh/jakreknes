import test from 'node:test';
import assert from 'node:assert/strict';
import { expand, seriesBar } from '../src/series.js';
import { utc } from '../src/time.js';

const base = {
  start: '2030-03-24T19:00',
  end: '2030-03-25T01:00',
  unit: 'week',
  step: 1,
  count: 3,
  place: 'Park',
};
test('Pražský týden přes změnu času a půlnoc', () => {
  const rows = expand(base);
  assert.equal(rows[1].start, '2030-03-31T19:00');
  assert.equal(rows[1].end, '2030-04-01T01:00');
  assert.equal(utc(...rows[1].start.split('T')), '2030-03-31T17:00:00.000Z');
  assert.equal(utc(...rows[0].start.split('T')), '2030-03-24T18:00:00.000Z');
});
test('Měsíční interval nepřetéká do dalšího měsíce', () => {
  const rows = expand({
    ...base,
    start: '2032-01-31T18:00',
    end: '2032-01-31T20:00',
    unit: 'month',
  });
  assert.equal(rows[1].start, '');
  assert.match(rows[1].issue, /2032-02/);
  assert.equal(rows[2].start, '2032-03-31T18:00');
});
test('Obě změny času vyžadují rozhodnutí pro dotčený výskyt', () => {
  for (const date of ['2030-03-30', '2030-10-26']) {
    const rows = expand({ ...base, unit: 'day', start: date + 'T02:15', end: date + 'T03:30' });
    assert.ok(rows[1].issue);
    assert.equal(rows[2].issue, undefined);
  }
});
test('Rozestup a konec jsou povinné', () => {
  assert.equal(expand({ ...base, step: 2 })[2].start, '2030-04-21T19:00');
  for (const count of [1, 53, NaN, 2.1]) assert.throws(() => expand({ ...base, count }));
  assert.throws(() => expand({ ...base, step: 0 }));
  assert.equal(seriesBar(null, true), '');
  assert.doesNotMatch(seriesBar({ pending: [] }, false), /data-series="new"/);
});
