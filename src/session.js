import { $, title } from './ui.js';
import { login, signOut, request } from './api.js';
export function createSession({ clear, restore, readView, display }) {
  let role = '',
    identity = null;
  const rpc = (name, args) => request(jwt, name, args);
  let jwt = '',
    expiry,
    busy = false;
  $('login').oncancel = (e) => e.preventDefault();
  function stage(code) {
    $('person').hidden = code;
    $('pin').hidden = $('back').hidden = !code;
    $('pin').required = code;
    $('pin').value = '';
    $('prompt').textContent = code ? 'Zadej kód' : 'Zadej jméno';
    $('hint').textContent = code
      ? 'Osm číslic najdeš v e-mailu. Kód platí 5 minut.'
      : 'Pošleme ti jednorázový kód na e-mail.';
    $('submit').textContent = code ? 'Otevřít kalendář →' : 'Poslat kód →';
    $('error').textContent = '';
  }
  function logout(message = '') {
    forgetTab();
    deadline = 0;
    clearTimeout(expiry);
    const old = jwt;
    jwt = '';
    identity = null;
    role = '';
    clear();
    $('tabs').hidden = true;
    $('notice').textContent = '';
    $('logout').textContent = 'Přihlásit se';
    $('signin').reset();
    stage(false);
    $('error').textContent = message;
    if (!$('login').open) $('login').showModal();
    if (old) signOut(old).catch(() => {});
  }
  $('logout').onclick = () => logout();
  $('back').onclick = () => {
    stage(false);
    $('person').focus();
  };
  $('signin').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = $('person').value.trim().toLowerCase();
    if (!['daniel', 'gabriela'].includes(name)) {
      $('error').textContent = 'Zkontroluj prosím jméno.';
      return;
    }
    const verify = !$('pin').hidden;
    busy = true;
    $('signin').inert = true;
    $('error').textContent = 'Chvilku prosím…';
    try {
      const result = await login(name, verify ? $('pin').value : undefined);
      if (!verify) {
        stage(true);
        return;
      }
      await openSession(result.access_token, Date.now() + (result.expires_in - 10) * 1000, name);
    } catch (err) {
      if (jwt) logout('Kalendář se nepodařilo načíst. Přihlas se znovu.');
      else
        $('error').textContent =
          err.status === 429
            ? 'Počkej prosím pár minut.'
            : err.status === 401
              ? 'Kód je neplatný nebo vypršel.'
              : 'Spojení se nezdařilo. Zkus to znovu.';
    } finally {
      busy = false;
      $('signin').inert = false;
      if ($('login').open) ($('pin').hidden ? $('person') : $('pin')).focus();
    }
  };
  const tabKey = 'jr.tab.v1';
  let deadline = 0;
  function forgetTab() {
    try {
      sessionStorage.removeItem(tabKey);
    } catch {}
  }
  function rememberTab() {
    if (!jwt || !role || deadline <= Date.now()) return;
    try {
      sessionStorage.setItem(tabKey, JSON.stringify({ token: jwt, deadline, ...readView() }));
    } catch {
      forgetTab();
      $('storageWarning').hidden = false;
    }
  }
  async function openSession(token, until, expected, view) {
    if (!token || !Number.isFinite(until) || until <= Date.now()) throw Error();
    jwt = token;
    identity = {};
    deadline = until;
    const actual = await rpc('my_role');
    if (
      !['daniel', 'gabriela'].includes(actual) ||
      (expected && expected !== actual) ||
      jwt !== token
    )
      throw Error();
    role = title(actual);
    await restore(view);
    if (jwt !== token || Date.now() >= until) throw Error();
    expiry = setTimeout(() => logout('Platnost přihlášení vypršela.'), until - Date.now());
    $('pin').value = '';
    $('login').close();
    $('logout').textContent = role + ' · Odhlásit';
    $('tabs').hidden = false;
    display(location.hash === '#plany' || Boolean(view?.plans));
    rememberTab();
  }
  async function start() {
    let view;
    try {
      view = JSON.parse(sessionStorage.getItem(tabKey));
    } catch {}
    if (!view || view.deadline <= Date.now()) return logout();
    busy = true;
    $('signin').inert = true;
    $('notice').textContent = 'Obnovuji přihlášení…';
    try {
      try {
        await openSession(view.token, view.deadline, null, view);
      } catch (err) {
        if (!(err instanceof TypeError || err.name === 'TimeoutError' || err.status >= 500))
          throw err;
        await new Promise((resolve) => setTimeout(resolve, 700));
        await openSession(view.token, view.deadline, null, view);
      }
      $('notice').textContent = '';
    } catch (err) {
      if (
        view.deadline > Date.now() &&
        (err instanceof TypeError || err.name === 'TimeoutError' || err.status >= 500)
      ) {
        jwt = '';
        identity = null;
        role = '';
        clear();
        $('notice').textContent = 'Spojení se nezdařilo. Obnov stránku, až budeš online.';
        $('logout').textContent = 'Odhlásit';
        expiry = setTimeout(() => logout(), view.deadline - Date.now());
      } else logout('Přihlas se prosím znovu.');
    } finally {
      busy = false;
      $('signin').inert = false;
    }
  }
  window.addEventListener('pagehide', rememberTab);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) rememberTab();
    else if (jwt && deadline <= Date.now()) logout('Platnost přihlášení vypršela.');
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });

  return {
    start,
    logout,
    rpc,
    get role() {
      return role;
    },
    get busy() {
      return busy;
    },
    get current() {
      return identity;
    },
  };
}
