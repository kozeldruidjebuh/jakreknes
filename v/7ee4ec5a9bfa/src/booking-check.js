const stamp = new Intl.DateTimeFormat('cs-CZ', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Prague',
});
const interval = (s) => [s.starts_at, s.ends_at].map(t => stamp.format(Date.parse(t))).join(' – ');
const choices = rows => JSON.stringify(rows.map(x => [
  x.id, x.idea_id, x.rev, x.content_rev, x.selectable, x.interested, x.title,
]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));

// Compare the original offer, not the shorter interval chosen in the editor.
export function bookingChange(original, snapshot, role, now = Date.now()) {
  const flags = snapshot.rights?.flags ?? [false, true, true, false];
  if (flags[role === 'Daniel' ? 1 : 3] !== true)
    return 'Právo rezervovat už nemáš.';
  const current = snapshot.slots.find(row => row.id === original.id);
  if (!current) return 'Nabídka už není v načteném období dostupná.';
  if (current.booked) return 'Tento termín je už obsazený.';
  if (current.own || current.unavailable_at || current.booked !== false)
    return 'Tuto nabídku už nelze rezervovat.';
  const start = Date.parse(current.starts_at), end = Date.parse(current.ends_at);
  if (!(start < end)) throw new Error('Invalid offer interval');
  if (end <= now) return 'Termín už skončil.';
  if (start !== Date.parse(original.starts_at) || end !== Date.parse(original.ends_at))
    return 'Čas nabídky se změnil. Původně ' + interval(original) + ', nyní ' + interval(current) + ' (Praha).';
  if (original.offer_version !== current.offer_version || original.author !== current.author ||
      original.other_label !== current.other_label ||
      JSON.stringify(original.allowed_activities) !== JSON.stringify(current.allowed_activities))
    return 'Nabídka se změnila. Zkontroluj její novou verzi.';
  return '';
}

export function changedIdeas(slot, extras) {
  if (!Array.isArray(extras) || !Array.isArray(slot.extras)) throw new Error('Missing attachments');
  return choices(slot.extras) !== choices(extras.filter(row => row.slot_id === slot.id));
}

// The editor permits shortening the chosen interval later, so compare the entire
// original offer. Adjacent intervals do not intersect.
export function changedOverlaps(original, before, after) {
  const start = Date.parse(original.starts_at), end = Date.parse(original.ends_at);
  const related = rows => JSON.stringify(rows
    .filter(x => x && x.id !== original.id && !x.booked &&
      Date.parse(x.starts_at) < end && Date.parse(x.ends_at) > start)
    .map(x => [x.id, x.offer_version, Date.parse(x.starts_at), Date.parse(x.ends_at),
      x.author, x.allowed_activities, x.other_label])
    .sort((a,b) => a[0].localeCompare(b[0])));
  return related(before) !== related(after);
}
