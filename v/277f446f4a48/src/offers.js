import { safe } from './ui.js';
import { utc } from './time.js';

export function offerAuthor(role) {
  return role === 'daniel' ? 'Daniel' : role === 'gabriela' ? 'Gabriela' : '';
}

export function intersects(slot, range) {
  return (
    slot.date + slot.start < range.endDate + range.end &&
    slot.endDate + slot.end > range.date + range.start
  );
}

export function collisions(slots, source, form) {
  const start = utc(form.get('dateOd'), form.get('Od')),
    end = utc(form.get('dateDo'), form.get('Do'));
  if (start >= end) return [];
  return slots.filter(
    (s) =>
      !s.booked &&
      s.id !== source.id &&
      s.exportData.start &&
      Date.parse(s.exportData.start) < Date.parse(end) &&
      Date.parse(s.exportData.end) > Date.parse(start),
  );
}

export function decisionFields(extras) {
  if (!extras.length) return '';
  return (
    '<h3>Připojené nápady</h3><p class="offer-help">U každého vyber, co do termínu zahrnout. Vynechání platí jen pro tento termín.</p>' +
    extras
      .map((x, index) => {
        const unavailable = x.selectable !== true;
        const status = unavailable
          ? 'Obsah se změnil nebo nápad už není dostupný.'
          : x.interested
            ? 'Už máš zájem'
            : 'Čeká na tvůj zájem';
        const name = 'decision-' + index;
        return `<fieldset class="offer-item"><legend>${safe(x.title)}</legend><small>${status}</small>
 <div data-content="${index}"></div>
 <div class="offer-choices">
 ${unavailable ? '' : `<label><input required name="${name}" type="radio" value="include">${x.interested ? 'Zahrnout do termínu' : 'Zahrnout a mít zájem i do budoucna'}</label>`}
 <label><input required name="${name}" type="radio" value="skip">Tentokrát vynechat</label></div></fieldset>`;
      })
      .join('')
  );
}
export function decisions(slot, data) {
  if (!slot.version || !Array.isArray(slot.extras))
    throw { reason: 'Obnov nabídku a zkus to znovu.' };
  const p_selected = [],
    p_skipped = [];
  slot.extras.forEach((x, index) => {
    const answer = data.get('decision-' + index);
    if (answer === 'include' && x.selectable === true) p_selected.push(x.id);
    else if (answer === 'skip') p_skipped.push(x.id);
    else throw { reason: 'Vyber u každého nápadu, zda ho zahrnout.' };
  });
  return { p_version: slot.version, p_selected, p_skipped };
}

export async function fillDecisions(form, slot, read) {
  const submit = form.querySelector('button[type=submit]');
  const boxes = [...form.querySelectorAll('[data-content]')];
  if (!boxes.length) return;
  submit.disabled = true;
  await Promise.all(
    boxes.map(async (box, i) => {
      const x = slot.extras[i];
      if (!x.selectable) return;
      try {
        const html = x.profile
          ? await read(x)
          : [x.place, x.note, x.link]
              .filter(Boolean)
              .map((s) => '<p>' + safe(s) + '</p>')
              .join('');
        if (box.isConnected) box.innerHTML = html;
      } catch {
        const field = box.closest('fieldset');
        field.querySelector('[value=include]').disabled = true;
        box.textContent =
          'Podrobnosti se nepodařilo načíst. Nápad můžeš vynechat nebo obnovit nabídku.';
      }
    }),
  );
  if (form.isConnected) submit.disabled = false;
}
