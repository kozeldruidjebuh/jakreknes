// Keep the native dialog, focus trap and dismissal rules owned by each editor.
export const phoneLayout = '(max-width: 760px), (max-height: 500px) and (pointer: coarse)';

export function attachSheet(dialog, lifetime, { persistent = false } = {}) {
  dialog.classList.add('jr-sheet');
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'jr-handle';
  dialog.prepend(handle);
  function expand(value) {
    dialog.classList.toggle('jr-full', value);
    handle.setAttribute('aria-expanded', String(value));
    handle.setAttribute('aria-label', value ? 'Zmenšit panel' : 'Rozbalit panel');
  }
  expand(false);
  let start, dragged = false;
  handle.onpointerdown = (event) => {
    if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return;
    start = event.clientY;
    dragged = false;
    handle.setPointerCapture(event.pointerId);
  };
  handle.onpointercancel = () => { start = undefined; };
  handle.onpointerup = (event) => {
    if (start === undefined || !event.isPrimary) return;
    const dy = event.clientY - start;
    start = undefined;
    dragged = Math.abs(dy) > 24;
    if (dragged) expand(dy < 0);
  };
  handle.onclick = (event) => {
    if (!dragged || !event.detail) expand(!dialog.classList.contains('jr-full'));
    dragged = false;
  };

  const viewport = window.visualViewport;
  const mobile = matchMedia(phoneLayout);
  const controller = new AbortController();
  const options = { signal: controller.signal };
  // Touch starts on the whole panel. Let the browser own taps, horizontal
  // gestures and scrolling until a vertical resize is unambiguous.
  let touch, settling;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function cancelDrag() {
    settling?.cancel();
    settling = null;
    if (touch?.dismissing) {
      dialog.style.translate = touch.translate;
    } else if (touch?.moving) {
      dialog.style.height = touch.height;
      dialog.style.maxHeight = touch.maxHeight;
    }
    touch = null;
  }
  dialog.addEventListener('touchstart', (e) => {
    cancelDrag();
    if (!mobile.matches || !dialog.open || e.touches.length !== 1 ||
        e.target.closest('dialog') !== dialog || (viewport && viewport.scale !== 1) ||
        e.target.closest('input,textarea,select,[contenteditable],.range-track,.adjust-handles,.tr-stage,[role=slider]')) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const rect = dialog.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
    const grip = handle.contains(e.target);
    if (!grip && dialog.scrollTop > 1) return;
    touch = { x, y, grip, started: e.timeStamp, full: dialog.classList.contains('jr-full') };
  }, { ...options, passive: true });

  dialog.addEventListener('touchmove', (e) => {
    if (!touch) return;
    if (!e.cancelable || e.defaultPrevented || e.touches.length !== 1) return cancelDrag();
    const dy = e.touches[0].clientY - touch.y;
    if (!touch.moving) {
      const dx = Math.abs(e.touches[0].clientX - touch.x);
      if (Math.max(dx, Math.abs(dy)) < 6) return;
      if (Math.abs(dy) < dx * 1.25 || (dy < 0 && touch.full)) return cancelDrag();
      if (!touch.grip) {
        for (let el = e.target; el; el = el.parentElement) {
          if (el.scrollTop > 1) return cancelDrag();
          if (el === dialog) break;
          if (dy < 0 && el.scrollHeight > el.clientHeight + 1 &&
              /auto|scroll/.test(getComputedStyle(el).overflowY)) return cancelDrag();
        }
      }
      if (dy > 0 && !touch.full) {
        if (dialog.scrollTop > 1 || dialog.inert) return cancelDrag();
        Object.assign(touch, { moving: true, dismissing: true, translate: dialog.style.translate });
      } else {
        const initial = dialog.getBoundingClientRect().height;
        dialog.classList.toggle('jr-full', !touch.full);
        const other = dialog.getBoundingClientRect().height;
        dialog.classList.toggle('jr-full', touch.full);
        if (Math.abs(other - initial) < 2) return cancelDrag();
        Object.assign(touch, { moving: true, initial, other,
          height: dialog.style.height, maxHeight: dialog.style.maxHeight });
        dialog.style.maxHeight = 'var(--room)';
      }
    }
    e.preventDefault();
    if (touch.dismissing) {
      touch.offset = Math.max(0, dy);
      if (!reduced.matches) dialog.style.translate = '0 ' + touch.offset + 'px';
      return;
    }
    touch.distance = Math.max(0, touch.full ? dy : -dy);
    const travel = Math.min(touch.distance, Math.abs(touch.other - touch.initial));
    if (!reduced.matches)
      dialog.style.height = (touch.initial + (touch.full ? -travel : travel)) + 'px';
  }, { ...options, passive: false });

  dialog.addEventListener('touchend', (e) => {
    const last = e.changedTouches[0];
    if (touch && last && e.cancelable && Math.abs(last.clientY - touch.y) > 10) e.preventDefault();
    if (!touch?.moving) return cancelDrag();
    // A swipe on a row or an action must not also activate it.
    if (e.cancelable) e.preventDefault();
    if (touch.dismissing) {
      const { offset, started, x, y } = touch;
      const dy = last ? last.clientY - y : offset;
      const dx = last ? Math.abs(last.clientX - x) : 0;
      const elapsed = Math.max(1, e.timeStamp - started);
      const dismiss = dy > dx * 1.25 && (dy >= 100 || (dy >= 48 && dy / elapsed >= 0.75));
      cancelDrag();
      if (dismiss && dialog.open && !dialog.inert) {
        // Respect the current editor's cancel guard and nested navigation.
        if (dialog.requestClose) dialog.requestClose();
        else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true })) && dialog.open)
          dialog.close();
      } else if (!reduced.matches && offset > 0) {
        settling = dialog.animate([{ translate: '0 ' + offset + 'px' }, { translate: '0 0' }],
          { duration: 150, easing: 'ease-out' });
      }
      return;
    }
    const { full, distance, initial, other } = touch;
    const from = dialog.getBoundingClientRect().height;
    cancelDrag();
    expand(distance >= Math.min(36, Math.abs(other - initial) / 2) ? !full : full);
    const to = dialog.getBoundingClientRect().height;
    if (!reduced.matches && Math.abs(from - to) > 1) {
      settling = dialog.animate([{ height: from + 'px', maxHeight: 'var(--room)' },
        { height: to + 'px', maxHeight: 'var(--room)' }], { duration: 180, easing: 'ease-out' });
    }
  }, { ...options, passive: false });
  dialog.addEventListener('touchcancel', cancelDrag, options);
  dialog.addEventListener('close', cancelDrag, options);
  mobile.addEventListener('change', cancelDrag, options);
  let frame;
  function fit() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!dialog.open || !mobile.matches || !viewport || viewport.scale !== 1) {
        dialog.style.removeProperty('--sheet-height');
        dialog.style.removeProperty('--sheet-bottom');
        return;
      }
      const inset = Math.max(0, innerHeight - viewport.offsetTop - viewport.height);
      dialog.style.setProperty('--sheet-height', viewport.height + 'px');
      dialog.style.setProperty('--sheet-bottom', inset + 'px');
      const field = document.activeElement;
      if (!dialog.contains(field) || !field.matches('input,textarea,select')) return;
      const rect = field.getBoundingClientRect();
      const bounds = dialog.getBoundingClientRect();
      if (rect.bottom > bounds.bottom - 12 || rect.top < bounds.top + 12)
        field.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }
  viewport?.addEventListener('resize', fit, options);
  viewport?.addEventListener('scroll', fit, options);
  mobile.addEventListener('change', fit, options);
  dialog.addEventListener('focusin', fit, options);
  function dispose() {
    cancelDrag();
    controller.abort();
    cancelAnimationFrame(frame);
  }
  lifetime?.addEventListener('abort', dispose, { once: true });
  if (!persistent) dialog.addEventListener('close', dispose, { once: true });
  fit();
  return () => { cancelDrag(); expand(false); fit(); };
}
