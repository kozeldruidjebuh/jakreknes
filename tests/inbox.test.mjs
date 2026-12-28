import test from 'node:test';
import assert from 'node:assert/strict';
import { createInbox } from '../src/inbox.js';

const id = '00000000-0000-0000-0000-000000000001';
const row = {
  id, object_id: id, kind: 'sample.request', revision: 1,
  created_at: '2030-03-14T12:00:00Z', read_at: null, reaction: 'pending', resolved_at: null,
};

test('read operations never submit an identity or decision', async () => {
  const calls = [];
  const inbox = createInbox(async (...args) => {
    calls.push(args);
    return { unread: 1, items: [{ ...row, extra: true }] };
  });
  assert.deepEqual(await inbox.list(), { unread: 1, items: [row] });
  await inbox.detail(id);
  await inbox.markRead(id);
  assert.equal((await inbox.markAllRead()).items[0].reaction, 'pending');
  assert.deepEqual(calls, [
    ['inbox', { p_action: 'read', p_id: null }],
    ['inbox', { p_action: 'read', p_id: id }],
    ['inbox', { p_action: 'seen', p_id: id }],
    ['inbox', { p_action: 'seen_all', p_id: null }],
  ]);
});

test('missing IDs cannot become bulk actions, failures never look empty', async () => {
  const inbox = createInbox(async () => { throw new Error('offline'); });
  assert.throws(() => inbox.markRead(null), TypeError);
  assert.throws(() => inbox.detail('invalid'), TypeError);
  await assert.rejects(inbox.list(), /offline/);
  const bad = createInbox(async () => ({ unread: 0, items: [{ ...row, reaction: 'answered' }] }));
  await assert.rejects(bad.list(), TypeError);
});

test('series collision events can share a page with existing events and remain undecided', async () => {
  const events = ['pending', 'accepted', 'declined', 'withdrawn'].map((state, index) => ({
    ...row, kind: 'series_collision.' + state, reaction: index ? 'none' : 'pending',
  }));
  const inbox = createInbox(async (_, { p_action }) => ({
    unread: 1, items: p_action === 'page' ? [row, ...events] : [events[0]],
  }));
  assert.deepEqual((await inbox.page()).items, [row, ...events]);
  assert.equal((await inbox.markRead(id)).items[0].reaction, 'pending');
  for (const kind of ['_bad.type', 'series__collision.pending', 'series_collision.', 'a.<b>']) {
    const bad = createInbox(async () => ({ unread: 1, items: [{ ...row, kind }] }));
    await assert.rejects(bad.page(), TypeError);
  }
});
