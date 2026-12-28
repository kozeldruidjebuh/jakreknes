import { test } from 'node:test';
import assert from 'node:assert/strict';
import { giftBody, giftCommand } from '../src/gift-stock.js';
import { draftBody } from '../src/drafts.js';

const id = '00000000-0000-4000-8000-000000000001';
const request = '00000000-0000-4000-8000-000000000002';
const idea = '00000000-0000-4000-8000-000000000003';

test('a personal draft preserves identity and the exact edit revision', () => {
  const data = giftBody({ id, title: '  Čaj  ', note: 'Pátek', rev: 4, active: false });
  const restored = draftBody(1, data);
  assert.deepEqual(giftCommand(restored, request), {
    id, request, title: 'Čaj', note: 'Pátek', expected: 4, active: false, icon: 'gift',
  });
});

test('shared gifts reference the content version and omit hidden text', () => {
  const data = giftBody({ id, idea, title: 'Film', version: 3, rev: 1 });
  data.fields.note = 'hidden';
  assert.deepEqual(giftCommand(draftBody(0, data), request), {
    id, request, idea, version: 3, expected: 1, active: true, icon: 'gift',
  });
});

test('invalid references, empty titles and negative revisions cannot be sent', () => {
  for (const row of [{ title: ' ' }, { idea, version: 0 }, { idea: 'bad', version: 1 },
    { title: 'Film', rev: -1 }, { title: 'Film', active: 'false' }]) {
    assert.throws(() => giftCommand(giftBody({ id, ...row }), request), /invalid_draft/);
  }
});
