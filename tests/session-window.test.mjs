import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionWindow } from '../src/session-window.js';

const windowAt = (second) => ({
  server_now: '2030-01-31T00:00:0' + second + 'Z',
  expires_at: '2030-01-31T01:00:08+01:00',
});

test('server time and elapsed network time determine the countdown', async () => {
  let tick = 0;
  const session = createSessionWindow(() => tick);
  assert.equal(session.remainingMs(), 0);
  const remaining = await session.sync(async (name) => {
    assert.equal(name, 'session_window');
    tick += 300;
    return windowAt(0);
  });
  assert.equal(remaining, 7700);
  tick = 7999;
  assert.equal(session.remainingMs(), 1);
  tick++;
  assert.equal(session.remainingMs(), 0);
});

test('a late refresh cannot reset the original limit', async () => {
  let tick = 0;
  const session = createSessionWindow(() => tick);
  await session.sync(async () => windowAt(0));
  tick = 7000;
  assert.equal(
    await session.sync(async () => ({
      ...windowAt(7),
      expires_at: '2030-02-01T00:00:00Z',
    })),
    1000,
  );
  tick = 9000;
  assert.equal(await session.sync(async () => windowAt(0)), 0);
});

test('reject invalid, unzoned and oversized windows', async () => {
  for (const expires_at of [null, 'invalid', '2030-01-31T00:00:05', '2030-04-01T00:00:00Z']) {
    const session = createSessionWindow(() => 0);
    await assert.rejects(session.sync(async () => ({ ...windowAt(0), expires_at })));
    assert.equal(session.remainingMs(), 0);
  }
});

test('a failed sync does not grant more time', async () => {
  let tick = 0;
  const session = createSessionWindow(() => tick);
  await session.sync(async () => windowAt(2));
  tick = 5000;
  await assert.rejects(
    session.sync(async () => {
      throw new Error('offline');
    }),
  );
  assert.equal(session.remainingMs(), 1000);
});
