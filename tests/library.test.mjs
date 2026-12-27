import test from 'node:test';
import assert from 'node:assert/strict';
import { createLibrary } from '../src/library.js';

const request = { mode: 'copy', destination: 'dest' };
function setup() {
  const calls = [];
  const auth = {
    current: {},
    async rpc(name, args) {
      calls.push([name, args]);
      if (name === 'library') return { count: 0, rows: [] };
      if (args.p_action === 'preview')
        return {
          ticket: 'token',
          expires: '2030-01-01T00:00:00Z',
          preview: { ...request, group_name: 'Group', name: 'List', items: [{ title: 'Test' }] },
        };
    },
  };
  return { auth, calls, client: createLibrary(auth) };
}
test('page preserves scoped query and write actions cannot bypass preview', async () => {
  const { client, calls } = setup();
  await client.page('items', { query: 'řeka', parent: 'p', offset: 40 });
  await assert.rejects(client.page('items', { offset: -1 }));
  await assert.rejects(client.organize('confirm', {}));
  assert.deepEqual(calls, [
    ['library', { p_scope: 'items', p_query: 'řeka', p_parent: 'p', p_offset: 40, p_id: null }],
  ]);
});
test('confirmation requires the original immutable view and consumes its ticket', async () => {
  const { client, calls } = setup();
  const view = await client.preview(request);
  assert.equal(view.ticket, undefined);
  assert.throws(() => {
    view.items[0].title = 'Changed';
  });
  await assert.rejects(client.confirm({ ...view }));
  assert.equal(calls.length, 1);
  await client.confirm(view);
  await assert.rejects(client.confirm(view));
  assert.deepEqual(calls[1], [
    'disclose',
    { p_action: 'confirm', p_data: { ticket: 'token', confirmed: true } },
  ]);
});
test('replacement, cancellation, writes and session changes invalidate previews', async () => {
  const { auth, client, calls } = setup();
  const a = await client.preview(request),
    b = await client.preview(request);
  await assert.rejects(client.confirm(a));
  await client.cancel(b);
  await assert.rejects(client.confirm(b));
  const c = await client.preview(request);
  await client.organize('group', { private: true, name: 'Test' });
  await assert.rejects(client.confirm(c));
  const d = await client.preview(request);
  auth.current = {};
  await assert.rejects(client.confirm(d));
  assert.equal(
    calls.some(([, args]) => args.p_action === 'confirm'),
    false,
  );
});
test('late preview responses and ambiguous confirmation failures cannot be reused', async () => {
  const { auth, client } = setup();
  const old = client.preview(request);
  const view = await client.preview(request);
  await assert.rejects(old, /Stale/);
  auth.rpc = async () => {
    throw new Error('Offline');
  };
  await assert.rejects(client.confirm(view), /Offline/);
  await assert.rejects(client.confirm(view), /Stale/);
});
