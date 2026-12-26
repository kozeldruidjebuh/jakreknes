import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdeas, ideaDraft, webLink } from '../src/ideas.js';
const list = { id: 'a', rev: 1, private: false };
const row = {
  id: 'b',
  rev: 3,
  private: false,
  title: 'Film',
  link: 'https://example.org',
  profile: {
    kind: 'film',
    version: 1,
    values: { csfd: 'https://www.csfd.cz', fee: { amount: 4 } },
    usage: 'repeat',
  },
};
const definition = { kind: 'film', version: 1, fields: [{ key: 'link' }, { key: 'csfd' }] };
function setup() {
  const calls = [];
  const client = createIdeas({
    current: {},
    async rpc(name, args) {
      calls.push([name, args]);
      if (args.p_action === 'preview')
        return {
          ticket: 't',
          expires: '2030-01-01',
          preview: { mode: 'list', group_name: 'A', name: 'B', items: [structuredClone(row)] },
        };
    },
  });
  return { calls, client };
}
test('draft preserves independent links and requires the stored template version', () => {
  const draft = ideaDraft(row, definition);
  assert.equal(draft.values.csfd, row.profile.values.csfd);
  assert.equal(draft.values.link, row.link);
  draft.values.fee.amount = 0;
  assert.equal(row.profile.values.fee.amount, 4);
  assert.throws(() => ideaDraft(row, { ...definition, version: 2 }));
});
test('copy sends only source, destination and usage', async () => {
  const { calls, client } = setup();
  await client.duplicate(
    { ...row, memo: 'hidden', state: 'archived', interested: true },
    list,
    'regular',
  );
  assert.deepEqual(calls[0], [
    'idea',
    {
      p_action: 'duplicate',
      p_data: { id: 'b', rev: 3, parent: 'a', parent_rev: 1, private: false, usage: 'regular' },
    },
  ]);
  assert.throws(() => client.duplicate({ ...row, private: true }, list));
  assert.equal(calls.length, 1);
});
test('public writes omit memo, identity and scheduling data', async () => {
  const { calls, client } = setup();
  await client.create(list, {
    ...ideaDraft(row, definition),
    memo: 'hidden',
    owner_id: 'x',
    starts_at: 1,
  });
  assert.doesNotMatch(JSON.stringify(calls), /hidden|owner_id|starts_at/);
  await client.interest(row, false);
  assert.deepEqual(calls[1][1].p_data, { id: 'b', rev: 3, interested: false });
});
test('nested previews are immutable and writes invalidate them', async () => {
  const { client } = setup();
  const view = await client.library.preview({ mode: 'list' });
  assert.throws(() => {
    view.items[0].profile.values.fee.amount = 9;
  });
  await client.icon(row, 'film');
  await assert.rejects(client.library.confirm(view), /Stale/);
});
test('links allow only HTTP(S) without credentials', () => {
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,test',
    'https://user:pass@example.org',
    '//example.org',
    'https://',
    'https://a b',
  ])
    assert.equal(webLink(bad), null);
  assert.equal(webLink('https://example.org'), 'https://example.org/');
});
