import test from 'node:test';
import assert from 'node:assert/strict';
import { starterCommand, decisions } from '../src/goal-play.js';
import { sources } from '../src/goal-editor.js';
const spec = { id: 'sample', scope: 'shared' };
const data = { scheme: 'map', name: ' Sample ', source: 'type', kind: 'format', history: 'after' };
test('template activation only submits the chosen settings', () => {
  const cmd = starterCommand(
    spec,
    1,
    'Example',
    { ...data, history: 'after', owner: 'ignored', rewards: ['ignored'] },
    'req',
  );
  assert.deepEqual(cmd, {
    p_action: 'create',
    p_data: {
      id: 'sample',
      scheme: 'map',
      version: 1,
      participant: 'pair',
      name: 'Sample',
      source: 'type',
      kind: 'format',
      history: false,
      request: 'req',
    },
  });
  assert.equal(
    starterCommand(spec, 1, 'Example', { ...data, history: 'all' }).p_data.history,
    true,
  );
});
test('personal milestones select the signed in member and a task category', () => {
  const personal = { ...spec, scope: 'personal' };
  assert.throws(() => starterCommand(personal, 1, 'Example', data));
  const cmd = starterCommand(personal, 1, 'Example', {
    ...data,
    kind: 'task',
    participant: 'someone',
  });
  assert.equal(cmd.p_data.participant, 'example');
});
test('incomplete setup cannot start a graph', () => {
  for (const change of [{ scheme: undefined }, { scheme: 'unknown' }, { name: ' ' }, { history: undefined }, { source: '' }, { kind: 'task' }])
    assert.throws(() => starterCommand(spec, 1, 'Example', { ...data, ...change }));
});
test('progress decisions distinguish author, reviewer and closed claims', () => {
  assert.deepEqual(decisions(null), ['manual']);
  assert.deepEqual(decisions({ mine: true, decision: null }), ['withdraw']);
  assert.deepEqual(decisions({ mine: false, decision: null }), ['confirm', 'reject']);
  assert.deepEqual(decisions({ mine: false, decision: 'confirm' }), []);
});
test('lookup asks for the specific shared source only', async () => {
  const rows = await sources(
    async (name, d) => {
      assert.equal(name, 'browser');
      assert.deepEqual(d.p_filters, { private: false });
      assert.equal(d.p_id, 'sample');
      return {
        rows: [
          { id: 'sample', private: false, title: 'Sample' },
          { id: 'other', private: true, title: 'Ignore' },
        ],
        count: 2,
      };
    },
    'idea',
    'sample',
  );
  assert.deepEqual(rows, { sample: 'Sample' });
});
