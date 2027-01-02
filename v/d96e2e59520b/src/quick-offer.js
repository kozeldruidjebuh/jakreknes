import { $ } from './ui.js';
import { utc, wall, tomorrow } from './time.js';

const frequencies = {
  once: 'Jednou',
  alternative: 'Alternativy',
  day: 'Denně',
  week: 'Týdně',
  month: 'Měsíčně',
};
export function offerWindows(range, options) {
  const { date, endDate, start, end } = range;
  const { frequency = 'once', count, dates = [] } = options || {};
  if (!Object.hasOwn(frequencies, frequency)) throw Error('invalid_frequency');
  const days = [date];
  if (frequency === 'alternative') {
    if (!dates.length || dates.length > 11) throw { reason: 'Vyber další datum.' };
    days.push(...dates);
  } else if (frequency !== 'once') {
    if (!Number.isInteger(count) || count < 2 || count > 12) throw { reason: 'Vyber 2 až 12 termínů.' };
    for (let i = 1; i < count; i++) {
      const d = new Date(date);
      if (frequency === 'month') {
        const original = d.getUTCDate();
        d.setUTCMonth(d.getUTCMonth() + i, 1);
        const last = new Date(d);
        last.setUTCMonth(last.getUTCMonth() + 1, 0);
        d.setUTCDate(Math.min(original, last.getUTCDate()));
      } else d.setUTCDate(d.getUTCDate() + i * (frequency === 'week' ? 7 : 1));
      days.push(d.toISOString().slice(0, 10));
    }
  }
  const windows = [];
  for (const d of days) {
    const until = new Date(Date.parse(d) + Date.parse(endDate) - Date.parse(date))
      .toISOString()
      .slice(0, 10);
    const a = utc(d, start),
      b = utc(until, end);
    if (a >= b || windows.some((w) => a < w.end && b > w.start))
      throw { reason: 'Termíny se nesmí překrývat.' };
    windows.push({ start: a, end: b });
  }
  return windows;
}
const button = (key, label) => `<button type="button" data-quick="${key}">${label}</button>`;
export function quickOffer(form) {
  const find = (s) => form.querySelector(s),
    fields = form.elements;
  const submit = find('.primary'),
    axis = $('intervalSelection');
  submit.textContent = 'Nabídnout';
  form.classList.add('quick-offer');
  const part = (name, title, html = '') => {
    const div = document.createElement('div');
    div.dataset.part = name;
    div.innerHTML = (title ? '<h3 tabindex="-1">' + title + '</h3>' : '') + html;
    form.insertBefore(div, submit);
    return div;
  };
  form.querySelectorAll('h3,.offer-help').forEach((el) => el.remove());
  const times = part('times', '');
  times.append(...form.querySelectorAll(':scope > .row'));
  const home = part('home', '', '<small data-summary></small>' + button('menu', 'Další možnosti  ›'));
  const menu = part(
    'menu',
    'Další možnosti',
    Object.entries({
      activity: 'Aktivity',
      ideas: 'Nápady',
      repeat: 'Termíny',
      note: 'Poznámka',
      range: 'Časová osa',
      drafts: 'Koncepty',
    })
      .map(([k, v]) => button(k, v))
      .join('') +
      '<label><input type="checkbox" name="keepRest" checked>Dál nabízet zbývající čas</label>',
  );
  part('activity', 'Aktivity').append($('offerChoices'));
  const ideas = part('ideas', 'Nápady');
  for (const el of form.querySelectorAll('[data-offer-ideas],[data-create],[data-pick],[data-saved]'))
    ideas.append(el);
  if (!ideas.childElementCount) menu.querySelector('[data-quick=ideas]').remove();
  part('drafts', 'Koncepty').append(find('.offer-actions'));
  part('range', '').append($('overnight'), axis);
  part(
    'note',
    'Poznámka',
    '<textarea name="offerNote" aria-label="Poznámka pro druhého" maxlength="400" rows="3" placeholder="Poznámka pro druhého"></textarea>',
  );
  part(
    'repeat',
    'Termíny',
    '<div class="qo-grid">' +
      Object.entries(frequencies)
        .map(([k, v]) => button(k, v))
        .join('') +
      '</div>' +
      '<div data-count><label>Počet včetně prvního<select name="repeatCount">' +
      Array.from({ length: 11 }, (_, i) => '<option>' + (i + 2) + '</option>').join('') +
      '</select></label></div>' +
      '<div data-alts><small>Stejný čas v jiné dny. Rezervace jednoho termínu stáhne ostatní.</small><div data-dates></div>' +
      button('plus', '＋ Další datum') +
      '</div>',
  );
  part('nav', '', button('done', 'Hotovo'));
  let frequency = 'once',
    page = 'home';
  function addDate(value) {
    const dates = find('[data-dates]');
    const row = document.createElement('div');
    row.className = 'qo-date';
    row.innerHTML =
      '<input aria-label="Alternativní datum" type="date" name="altDate">' + button('minus', '×');
    const input = row.querySelector('input');
    input.required = true;
    input.min = wall(Date.now()).slice(0, 10);
    input.value =
      value || tomorrow(dates.lastElementChild?.firstElementChild.value || fields.dateOd.value);
    row.lastElementChild.setAttribute('aria-label', 'Odebrat datum');
    dates.append(row);
  }
  const read = () => ({
    note: fields.offerNote.value.trim(),
    keep: fields.keepRest.checked,
    frequency,
    count: Number(fields.repeatCount.value),
    dates:
      frequency === 'alternative'
        ? [...form.querySelectorAll('[name=altDate]')].map((i) => i.value)
        : [],
  });
  function update() {
    const o = read(),
      labels = [];
    if (fields.dateOd.value !== fields.dateDo.value || !fields.dateOd.readOnly)
      labels.push(
        [...new Set([fields.dateOd.value, fields.dateDo.value])]
          .map((d) => d.split('-').reverse().join('. '))
          .join(' → '),
      );
    if (o.frequency !== 'once')
      labels.push(
        frequencies[o.frequency] +
          ' · ' +
          (o.frequency === 'alternative' ? o.dates.length + 1 : o.count) +
          '×',
      );
    const selected = [...form.querySelectorAll('[name=offer]:checked')];
    if ([...form.querySelectorAll('[name=offer]')].some((el) => el.checked !== el.defaultChecked))
      labels.push('Aktivity · ' + selected.length);
    if (o.note) labels.push('Poznámka');
    if (!o.keep) labels.push('Bez zbytku');
    const n = find('[data-offer-ideas]')?.childElementCount;
    if (n) labels.push('Nápady · ' + n);
    find('[data-summary]').textContent = labels.join(' · ');
    for (const b of find('.qo-grid').children)
      b.setAttribute('aria-pressed', String(b.dataset.quick === frequency));
    find('[data-count]').hidden = ['once', 'alternative'].includes(frequency);
    find('[data-alts]').hidden = frequency !== 'alternative';
    for (const input of form.querySelectorAll('[name=altDate]'))
      input.disabled = frequency !== 'alternative';
    find('[data-quick=plus]').disabled = o.dates.length >= 11;
  }
  function show(target, focus = true) {
    page = target;
    form.dataset.quickPage = page;
    for (const part of form.querySelectorAll('[data-part]')) {
      const k = part.dataset.part;
      part.hidden = !(
        k === page ||
        (k === 'times' && ['range', 'home'].includes(page)) ||
        (k === 'nav' && page !== 'home')
      );
    }
    submit.hidden = page !== 'home';
    update();
    if (focus) {
      $('warning').textContent = '';
      $('daySheet').scrollTop = 0;
      (find('[data-part]:not([hidden]) h3') || fields.Od).focus({ preventScroll: true });
    }
  }
  function restore(body) {
    const f = body.fields;
    fields.offerNote.value = f.note || '';
    fields.keepRest.checked = f.rule !== 'withdraw';
    frequency = f.frequency || 'once';
    fields.repeatCount.value = String(f.count || 2);
    find('[data-dates]').replaceChildren();
    if (frequency === 'alternative') for (const val of body.answers || []) addDate(val);
    update();
  }
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-quick]');
    if (!b) return;
    const k = b.dataset.quick;
    if (k === 'done') {
      if (page === 'repeat' && frequency === 'alternative') {
        for (const input of form.querySelectorAll('[name=altDate]')) {
          if (!input.value || !input.reportValidity()) return input.focus();
        }
      }
      if (page === 'range' && (!fields.dateDo.reportValidity() || !fields.dateOd.reportValidity()))
        return;
      return show('home');
    }
    if (Object.hasOwn(frequencies, k)) {
      frequency = k;
      if (k === 'alternative' && !find('[name=altDate]')) addDate();
    } else if (k === 'plus') addDate();
    else if (k === 'minus') {
      b.parentElement.remove();
      if (!find('[name=altDate]')) frequency = 'once';
    } else return show(k);
    form.dispatchEvent(new Event('input', { bubbles: true }));
  });
  form.addEventListener(
    'invalid',
    (e) => {
      if (e.target.name === 'altDate') show('repeat', false);
      if (['dateOd', 'dateDo'].includes(e.target.name)) show('range', false);
    },
    true,
  );
  form.addEventListener('input', () => {
    $('warning').textContent = '';
    update();
    queueMicrotask(update);
  });
  form.addEventListener('change', update);
  show('home', false);
  return {
    read,
    restore,
    show,
    back() {
      if (page === 'home') return false;
      show(page === 'menu' ? 'home' : 'menu');
      return true;
    },
  };
}
