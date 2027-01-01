const weekdays = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const units = { day: 'Denně', week: 'Týdně', month: 'Měsíčně', days: 'Vybrané dny' };
export function repeatLabel(r) {
  if (!r) return 'Opakování';
  const period =
    r.unit === 'days'
      ? r.days.map((i) => weekdays[i - 1]).join(', ')
      : Number(r.n) === 1
        ? units[r.unit]
        : 'Interval ' + r.n + ' ' + { day: 'dní', week: 'týdnů', month: 'měsíců' }[r.unit];
  return (
    period + ' · ' + (r.base === 'fixed' ? 'pevně' : 'od splnění') + (r.rotate ? ' · střídání' : '')
  );
}
export function repeatEditor(show, button, x, summary) {
  const r = structuredClone(
    x.recurrence || { unit: 'week', n: 1, base: 'fixed', rotate: false, days: [] },
  );
  const choices = (opts, current) =>
    Object.entries(opts)
      .map(([k, v]) => button(k, v, current === k))
      .join('');
  function frequency() {
    show(
      'Opakování',
      '<div class="rc-grid">' +
        choices(units, r.unit) +
        '</div>' +
        button('custom', 'Vlastní interval') +
        (x.recurrence ? button('off', 'Vypnout opakování') : ''),
      (k) => {
        if (k === 'off') {
          x.recurrence = null;
          return summary();
        }
        if (k === 'custom') return custom();
        r.unit = k;
        r.n = 1;
        if (k === 'days') return days();
        options();
      },
      summary,
    );
  }
  function custom() {
    if (r.unit === 'days') r.unit = 'week';
    const s = show(
      'Vlastní interval',
      '<label>Interval<input type="number" inputmode="numeric" min="1" max="999" required value="' +
        r.n +
        '"></label>' +
        '<div class="rc-grid">' +
        choices({ day: 'Dny', week: 'Týdny', month: 'Měsíce' }, r.unit) +
        '</div>',
      (k) => {
        const i = s.querySelector('input');
        if (!i.reportValidity()) return;
        r.n = i.valueAsNumber;
        r.unit = k;
        options(custom);
      },
      frequency,
    );
  }
  function days() {
    const s = show(
      'Dny v týdnu',
      '<div class="rc-days">' +
        weekdays.map((v, i) => button(i + 1, v, r.days.includes(i + 1))).join('') +
        '</div>' +
        '<small>Platí pro další termíny po prvním úkolu.</small>' +
        button('next', 'Dál', true),
      (k) => {
        if (k === 'next') return options(days);
        r.days = r.days.includes(+k) ? r.days.filter((v) => v !== +k) : [...r.days, +k].sort();
        update();
      },
      frequency,
    );
    function update() {
      s.querySelectorAll('.rc-days button').forEach((b, i) => {
        const on = r.days.includes(i + 1);
        b.classList.toggle('primary', on);
        b.setAttribute('aria-pressed', String(on));
      });
      s.querySelector('[data-choice=next]').disabled = !r.days.length;
    }
    update();
  }
  function options(back = frequency) {
    const s = show(
      'Další termín',
      '<strong>' +
        repeatLabel(r).split(' · ')[0] +
        '</strong>' +
        '<div class="rc-grid">' +
        choices({ fixed: 'Pevný rozvrh', done: 'Od splnění' }, r.base) +
        '</div><small></small>' +
        (x.target === 'both'
          ? ''
          : '<label><input type="checkbox" name="rotate" ' +
            (r.rotate ? 'checked' : '') +
            '>Střídat Daniela a Gabrielu</label>') +
        button('apply', 'Použít', true),
      (k) => {
        if (k === 'apply') {
          r.rotate = !!s.querySelector('[name=rotate]')?.checked;
          if (r.unit !== 'days') r.days = [];
          x.recurrence = r;
          return summary();
        }
        r.base = k;
        update();
      },
      back,
    );
    function update() {
      for (const b of s.querySelectorAll('.rc-grid button')) {
        const on = b.dataset.choice === r.base;
        b.classList.toggle('primary', on);
        b.setAttribute('aria-pressed', String(on));
      }
      s.querySelector('small').textContent =
        r.base === 'fixed'
          ? 'Zmeškané termíny se přeskočí.'
          : r.unit === 'days'
            ? 'Další vybraný den po splnění.'
            : 'Počítá se od splnění, i když potvrzení přijde později.';
    }
    update();
  }
  frequency();
}

// Calendar dates, independent of the device time zone. The database owns real scheduling.
export function nextDay(r, due, finished, anchor) {
  const base = r.base === 'fixed' ? due : finished;
  const cutoff = base > finished ? base : finished;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const start = Date.parse(base),
    end = Date.parse(cutoff),
    day = 86400000;
  if (r.unit === 'days') {
    for (let i = 1; i <= 7; i++) {
      const ms = end + day * i;
      if (r.days.includes(new Date(ms).getUTCDay() || 7)) return iso(ms);
    }
    throw Error('Missing weekdays');
  }
  if (r.unit === 'month') {
    const d = new Date(start),
      limit = new Date(end);
    const target = r.base === 'fixed' ? anchor : d.getUTCDate();
    const diff =
      (limit.getUTCFullYear() - d.getUTCFullYear()) * 12 + limit.getUTCMonth() - d.getUTCMonth();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + Math.max(1, Math.floor(diff / r.n)) * r.n);
    for (;;) {
      const last = new Date(d);
      last.setUTCMonth(last.getUTCMonth() + 1, 0);
      const result = +d + (Math.min(target, last.getUTCDate()) - 1) * day;
      if (result > end) return iso(result);
      d.setUTCMonth(d.getUTCMonth() + r.n);
    }
  }
  const step = r.n * (r.unit === 'week' ? 7 : 1) * day;
  return iso(start + (Math.floor((end - start) / step) + 1) * step);
}
