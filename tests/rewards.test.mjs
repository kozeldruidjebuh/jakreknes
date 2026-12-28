import test from 'node:test';
import assert from 'node:assert/strict';
import { createRewards, rewardCommand } from '../src/rewards.js';
const id = crypto.randomUUID(),
  request = crypto.randomUUID();
const task = { id, rev: 1, mine: true, state: 'accepted' };
const reward = { id, rev: 0, earned: '2024-01-03', source: null };
const idea = {
  id: crypto.randomUUID(),
  private: false,
  content_rev: 4,
  title: 'Example',
  memo: 'Local only',
};
test('only shared identifiers and revisions cross the picker boundary', () => {
  const { p_data } = rewardCommand(
    'promise',
    task,
    {
      items: [
        { visibility: 'hidden', idea },
        { visibility: 'surprise', title: 'Trip' },
      ],
    },
    request,
  );
  assert.deepEqual(p_data, {
    task: id,
    request,
    rev: 1,
    items: [
      { visibility: 'hidden', idea: idea.id, version: 4 },
      { visibility: 'surprise', title: 'Trip', note: '' },
    ],
  });
  for (const bad of [
    { ...idea, private: true },
    { ...idea, private: undefined },
    { ...idea, content_rev: 0 },
  ])
    assert.throws(() =>
      rewardCommand('promise', task, { items: [{ visibility: 'open', idea: bad }] }),
    );
});
test('unearned, already used and unsigned actions are unavailable', () => {
  for (const item of [{ id }, { ...reward, used: '2025-01-01' }, reward])
    assert.throws(() => rewardCommand('report', item, { mode: 'existing', occurrence: id }));
  assert.throws(() =>
    rewardCommand(
      'promise',
      { ...task, mine: false },
      { items: [{ visibility: 'open', title: 'Test' }] },
    ),
  );
  assert.throws(() => rewardCommand('grant', reward));
});
test('select existing verified activity or explicitly record a separate interval', () => {
  const action = rewardCommand('report', reward, {
    signed: true,
    mode: 'existing',
    occurrence: id,
  });
  assert.deepEqual(action.p_data.details, {
    mode: 'existing',
    occurrence: id,
    note: '',
    source: null,
  });
  const fields = {
    signed: true,
    mode: 'separate',
    start: '2025-01-01T10:00+01:00',
    end: '2025-01-01T12:00+01:00',
  };
  assert.equal(
    rewardCommand('report', reward, fields).p_data.details.start,
    '2025-01-01T09:00:00.000Z',
  );
  assert.throws(() => rewardCommand('report', reward, { ...fields, mode: 'idea' }));
});
test('both signatures refer to the unchanged use, retries reuse the same request', async () => {
  const claim = { mine: false, decision: null, details: { note: 'Same', source: { version: 3 } } };
  const card = { ...reward, rev: 2, claim };
  const calls = [];
  const api = createRewards(async (name, data) => {
    assert.equal(name, 'rewards');
    calls.push(structuredClone(data));
    data.p_data.details.note = 'edited';
  });
  const send = api.prepare('confirm', card, { signed: true, note: 'Different' });
  claim.details.source.version++;
  await send();
  await send();
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0].p_data.details, { note: 'Same', source: { version: 3 } });
  assert.throws(() => rewardCommand('withdraw', card));
  claim.mine = true;
  assert.throws(() => rewardCommand('confirm', card, { signed: true }));
  assert.equal(rewardCommand('withdraw', card).p_data.rev, 2);
});
test('read filters never send identity or a hidden count', async () => {
  const api = createRewards(async (_, data) => data.p_data);
  assert.deepEqual(await api.list({ origin: 'task', target: id, owner: id }), {
    origin: 'task',
    target: id,
    earned: false,
    offset: 0,
  });
  assert.deepEqual(await api.get(id), { id });
  assert.throws(() => api.list({ offset: -1 }));
});

test('assignment sends the stock revision without preview text or identity', () => {
  const stock = { id, rev: 7, include_inactive: true, title: 'Private', icon: 'heart', owner: id };
  const items = [{ visibility: 'hidden', stock }];
  const cmd = rewardCommand('promise', task, { items }, request);
  stock.rev++;
  assert.deepEqual(cmd.p_data.items, [
    { visibility: 'hidden', gift: id, rev: 7, include_inactive: true },
  ]);
  assert.equal(cmd.p_data.rev, task.rev);
});

test('reject ambiguous sources, invalid stock and implicit inactive selection', () => {
  const stock = { id, rev: 1, include_inactive: false };
  for (const fields of [
    { stock, idea }, { stock, title: 'Override' }, { stock: { id, rev: 1 } },
    { stock: { ...stock, rev: 0 } }, { stock: { ...stock, include_inactive: 'true' } },
    { stock: { ...stock, id: 'bad' } },
  ]) {
    const items = [{ visibility: 'open', ...fields }];
    assert.throws(() => rewardCommand('promise', task, { items }, request), TypeError);
  }
});
