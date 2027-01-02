import { compareValue, originalValues, periodText, validPeriod } from './calendar-transfer.js';
import { calendarWork } from './calendar-work.js';
import { draftBody } from './drafts.js';
import { dateKey, day, utc } from './time.js';

const bounds = slot => [slot.date + 'T' + slot.start, slot.endDate + 'T' + slot.end];
const origin = slot => JSON.stringify({ period: bounds(slot), other: slot.other });

export function bookingBody(slot, data, activityOther, placeOther) {
  const activities = data.getAll('activity');
  return draftBody(0, {
    fields: {
      rule: origin(slot), mode: 'reservation', branch: slot.date ?? data.get('dateOd'), date: data.get('dateOd'), until: data.get('dateDo'),
      startTime: data.get('Od'), endTime: data.get('Do'),
      place: data.get('place') || '', note: placeOther, description: activityOther,
      count: activities.length,
    },
    refs: [{ type: 'offer', id: slot.id, rev: slot.version }],
    answers: [...activities, ...slot.extras.flatMap((x, i) => [x.id, data.get('decision-' + i)])],
  });
}

export function bookingSource(body) {
  const { fields, refs, answers } = body;
  const anchor = fields.branch ?? fields.date;
  if (fields.mode !== 'reservation' || refs?.length !== 1 || refs[0].type !== 'offer' ||
      !/^\d{4}-\d\d-\d\d$/.test(anchor) || dateKey(day(anchor)) !== anchor ||
      !Number.isInteger(fields.count) || fields.count < 0 || !Array.isArray(answers) ||
      fields.count > answers.length || (answers.length - fields.count) % 2)
    throw new Error('invalid_draft');
  return refs[0];
}

export function compareBooking(body, slot) {
  const ref = bookingSource(body);
  if (ref.id !== slot.id || slot.booked || slot.own || !slot.future || !slot.version ||
      !Array.isArray(slot.extras)) throw new Error('changed_booking');
  const f = body.fields;
  const previous = originalValues(f);
  const local = [f.date + 'T' + f.startTime, f.until + 'T' + f.endTime];
  const current = bounds(slot);
  const time = stamp => Date.parse(utc(...stamp.split('T')));
  const fits = validPeriod(local) && time(local[0]) >= time(current[0]) && time(local[1]) <= time(current[1]);
  const interval = compareValue('Čas', previous?.period, current, local, periodText, fits);
  const old = body.answers.slice(0, f.count);
  const activities = old.filter(x => slot.allowed.includes(x) && (x !== 'Jiné' || previous?.other === slot.other));
  const excluded = old.filter(x => !activities.includes(x));
  const notes = [
    'Aktuální nabídka aktivit · ' + slot.allowed.join(', '),
    'Přenesené aktivity · ' + (activities.join(', ') || 'žádné'),
    'Místo z konceptu · ' + (f.place === 'Jiné' ? f.note : f.place || 'nevybráno'),
  ];
  if (excluded.length) notes.push('Vynechané aktivity · ' + excluded.join(', '));
  if (slot.extras.length || body.answers.length > f.count)
    notes.push('Volby u nápadů se nepřenesou. Zkontroluj je znovu.');
  return {
    sections: [{ title: 'Termín rezervace', fields: [interval] },
      { title: 'Výběr v nové kopii', note: notes.join('\n') }],
    build() {
      const fields = { ...f, branch: slot.date, rule: origin(slot), count: activities.length,
        description: activities.includes('Jiné') ? f.description : '' };
      if (!interval.take) Object.assign(fields,
        { date: slot.date, until: slot.endDate, startTime: slot.start, endTime: slot.end });
      return draftBody(0, { fields, refs: [{ ...ref, rev: slot.version }],
        answers: [...activities, ...slot.extras.flatMap(x => [x.id, null])] });
    },
  };
}

export function bindBooking(auth, slot, form) {
  const button = form.querySelector('[data-save-booking]');
  const message = form.querySelector('[data-booking-status]');
  let work, restoring = false;
  const read = () => bookingBody(slot, new FormData(form),
    form.querySelector('#activityOther').value, form.querySelector('#placeOther').value);
  const undo = form.querySelector('[data-undo-booking]');
  const copy = form.querySelector('[data-copy-booking]');
  function start(saved) {
    work?.close();
    work = calendarWork(auth, 'booking', saved, read, (text, manual) => {
      message.textContent = text;
      undo.hidden = !manual;
    }, apply);
  }
  start();
  function edit() { if (!restoring) work.edit(); }
  form.addEventListener('input', edit);
  form.addEventListener('change', () => { if (!restoring) queueMicrotask(edit); });
  undo.onclick = () => work.revert();
  button.onclick = copy.onclick = async e => {
    form.inert = true;
    try {
      await work.save(e.currentTarget === copy);
    } catch (e) {
      message.textContent = e.message === 'conflict' ? 'Koncept se změnil na jiném zařízení. Můžeš uložit kopii.'
        : 'Koncept se nepodařilo uložit. Zkus to znovu.';
    } finally { form.inert = false; }
  };
  function apply(body) {
    const { fields: f, answers } = body;
    const ref = bookingSource(body);
    if (ref.id !== slot.id || ref.rev !== slot.version) throw new Error('changed_booking');
    for (const [name, value] of Object.entries({
      dateOd: f.date, dateDo: f.until, Od: f.startTime, Do: f.endTime,
    })) form.elements[name].value = value;
    const activities = answers.slice(0, f.count);
    const decisions = new Map();
    for (let i = f.count; i < answers.length; i += 2) decisions.set(answers[i], answers[i + 1]);
    let changed = activities.some(a => !slot.allowed.includes(a)) || decisions.size !== slot.extras.length;
    for (const el of form.querySelectorAll('[name=activity]')) el.checked = activities.includes(el.value);
    for (const el of form.querySelectorAll('[name=place]')) el.checked = f.place === el.value;
    slot.extras.forEach((item, i) => {
      const answer = decisions.get(item.id);
      if (!decisions.has(item.id) || (answer === 'include' && !item.selectable)) {
        changed = true;
        return;
      }
      for (const el of form.querySelectorAll('[name=decision-' + i + ']'))
        el.checked = answer === el.value && !el.disabled;
    });
    form.querySelector('#activityOther').value = f.description;
    form.querySelector('#placeOther').value = f.note;
    restoring = true;
    form.dispatchEvent(new Event('change'));
    restoring = false;
    form.review?.resume();
    message.textContent = changed ? 'Některé volby už nejsou dostupné. Zkontroluj aktivity a nápady.'
      : 'Koncept obnoven. Rezervace čeká na tvoje potvrzení.';
  }
  return {
    close: () => work.close(),
    flush: () => { work.edit(); return work.flush(); },
    restore(saved) {
      start(saved);
      apply(saved.body);
    },
  };
}
