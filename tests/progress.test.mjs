import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgress, progressCommand } from '../src/progress.js';
const request = crypto.randomUUID();
const node = { id: crypto.randomUUID(), version: 2, manual: true, state: 'open' };
const tree = { tree: crypto.randomUUID(), items: [node] };
test('a manual signature binds the reviewed version without setting progress', () => {
  const fields = { tree, node, signed: true, amount: 50, grant: true };
  assert.deepEqual(progressCommand('manual', fields, request).p_data, {
    request,
    signed: true,
    tree: tree.tree,
    node: node.id,
    version: 2,
  });
  for (const patch of [
    { state: 'locked' },
    { manual: false },
    { state: 'pending' },
    { state: 'achieved' },
    { version: 3 },
  ]) {
    assert.throws(() =>
      progressCommand('manual', { ...fields, tree: { ...tree, items: [{ ...node, ...patch }] } }),
    );
  }
  assert.throws(() => progressCommand('manual', { tree, node }));
});
test('participant is selected independently from the signer and bound to a verified item', () => {
  const occurrence = { id: crypto.randomUUID(), status: 'verified', selected: ['activity.1'] };
  const fields = { occurrence, key: 'activity.1', participant: 'alex', signed: true };
  assert.deepEqual(progressCommand('participation', fields, request).p_data, {
    request,
    signed: true,
    occurrence: occurrence.id,
    key: 'activity.1',
    participant: 'alex',
  });
  assert.throws(() => progressCommand('participation', { ...fields, key: 'activity.2' }));
  assert.throws(() =>
    progressCommand('participation', {
      ...fields,
      occurrence: { ...occurrence, status: 'pending' },
    }),
  );
});
test('no self approval, no edits on countersignature', () => {
  const claim = { id: crypto.randomUUID(), mine: false, decision: null };
  const decide = (op, patch) =>
    progressCommand(
      op,
      { claim: { ...claim, ...patch }, participant: 'alex', signed: true },
      request,
    );
  assert.deepEqual(decide('confirm').p_data, { request, signed: true, id: claim.id });
  assert.throws(() => decide('confirm', { mine: true }));
  assert.throws(() => decide('reject', { decision: 'withdraw' }));
  assert.throws(() => decide('withdraw'));
  assert.throws(() => decide('grant'));
  assert.equal(decide('withdraw', { mine: true }).p_data.id, claim.id);
});
test('retry and reads keep identifiers and exclude client-side counts', async () => {
  const calls = [];
  const api = createProgress(async (name, cmd) => {
    assert.equal(name, 'progress');
    calls.push(structuredClone(cmd));
    cmd.p_data.request = null;
  });
  const send = api.prepare('manual', { tree, node, signed: true });
  await send();
  await send();
  assert.deepEqual(calls[0], calls[1]);
  await api.tree(tree.tree);
  await api.claim(node.id);
  await api.participants(node.id);
  assert.deepEqual(
    calls.slice(2).map((c) => c.p_data),
    [{ tree: tree.tree }, { id: node.id }, { occurrence: node.id }],
  );
});
