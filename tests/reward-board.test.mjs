import test from 'node:test';
import assert from 'node:assert/strict';
import { rewardRows, rewardStatus, activityInfo, sourceProblem } from '../src/reward-board.js';
test('empty scope has no placeholder and an announced surprise shows only the promise', () => {
  assert.equal(rewardRows([]), '');
  const html = rewardRows([{ id: 'demo', visibility: 'surprise' }]);
  assert.match(html, /Přiznané překvapení/);
  assert.doesNotMatch(html, /undefined|null|Získáno/);
});
test('granted, reported by either participant and used are distinct', () => {
  const earned = { earned: '2025-01-02', mine: false };
  assert.equal(rewardStatus(earned), 'Získáno · k využití');
  assert.equal(
    rewardStatus({ ...earned, claim: { mine: true, decision: null } }),
    'Čeká na druhé potvrzení',
  );
  assert.equal(rewardStatus({ ...earned, claim: { mine: false, decision: null } }), 'Čeká na tebe');
  assert.equal(rewardStatus({ ...earned, used: '2025-01-03' }), 'Využito');
});
test('conflicts prevent implicit use, repeatable goals remain available', () => {
  const source = { performed: true, once: false, state: 'open' };
  assert.equal(sourceProblem(source), '');
  assert.match(sourceProblem({ ...source, once: true }), /už proběhl/);
  assert.match(sourceProblem({ ...source, scheduled: true }), /termín/);
  assert.match(sourceProblem({ ...source, changed: true, state: 'archived' }), /změnil.*archivu/);
  assert.match(sourceProblem({ state: 'missing' }), /dostupný/);
});
test('only confirmed activity choices appear, text cannot inject markup', () => {
  const row = {
    status: 'verified',
    start: 0,
    end: 1,
    options: [
      { key: 'a', label: '<b>Kino</b>' },
      { key: 'b', label: 'Omitted' },
    ],
    selected: ['a'],
    note: '<img>',
  };
  assert.throws(() => activityInfo({ ...row, status: 'pending' }));
  assert.doesNotMatch(activityInfo(row), /Omitted|<img>|<b>Kino/);
  assert.match(activityInfo(row), /&lt;b/);
  assert.doesNotMatch(
    rewardRows([{ id: 'demo', promise: { title: '<svg>' }, visibility: 'open' }]),
    /<svg>/,
  );
});
