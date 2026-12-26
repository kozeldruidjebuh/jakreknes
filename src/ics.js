const encoder = new TextEncoder();
function fold(line) {
  let result = '',
    length = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (length + size > 75) {
      result += '\r\n ';
      length = 1;
    }
    length += size;
    result += char;
  }
  return result;
}
const stamp = (value) => new Date(value).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
const escape = (value) =>
  String(value ?? '')
    .replaceAll('\\', '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&');

export function calendarFile({ object, rev, created, start, end, title, place }) {
  if (
    !/^[\da-f-]{36}$/i.test(object) ||
    !Number.isSafeInteger(rev) ||
    rev < 0 ||
    !created ||
    !(Date.parse(start) < Date.parse(end))
  )
    throw new TypeError('Invalid event');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Jak reknes//Calendar//CS',
    'BEGIN:VEVENT',
    'UID:' + object + '@jakreknes.cz',
    'SEQUENCE:' + rev,
    'DTSTAMP:' + stamp(created),
    'DTSTART:' + stamp(start),
    'DTEND:' + stamp(end),
    'SUMMARY:' + escape(title),
    'LOCATION:' + escape(place),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
