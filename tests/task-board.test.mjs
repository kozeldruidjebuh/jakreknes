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

import { taskDraft, parseTaskDraft } from '../src/task-workflow.js';
test('change draft keeps pending text and references, never the task history', () => {
  const cat = { id: 'cat', rev: 4, active: true, name: 'Soukromá kategorie' };
  const data = taskDraft(
    {
      ...item,
      id: 't',
      rev: 9,
      pending: { ...item.pending, category: 'cat', description: 'Verze 2' },
    },
    [cat],
  );
  assert.deepEqual(data.fields, { mode: 'change', description: 'Verze 2', conditions: '<script>' });
  assert.deepEqual(parseTaskDraft(data), {
    task: { type: 'task', id: 't', rev: 9 },
    category: { type: 'category', id: 'cat', rev: 4 },
  });
  assert.throws(() => parseTaskDraft({ ...data, refs: [] }), /invalid_draft/);
  assert.throws(
    () => parseTaskDraft({ ...data, refs: [...data.refs, data.refs[1]] }),
    /invalid_draft/,
  );
});
test('new task selects only a single active category', () => {
  const cat = { id: 'cat', active: true, rev: 1 };
  assert.equal(parseTaskDraft(taskDraft(null, [cat])).category.id, 'cat');
  assert.equal(taskDraft(null, [cat, { ...cat, id: 'other' }]).refs.length, 0);
  assert.equal(taskDraft(null, [{ ...cat, active: false }]).refs.length, 0);
});
