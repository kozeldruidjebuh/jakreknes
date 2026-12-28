import test from 'node:test';
import assert from 'node:assert/strict';
import { taskCommand, createTasks } from '../src/tasks.js';
const id = '11111111-2222-4333-8444-555555555555',
  request = '11111111-2222-4333-8444-666666666666';
const row = {
  id,
  rev: 8,
  current: { version: 2 },
  pending: { version: 7 },
  report: { id, version: 2 },
  actions: ['approve', 'reject', 'cancel', 'confirm', 'return'],
};
test('Reakce na návrh se odlišuje od potvrzení platného zadání', () => {
  assert.equal(taskCommand('approve', row, {}, request).p_data.version, 7);
  assert.equal(taskCommand('cancel', row, {}, request).p_data.version, 2);
  assert.deepEqual(taskCommand('confirm', row, { version: 7, actor: 'other' }, request).p_data, {
    id,
    rev: 8,
    version: 2,
    request,
    report: id,
  });
  assert.throws(() => taskCommand('confirm', { ...row, report: { id, version: 7 } }, {}, request));
  assert.throws(() => taskCommand('reject', { ...row, pending: null }, {}, request));
});
test('Nabídka obsahuje jen zadání a revizi vybrané kategorie', () => {
  const fields = {
    category: { id, rev: 4, name: 'Název' },
    description: 'Výlet',
    conditions: 'Připravit mapu',
    assignee: id,
    issuer: id,
    pair: id,
  };
  assert.deepEqual(taskCommand('offer', null, fields, request).p_data, {
    request,
    category: id,
    categoryRev: 4,
    description: 'Výlet',
    conditions: 'Připravit mapu',
  });
  assert.throws(() => taskCommand('offer', null, { ...fields, category: { id } }, request));
});
test('Opakování po ztrátě odpovědi zachová požadavek i obsah', async () => {
  const calls = [];
  const tasks = createTasks(async (name, data) => {
    calls.push([name, data]);
    if (calls.length === 1) throw new Error('offline');
    return { id };
  });
  const fields = { note: 'Doplnit popis' };
  const send = tasks.prepare('return', row, fields, request);
  await assert.rejects(send);
  fields.note = 'Nový text';
  await send();
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[1][1].p_data.note, 'Doplnit popis');
  assert.ok(Object.isFrozen(calls[1][1].p_data));
});
test('Čtení a filtry neodesílají identitu ani rozhodnutí', async () => {
  const calls = [];
  const tasks = createTasks(async (name, args) => calls.push([name, args]));
  await tasks.categories();
  await tasks.list({ category: id, side: 'sent', waiting: true, issuer: id });
  await tasks.get(id);
  assert.deepEqual(
    calls.map((x) => x[1].p_action),
    ['categories', 'list', 'get'],
  );
  assert.equal(calls[1][1].p_data.issuer, undefined);
  assert.throws(() => tasks.get(''));
  assert.throws(() => tasks.list({ offset: -1 }));
  assert.throws(() => tasks.prepare('accept', row, {}, request));
  assert.equal(calls.length, 3);
});
