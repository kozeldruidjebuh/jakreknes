import { safe } from './ui.js';
import { utc } from './time.js';

const units = { day: 'den', week: 'týden', month: 'měsíc' };
const iso = (d) => new Date(d).toISOString().slice(0, 10);
const stamp = (s) => s.slice(0, 10).split('-').reverse().join('.') + ' ' + s.slice(11);
const button = (key, title, primary = false) =>
  `<button type="button" data-series="${safe(key)}" class="${primary ? 'primary' : ''}">${safe(title)}</button>`;

export function expand({ start, end, unit, step, count, place }) {
  const base = Date.parse(start.slice(0, 10) + 'T00:00Z');
  const span = Date.parse(end.slice(0, 10) + 'T00:00Z') - base;
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 52 ||
    !Number.isInteger(step) ||
    step < 1 ||
    step > 12 ||
    !Object.hasOwn(units, unit) ||
    start >= end ||
    !Number.isFinite(span)
  )
    throw { reason: 'Zkontroluj čas, rytmus a počet termínů.' };
  return Array.from({ length: count }, (_, i) => {
    const t = new Date(base);
    if (unit === 'month') {
      const day = t.getUTCDate();
      t.setUTCDate(1);
      t.setUTCMonth(t.getUTCMonth() + step * i);
      const month = iso(t).slice(0, 7);
      t.setUTCDate(day);
      if (day !== t.getUTCDate())
        return {
          start: '',
          end: '',
          place,
          issue: `V měsíci ${month} není ${day}. den. Zvol náhradní datum.`,
        };
    } else t.setUTCDate(t.getUTCDate() + i * step * (unit === 'week' ? 7 : 1));
    const row = {
      start: iso(t) + start.slice(10),
      end: iso(t.getTime() + span) + end.slice(10),
      place,
    };
    try {
      utc(...row.start.split('T'));
      utc(...row.end.split('T'));
    } catch {
      row.issue = 'Změna času · vyber jednoznačnou hodinu.';
    }
    return row;
  });
}
function line(r) {
  return `<strong>${safe(stamp(r.start))} – ${safe(r.end.slice(0, 10) === r.start.slice(0, 10) ? r.end.slice(11) : stamp(r.end))}</strong><br>${safe(r.place)}`;
}
function times(row) {
  return (
    ['start', 'end']
      .map(
        (k, i) =>
          `<label>${i ? 'Do' : 'Od'}<input name="${k}" type="datetime-local" value="${safe(row[k])}" step="900" required></label>`,
      )
      .join('') +
    `<label>Místo<input required name="place" maxlength="150" value="${safe(row.place)}"></label>`
  );
}
function summary(d, live = d) {
  const every = { day: 'Denně', week: 'Týdně', month: 'Měsíčně' };
  const frequency =
    Number(d.step) === 1 ? every[d.unit] : 'Interval ' + d.step + ' × ' + units[d.unit];
  const rhythm =
    d.mode === 'new'
      ? `${safe(frequency)} · ${safe(d.label)}`
      : d.mode === 'cancel'
        ? 'Zrušení bez obnovení'
        : 'Změna termínů';
  return (
    `<h3>${rhythm}</h3><p>${d.rows.length}× · místní čas v Praze</p>` +
    (d.ideaBody ? button('idea', d.ideaBody.title + ' ↗') : '') +
    '<ol>' +
    d.rows
      .map((r, i) => {
        const previous = d.source?.[i],
          check = live.rows[i];
        const change =
          r.a &&
          r.b &&
          new Date(r.b) - new Date(r.a) !== Date.parse(r.end + 'Z') - Date.parse(r.start + 'Z');
        return (
          '<li>' +
          (previous
            ? '<small>' +
              safe(
                previous.body.activities
                  .map((x) => (x === 'Jiné' ? previous.body.custom : x))
                  .concat(previous.body.ideas.map((x) => x.title))
                  .join(' · '),
              ) +
              '</small><br>'
            : '') +
          (previous && d.mode === 'edit'
            ? '<small>Původně</small><br>' + line(previous) + '<br><small>Navrženo</small><br>'
            : '') +
          line(r) +
          (change
            ? '<p>V průběhu se mění čas. Skutečná délka v minutách · ' +
              (Date.parse(r.b) - Date.parse(r.a)) / 60000 +
              '</p>'
            : '') +
          (check.error ? '<p class="series-error">' + safe(check.error) + '</p>' : '') +
          (check.overlaps
            ? '<p>Po přijetí přestanou platit celé překrývající se nabídky. Počet · ' +
              check.overlaps +
              '</p>'
            : '') +
          '</li>'
        );
      })
      .join('') +
    '</ol>'
  );
}
export function seriesBar(data, offer) {
  if (!data) return '';
  return (
    '<div class="series-bar">' +
    (offer ? button('new', '＋ Pravidelná série') : '') +
    data.pending
      .map((p) =>
        button(
          'review-' + p.id,
          (p.mine ? 'Odesláno' : 'K posouzení') +
            ' · ' +
            (p.mode === 'edit' ? 'Změna série' : 'Série') +
            ' · ' +
            p.count +
            '× od ' +
            stamp(p.start),
        ),
      )
      .join('') +
    '</div><div class="series-editor" hidden></div>'
  );
}
export function seriesMember(data, s) {
  const n = data?.members[s.id];
  return n && Date.parse(s.exportData.start) > Date.now()
    ? button('member-' + s.id, 'Série · výskyt ' + n)
    : '';
}
export function bindSeries(box, { rpc, browser, catalog, selected, series, refresh }) {
  const root = box.querySelector('.series-editor');
  if (!root) return;
  const call = (p_action, p_data) => rpc('series', { p_action, p_data });
  let draft,
    idea,
    plan,
    request,
    locked = false;
  const show = (html) => {
    root.hidden = false;
    root.innerHTML = button('close', 'Zavřít') + html + '<p role="alert"></p>';
    root.scrollIntoView({ block: 'start' });
  };
  function edit() {
    show(
      '<h3>Termíny a výjimky</h3><p>Čas v Praze. Každý termín můžeš upravit zvlášť.</p><form data-list>' +
        draft.rows
          .map(
            (r, i) =>
              `<fieldset><legend>Výskyt ${i + 1}</legend>${r.issue ? '<p class="series-error">' + safe(r.issue) + '</p>' : ''}${times(r)}</fieldset>`,
          )
          .join('') +
        (draft.rows.length > 1
          ? button('copy', 'Použít čas a místo prvního termínu pro všechny')
          : '') +
        '<button class="primary">Zkontrolovat termíny</button></form>',
    );
  }
  async function preview() {
    plan = await call('preview', draft);
    show(
      summary(plan) +
        (draft.mode !== 'cancel' ? button('edit', 'Upravit termíny') : '') +
        (plan.valid
          ? button(
              'send',
              draft.mode === 'cancel'
                ? 'Zrušit vybrané termíny bez obnovení'
                : 'Odeslat návrh série',
              true,
            )
          : '<p>Oprav označené termíny. Série se zatím neuložila.</p>'),
    );
  }
  async function run(fn) {
    if (locked) return;
    locked = true;
    try {
      await fn();
    } catch (e) {
      const msg = e.reason || 'Akce se nezdařila. Obnov kalendář.';
      if (!root.querySelector('[role=alert]') || root.hidden) show('');
      const alert = root.querySelector('[role=alert]');
      alert.textContent = msg;
      alert.scrollIntoView({ block: 'nearest' });
    } finally {
      locked = false;
    }
  }
  root.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    run(async () => {
      if (form.hasAttribute('data-list')) {
        draft.rows = [...form.querySelectorAll('fieldset')].map((f) =>
          Object.fromEntries([...f.querySelectorAll('input')].map((el) => [el.name, el.value])),
        );
        await preview();
        return;
      }
      const data = Object.fromEntries(new FormData(form));
      const rows = expand({ ...data, count: +data.count, step: +data.step });
      draft = {
        mode: 'new',
        step: data.step,
        unit: data.unit,
        activity: data.activity,
        idea: idea?.id,
        version: idea?.content_rev,
        rows,
      };
      edit();
    });
  };
  async function action(key) {
    if (key === 'close') {
      root.replaceChildren();
      root.hidden = true;
      return;
    }
    if (key === 'new') {
      idea = null;
      show(`<h3>Pravidelná série</h3><form>${times({ start: selected + 'T18:00', end: selected + 'T19:00', place: '' })}
 <label>Aktivita<select name="activity" required>${catalog.items
   .filter((x) => x.active && !x.custom)
   .map((x) => `<option value="${safe(x.id)}">${safe(x.label)}</option>`)
   .join('')}</select></label>
 <label>Opakování<select name="unit"><option value="day">Denně</option><option value="week" selected>Týdně</option><option value="month">Měsíčně</option></select></label>
 <label>Interval opakování (1 až 12)<input name="step" required type="number" min="1" max="12" value="1"></label>
 <label>Počet termínů včetně prvního (2 až 52)<input name="count" required type="number" min="2" max="52" value="4"></label>
 ${button('pick', 'Připojit pravidelný nápad')}<button class="primary">Vytvořit seznam termínů</button></form>`);
    } else if (key === 'copy') {
      const rows = [...root.querySelectorAll('fieldset')];
      const [a, b, place] = [...rows[0].querySelectorAll('input')].map((el) => el.value);
      if (!a || !b || b <= a || !place.trim()) throw { reason: 'Vyplň první termín.' };
      const days = Date.parse(b.slice(0, 10) + 'T00:00Z') - Date.parse(a.slice(0, 10) + 'T00:00Z');
      for (const row of rows.slice(1)) {
        const [start, end, where] = row.querySelectorAll('input');
        if (!start.value) continue;
        const date = start.value.slice(0, 10);
        start.value = date + a.slice(10);
        end.value = iso(Date.parse(date + 'T00:00Z') + days) + b.slice(10);
        where.value = place;
      }
      root.querySelector('[role=alert]').textContent =
        'Čas a místo jsou zkopírované. Před odesláním zkontroluj seznam.';
    } else if (key === 'pick') {
      await browser.pick((row) => {
        if (row.profile?.usage !== 'regular') {
          root.querySelector('[role=alert]').textContent =
            'Vyber nápad s použitím Pravidelně. Můžeš také vytvořit jeho kopii v Nápadech.';
          return;
        }
        idea = row;
        root.querySelector('[data-series=pick]').textContent = row.title;
        root.querySelector('[role=alert]').textContent = '';
      });
    } else if (key === 'idea') await browser.attachment(plan.ideaBody);
    else if (key.startsWith('member-')) {
      draft = { anchor: key.slice(7) };
      show(
        '<h3>Rozsah série</h3><label>Vyber výskyty<select name="scope"><option value="one">Tento výskyt</option><option value="following">Tento a následující</option><option value="future">Všechny budoucí</option></select></label>' +
          button('change', 'Upravit čas a místo') +
          button('cancel', 'Náhled zrušení'),
      );
    } else if (key === 'change' || key === 'cancel') {
      draft.scope = root.querySelector('[name=scope]').value;
      draft.mode = key === 'cancel' ? 'cancel' : 'edit';
      draft.source = await call('scope', draft);
      draft.rows = draft.source;
      if (key === 'cancel') await preview();
      else edit();
    } else if (key === 'edit') edit();
    else if (key.startsWith('review-')) {
      request = key.slice(7);
      const mine = series.pending.find((p) => p.id === request).mine;
      const exit = mine
        ? button('withdraw', 'Stáhnout návrh')
        : button('decline', 'Odmítnout sérii');
      show(exit);
      const response = await call('review', { id: request });
      plan = response.plan;
      show(
        summary(plan, response.current) +
          (response.ready
            ? !response.mine
              ? button('accept', 'Přijmout všechny termíny', true)
              : ''
            : '<p>Podmínky se změnily. Je potřeba nový návrh.</p>') +
          exit,
      );
    } else {
      const sending = key === 'send';
      const op = sending ? (draft.mode === 'cancel' ? 'cancel' : 'submit') : key;
      if (op === 'cancel' && !confirm('Opravdu ihned zrušit všechny zobrazené termíny?')) return;
      const result = await call(op, sending ? plan : { id: request, plan });
      await refresh(result);
    }
  }
  box.onclick = (e) => {
    const key = e.target.closest('[data-series]')?.dataset.series;
    if (key) run(() => action(key));
  };
}
