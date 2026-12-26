import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarFile } from '../src/ics.js';

const event = {
  object: '00000000-0000-0000-0000-000000000001',
  rev: 3,
  created: '2030-01-01T10:00:00Z',
  start: '2030-05-01T10:00:00+02:00',
  end: '2030-05-01T12:00:00+02:00',
  title: 'Příliš dlouhý název '.repeat(9),
  place: 'A, B; C\r\nATTENDEE:bad',
};
test('calendar attachment preserves identity, UTC and UTF-8 line limits', () => {
  const text = calendarFile(event);
  assert.ok(text.includes('UID:' + event.object + '@jakreknes.cz\r\nSEQUENCE:3'));
  assert.ok(text.includes('DTSTART:20300501T080000Z'));
  assert.ok(text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(text.replaceAll('\r\n ', '').includes(event.title));
  assert.ok(text.includes('LOCATION:A\\, B\\; C\\nATTENDEE:bad'));
});
test('reject invalid calendar data', () => {
  assert.throws(() => calendarFile({ ...event, end: event.start }));
  assert.throws(() => calendarFile({ ...event, object: 'invalid' }));
});
