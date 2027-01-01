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
    if (!event.isPrimary || event.button !== 0) return;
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
    controller.abort();
    cancelAnimationFrame(frame);
  }
  lifetime?.addEventListener('abort', dispose, { once: true });
  if (!persistent) dialog.addEventListener('close', dispose, { once: true });
  fit();
  return () => { expand(false); fit(); };
}
