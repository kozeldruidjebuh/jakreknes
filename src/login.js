import { $ } from './ui.js';
import { login } from './api.js';
import { canRemember } from './device.js';

const key = 'jr.challenge.v1';
const duration = (value) => (Number.isSafeInteger(value) && value > 0 ? value * 1000 : 0);
const clock = (ms) =>
  Math.floor(Math.ceil(ms / 1000) / 60) + ':' + String(Math.ceil(ms / 1000) % 60).padStart(2, '0');

export function setupLogin(verified) {
  let pending = null,
    timer,
    waiting = false;
  const form = $('signin'),
    pin = $('pin'),
    person = $('person');
  function store() {
    try {
      if (pending) sessionStorage.setItem(key, JSON.stringify(pending));
      else sessionStorage.removeItem(key);
    } catch {}
  }
  function tick() {
    if (!pending) return;
    const valid = pending.expires - Date.now(),
      retry = pending.retry - Date.now();
    $('validity').textContent = !pending.expires
      ? ''
      : valid > 0
        ? 'Platnost kódu · ' + clock(valid)
        : 'Platnost kódu vypršela.';
    $('resend').disabled = retry > 0;
    $('resend').textContent = retry > 0 ? 'Další kód za ' + clock(retry) : 'Poslat nový kód';
  }
  function describe() {
    $('modeHint').textContent = $('remember').checked
      ? 'Použij jen na vlastním zařízení. Odhlášení zapamatování ukončí.'
      : 'Jen v této kartě. Čas ukončení uvidíš po přihlášení.';
  }
  function stage(data) {
    clearInterval(timer);
    pending = data;
    store();
    person.hidden = !!data;
    pin.hidden = $('back').hidden = $('codeInfo').hidden = !data;
    pin.required = !!data;
    pin.value = '';
    $('prompt').textContent = data ? 'Zadej kód' : 'Zadej jméno';
    $('hint').textContent = data
      ? 'Osm číslic najdeš v e-mailu.'
      : 'Pošleme ti jednorázový kód na e-mail.';
    $('submit').textContent = data ? 'Otevřít kalendář →' : 'Poslat kód →';
    $('error').textContent = '';
    $('deviceChoice').hidden = !data?.available || !canRemember();
    $('remember').checked = false;
    describe();
    if (data) {
      person.value = data.name;
      tick();
      timer = setInterval(tick, 500);
    }
  }
  function reset(message = '', resume = false) {
    let saved;
    if (resume)
      try {
        saved = JSON.parse(sessionStorage.getItem(key));
      } catch {}
    form.reset();
    stage(saved && ['daniel', 'gabriela'].includes(saved.name) ? saved : null);
    $('error').textContent = message;
    if (!$('login').open) $('login').showModal();
  }
  async function submit(verify) {
    if (waiting) return;
    const name = pending?.name || person.value.trim().toLowerCase();
    if (!['daniel', 'gabriela'].includes(name)) {
      $('error').textContent = 'Zkontroluj prosím jméno.';
      return;
    }
    const remember = verify && !$('deviceChoice').hidden && $('remember').checked;
    waiting = form.inert = true;
    $('error').textContent = 'Chvilku prosím…';
    const start = Date.now();
    try {
      const data = await login(name, verify ? pin.value : undefined, remember);
      if (!verify) {
        const ttl = duration(data.otp_seconds),
          retry = duration(data.resend_seconds);
        const choice = $('remember').checked;
        stage({
          name,
          available: data.remember_available === true,
          expires: ttl ? start + ttl : 0,
          retry: retry ? Date.now() + retry : 0,
        });
        $('remember').checked = choice && !$('deviceChoice').hidden;
        describe();
        return;
      }
      if (!data.access_token || !(data.expires_in > 10)) throw Error();
      stage(null);
      await verified(data, name, remember);
    } catch (err) {
      const retry = duration(err.retryAfter);
      if (err.status === 429 && pending && !verify && retry) {
        pending.retry = Date.now() + retry;
        store();
        tick();
      }
      $('error').textContent =
        err.status === 429
          ? 'Příliš mnoho pokusů. Počkej prosím a zkus to znovu.'
          : err.status === 401
            ? 'Kód je neplatný nebo vypršel.'
            : 'Spojení se nezdařilo. Zkus to znovu.';
    } finally {
      waiting = form.inert = false;
      if ($('login').open) (pending ? pin : person).focus();
    }
  }
  $('login').oncancel = (e) => e.preventDefault();
  $('remember').onchange = describe;
  $('back').onclick = () => {
    stage(null);
    person.focus();
  };
  $('resend').onclick = () => submit(false);
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(!!pending);
  };
  pin.onpaste = (e) => {
    const value = e.clipboardData?.getData('text').replace(/[\s-]/g, '');
    if (/^\d{8}$/.test(value)) {
      e.preventDefault();
      pin.value = value;
    }
  };
  return reset;
}
