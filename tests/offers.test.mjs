import test from 'node:test';
import assert from 'node:assert/strict';
import { collisions, decisions, decisionFields, intersects, offerAuthor } from '../src/offers.js';

test('U každého doplňku je nutná výslovná volba pro aktuální verzi', () => {
  const slot = {
    version: 'v',
    extras: [
      { id: 'a', selectable: true },
      { id: 'b', selectable: false },
    ],
  };
  const data = new URLSearchParams({ 'decision-0': 'include' });
  assert.throws(() => decisions(slot, data));
  data.set('decision-1', 'include');
  assert.throws(() => decisions(slot, data));
  data.set('decision-1', 'skip');
  assert.deepEqual(decisions(slot, data), { p_version: 'v', p_selected: ['a'], p_skipped: ['b'] });
  assert.throws(() => decisions({ ...slot, version: null }, data));
});
test('Nedostupný doplněk lze pouze vynechat a název je text', () => {
  const html = decisionFields([{ title: '<script>', selectable: false }]);
  assert.doesNotMatch(html, /<script>|value="include"/);
  assert.match(html, /value="skip"/);
  assert.equal(offerAuthor('daniel'), 'Daniel');
  assert.equal(offerAuthor('gabriela'), 'Gabriela');
  assert.equal(offerAuthor(null), '');
});
test('Přehled ukazuje jen ostatní volné nabídky s průnikem v pražském čase', () => {
  const row = (id, start, end, booked = false) => ({
    id,
    booked,
    exportData: { start: '2030-01-15T' + start + ':00Z', end: '2030-01-15T' + end + ':00Z' },
  });
  const source = row('a', '15:00', '21:00'),
    alternative = row('b', '18:30', '23:00');
  const data = new URLSearchParams({
    dateOd: '2030-01-15',
    dateDo: '2030-01-15',
    Od: '19:00',
    Do: '20:00',
  });
  assert.deepEqual(
    collisions(
      [
        source,
        alternative,
        row('c', '17:00', '18:00'),
        row('d', '19:00', '21:00'),
        row('e', '18:00', '19:00', true),
      ],
      source,
      data,
    ),
    [alternative],
  );
});
test('Navazující nabídky přes půlnoc se nepřekrývají', () => {
  const s = { date: '2030-01-15', start: '21:00', endDate: '2030-01-16', end: '00:00' };
  const next = { date: s.endDate, start: '00:00', endDate: s.endDate, end: '01:00' };
  assert.equal(intersects(s, next), false);
  assert.equal(intersects({ ...s, end: '00:30' }, next), true);
});
