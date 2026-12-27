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
test('move and cancellation preserve identity and advance the revision', () => {
  const original = calendarFile(event);
  const moved = { ...event, rev: 4, start: '2030-05-01T10:15:00+02:00' };
  const updated = calendarFile(moved);
  const cancelled = calendarFile({ ...moved, rev: 5, cancelled: true });
  for (const [rev, file] of [
    [3, original],
    [4, updated],
    [5, cancelled],
  ])
    assert.ok(file.includes('UID:' + event.object + '@jakreknes.cz\r\nSEQUENCE:' + rev + '\r\n'));
  assert.match(updated, /DTSTART:20300501T081500Z/);
  assert.doesNotMatch(updated, /CANCELLED/);
  assert.match(cancelled, /STATUS:CANCELLED\r\nTRANSP:TRANSPARENT/);
});
test('distinct occurrences across daylight saving time share one calendar envelope', () => {
  const second = {
    ...event,
    object: '00000000-0000-0000-0000-000000000002',
    start: '2030-03-24T10:00:00+01:00',
    end: '2030-03-24T12:00:00+01:00',
  };
  const file = calendarFile([second, event]);
  assert.equal(file.match(/BEGIN:VCALENDAR/g).length, 1);
  assert.equal(file.match(/BEGIN:VEVENT/g).length, 2);
  assert.match(file, /DTSTART:20300324T090000Z/);
  assert.match(file, /DTSTART:20300501T080000Z/);
  assert.throws(() => calendarFile([]));
  assert.throws(() => calendarFile([event, event]));
});
