import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { utc, wall } from '../src/time.js';

test('Prague times preserve midnight across month boundaries', () => {
  assert.equal(utc('2030-01-31', '24:00'), '2030-01-31T23:00:00.000Z');
  assert.equal(wall(utc('2030-06-30', '24:00')), '2030-07-01 00:00');
});

test('reject nonexistent and repeated Prague times', () => {
  for (const date of ['2026-03-29', '2026-10-25']) {
    assert.throws(() => utc(date, '02:30'), { reason: /změně času/ });
    assert.equal(wall(utc(date, '03:15')), date + ' 03:15');
  }
});

test('CSP restricts scripts and styles to local files', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const directives = policy.split(';').map((part) => part.trim());
  for (const rule of ["default-src 'none'", "script-src 'self'", "style-src 'self'",
                      "base-uri 'none'", "form-action 'none'"]) {
    assert.ok(directives.includes(rule), rule);
  }
  assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/);
  assert.match(policy, /connect-src https:\/\/[a-z0-9]+\.supabase\.co;/);
  assert.deepEqual(html.match(/<script[^>]*>/g), ['<script type="module" src="./src/main.js">']);
});
