import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDraftStore, draftBody } from '../src/drafts.js';

const id = crypto.randomUUID();
const row = { id, kind: 'idea', rev: 0 };
const data = { fields: { title: 'Čaj' }, refs: [{ type: 'idea', id, rev: 3 }] };

test('only explicit values, versioned references and steps survive', () => {
  const snapshot = draftBody(2, { ...data, showSecrets: true, session: 'ignored',
    refs: [{ ...data.refs[0], title: 'private' }] });
  assert.deepEqual(snapshot, { schema: 1, step: 2, ...data });
  for (const fields of [{ access_token: 'x' }, { title: 'Bearer test' }, { note: {} }])
    assert.throws(() => draftBody(0, { fields }));
  assert.equal(draftBody(0, { ...data, start: '2031-02-02T09:00:00.000Z' }).start, '2031-02-02T09:00:00Z');
  assert.throws(() => draftBody(0, { ...data, start: '2031-02-02T09:00' }));
  assert.throws(() => draftBody(0, { ...data, refs: [{ type: 'offer', id, rev: 1 }] }));
  assert.throws(() => draftBody(0, { ...data, answers: [{ refresh_token: 'x' }] }));
  assert.equal(draftBody(0, { ...data, start: '2031-02-02T09:00+01:00' }).start, '2031-02-02T09:00+01:00');
});

test('retry uses same id and expected revision, cursor keeps microseconds', async () => {
  const calls = [];
  const auth = { current: {}, async rpc(name, payload) {
    assert.equal(name, 'drafts');
    calls.push(payload);
    if (calls.length === 1) throw new TypeError();
    if (payload.p_action === 'list') return { items: [] };
    return { status: 'ok', id, rev: 1, submission_id: id };
  } };
  const store = createDraftStore(auth);
  await assert.rejects(store.save(row, 1, data));
  await store.save(row, 1, data);
  assert.deepEqual(calls[0], calls[1]);
  const updated_at = '2030-01-01T10:00:00.123456Z';
  await store.list({ id, updated_at });
  assert.deepEqual(calls[2].p_data, { id, before: updated_at });
});

test('account changes discard late reads and block new writes', async () => {
  const auth = { current: {}, async rpc() { auth.current = {}; return { items: [] }; } };
  const store = createDraftStore(auth);
  await assert.rejects(store.list(), /expired/);
  await assert.rejects(store.save(row, 1, data), /expired/);
});
