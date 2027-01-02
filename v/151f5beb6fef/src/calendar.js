import {bookingTiles,bookingReview} from './booking-review.js';
import {quickOffer,offerWindows} from './quick-offer.js';
import {dayActions,itemsForDay} from './day-items.js';
import { daySheet } from './day-sheet.js';
import { mark } from './marks.js';
import { bookingChange, changedIdeas, changedOverlaps } from './booking-check.js';
import { calendarReferences } from './calendar-references.js';
import { reviewTransfer } from './calendar-transfer.js';
import { bindBooking, bookingSource, compareBooking } from './booking-draft.js';
import { calendarRequest, submitCalendar, uncertain } from './calendar-work.js';
import { bindOffer, offerControls, parseOffer, resolveIdeas } from './offer-draft.js';
import { draftCenter } from './draft-center.js';
import { editable, handles } from './adjust-interval.js';
import { bindIntervalSelection } from './interval-selection.js';
import { collisionRows, dayEntries, renderTimeline } from './day-timeline.js';
import { collisionFlow } from './collisions.js';
import { period, localRange, coversDate, alternativesFor, renderMonth, renderWeek, shiftDay, legend } from './calendar-period.js';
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
  const modernOffers = () => planView.modern && settings && alternatives;
  const flow = collisionFlow(
    auth,
    () => settings.items,
    save,
    () => {
      if (!$('add')) {
        $('notice').textContent = 'Pro nový čas vyber budoucí den s právem nabízet.';
        return;
      }
      popup.add();
      $('add')?.querySelector('[name=Od]')?.focus();
    },
  );
  let dayData=null,clearActions;
  let week = false,
    quarter = false,
    enabled = false,
    previews = [],
    proposalsUnavailable = false,
    historyRows = [],
    series = null,
    slots = [],
    records = [],
    selected,
    busy = false;
  const popup = daySheet(detail, () => busy);
  document.addEventListener('occurrencechange', ({ detail: change }) => {
    const slot = slots.find((s) => s.occurrence?.id === change.id);
    if (slot) {
      Object.assign(slot.occurrence, change);
      drawGrid();
      const button = $('detail').querySelector('[data-occurrence="' + change.id + '"]');
      if (button) button.textContent = occurrenceLabel(slot.occurrence);
    }
  });
  function reset() {
    selected = dateKey(now());
  }
  function lookup(key) {
    const stamp = wall(Date.now()).replace(' ', '');
    return {
      additions:itemsForDay(dayData,key),
      list: slots.filter((s) => (s.booked || s.endDate + s.end > stamp) && coversDate(s, key)),
      cancelled: historyRows.filter((c) => coversDate(c, key)),
      previews: previews.filter((p) => coversDate(p, key)),
    };
  }
  $('dateLegend').innerHTML = legend;
  function draw() {
    drawGrid();
    detail();
  }
  function drawGrid() {
    const view = period(selected, week ? 'week' : quarter);
    $('month').textContent = view.label;
    $('prev').setAttribute('aria-label', week ? 'Předchozí týden' : quarter ? 'Předchozí čtvrtletí' : 'Předchozí měsíc');
    $('next').setAttribute('aria-label', week ? 'Další týden' : quarter ? 'Další čtvrtletí' : 'Další měsíc');
    $('periodMode').hidden = false;
    $('quarterly').hidden = !enabled && !quarter;
    $('weekly').setAttribute('aria-pressed', String(week));
    $('monthly').setAttribute('aria-pressed', String(!week && !quarter));
    $('quarterly').setAttribute('aria-pressed', String(quarter));
    $('grid').className = week ? 'week-grid' : quarter ? 'quarter-grid' : 'days';
    $('grid').closest('main').classList.toggle('quarter-view', quarter);
    $('jumpMonths').hidden = !quarter;
    $('jumpMonths').innerHTML = quarter
      ? view.months
          .map(
            (m, i) =>
              '<button data-jump="' + i + '">' + title(fmt(m, { month: 'long' })) + '</button>',
          )
          .join('')
      : '';
    const today = dateKey(now());
    $('grid').innerHTML = week ? renderWeek(view.days, selected, today, lookup) : view.months
      .map((m) => renderMonth(m, quarter, selected, today, lookup))
      .join('');
  }
  $('jumpMonths').onclick = (e) => {
    const m = $('grid').children[e.target.dataset.jump];
    if (m) {
      m.scrollIntoView({ block: 'start' });
      m.querySelector('button').focus({ preventScroll: true });
    }
  };
  function switchPeriod(value) {
    if (busy || auth.busy || !auth.current || (value === true && !enabled)) return;
    if ((week ? 'week' : quarter) === value) return;
    week = value === 'week';
    quarter = value === true;

    save();
  }
  $('weekly').onclick = () => switchPeriod('week');
  $('monthly').onclick = () => switchPeriod(false);
  $('quarterly').onclick = () => switchPeriod(true);
  $('grid').onkeydown = (event) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: week ? -1 : -7, ArrowDown: week ? 1 : 7 }[event.key];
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
      const origin = [scrollX, scrollY];
      selected = b.dataset.day;
      draw();
      $('grid').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      // WebKit can reset the page when draw replaces the focused day.
      window.scrollTo(...origin);
      popup.open();
    }
  };
  function move(n) {
    if (busy || auth.busy) return;
    if (week) {
      selected = shiftDay(selected, n * 7);
      return save();
    }
    const month = period(selected, quarter).start;
    month.setMonth(month.getMonth() + n * (quarter ? 3 : 1));
    selected = dateKey(month);
    save();
  }
  $('today').onclick = () => {
    reset();
    save();
  };
  $('next').onclick = () => move(1);
  $('prev').onclick = () => move(-1);
  // The grid owns horizontal gestures only. Leave the screen edges to the browser.
  const grid = $('grid');
  let swipe;
  grid.addEventListener('touchstart', (event) => {
    swipe = null;
    if (event.touches.length !== 1 || busy || auth.busy || !auth.current ||
        (window.visualViewport?.scale ?? 1) !== 1) return;
    const { clientX: x, clientY: y, identifier } = event.touches[0];
    if (x >= 24 && x <= innerWidth - 24) swipe = { x, y, identifier };
  }, { passive: true });
  grid.addEventListener('touchmove', (event) => {
    if (!swipe) return;
    const point = event.touches[0];
    const dx = Math.abs(point.clientX - swipe.x);
    const dy = Math.abs(point.clientY - swipe.y);
    if (event.touches.length !== 1 || point.identifier !== swipe.identifier ||
        dy > Math.max(10, dx)) {
      swipe = null;
    } else if (event.cancelable && dx >= 10 && dx >= dy * 1.5) {
      // Stop horizontal inertia from consuming the next tap.
      event.preventDefault();
    }
  }, { passive: false });
  grid.addEventListener('touchcancel', () => { swipe = null; });
  grid.addEventListener('touchend', (event) => {
    const start = swipe;
    swipe = null;
    const point = event.changedTouches[0];
    if (!start || event.touches.length || point.identifier !== start.identifier ||
        event.defaultPrevented || !auth.current ||
        (window.visualViewport?.scale ?? 1) !== 1 || document.querySelector('dialog[open]')) return;
    const dx = point.clientX - start.x;
    const dy = point.clientY - start.y;
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (event.cancelable) event.preventDefault(); // Don't open the starting day after a drag.
    if (Math.abs(dx) >= 48) move(dx < 0 ? 1 : -1);
  }, { passive: false });
  const times = Array.from(
    { length: 97 },
    (_, i) => pad(Math.floor(i / 4)) + ':' + pad((i % 4) * 15),
  );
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
  function calendarSteps(form, slot) {
    const steps = [...form.querySelectorAll('[data-calendar-step]')];
    const go = heading => {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'center' });
    };
    steps.forEach((heading, i) => {
      heading.tabIndex = -1;
      const number = document.createElement('span');
      number.className = 'calendar-step-number';
      number.textContent = (i + 1) + '/' + steps.length + ' · ';
      heading.prepend(number);
      const nav = document.createElement('div');
      nav.className = 'calendar-step-nav';
      const error = document.createElement('div');
      error.setAttribute('role', 'alert');
      error.tabIndex = -1;
      nav.append(error);
      function button(label, action) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.onclick = action;
        nav.append(b);
      }
      if (i) button('Zpět', () => go(steps[i - 1]));
      if (steps[i + 1]) {
        const fail = message => {
          error.textContent = message;
          error.focus();
        };
        button('Další', () => {
          error.textContent = '';
          const data = new FormData(form);
          try {
            if (i === 0) {
              for (const name of ['dateOd', 'dateDo']) {
                if (!form.elements[name].reportValidity()) return;
              }
              const range = readInterval(data, slot, fail);
              if (!range) return;
              utc(range.date, range.start);
              utc(range.endDate, range.end);
            } else {
              const activities = data.getAll('activity');
              if (!activities.length || (activities.includes('Jiné') && !$('activityOther').value.trim()))
                return fail('Vyplň aktivity.');
              if (activities.length > 6) return fail('Vyber nejvýše šest aktivit.');
              if (alternatives) decisions(slot, data);
            }
          } catch (e) {
            return fail(e.reason || 'Zkontroluj zadané údaje.');
          }
          go(steps[i + 1]);
        });
      }
      (steps[i + 1] || form.querySelector('[data-offer-issues], [data-save-booking], .primary')).before(nav);
    });
  }
  function readInterval(data, s, fail = warn) {
    const date = data.get('dateOd'),
      endDate = data.get('dateDo'),
      start = data.get('Od'),
      end = data.get('Do');
    const a = date + start,
      b = end === '24:00' ? tomorrow(endDate) + '00:00' : endDate + end;
    if (a >= b) return fail('Konec musí být později než začátek.');
    if (s && (a < s.date + s.start || b > s.endDate + s.end))
      return fail('Vyber čas v nabízeném intervalu.');
    if (
      !s &&
      !modernOffers() &&
      slots.some(
        (t) =>
          (!alternatives || t.booked) &&
          intersects(t, { date, start, endDate: b.slice(0, 10), end: b.slice(10) }),
      )
    )
      return fail('Termíny se překrývají.');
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
  const offerForms = new WeakMap();
  const adders = new WeakMap();

  let seriesEditor;
  async function resumeCollision(saved) {
      if (!modernOffers() || !rights.offer || !navigator.onLine) throw new Error('offer_unavailable');
      const range = parseOffer(saved.body);
      const identity = auth.current;
      const links = await calendarReferences(auth, saved.body);
      if (auth.current !== identity) throw new Error('expired');
      flow.resume(range, links.offered, links.ideas, saved, links);
      return true;
    }
  function resumeSeries(saved) {
    if (!seriesEditor || !rights.offer || !modernOffers()) throw new Error('changed_series');
    if (!navigator.onLine && (!saved.slot || saved.body.fields.mode === 'edit' ||
        saved.body.refs.some(r => r.type === 'idea'))) throw new Error('series_online');
    planView.showPlans(false);
    popup.open();
    popup.stage('tools');
    return seriesEditor.restore(saved);
  }
  const bookings = new WeakMap();
  async function resumeBooking(saved) {
    if (busy || !modernOffers() || !rights.book || !navigator.onLine) throw new Error('changed_booking');
    const ref = bookingSource(saved.body);
    const identity = auth.current;
    selected = saved.body.fields.branch ?? saved.body.fields.date;
    planView.showPlans(false);
    await save();
    if (auth.current !== identity) throw new Error('expired');
    const find = () => rights.book && modernOffers() && slots.find(s => s.id === ref.id &&
      s.version && !s.booked && !s.own && s.future && s.allowed.length && Array.isArray(s.extras));
    let slot = find();
    if (!slot) throw new Error('changed_booking');
    const changed = slot.version !== ref.rev;
    if (changed) {
      const review = compareBooking(saved.body, slot);
      saved = await reviewTransfer(auth, saved, review, async () => {
        if (busy || auth.busy) return false;
        await save();
        return auth.current === identity && find()?.version === slot.version;
      });
      if (!saved) return false;
      if (auth.current !== identity) throw new Error('expired');
      slot = find();
      if (!slot || slot.version !== bookingSource(saved.body).rev) throw new Error('changed_booking');
    }
    if (selected !== slot.date) {
      selected = slot.date;
      draw();
    }
    const trigger = [...$('detail').querySelectorAll('[data-id]')].find(el => el.dataset.id === ref.id);
    if (!slot || !trigger) throw new Error('changed_booking');
    if(trigger.dataset.route)trigger.dataset.resume='true';
    trigger.click();
    delete trigger.dataset.resume;
    const editor = bookings.get($('book'));
    if (!editor) throw new Error('changed_booking');
    editor.restore(saved);
    if (changed) $('book').querySelector('[data-booking-status]').textContent =
      'Kopie uložena. Zkontroluj výběr před potvrzením rezervace.';
    return true;
  }
  async function resumeOffer(saved) {
    if (busy || !modernOffers() || !rights.offer) throw new Error('offer_unavailable');
    const current = offerForms.get($('add'));
    // Reopening this local branch during reconnect would start a second writer.
    if (current?.represents(saved)) {
      planView.showPlans(false);
      popup.add();
      return true;
    }
    if (current && !current.mayReplace()) return false;
    const range = parseOffer(saved.body);
    const identity = auth.current;
    const offline = !navigator.onLine;
    if (offline && !saved.slot) throw new Error('offer_unavailable');
    const ideas = offline ? range.ideas.map((ref, i) => ({
      ...ref, title: 'Nápad č. ' + (i + 1) + ' · offline, čeká na ověření',
    })) : await resolveIdeas(auth, range.ideas);
    if (identity !== auth.current || busy) throw new Error('expired');
    const today = dateKey(now());
    if (!offline) selected = range.date >= today ? range.date : today;
    planView.showPlans(false);
    if (offline) detail();
    else await save();
    if (identity !== auth.current) throw new Error('expired');
    const form = $('add');
    const editor = offerForms.get(form);
    if (!editor) throw new Error('offer_unavailable');
    popup.add();
    popup.restored();
    form.dataset.restored = 'true';
    editor.restore(saved, range, ideas, adders.get(form));
    return true;
  }
  function choice(form) {
    return planView.modern
      ? selections.get(form)
      : planView.data?.items.find((i) => i.id === form.elements.extra?.value);
  }
  function pickPlan(existing) {
    if (planView.modern && settings && alternatives && !existing)
      return (
        '<div data-offer-ideas aria-live="polite"></div>' +
        '<button type="button" data-pick>Vybrat nápad</button>' +
        '<button type="button" data-create>Vytvořit nový nápad</button>' +
        '<small data-saved role="status"></small>'
      );
    if (planView.modern)
      return '<button type="button" data-pick>Vybrat nápad</button><button type="button" hidden data-reset>Odebrat výběr</button>';
    existing ??= [];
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
    bookings.get($('book'))?.close();
    seriesEditor?.close();
    offerForms.get($('add'))?.close();
    const box = $('detail');
    const { list, cancelled, previews: pending } = lookup(selected);
    const alternativesToday = alternativesFor(list, selected);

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

    if (rights.offer && selected >= dateKey(now()))
      h += '<div id="intervalSelection" role="group" aria-label="Výběr nového intervalu"></div>';
    h += '<div id="timeline"></div>';
    if (proposalsUnavailable)
      h += '<p class="dayAlert" role="status">Návrhy sloučení a náhrad se nepodařilo načíst. Obnov kalendář.</p>';
    if (list.length || cancelled.length) h += '<h3>Podrobnosti termínů</h3>';
    for (const p of pending) {
      if (p.link || (p.kind === 'change' && list.some((t) => t.id === p.id))) continue;
      h +=
        '<div class="proposal-link"><strong>△ ' +
        (p.kind === 'series' ? 'Návrh série' : 'Navržený čas') +
        '</strong><p>' +
        rangeText(p) +
        ' · Čas zatím není blokovaný.</p><button data-preview="' +
        safe(p.id) +
        '">Zobrazit návrh</button></div>';
    }
    for (const c of cancelled)
      h += '<div data-slot="' + safe(c.id) + '">' + changePanel(c, rights.offer) + '</div>';
    if (!list.length && !cancelled.length && !pending.length)
      h += '<p>Na tenhle den zatím žádný termín není.</p>';
    for (const s of list) {
      const manage = s.own && rights.offer;
      const alt = alternativesToday.has(s.id);
      h +=
        '<article class="' +
        (alt ? 'option-slot' : '') +
        '" data-slot="' +
        safe(s.id) +
        '"><div class="row"><strong>' +
        rangeText(s) +
        '</strong>';
      if (s.plan)
        h +=
          '<small class="confirmed statusTag">' + mark('achieved') + ' Potvrzeno</small></div><strong>' +
          safe(s.plan) +
          '</strong><br>' +
          safe(s.place);
      else if (!manage && (s.own || !rights.book))
        h += '<small>' + (s.own ? 'Vlastní nabídka' : 'Bez práva rezervovat') + '</small></div>';
      else if (!manage && !s.allowed.length) h += '</div>Aktivity se nepodařilo načíst.';
      else if(!manage && dayData?.bookingReview && modernOffers() && s.version && s.extras)
        h+=bookingTiles(s.id);
      else
        h +=
          '<button data-id="' + safe(s.id) + '" data-slot-action="' + (manage ? 'remove' : 'reserve') + '">' + (manage ? 'Odebrat' : 'Vybrat') + '</button></div>';
      if(s.options?.note)h+='<p class="qo-note">'+safe(s.options.note)+'</p>';
      if(s.options?.alternative&&!s.booked)h+='<p>Rezervací se stáhnou ostatní termíny této nabídky.</p>';
      if(s.options?.keep===false&&!s.booked)h+='<p>Po rezervaci se zbývající čas stáhne.</p>';
      if (s.author && !s.booked)
        h += '<div class="offer-author">Nabízí ' + safe(s.author) + '</div>';
      if (!s.plan)
        h +=
          (alt
            ? '<small class="alternative statusTag">' + mark('alternative') + ' Alternativa</small> '
            : '<small class="available statusTag">' + mark('plus') + ' Volno</small> ') +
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
    if (modernOffers()) h += '<button id="reviewCollisions">Návrhy sloučení a alternativy</button>';
    h += seriesBar(series, rights.offer && selected >= dateKey(now()));
    if (rights.offer && selected >= dateKey(now()))
      h +=
        '<form id="add"><h3 data-calendar-step>Přidat volný čas</h3>' +
        (alternatives
          ? '<p class="offer-help">Volné nabídky se mohou překrývat. Potvrzené termíny zůstávají obsazené.</p>'
          : '') +
        interval() +
        '<h3 data-calendar-step>Co chceš nabídnout?</h3>' +
        '<div id="offerChoices">' +
        offerChoices() +
        '</div>' +
        (planView.data && extrasReady ? '<h3>Návrh z plánů · volitelné</h3>' + pickPlan() : '') +
        (modernOffers() ? offerControls : '') +
        '<button class="primary">Přidat termín</button></form>';
    box.innerHTML = h + '<div id="booking"></div><p role="alert" id="warning"></p>';
    const entries = dayEntries(list, cancelled, pending, alternativesToday);
    for(const entry of itemsForDay(dayData,selected)){
      if(entry.start)entries.push({id:entry.id,type:entry.kind,label:entry.label,startAt:entry.start,endAt:entry.end,dayItem:true});
    }
    if (entries.length)
      box.querySelector('.summary').textContent = 'Na ose · ' + entries.length + ' · Praha';
    renderTimeline($('timeline'), selected, entries, (entry, trigger) => {
      if(entry.dayItem)return;
      if (entry.link) return flow.open(entry.link.name, entry.link.id);
      if (entry.type === 'series') {
        popup.stage('tools');
        box.querySelector('[data-series="review-' + entry.id + '"]')?.click();
        return;
      }
      const target = [...box.querySelectorAll('[data-slot]')].find(
        (t) => t.dataset.slot === entry.id,
      );
      if (!target) {
        box.querySelector('[data-preview="' + entry.id + '"]')?.click();
        return;
      }
      if (entry.type === 'cancelled') {
        const history = target.querySelector('details');
        if (history) history.open = true;
      }
      popup.item(target);
    });
    clearActions?.();
    const future=selected>=dateKey(now());
    popup.render(box.querySelector('h2').textContent, rights.book, future, !!dayData);
    clearActions=dayData?dayActions({auth,date:selected,data:dayData,settings,browser:planView.browser,future,
      refresh:async()=>{await calendar();if(auth.current)draw();}}):null;
    if (modernOffers()) {
      for (const block of box.querySelectorAll('.time-grid button[data-state]')) {
        const slot = list.find((x) => x.id === block.dataset.entry);
        if (
          !['confirmed', 'available', 'alternative'].includes(block.dataset.state) ||
          !editable(slot, rights)
        )
          continue;
        const parent = block.parentNode;
        const sibling = block.nextSibling;
        const wrapper = handles(block, slot, (target, mode) => {
          if (!busy && block.isConnected && editable(slot, rights))
            flow.adjust(slot, target, mode, !!series?.members?.[slot.id]);
        });
        parent.insertBefore(wrapper, sibling);
      }
      if (box.querySelector('.adjustable')) {
        const help = document.createElement('p');
        help.className = 'adjust-help';
        help.textContent =
          'Táhni za úchyt nahoru nebo dolů po 15 minutách. Klepnutím čas zadáš ručně.';
        $('timeline').querySelector('h3').after(help);
      }
    }
    for (const btn of box.querySelectorAll('[data-preview]'))
      btn.onclick = async () => {
        const p = pending.find((t) => !t.link && t.id === btn.dataset.preview);
        if (p.kind === 'series') box.querySelector('[data-series="review-' + p.id + '"]')?.click();
        else {
          const origin = selected;
          const session = auth.current;
          selected = wall(p.original).slice(0, 10);
          await save();
          if (session !== auth.current) return;
          const target = box.querySelector('[data-slot="' + p.id + '"]');
          if (!target) return;
          popup.item(target);
          popup.onReturn(async () => {
            selected = origin;
            await save();
          });
        }
      };
    box.onclick = null;
    if ($('reviewCollisions')) $('reviewCollisions').onclick = () => flow.list(records);
    for (const b of box.querySelectorAll('[data-merge-slot]'))
      b.onclick = () => flow.open('booking_merge', b.dataset.mergeSlot);
    const seriesSession = auth.current;
    seriesEditor = bindSeries(box, {
      auth: modernOffers() ? auth : null,
      browse: modernOffers() ? () => draftCenter(auth, { series: resumeSeries }, 'series') : null,
      rpc,
      browser: planView.browser,
      catalog: settings,
      selected,
      series,
      refresh: async (result) => {
        if (auth.current !== seriesSession) return;
        if (result.stamp) {
          selected = wall(result.stamp).slice(0, 10);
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
      }
      await save();
    });
    for (const button of box.querySelectorAll('[data-export]'))
      button.onclick = () => {
        const slot = list.find((item) => item.id === button.dataset.export);
        const removed = cancelled.find((c) => c.id === button.dataset.export);
        if (!slot && !removed) return;
        const file = calendarFile(
          removed
            ? {
                object: removed.id,
                rev: removed.rev,
                created: new Date().toISOString(),
                start: removed.body.start,
                end: removed.body.end,
                title:
                  'Zrušeno · ' +
                  removed.body.activities
                    .map((v) => (v === 'Jiné' ? removed.body.custom : v))
                    .join(', '),
                place: removed.body.place === 'Jiné' ? removed.body.where : removed.body.place,
                cancelled: true,
              }
            : { ...slot.exportData, title: slot.plan, place: slot.place },
        );
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
        link.download = removed ? 'zruseno.ics' : 'termin.ics';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      };
    for (const b of box.querySelectorAll('[data-pick]')) {
      const f = b.form,
        reset = f.querySelector('[data-reset]');
      const area = f.querySelector('[data-offer-ideas]');
      if (area) {
        const chosen = [];
        selections.set(f, chosen);
        function addIdea(row) {
          if (!f.isConnected || row.private || chosen.some((i) => i.id === row.id)) return;
          chosen.push(row);
          f.dispatchEvent(new Event('input'));
          const line = document.createElement('p');
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = 'Odebrat z nabídky';
          remove.setAttribute('aria-label', 'Odebrat z nabídky · ' + row.title);
          remove.onclick = () => {
            chosen.splice(chosen.indexOf(row), 1);
            f.dispatchEvent(new Event('input'));
            line.remove();
            b.focus();
          };
          line.append(row.title + ' ', remove);
          area.append(line);
        }
        adders.set(f, addIdea);
        b.onclick = () =>
          planView.browser.pick(
            addIdea,
            chosen.map((i) => i.id),
          );
        f.querySelector('[data-create]').onclick = () =>
          planView.browser.createForOffer((row) => {
            if (!f.isConnected) return;
            addIdea(row);
            f.querySelector('[data-saved]').textContent =
              'Uloženo v Nápadech i při zrušení nabídky.';
            b.focus();
          });
        continue;
      }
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
      const form = $('add');
      if (modernOffers()) offerForms.set(form, bindOffer(
        auth, form, () => settings, () => selections.get(form) || [],
        async () => {
          await save();
          if (auth.current && !$('notice').textContent) $('notice').textContent = 'Uloženo.';
        },
        () => draftCenter(auth, { offer: resumeOffer, merge: resumeCollision, replacement: resumeCollision }, 'offer'),
      ));
      if(!dayData?.offerOptions || !modernOffers()) calendarSteps(form);
      bindIntervalSelection($('intervalSelection'), selected, form);
      if(dayData?.offerOptions && modernOffers())form.quick=quickOffer(form);
      $('overnight').onclick = () => {
        const form = $('add').elements;
        form.dateDo.value = tomorrow(form.dateOd.value || selected);
        $('add').dispatchEvent(new Event('input'));
        form.Do.focus();
      };
      $('add').onsubmit = (e) => {
        e.preventDefault();
        const data = new FormData(e.target);
        if (e.target.quick && e.target.dataset.quickPage!=='home')return;
        if (e.target.dataset.revoked) return warn('Právo nabízet už nemáš. Rozpracovaný termín zůstal ve formuláři.');
        const editor = offerForms.get(e.target);
        if (editor?.intercept()) return;
        const offered = data.getAll('offer');
        if (!offered.length) { form.quick?.show('activity');return warn('Vyber alespoň jednu aktivitu.'); }
        const range = readInterval(data);
        const picked = choice(e.target);
        const ideas = Array.isArray(picked) ? picked : [];
        const idea = Array.isArray(picked) ? picked[0] : picked;
        if (!range) return;
        if(form.quick){
          const options=form.quick.read();
          try{
            const windows=offerWindows(range,options);
            if(windows.some(w=>Date.parse(w.start)<=Date.now()))return warn('Vyber budoucí čas.');
            if(windows.length>1&&ideas.length)return warn('Pro více termínů odeber připojené nápady.');
            if(windows.some(w=>dayData.entries.some(e=>e.kind==='block'&&Date.parse(e.start)<Date.parse(w.end)&&Date.parse(e.end)>Date.parse(w.start))))return warn('Čas je blokovaný. Vyber jiný interval.');
            warn('');
          }catch(e){return warn(e.reason||'Zkontroluj vybrané dny a časy.');}
        }
        const ordinary = () =>
          save({
            action:
              ideas.length > 1 ? 'catalog_ideas' : settings ? 'catalog' : idea ? 'offer' : 'add',
            ...range,
            choices: {
              ...(settings
                ? { p_version: settings.version, p_ids: offered }
                : { p_allowed_activities: offered }),
              ...(ideas.length > 1
                ? { p_ideas: ideas.map(({ id, rev }) => ({ id, rev })) }
                : idea
                  ? { p_idea: idea.id, p_rev: idea.rev }
                  : {}),
            },
          });
        if (editor) flow.begin(range, offered, ideas, editor.send);
        else ordinary();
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
          warn('');
          bookings.get($('book'))?.close();
          $('booking').innerHTML =
            '<form id="book">' +
            (alternatives
              ? '<div class="offer-heading">Nabízí ' +
                safe(s.author) +
                ' · ' +
                rangeText(s) +
                '</div>'
              : '') +
            '<h3 data-calendar-step>Od kdy do kdy?</h3>' +
            interval(s) +
            '<h3 data-calendar-step>Co podnikneme?</h3>' +
            options('activity', s.allowed, s.other) +
            proposals(s) +
            '<h3 data-calendar-step>Kde?</h3>' +
            options('place', ['Vršovice', 'Braník', 'Jiné']) +
            (alternatives ? '<div role="status" id="offerConflicts"></div>' : '') +
            (modernOffers() && s.version && s.extras
              ? '<button type="button" data-save-booking>Uložit koncept rezervace</button>' +
                '<button type="button" hidden data-undo-booking>Vrátit ruční verzi</button>' +
                '<button type="button" data-copy-booking>Uložit jako kopii</button><p role="status" data-booking-status></p>' : '') +
            '<button type="submit" class="primary">Závazně rezervovat</button></form>';
          const form = $('book');
          popup.booking();
          if(!b.dataset.route)calendarSteps(form, s);
          if (form.querySelector('[data-save-booking]')) bookings.set(form, bindBooking(auth, s, form));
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
            watchBooking(form, s, fillDecisions(form, s, planView.browser.describe));
            form.scrollIntoView({ block: 'start' });
          } else watchBooking(form, s);
          $('book').onchange = () => {
            preview();
            for (const type of ['place', 'activity']) {
              const field = $(type + 'Other');
              field.hidden = !new FormData($('book')).getAll(type).includes('Jiné');
              field.required = !field.hidden;
              if (field.hidden) field.value = '';
            }
          };
          if(b.dataset.route){
            form.review=bookingReview(form,s,b.dataset.resume?'resume':b.dataset.route,rpc);
            form.review.start();
          }
          $('book').onsubmit = async (e) => {
            e.preventDefault();
            const impact=form.review?.checked();
            if(form.review && (!impact||form.inert||busy||form.dataset.uncertain))return;
            if (form.dataset.check === 'blocked') return;
            if (e.target.dataset.revoked) return warn('Právo rezervovat už nemáš. Obnov kalendář.');
            if (!navigator.onLine) return warn('K rezervaci potřebuješ připojení.');
            if (e.target.querySelector('button[type=submit]').disabled) return;
            const data = new FormData(e.target);
            const values = (type) =>
              data.getAll(type).map((v) => (v === 'Jiné' ? $(type + 'Other').value.trim() : v));
            if (data.getAll('activity').some((v) => !s.allowed.includes(v)))
              return warn('Vyber aktivitu z nabídky termínu.');
            if (data.getAll('activity').length > 6) return warn('Vyber nejvýše šest aktivit.');
            const activities = values('activity'),
              place = values('place')[0];
            if ((!activities.length && (!impact||form.review.planned)) || activities.includes('') || !place)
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
              impact || confirm(
                alternatives
                  ? 'Závazně rezervovat vybraný čas? Ostatní překrývající se nabídky přestanou platit celé.'
                  : 'Závazně rezervovat termín? Rezervaci nelze zrušit.',
              )
            ) {
              const confirmedAt = outage;
              form.inert = true;
              let draft;
              try { draft = await bookings.get(form)?.flush(); }
              catch { return warn('Nejdřív vyřeš synchronizaci konceptu rezervace.'); }
              finally { form.inert = false; }
              if (!form.isConnected || !navigator.onLine) return;
              if(impact && (!draft||form.review.checked()!==impact))return warn('Zkontroluj znovu shrnutí.');
              if (confirmedAt !== outage || form.dataset.check === 'blocked')
                return warn('Spojení se během potvrzení změnilo. Zkontroluj nabídku a potvrď rezervaci znovu.');
              save({
                draft,
                action: alternatives ? 'accept' : s.extras?.length ? 'choose' : 'book',
                id,
                ...range,
                choices: {
                  ...(alternatives
                    ? response
                    : s.extras?.length
                      ? { p_selected: data.getAll('proposal') }
                      : {}),
                  ...(impact?{impact}:{}),
                  p_activities: data.getAll('activity'),
                  p_location: data.get('place'),
                  p_activity_other: $('activityOther').value.trim() || null,
                  p_location_other: $('placeOther').value.trim() || null,
                },
              });
            }
          };
        }),
    );
  }
  let outage = 0, loaded = 0, checkId = 0;
  const bookingChecks = new WeakMap();
  window.addEventListener('offline', () => {
    outage++;
    checkId++;
    bookingChecks.get($('book'))?.pause();
  });

  function watchBooking(form, slot, ready) {
    const submit = form.querySelector('button[type=submit]');
    const message = document.createElement('p');
    message.setAttribute('role', 'status');
    message.dataset.offerCheck = '';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Znovu ověřit nabídku';
    retry.hidden = message.hidden = true;
    submit.before(message, retry);
    let detailsReady = false;
    function state(text, retryable = false) {
      message.hidden = !text;
      message.textContent = text;
      retry.hidden = !retryable;
      form.dataset.check = text ? 'blocked' : 'ok';
      submit.disabled = !!text || !detailsReady;
    }
    const pause = () => state('Po připojení ověříme dostupnost nabídky.');
    async function verify() {
      if (!navigator.onLine) return pause();
      const ticket = ++checkId, identity = auth.current;
      const valid = () => ticket === checkId && form.isConnected && identity === auth.current && navigator.onLine;
      const { span } = period(selected, week ? 'week' : quarter);
      state('Ověřuji dostupnost nabídky…');
      try {
        const snapshot = await loadCalendar(rpc, span);
        if (!valid()) return;
        const offerAllowed = snapshot.rights?.flags?.[auth.role === 'Daniel' ? 0 : 2] ?? (auth.role === 'Gabriela');
        if ($('add') && !offerAllowed) $('add').dataset.revoked = 'true';
        let problem = bookingChange(slot.source, snapshot, auth.role);
        if (!problem && alternatives !== (snapshot.alternatives === true))
          problem = 'Změnila se pravidla rezervace.';
        if (!problem && alternatives && changedOverlaps(slot.source, slots.map(s => s.source), snapshot.slots))
          problem = 'Změnily se překrývající nabídky. Zkontroluj, které by rezervace zrušila.';
        if (!problem) {
          const extras = Array.isArray(snapshot.agenda) ? snapshot.attachments : await rpc('slot_ideas', span);
          if (!valid()) return;
          if (changedIdeas(slot, extras)) problem = 'Změnily se připojené nápady.';
        }
        state(problem ? problem + ' Výběr zůstal ve formuláři. Před další rezervací obnov kalendář.' : '');
      } catch (error) {
        if (!valid()) return;
        if (error.status === 401 || error.status === 403) return logout('Přístup už nelze ověřit. Přihlas se prosím znovu.');
        state('Dostupnost se nepodařilo ověřit. Výběr zůstal ve formuláři.', true);
      }
    }
    retry.onclick = verify;
    bookingChecks.set(form, { pause, verify });
    if (!navigator.onLine) pause();
    else if (loaded !== outage) verify();
    Promise.resolve(ready).then(() => {
      detailsReady = true;
      submit.disabled = form.dataset.check === 'blocked';
    });
  }

  function warn(msg) {
    $('warning').textContent = msg;
  }
  let rights = { offer: false, book: false };
  let extrasReady = false;
  let calendarRead = 0;
  async function calendar(onSnapshot) {
    const read = ++calendarRead, generation = outage;
    const session = auth.current;
    const { span } = period(selected, week ? 'week' : quarter);
    const snapshot = await loadCalendar(rpc, span);
    if (onSnapshot && (read !== calendarRead || !onSnapshot(snapshot))) return false;
    function optional(error) {
      if (onSnapshot) throw error;
      return null;
    }
    const [extras, plans] = Array.isArray(snapshot.agenda)
      ? [snapshot.attachments, { browser: true, items: snapshot.agenda, news: [], lists: [] }]
      : await Promise.all([
          rpc('slot_ideas', span).catch(optional),
          rpc('plans', { action: 'read', data: {} }).catch(optional),
        ]);
    if (onSnapshot && (!extras || !plans)) throw new Error('incomplete_calendar');
    let extraDay=null;
    if(snapshot.catalog && snapshot.alternatives){
      try{extraDay=await rpc('day_items',{p_action:'list',p_data:span});}
      catch(e){if(e.code!=='PGRST202')throw e;}
    }
    let collisions = [];
    if (plans?.browser && snapshot.alternatives && snapshot.catalog) {
      try {
        const pending = await Promise.all(
          ['offer_merges', 'alternatives', 'series_collisions'].map((name) => rpc(name, {})),
        );
        collisions = collisionRows(...pending);
      } catch (error) {
        if (error.status === 401) throw error;
        collisions = null;
      }
      if (session !== auth.current) return;
      await Promise.all(
        (snapshot.bookings || [])
          .filter((c) => c.proposal)
          .map(async (c) => {
            const changes = await rpc('booking_merges', { p_slot: c.id });
            c.merge = changes.some((x) => x.state === 'pending');
          }),
      );
    }
    if (!auth.current || session !== auth.current) return;
    if (onSnapshot && (read !== calendarRead || !onSnapshot(snapshot))) return false;
    if (navigator.onLine && generation === outage) loaded = generation;
    rights = capabilities(auth.role, snapshot.rights);
    alternatives = snapshot.alternatives === true;
    dayData=extraDay;
    settings = snapshot.catalog ?? null;
    $('openActivities').hidden = !settings;
    series = snapshot.series || null;
    enabled = snapshot.quarter === true;
    records = snapshot.bookings || [];
    historyRows = records
      .filter((c) => c.state === 'cancelled')
      .map((c) => ({ ...c, ...localRange(c.body.start, c.body.end) }));
    previews = (snapshot.previews || []).map((p) => ({
      ...p,
      mine: p.mine ?? records.find(c => c.id === p.id)?.mine,
      ...localRange(p.starts_at, p.ends_at),
    }));
    proposalsUnavailable = collisions === null;
    for (const c of records) {
      if (!c.proposal || previews.some((p) => p.kind === 'change' && p.id === c.id)) continue;
      const { start, end } = c.proposal;
      previews.push({
        kind: 'change',
        id: c.id,
        mine: c.mine,
        original: c.body.start,
        starts_at: start,
        ends_at: end,
        ...localRange(start, end),
      });
    }
    previews.push(...(collisions || []));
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
        options:dayData?.offerOptions?.[s.id],
        source: s.booked ? null : s,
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
          ? (s.activities||[]).map((v) => (v === 'Jiné' ? s.activity_other : v)).join(', ') || 'Čas rezervován'
          : '',
        place: s.location === 'Jiné' ? s.location_other : s.location,
      };
    });
    return true;
  }
  async function reconnect(valid, editing) {
    if (busy) return 'later';
    const book = $('book');
    if (book) {
      // Reconcile a lost response using its existing request, never a new reservation.
      if (book.dataset.uncertain) return 'later';
      await bookingChecks.get(book)?.verify();
      return 'later';
    }
    const day = selected, mode = quarter, weekly = week;
    let result = 'later';
    const applied = await calendar((snapshot) => {
      if (!valid() || busy || selected !== day || quarter !== mode || weekly !== week) return false;
      if (!editing()) return true;
      const flags = snapshot.rights?.flags ?? [false, true, true, false];
      const offset = auth.role === 'Daniel' ? 0 : 2;
      for (const [id, allowed] of [['add', flags[offset]], ['book', flags[offset + 1]]]) {
        const form = $(id);
        if (!form || allowed) continue;
        form.dataset.revoked = 'true';
        result = 'revoked';
      }
      return false;
    });
    if (!applied) return result;
    draw();
    return 'updated';
  }
  async function save(q = {}) {
    if (busy || auth.busy || !auth.current) return;
    const session = auth.current;
    busy = true;
    document.querySelectorAll('header,main,#tabs,#board').forEach((el) => (el.inert = true));
    const msg = $('notice');
    msg.classList.add('calendar-loading');
    const loadingTimer = setTimeout(() => msg.classList.add('is-slow'), 300);
    msg.textContent = 'Chvilku prosím…';
    let saved = false;
    try {
      if (q.action) {
        const args = ['remove', 'attach', 'detach'].includes(q.action)
          ? {}
          : { p_start: utc(q.date, q.start), p_end: utc(q.endDate, q.end) };
        if (q.id) args.p_slot_id = q.id;
        if (q.choices) Object.assign(args, q.choices);
        if (q.draft) {
          q.request ??= calendarRequest(q.draft, args);
          await submitCalendar(rpc, q.request);
        } else await rpc(q.action + '_slot', args);
        saved = true;
        if (session !== auth.current) return;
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
      if (!saved && ['book', 'choose', 'accept'].includes(q.action) && $('book')) {
        msg.textContent = '';
        const form = $('book');
        form.inert = uncertain(err);
        if (form.inert && !q.request) {
          // A legacy booking has no request ID. Never offer a blind second submission.
          form.dataset.uncertain = 'true';
          warn('Výsledek rezervace není známý. Před dalším pokusem zkontroluj kalendář.');
        } else if (form.inert) {
          form.dataset.uncertain = 'true';
          warn('Výsledek rezervace není známý. Ověření zopakuje stejný požadavek.');
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.textContent = 'Ověřit rezervaci';
          retry.onclick = () => {
            if (!form.isConnected || auth.current !== session) return;
            if (!navigator.onLine) {
              msg.textContent = 'K ověření potřebuješ připojení.';
              return;
            }
            save(q);
          };
          $('warning').append(retry);
        } else {
          delete form.dataset.uncertain;
          form.dataset.rejected = 'true';
          warn(err.reason || 'Rezervaci se nepodařilo potvrdit. Zkontroluj nabídku.');
          // The offer may have changed after the last check. Never resubmit here.
          bookingChecks.get(form)?.verify();
        }
        $('warning').scrollIntoView({ block: 'nearest' });
        return;
      }
      if (err.reason && q.action && !saved) {
        msg.textContent = '';
        warn(err.reason);
        $('warning').scrollIntoView({ block: 'nearest' });
        return;
      }
      slots = [];
      records = [];
      historyRows = [];
      previews = [];
      proposalsUnavailable = false;
      series = null;
      draw();
      $('detail').textContent = 'Obnov kalendář pro zobrazení termínů.';
      $('dayList').replaceChildren();
      msg.textContent = saved
        ? 'Uloženo. Obnov kalendář.'
        : err.reason || 'Nepodařilo se ověřit stav. Obnov kalendář.';
    } finally {
      clearTimeout(loadingTimer);
      msg.classList.remove('calendar-loading', 'is-slow');
      busy = false;
      document.querySelectorAll('header,main,#tabs,#board').forEach((el) => (el.inert = false));
      if ($('daySheet').open) $('dayStatus').textContent = msg.textContent;
      else if (msg.textContent) msg.scrollIntoView({ block: 'nearest' });
    }
  }

  return {
    save,
    reconnect,
    resumeOffer,
    resumeBooking,
    resumeSeries,
    resumeCollision,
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
    openCollision: flow.open,
    async openSeries(id) {
      await save();
      const button = $('detail').querySelector('[data-series="review-' + id + '"]');
      if (button) { popup.open(); popup.stage('tools'); button.click(); }
      else $('notice').textContent = 'Návrh už není otevřený.';
    },
    async openBooking(stamp, id) {
      selected = wall(stamp).slice(0, 10);

      await save();
      const card = $('detail').querySelector('[data-slot="' + id + '"]');
      if (card) popup.item(card);
      return card;
    },
    get week() { return week; },
    get quarter() {
      return quarter;
    },
    get selected() {
      return selected;
    },
    clear() {
      clearActions?.();dayData=null;
      popup.close(true);
      flow.close();
      week = false;
      quarter = false;
      enabled = false;
      settings = null;
      alternatives = false;
      $('openActivities').hidden = true;
      rights = { offer: false, book: false };
      slots = [];
      records = [];
      historyRows = [];
      previews = [];
      proposalsUnavailable = false;
      series = null;
      reset();
      draw();
    },
    async restore(view) {
      reset();
      quarter = view?.quarter === true;
      week = !quarter && view?.week === true;
      if (
        view &&
        /^\d{4}-\d{2}-\d{2}$/.test(view.selected) &&
        dateKey(day(view.selected)) === view.selected
      ) {
        selected = view.selected;

        planView.select(view.activeList || '');
      }

      await calendar();
    },
  };
}
