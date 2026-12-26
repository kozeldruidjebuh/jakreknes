import test from 'node:test';
import assert from 'node:assert/strict';
import { taskStatus, detailPage } from '../src/task-board.js';
const current = { description: '<img src=x>', name: 'A&B', version: 1, conditions: '<script>' };
const item = {
  current,
  issuer: 'alex',
  assignee: 'sam',
  mine: true,
  state: 'reported',
  pending: { ...current, version: 2 },
  report: { note: '<b>text</b>', version: 1, at: 0 },
  history: [{ action: 'report', actor: 'sam', version: 1, at: 0 }],
  versions: [current],
  actions: ['confirm', 'return'],
};
test('concurrent decisions identify both people and versions', () => {
  assert.equal(taskStatus(item), 'Potvrzení v1 · ty / Změna v2 · Sam');
  assert.equal(taskStatus({ ...item, mine: false }), 'Potvrzení v1 · Alex / Změna v2 · ty');
});
test('cancellation needs acknowledgement from the opposite side', () => {
  const cancelled = { ...item, state: 'cancelled', pending: null, cancelledBy: 'alex' };
  assert.equal(taskStatus(cancelled), 'Na vědomí · Sam');
  assert.equal(taskStatus({ ...cancelled, mine: false }), 'Na vědomí · ty');
  assert.equal(taskStatus({ ...cancelled, acknowledged: 1 }), 'Zrušení vzato na vědomí');
});
test('detail escapes user content and uses only available decisions', () => {
  const html = detailPage(item);
  assert.doesNotMatch(html, /<img|<script>|<b>text|data-action="approve"/);
  assert.match(html, /&lt;img/);
  assert.match(html, /data-action="confirm"/);
  assert.match(html, /Platné zadání · v1/);
  assert.match(html, /Návrh změny · v2/);
});
test('a rejected or withdrawn change refers to the previous proposal', () => {
  for (const action of ['reject', 'withdraw']) {
    const history = [
      { action: 'change', actor: 'alex', version: 1, pending: 3, at: 0 },
      { action, actor: 'sam', version: 1, at: 1 },
    ];
    const html = detailPage({ ...item, pending: null, history });
    assert.match(html, /tb-event"><b>[^<]+ · v3<\/b><small>Sam/);
  }
});
