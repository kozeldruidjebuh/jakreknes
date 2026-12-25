const pad = (n) => String(n).padStart(2, '0');
const now = () => day(wall(Date.now()).slice(0, 10));
const dateKey = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
const day = (k) => new Date(k + 'T12:00');
const fmt = (d, options) => d.toLocaleDateString('cs-CZ', options);
function tomorrow(key) {
  const d = day(key);
  d.setDate(d.getDate() + 1);
  return dateKey(d);
}
const prague = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function wall(d) {
  return prague.format(new Date(d));
}
function utc(date, time) {
  const target = time === '24:00' ? tomorrow(date) + ' 00:00' : date + ' ' + time;
  const ms = Date.parse(target.replace(' ', 'T') + ':00Z');
  const candidates = [1, 2].map((n) => ms - n * 3600000).filter((t) => wall(t) === target);
  if (candidates.length !== 1) throw { reason: 'Kvůli změně času vyber jinou hodinu.' };
  return new Date(candidates[0]).toISOString();
}
export { pad, now, dateKey, day, fmt, tomorrow, wall, utc };
