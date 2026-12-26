import { seriesBar, seriesMember, bindSeries } from './series.js';
import { changePanel, bindChanges } from './booking-changes.js';
import {
  offerAuthor,
  collisions,
  decisionFields,
  decisions,
  fillDecisions,
  intersects,
} from './offers.js';
import { occurrenceLabel } from './occurrences.js';
import { activityChoices } from './activities.js';
import { calendarFile } from './ics.js';
import { capabilities, loadCalendar } from './permissions.js';
import { $, title, safe } from './ui.js';
import { pad, now, dateKey, day, fmt, tomorrow, wall, utc } from './time.js';
export function createCalendar(auth, planView) {
  const { logout, rpc } = auth;
  let series = null,
    slots = [],
    records = [],
    selected,
    month,
    busy = false;
  document.addEventListener('occurrencechange', ({ detail: change }) => {
    const slot = slots.find((s) => s.occurrence?.id === change.id);
    if (slot) {
      slot.occurrence.status = change.status;
      const button = $('detail').querySelector('[data-occurrence="' + change.id + '"]');
      if (button) button.textContent = occurrenceLabel(slot.occurrence);
    }
  });
  function reset() {
    selected = dateKey(now());
    month = day(selected);
    month.setDate(1);
  }
  function cancelled(key) {
    return records.filter(
      (c) =>
        c.state === 'cancelled' &&
        covers(
          {
            plan: true,
            date: wall(c.body.start).slice(0, 10),
            endDate: wall(c.body.end).slice(0, 10),
            end: wall(c.body.end).slice(11),
          },
          key,
        ),
    );
  }
  function draw() {
    $('month').textContent = title(fmt(month, { month: 'long', year: 'numeric' }));
    const d = new Date(month);
    let html = 'Po Út St Čt Pá So Ne'
      .split(' ')
      .map((s) => '<span>' + s + '</span>')
      .join('');
    html += '<div></div>'.repeat((d.getDay() + 6) % 7);
    const today = dateKey(now());
    while (d.getMonth() === month.getMonth()) {
      const key = dateKey(d),
        list = slots.filter((s) => covers(s, key));
      const active = key === selected;
      const flags = [
        ...(cancelled(key).some(
          (c) => (!c.mine && !c.ack) || (c.owner && c.restore === 'requested'),
        )
          ? ['Zrušeno']
          : []),
        ...(list.some((s) => s.record?.proposal) ? ['Změna'] : []),
      ];
      const chips =
        flags.map((t) => '<span class="chip booking-flag">' + t + '</span>').join('') +
        list
          .slice(0, 2)
          .map(
            (s) =>
              '<span class="chip ' +
              (s.booked ? 'confirmed' : 'available') +
              '">' +
              (s.booked ? '✓ ' + safe(s.plan || 'Potvrzeno') : '＋ Volno') +
              '</span>',
          )
          .join('');
      const label =
        fmt(day(key), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
        (key === today ? ', dnes' : '') +
        flags.map((t) => ', ' + t).join('') +
        list.map((s) => (s.booked ? ', potvrzeno' : ', volno')).join('');
      html +=
        '<button data-day="' +
        key +
        '" aria-label="' +
        safe(label) +
        '" aria-pressed="' +
        active +
        '" class="' +
        (key === today ? 'today ' : '') +
        (active ? 'active' : '') +
        '"><span class="num">' +
        d.getDate() +
        '</span><span class="chips">' +
        chips +
        (list.length > 2 ? '<span class="extra">+' + (list.length - 2) + '</span>' : '') +
        '</span></button>';
      d.setDate(d.getDate() + 1);
    }
    html += '<div></div>'.repeat((8 - d.getDay()) % 7);
    $('grid').innerHTML = html;
    detail();
  }
  $('grid').onkeydown = (event) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!delta) return;
    const days = [...$('grid').querySelectorAll('button')];
    const next = days[days.indexOf(event.target) + delta];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  };
  $('grid').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) {
      selected = b.dataset.day;
      draw();
      $('grid').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      if (innerWidth <= 760) $('detail').scrollIntoView({ block: 'nearest' });
    }
  };
  function move(n) {
    month.setMonth(month.getMonth() + n);
    selected = dateKey(month);
    save();
  }
  $('today').onclick = () => {
    reset();
    save();
  };
  $('next').onclick = () => move(1);
  $('prev').onclick = () => move(-1);
  const times = Array.from(
    { length: 97 },
    (_, i) => pad(Math.floor(i / 4)) + ':' + pad((i % 4) * 15),
  );
  function covers(s, k) {
    return (
      (s.plan || s.endDate + s.end > wall(Date.now()).replace(' ', '')) &&
      s.date <= k &&
      (s.endDate > k || (s.endDate === k && s.end !== '00:00'))
    );
  }
  function rangeText(s) {
    const stamp = (k) => fmt(day(k), { day: 'numeric', month: 'numeric', year: 'numeric' });
    return s.date === s.endDate
      ? s.start + ' – ' + s.end
      : stamp(s.date) + ' ' + s.start + ' –<br>' + stamp(s.endDate) + ' ' + s.end;
  }
  function interval(s) {
    const admin = !s;
    const first = admin ? selected : s.date;
    const last = admin ? selected : s.endDate;
    function field(name, key, value) {
      const fixed = admin && name === 'Od';
      return (
        '<div class="row"><small>' +
        name +
        '</small><input type="date" required aria-label="Datum ' +
        name +
        '" name="date' +
        name +
        '" min="' +
        first +
        '" ' +
        (admin ? '' : 'max="' + last + '"') +
        ' value="' +
        key +
        '" ' +
        (fixed ? 'readonly' : '') +
        '><select name="' +
        name +
        '" aria-label="' +
        name +
        '">' +
        times
          .filter((t) => name === 'Do' || t !== '24:00')
          .map((t) => '<option ' + (value === t ? 'selected' : '') + '>' + t + '</option>')
          .join('') +
        '</select></div>'
      );
    }
    return (
      field('Od', first, admin ? '18:00' : s.start) +
      field('Do', last, admin ? '21:00' : s.end) +
      (admin ? '<button type="button" id="overnight">Do dalšího dne</button>' : '')
    );
  }
  function readInterval(data, s) {
    const date = data.get('dateOd'),
      endDate = data.get('dateDo'),
      start = data.get('Od'),
      end = data.get('Do');
    const a = date + start,
      b = end === '24:00' ? tomorrow(endDate) + '00:00' : endDate + end;
    if (a >= b) return warn('Konec musí být později než začátek.');
    if (s && (a < s.date + s.start || b > s.endDate + s.end))
      return warn('Vyber čas v nabízeném intervalu.');
    if (
      !s &&
      slots.some(
        (t) =>
          (!alternatives || t.booked) &&
          intersects(t, { date, start, endDate: b.slice(0, 10), end: b.slice(10) }),
      )
    )
      return warn('Termíny se překrývají.');
    return { date, endDate, start, end };
  }
  const catalog = ['Chill', 'Film', 'Jídlo', 'Přespání', 'Sex', 'Jiné'];
  let settings = null,
    alternatives = false;
  function offerChoices(selected = settings?.defaults) {
    return activityChoices(
      settings
        ? settings.items.filter((i) => i.active)
        : catalog.map((label) => ({ id: label, label })),
      selected || [],
      'offer',
    );
  }
  function options(type, items, other = 'Jiné') {
    return (
      '<div class="options">' +
      items
        .map(
          (v) =>
            '<label><input type="' +
            (type === 'place' ? 'radio' : 'checkbox') +
            '" name="' +
            type +
            '" value="' +
            safe(v) +
            '">' +
            safe(v === 'Jiné' ? other : v) +
            '</label>',
        )
        .join('') +
      '</div><input hidden maxlength="100" id="' +
      type +
      'Other" placeholder="' +
      (type === 'place' ? 'Kde?' : 'Co podnikneme?') +
      '">'
    );
  }
  const selections = new WeakMap();
  function choice(form) {
    return planView.modern
      ? selections.get(form)
      : planView.data?.items.find((i) => i.id === form.elements.extra?.value);
  }
  function pickPlan(existing = []) {
    if (planView.modern)
      return '<button type="button" data-pick>Vybrat nápad</button><button type="button" hidden data-reset>Odebrat výběr</button>';
    const items =
      planView.data?.items.filter(
        (i) => i.state === 'open' && !existing.some((x) => x.idea_id === i.id),
      ) || [];
    if (!items.length) return '<p>V Našich plánech teď není další otevřený nápad.</p>';
    return (
      '<select aria-label="Plán ze seznamu" name="extra"><option value="">Bez plánu</option>' +
      planView.data.lists
        .map((l) => {
          const choices = items.filter((i) => i.list_id === l.id);
          return choices.length
            ? '<optgroup label="' +
                safe(l.name) +
                '">' +
                choices
                  .map((i) => '<option value="' + i.id + '">' + safe(i.title) + '</option>')
                  .join('') +
                '</optgroup>'
            : '';
        })
        .join('') +
      '</select>'
    );
  }
  function linked(s, admin) {
    if (s.event || !s.extras) return '';
    const editable = !s.record && (s.booked || admin) && s.future;
    const links = s.extras
      .map(
        (x) =>
          '<details class="linked"><summary>' +
          (s.booked ? 'Plán' : 'Návrh') +
          ' · ' +
          safe(x.title) +
          '</summary>' +
          (x.place ? '<p>' + safe(x.place) + '</p>' : '') +
          (x.note ? '<p class="memo">' + safe(x.note) + '</p>' : '') +
          (/^https?:\/\//.test(x.link)
            ? '<a target="_blank" rel="noopener noreferrer" href="' +
              safe(x.link) +
              '">Detail aktivity ↗</a>'
            : '') +
          (x.profile
            ? '<button type="button" data-snapshot="' +
              safe(x.id) +
              '">Zobrazit všechna pole</button>'
            : '') +
          (editable
            ? '<p><button data-unlink="' +
              x.id +
              '" data-slot="' +
              s.id +
              '">Odpojit plán</button></p>'
            : '') +
          '</details>',
      )
      .join('');
    if (!editable) return links;
    const picker = pickPlan(s.extras);
    return (
      links +
      '<details class="linked"><summary>＋ ' +
      (s.booked ? 'Doplnit plán' : 'Navrhnout plán') +
      '</summary><form data-link="' +
      s.id +
      '">' +
      picker +
      (planView.modern || picker.startsWith('<select')
        ? '<small>Připojí se kopie nápadu. Čas a místo termínu zůstanou stejné.</small><button>Připojit</button>'
        : '') +
      '</form></details>'
    );
  }
  function bindLinks(box, list) {
    box.querySelectorAll('[data-link]').forEach(
      (f) =>
        (f.onsubmit = (e) => {
          e.preventDefault();
          const s = list.find((t) => t.id === f.dataset.link);
          const i = choice(f);
          if (!i) return warn('Vyber plán ze seznamu.');
          save({
            action: 'attach',
            id: s.id,
            choices: { p_booked: s.booked, p_idea: i.id, p_rev: i.rev },
          });
        }),
    );
    box.querySelectorAll('[data-unlink]').forEach(
      (b) =>
        (b.onclick = () => {
          const s = list.find((t) => t.id === b.dataset.slot);
          if (confirm('Odpojit pouze plán? Termín i původní nápad zůstanou.'))
            save({
              action: 'detach',
              id: s.id,
              choices: { p_booked: s.booked, p_attachment: b.dataset.unlink },
            });
        }),
    );
  }
  function proposals(s) {
    if (alternatives) return decisionFields(s.extras || []);
    if (!s.extras?.length) return '';
    return (
      '<h3>Návrhy k termínu · volitelné</h3><div class="options">' +
      s.extras
        .map(
          (x) =>
            '<label><input type="checkbox" name="proposal" value="' +
            x.id +
            '">' +
            safe(x.title) +
            '</label>',
        )
        .join('') +
      '</div>'
    );
  }
  function detail() {
    const box = $('detail');
    const list = slots.filter((s) => covers(s, selected));

    let h =
      '<h2>' +
      title(fmt(day(selected), { weekday: 'long' })) +
      ' ' +
      fmt(day(selected), { day: 'numeric', month: 'long' }) +
      '</h2><p class="summary">' +
      list.length +
      (list.length === 1
        ? ' termín'
        : list.length >= 2 && list.length <= 4
          ? ' termíny'
          : ' termínů') +
      ' · Praha</p>';
    for (const c of cancelled(selected))
      h += '<div data-slot="' + safe(c.id) + '">' + changePanel(c, rights.offer) + '</div>';
    if (!list.length && !cancelled(selected).length)
      h += '<p>Na tenhle den zatím žádný termín není.</p>';
    for (const s of list) {
      const manage = s.own && rights.offer;
      h +=
        '<article data-slot="' +
        safe(s.id) +
        '"><div class="row"><strong>' +
        rangeText(s) +
        '</strong>';
      if (s.plan)
        h +=
          '<small class="confirmed statusTag">✓ Potvrzeno</small></div><strong>' +
          safe(s.plan) +
          '</strong><br>' +
          safe(s.place);
      else if (!manage && (s.own || !rights.book))
        h += '<small>' + (s.own ? 'Vlastní nabídka' : 'Bez práva rezervovat') + '</small></div>';
      else if (!manage && !s.allowed.length) h += '</div>Aktivity se nepodařilo načíst.';
      else
        h +=
          '<button data-id="' + s.id + '">' + (manage ? 'Odebrat' : 'Vybrat') + '</button></div>';
      if (s.author && !s.booked)
        h += '<div class="offer-author">Nabízí ' + safe(s.author) + '</div>';
      if (!s.plan)
        h +=
          '<small class="available statusTag">＋ Volno</small> ' +
          safe(s.allowed.map((v) => (v === 'Jiné' ? s.other : v)).join(' · '));
      if (s.booked && /^[a-f0-9-]{36}$/i.test(s.id))
        h += '<p><button data-export="' + s.id + '">Stáhnout termín (.ics)</button></p>';
      if (s.occurrence?.ready)
        h +=
          '<button type="button" data-occurrence="' +
          safe(s.occurrence.id) +
          '">' +
          safe(occurrenceLabel(s.occurrence)) +
          '</button>';
      h +=
        linked(s, manage) +
        seriesMember(series, s) +
        changePanel(s.record, rights.offer) +
        '</article>';
    }
    h += seriesBar(series, rights.offer && selected >= dateKey(now()));
    if (rights.offer && selected >= dateKey(now()))
      h +=
        '<form id="add"><h3>Přidat volný čas</h3>' +
        (alternatives
          ? '<p class="offer-help">Volné nabídky se mohou překrývat. Potvrzené termíny zůstávají obsazené.</p>'
          : '') +
        interval() +
        '<h3>Co chceš nabídnout?</h3>' +
        '<div id="offerChoices">' +
        offerChoices() +
        '</div>' +
        (planView.data && extrasReady ? '<h3>Návrh z plánů · volitelné</h3>' + pickPlan() : '') +
        '<button class="primary">Přidat termín</button></form>';
    box.innerHTML = h + '<div id="booking"></div><p role="alert" id="warning"></p>';
    const seriesSession = auth.current;
    bindSeries(box, {
      rpc,
      browser: planView.browser,
      catalog: settings,
      selected,
      series,
      refresh: async (result) => {
        if (auth.current !== seriesSession) return;
        if (result.stamp) {
          selected = wall(result.stamp).slice(0, 10);
          month = day(selected);
          month.setDate(1);
        }
        await save();
      },
    });
    bindChanges(box, records, planView.browser, async (args) => {
      if (busy) throw { reason: 'Počkej na načtení kalendáře.' };
      const session = auth.current;
      await rpc('booking', args);
      if (session !== auth.current) return;
      const item = records.find((c) => c.id === args.p_slot);
      if (args.p_action === 'accept' && item?.proposal) {
        selected = wall(item.proposal.start).slice(0, 10);
        month = day(selected);
        month.setDate(1);
      }
      await save();
    });
    for (const button of box.querySelectorAll('[data-export]'))
      button.onclick = () => {
        const slot = list.find((item) => item.id === button.dataset.export);
        const file = calendarFile({ ...slot.exportData, title: slot.plan, place: slot.place });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
        link.download = 'termin.ics';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      };
    for (const b of box.querySelectorAll('[data-pick]')) {
      const f = b.form,
        reset = f.querySelector('[data-reset]');
      const existing = list.find((s) => s.id === f.dataset.link)?.extras || [];
      b.onclick = () =>
        planView.browser.pick(
          (row) => {
            selections.set(f, row);
            b.textContent = row.title;
            reset.hidden = false;
          },
          existing.map((x) => x.idea_id),
        );
      reset.onclick = () => {
        selections.delete(f);
        b.textContent = 'Vybrat nápad';
        reset.hidden = true;
      };
    }
    for (const b of box.querySelectorAll('[data-snapshot]'))
      b.onclick = () =>
        planView.browser.attachment(
          list.flatMap((s) => s.extras || []).find((x) => x.id === b.dataset.snapshot),
        );
    for (const b of box.querySelectorAll('[data-occurrence]'))
      b.onclick = () => planView.browser.occurrence(b.dataset.occurrence);
    bindLinks(box, list);
    if ($('add')) {
      $('overnight').onclick = () => {
        const form = $('add').elements;
        form.dateDo.value = tomorrow(selected);
        form.Do.focus();
      };
      $('add').onsubmit = (e) => {
        e.preventDefault();
        const data = new FormData(e.target);
        const offered = data.getAll('offer');
        if (!offered.length) return warn('Vyber alespoň jednu aktivitu.');
        const range = readInterval(data);
        const idea = choice(e.target);
        if (range)
          save({
            action: settings ? 'catalog' : idea ? 'offer' : 'add',
            ...range,
            choices: {
              ...(settings
                ? { p_version: settings.version, p_ids: offered }
                : { p_allowed_activities: offered }),
              ...(idea ? { p_idea: idea.id, p_rev: idea.rev } : {}),
            },
          });
      };
    }
    box.querySelectorAll('[data-id]').forEach(
      (b) =>
        (b.onclick = () => {
          const id = b.dataset.id;
          if (list.find((t) => t.id === id).own) {
            if (confirm('Odebrat celý tento volný interval?')) save({ action: 'remove', id });
            return;
          }
          box
            .querySelectorAll('[data-id]')
            .forEach((el) => el.classList.toggle('chosen', el === b));
          const s = list.find((t) => t.id === id);
          $('booking').innerHTML =
            '<form id="book">' +
            (alternatives
              ? '<div class="offer-heading">Nabízí ' +
                safe(s.author) +
                ' · ' +
                rangeText(s) +
                '</div>'
              : '') +
            '<h3>Od kdy do kdy?</h3>' +
            interval(s) +
            '<h3>Co podnikneme?</h3>' +
            options('activity', s.allowed, s.other) +
            proposals(s) +
            '<h3>Kde?</h3>' +
            options('place', ['Vršovice', 'Braník', 'Jiné']) +
            (alternatives ? '<div role="status" id="offerConflicts"></div>' : '') +
            '<button type="submit" class="primary">Závazně rezervovat</button></form>';
          const form = $('book');
          function preview() {
            if (!alternatives) return;
            const notice = $('offerConflicts');
            try {
              const overlapping = collisions(slots, s, new FormData(form));
              notice.innerHTML = overlapping.length
                ? '<strong>Tyto další nabídky přestanou platit celé</strong><ul>' +
                  overlapping
                    .map(
                      (x) =>
                        '<li>' +
                        safe(x.author) +
                        ' · ' +
                        rangeText(x) +
                        ' · ' +
                        safe(x.allowed.map((v) => (v === 'Jiné' ? x.other : v)).join(', ')) +
                        '</li>',
                    )
                    .join('') +
                  '</ul>'
                : '';
            } catch {
              notice.textContent =
                'Zkontroluj datum a čas. Při změně času vyber jednoznačnou hodinu.';
            }
          }
          if (alternatives) {
            preview();
            fillDecisions(form, s, planView.browser.describe);
            form.scrollIntoView({ block: 'start' });
          }
          $('book').onchange = () => {
            preview();
            for (const type of ['place', 'activity']) {
              const field = $(type + 'Other');
              field.hidden = !new FormData($('book')).getAll(type).includes('Jiné');
              field.required = !field.hidden;
              if (field.hidden) field.value = '';
            }
          };
          $('book').onsubmit = (e) => {
            e.preventDefault();
            if (e.target.querySelector('button[type=submit]').disabled) return;
            const data = new FormData(e.target);
            const values = (type) =>
              data.getAll(type).map((v) => (v === 'Jiné' ? $(type + 'Other').value.trim() : v));
            if (data.getAll('activity').some((v) => !s.allowed.includes(v)))
              return warn('Vyber aktivitu z nabídky termínu.');
            if (data.getAll('activity').length > 6) return warn('Vyber nejvýše šest aktivit.');
            const activities = values('activity'),
              place = values('place')[0];
            if (!activities.length || activities.includes('') || !place)
              return warn('Vyplň aktivity i místo.');
            const range = readInterval(data, s);
            if (!range) return;
            let response = {};
            try {
              utc(range.date, range.start);
              utc(range.endDate, range.end);
              if (alternatives) response = decisions(s, data);
            } catch (error) {
              return warn(error.reason || 'Zkontroluj obsah nabídky.');
            }
            if (
              confirm(
                alternatives
                  ? 'Závazně rezervovat vybraný čas? Ostatní překrývající se nabídky přestanou platit celé.'
                  : 'Závazně rezervovat termín? Rezervaci nelze zrušit.',
              )
            )
              save({
                action: alternatives ? 'accept' : s.extras?.length ? 'choose' : 'book',
                id,
                ...range,
                choices: {
                  ...(alternatives
                    ? response
                    : s.extras?.length
                      ? { p_selected: data.getAll('proposal') }
                      : {}),
                  p_activities: data.getAll('activity'),
                  p_location: data.get('place'),
                  p_activity_other: $('activityOther').value.trim() || null,
                  p_location_other: $('placeOther').value.trim() || null,
                },
              });
          };
        }),
    );
  }
  function warn(msg) {
    $('warning').textContent = msg;
  }
  let rights = { offer: false, book: false };
  let extrasReady = false;
  async function calendar() {
    const next = new Date(month);
    next.setMonth(next.getMonth() + 1);
    const session = auth.current;
    const span = { p_from: utc(dateKey(month), '00:00'), p_to: utc(dateKey(next), '00:00') };
    const snapshot = await loadCalendar(rpc, span);
    const [extras, plans] = Array.isArray(snapshot.agenda)
      ? [snapshot.attachments, { browser: true, items: snapshot.agenda, news: [], lists: [] }]
      : await Promise.all([
          rpc('slot_ideas', span).catch(() => null),
          rpc('plans', { action: 'read', data: {} }).catch(() => null),
        ]);
    if (!auth.current || session !== auth.current) return;
    rights = capabilities(auth.role, snapshot.rights);
    alternatives = snapshot.alternatives === true;
    settings = snapshot.catalog ?? null;
    $('openActivities').hidden = !settings;
    series = snapshot.series || null;
    records = snapshot.bookings || [];
    const data = snapshot.slots;
    extrasReady = Array.isArray(extras);
    planView.update(plans);
    for (const i of plans?.items || []) {
      if (i.state === 'scheduled')
        data.push({
          ...i,
          booked: true,
          activities: ['Jiné'],
          activity_other: i.title,
          location: 'Jiné',
          location_other: i.place,
        });
    }
    data.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    slots = data.map((s) => {
      const [date, start] = wall(s.starts_at).split(' '),
        [endDate, end] = wall(s.ends_at).split(' ');
      const allowed = Array.isArray(s.allowed_activities)
        ? s.allowed_activities
        : s.allowed_activities === null
          ? catalog
          : [];
      return {
        id: s.id,
        booked: s.booked,
        record: records.find((c) => c.id === s.id),
        version: s.offer_version,
        author: offerAuthor(s.author),
        exportData: {
          object: s.id,
          rev: records.find((c) => c.id === s.id)?.rev ?? s.rev ?? 0,
          created: new Date().toISOString(),
          start: s.starts_at,
          end: s.ends_at,
        },
        own: snapshot.rights ? s.own : auth.role === 'Gabriela',
        event: s.state === 'scheduled',
        occurrence: snapshot.occurrences?.find(
          (o) => o.source === s.id && o.origin === (s.state === 'scheduled' ? 'plan' : 'slot'),
        ),
        future: Date.parse(s.ends_at) > Date.now(),
        extras: extrasReady ? extras.filter((x) => x.slot_id === s.id) : null,
        allowed,
        other: s.other_label || 'Jiné',
        date,
        start,
        endDate,
        end,
        plan: s.booked
          ? s.activities.map((v) => (v === 'Jiné' ? s.activity_other : v)).join(', ')
          : '',
        place: s.location === 'Jiné' ? s.location_other : s.location,
      };
    });
  }
  async function save(q = {}) {
    if (busy || auth.busy || !auth.current) return;
    const session = auth.current;
    busy = true;
    document.querySelectorAll('header,main,#tabs,#board').forEach((el) => (el.inert = true));
    const msg = $('notice');
    msg.textContent = 'Chvilku prosím…';
    let saved = false;
    try {
      if (q.action) {
        const args = ['remove', 'attach', 'detach'].includes(q.action)
          ? {}
          : { p_start: utc(q.date, q.start), p_end: utc(q.endDate, q.end) };
        if (q.id) args.p_slot_id = q.id;
        if (q.choices) Object.assign(args, q.choices);
        await rpc(q.action + '_slot', args);
        saved = true;
      }
      await calendar();
      if (session !== auth.current) return;
      draw();
      msg.textContent = ['book', 'choose', 'accept'].includes(q.action)
        ? 'Rezervace je potvrzená.'
        : saved
          ? 'Uloženo.'
          : '';
    } catch (err) {
      if (session !== auth.current) return;
      if (err.status === 401) return logout('Přihlas se prosím znovu.');
      if (err.reason) {
        msg.textContent = '';
        warn(err.reason);
        $('warning').scrollIntoView({ block: 'nearest' });
        return;
      }
      slots = [];
      records = [];
      series = null;
      draw();
      $('detail').textContent = 'Obnov kalendář pro zobrazení termínů.';
      msg.textContent = saved
        ? 'Uloženo. Obnov kalendář.'
        : 'Nepodařilo se ověřit stav. Obnov kalendář.';
    } finally {
      busy = false;
      document.querySelectorAll('header,main,#tabs,#board').forEach((el) => (el.inert = false));
      if (msg.textContent) msg.scrollIntoView({ block: 'nearest' });
    }
  }

  return {
    save,
    draw,
    updateCatalog(value) {
      if (!settings) return;
      const box = $('offerChoices');
      const selected = box ? [...box.querySelectorAll('input:checked')].map((i) => i.value) : [];
      const changed =
        selected.length !== settings.defaults.length ||
        selected.some((id) => !settings.defaults.includes(id));
      settings = value;
      if (box) box.innerHTML = offerChoices(changed ? selected : settings.defaults);
    },
    async openSeries(id) {
      await save();
      const button = $('detail').querySelector('[data-series="review-' + id + '"]');
      if (button) button.click();
      else $('notice').textContent = 'Návrh už není otevřený.';
    },
    async openBooking(stamp, id) {
      selected = wall(stamp).slice(0, 10);
      month = day(selected);
      month.setDate(1);
      await save();
      return $('detail').querySelector('[data-slot="' + id + '"]');
    },
    get selected() {
      return selected;
    },
    clear() {
      settings = null;
      alternatives = false;
      $('openActivities').hidden = true;
      rights = { offer: false, book: false };
      slots = [];
      records = [];
      series = null;
      reset();
      draw();
    },
    async restore(view) {
      reset();
      if (
        view &&
        /^\d{4}-\d{2}-\d{2}$/.test(view.selected) &&
        dateKey(day(view.selected)) === view.selected
      ) {
        selected = view.selected;
        month = day(selected);
        month.setDate(1);
        planView.select(view.activeList || '');
      }

      await calendar();
    },
  };
}
