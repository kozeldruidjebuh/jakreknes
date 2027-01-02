import { pad, tomorrow, utc } from './time.js';

const daySteps = 96;
const clock = (step) => pad(Math.floor(step / 4) % 24) + ':' + pad((step % 4) * 15);

export function stepAt(x, left, width, offset, steps) {
  return offset + Math.round(Math.max(0, Math.min(1, (x - left) / width)) * steps);
}

export function selection(date, anchor, cursor) {
  const first = Math.min(anchor, cursor);
  const last = Math.max(anchor, cursor);
  if (first === last || first >= daySteps) return null;
  const start = clock(first);
  const end = clock(last);
  const endDate = last >= daySteps ? tomorrow(date) : date;
  // Validate both wall times, including the two Prague clock changes.
  utc(date, start);
  utc(endDate, end);
  return { start, end, endDate };
}

export function bindIntervalSelection(root, date, form) {
  root.innerHTML = `
    <div class="range-head">
      <strong>Vybrat čas</strong>
      <select aria-label="Část dne">
        <option value="all">Celý den</option>
        <option value="0">00–08 h</option>
        <option value="4">04–12 h</option>
        <option value="8">08–16 h</option>
        <option value="12">12–20 h</option>
        <option value="16" selected>16–24 h</option>
        <option value="20">20–04 h přes noc</option>
      </select>
    </div>
    <div class="range-ticks" aria-hidden="true"></div>
    <div class="range-track" aria-hidden="true"><div hidden></div></div>
    <p role="status"></p>
    <div class="range-actions">
      <button type="button" class="primary" data-use hidden>Použít čas</button>
      <button type="button" data-discard hidden>Zahodit</button>
      <button type="button" data-manual>Zadat ručně</button>
    </div>`;
  root.tabIndex = -1;
  const scale = root.querySelector('select');
  const ticks = root.querySelector('.range-ticks');
  const track = root.querySelector('.range-track');
  const band = track.firstElementChild;
  const status = root.querySelector('[role=status]');
  const use = root.querySelector('[data-use]');
  const discard = root.querySelector('[data-discard]');
  const fields = form.elements;
  let offset, steps, gesture, range;

  function reset() {
    const active = gesture;
    gesture = null;
    if (active && track.hasPointerCapture(active.id)) track.releasePointerCapture(active.id);
    range = null;
    band.hidden = use.hidden = discard.hidden = true;
    status.textContent = 'Táhni do strany po 15 minutách. Čas platí pro Prahu.';
  }

  function draw() {
    reset();
    steps = scale.value === 'all' ? 96 : 32;
    offset = scale.value === 'all' ? 0 : Number(scale.value) * 4;
    ticks.replaceChildren();
    for (let i = 0; i <= 4; i++) {
      const label = document.createElement('span');
      const step = offset + (steps * i) / 4;
      label.textContent = step === 96 ? '24' : pad((step / 4) % 24);
      ticks.append(label);
    }
    track.style.backgroundSize = 100 / steps + '% 100%';
  }

  function preview(event) {
    const { x, y, anchor, left, width } = gesture;
    const dx = Math.abs(event.clientX - x),
      dy = Math.abs(event.clientY - y);
    if (dy > Math.max(28, dx) || event.clientX < left - 18 || event.clientX > left + width + 18) {
      reset();
      return;
    }
    const cursor = stepAt(event.clientX, left, width, offset, steps);
    range = null;
    band.hidden = use.hidden = true;
    if (dx < 4 || anchor === cursor) {
      status.textContent = 'Vyber alespoň 15 minut.';
      return;
    }
    band.hidden = false;
    band.style.left = ((Math.min(anchor, cursor) - offset) * 100) / steps + '%';
    band.style.width = (Math.abs(cursor - anchor) * 100) / steps + '%';
    try {
      range = selection(date, anchor, cursor);
      if (!range) {
        status.textContent = 'Začni ještě ve vybraném dni.';
        return;
      }
      status.textContent =
        range.start +
        ' – ' +
        range.end +
        (range.endDate !== date ? ' následující den' : '') +
        ' · náhled';
    } catch (error) {
      status.textContent = error.reason || 'Zvol jiný čas.';
    }
  }

  track.onpointerdown = (e) => {
    if (gesture) {
      reset();
      return;
    }
    if (!e.isPrimary || e.button !== 0) return;
    // Keep Escape on the selection during mouse capture. Touch scrolling uses pan-y.
    if (e.pointerType === 'mouse') e.preventDefault();
    reset();
    root.focus({ preventScroll: true });
    const { left, width } = track.getBoundingClientRect();
    gesture = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      left,
      width,
      anchor: stepAt(e.clientX, left, width, offset, steps),
    };
    track.setPointerCapture(e.pointerId);
  };
  track.onpointermove = (e) => {
    if (gesture?.id === e.pointerId) preview(e);
  };
  track.onpointerup = (e) => {
    if (gesture?.id !== e.pointerId) return;
    preview(e);
    if (!gesture) return;
    gesture = null;
    if (band.hidden) return reset();
    discard.hidden = false;
    use.hidden = !range;
  };
  track.onpointercancel = track.onlostpointercapture = (e) => {
    if (gesture?.id === e.pointerId) reset();
  };
  root.onkeydown = (e) => {
    if (e.key === 'Escape' && (gesture || !discard.hidden)) {
      e.preventDefault();
      reset();
      scale.focus({ preventScroll: true });
    }
  };
  scale.onchange = draw;
  discard.onclick = () => {
    reset();
    scale.focus({ preventScroll: true });
  };
  function openForm() {
    reset();
    fields.Od.focus({ preventScroll: true });
    form.scrollIntoView({ block: 'start' });
  }
  root.querySelector('[data-manual]').onclick = openForm;
  use.onclick = () => {
    if (!range || gesture || !form.isConnected || date !== fields.dateOd.value) return;
    fields.Od.value = range.start;
    fields.dateDo.value = range.endDate;
    fields.Do.value = range.end;
    form.dispatchEvent(new Event('input'));
    openForm();
  };
  draw();
}
