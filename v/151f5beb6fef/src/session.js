import { displayQuery, offlineError, sessionPages } from './offline.js';
import { $, title } from './ui.js';
import { request, signOut, rotate } from './api.js';
import { setupLogin } from './login.js';
import { createSessionWindow } from './session-window.js';
import {
  deviceKey,
  readDevice,
  freshDevice,
  forgetDevice,
  saveDevice,
  canRemember,
  expired,
} from './device.js';

const tabKey = 'jr.tab.v1';
const transient = (e) =>
  e instanceof TypeError || e.name === 'TimeoutError' || e.status >= 500 || e.status === 429;
export function createSession({ clear, restore, readView, display, reconnected }) {
  let active = null,
    role = '',
    timer;
  const resetLogin = setupLogin(verified);
  const gate = $('reconnect');
  gate.oncancel = (e) => e.preventDefault();
  function connection() {
    const status = $('offlineStatus');
    status.hidden = !active?.ready || navigator.onLine;
    status.textContent = status.hidden ? '' :
      'Offline · Zobrazené údaje mohou být zastaralé. Můžeš číst načtené přehledy a upravovat místní koncepty. Odesílání a schvalování je vypnuté.';
  }
  function offlineAccess(s) {
    return s.ready && !s.suspended && s.deadline > Date.now() && !gate.open &&
      (!s.id || (s.window.remainingMs() > 0 && readDevice()?.id === s.id));
  }
  function persist() {
    if (!active?.ready) return;
    const credentials = active.id
      ? { id: active.id }
      : { token: active.token, deadline: active.deadline };
    try {
      sessionStorage.setItem(tabKey, JSON.stringify({ ...credentials, ...readView() }));
    } catch {
      $('storageWarning').hidden = false;
    }
  }
  async function revokeSession(old) {
    try {
      await signOut(old.token);
    } catch (error) {
      // A suspended tab can wake with an expired JWT. End that session only.
      if (!old.id || error.status !== 401) throw error;
      await navigator.locks.request(deviceKey, async () => {
        const renewed = await rotate(old.refresh);
        if (!renewed?.access_token) throw expired();
        await signOut(renewed.access_token);
      });
    }
  }
  function logout(message = '', revoke = true) {
    const old = active;
    active = null;
    old?.pages.clear();
    connection();
    role = '';
    clearTimeout(timer);
    try {
      sessionStorage.removeItem(tabKey);
    } catch {}
    if (old?.id) {
      const stored = readDevice();
      if (stored?.id === old.id) Object.assign(old, stored);
      try {
        forgetDevice(old.id);
      } catch {
        message = 'Úložiště je nedostupné. Vymaž místní data webu.';
      }
    }
    clear();
    gate.close();
    document.body.classList.remove('checking');
    $('tabs').hidden = $('storageWarning').hidden = true;
    $('notice').textContent = '';
    $('logout').textContent = 'Přihlásit se';
    resetLogin(message, !old && !message);
    if (revoke && old?.token)
      revokeSession(old).catch(() => {
        if (!active)
          $('error').textContent =
            'Místní odhlášení proběhlo. Serverové ukončení se nepodařilo potvrdit.';
      });
  }
  $('logout').onclick = $('leave').onclick = () => logout();
  function schedule(s) {
    if (active !== s) return;
    clearTimeout(timer);
    const remaining = s.id ? s.window.remainingMs() : s.deadline - Date.now();
    const next = s.id ? Math.max(1000, s.deadline - Date.now()) : remaining;
    timer = setTimeout(
      () => {
        if (active !== s) return;
        if (!s.id || s.window.remainingMs() <= 0) return logout('Platnost přihlášení vypršela.');
        validate(s);
      },
      Math.max(0, Math.min(next, remaining, 2147483647)),
    );
  }
  async function access(s, rejected) {
    if (active !== s) throw expired();
    if (!s.id) {
      if (s.deadline <= Date.now()) throw expired();
      return s.token;
    }
    if (s.ready && s.window.remainingMs() <= 0) throw expired();
    const current = await freshDevice(s.id, rejected);
    if (active !== s) throw expired();
    Object.assign(s, current);
    return s.token;
  }
  async function rpc(name, args) {
    const s = active;
    if (!s) throw expired();
    const read = displayQuery(name, args);
    if (navigator.onLine && s.recheck && !['my_role', 'session_window'].includes(name)) {
      await s.recheck;
      if (active !== s) throw expired();
      if (gate.open) throw offlineError(read);
    }
    if (!navigator.onLine) {
      if (!s.ready) throw offlineError(false);
      if (!offlineAccess(s)) {
        if (gate.open || s.suspended || (s.id && s.deadline <= Date.now())) throw offlineError(false);
        throw expired();
      }
      if (!read) throw offlineError(false);
      if (name === 'calendar_v3' && s.legacyCalendar)
        throw { status: 404, code: 'PGRST202' };
      return s.pages.read(name, args);
    }
    const token = await access(s);
    if (active !== s) throw expired();
    if (!navigator.onLine) throw offlineError(read);
    const store = read ? s.pages.begin(name, args) : null;
    const invalidate = !read && !['my_role', 'session_window', 'notifications', 'theme',
      'drafts', 'idea_work', 'calendar_status', 'mail_settings', 'mail_options'].includes(name);
    if (invalidate) s.pages.clear();
    try {
      const response = await online(s, token, name, args);
      if (name === 'calendar_v3') s.legacyCalendar = false;
      store?.(response);
      return response;
    } catch (error) {
      if (name === 'calendar_v3' && error.status === 404 && error.code === 'PGRST202')
        s.legacyCalendar = true;
      store?.();
      if ([401, 403].includes(error.status)) s.pages.clear();
      throw error;
    } finally {
      if (invalidate) s.pages.clear();
    }
  }
  async function online(s, token, name, args) {
    let response;
    try {
      response = await request(token, name, args);
    } catch (e) {
      if (active !== s) throw expired();
      // Only retry a request rejected by the gateway before SQL execution.
      if (!s.id || e.status !== 401 || !['PGRST301', 'PGRST303'].includes(e.code)) throw e;
      const renewed = await access(s, token);
      if (!navigator.onLine) throw offlineError(false);
      response = await request(renewed, name, args);
    }
    if (active !== s) throw expired();
    return response;
  }
  function shield() {
    document.body.classList.add('checking');
  }
  async function validate(s) {
    if (!s || active !== s || s.checking) return;
    if (s.ready && (s.id ? s.window.remainingMs() <= 0 : s.deadline <= Date.now()))
      return logout('Platnost přihlášení vypršela.');
    if (!navigator.onLine && offlineAccess(s)) {
      if (!document.hidden) document.body.classList.remove('checking');
      connection();
      schedule(s);
      return;
    }
    const check = s.recovery;
    s.checking = true;
    let resume;
    if (s.ready) s.recheck = new Promise((resolve) => { resume = resolve; });
    clearTimeout(timer);
    $('retry').disabled = true;
    $('netStatus').textContent = 'Chvilku prosím…';
    try {
      if (s.id) {
        if ((await s.window.sync(rpc)) <= 0) throw expired();
      }
      const actual = await rpc('my_role');
      if (!['daniel', 'gabriela'].includes(actual) || (s.expected && s.expected !== actual))
        throw expired();
      if (active !== s) return;
      if (s.ready && role !== title(actual)) throw expired();
      role = title(actual);
      if (!s.ready) {
        await restore(s.view);
        if (active !== s) return;
        s.ready = true;
        display(location.hash === '#plany' || Boolean(s.view?.plans));
        $('logout').textContent = role + ' · Odhlásit';
        $('accessUntil').hidden = !!s.id;
        $('accessUntil').textContent = s.id
          ? ''
          : 'Dočasné přihlášení do ' +
            new Date(s.deadline).toLocaleString('cs-CZ', {
              timeZone: 'Europe/Prague',
              day: 'numeric',
              month: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }) +
            ' · Praha';
        $('tabs').hidden = false;
        persist();
      }
      if (s.id ? s.window.remainingMs() <= 0 : s.deadline <= Date.now()) throw expired();
      s.suspended = false;
      gate.close();
      connection();
      s.failures = 0;
      if (!document.hidden) document.body.classList.remove('checking');
      schedule(s);
      if (check && s.recovery === check && navigator.onLine) {
        s.recovery = null;
        // Never reuse pages loaded under permissions from before the outage.
        s.pages.clear();
        queueMicrotask(() => {
          if (active === s && !s.recovery && navigator.onLine) reconnected?.();
        });
      }
    } catch (error) {
      if (active !== s) return;
      if (!navigator.onLine && transient(error) && offlineAccess(s)) {
        if (!document.hidden) document.body.classList.remove('checking');
        connection();
        schedule(s);
        return;
      }
      if (!transient(error)) return logout('Přihlas se prosím znovu.');
      shield();
      $('netStatus').textContent = 'Spojení se nezdařilo. Po návratu online to zkusíme znovu.';
      if (!gate.open) gate.showModal();
      s.failures = (s.failures || 0) + 1;
      const backoff = Math.min(30000, 700 * 2 ** Math.min(s.failures - 1, 6));
      timer = setTimeout(() => validate(s), backoff);
    } finally {
      s.checking = false;
      s.recheck = null;
      resume?.();
      if (active === s) {
        $('retry').disabled = false;
        if (s.recovery && s.recovery !== check && navigator.onLine)
          queueMicrotask(() => validate(s));
      }
    }
  }
  function begin(data, view, expected) {
    active = { ...data, identity: {}, pages: sessionPages(), view, expected, ready: false, window: createSessionWindow() };
    shield();
    $('login').close();
    return validate(active);
  }
  async function verified(data, name, remember) {
    const record = {
      token: data.access_token,
      deadline: Date.now() + (data.expires_in - 10) * 1000,
    };
    if (remember && data.refresh_token && canRemember()) {
      const device = { ...record, id: crypto.randomUUID(), refresh: data.refresh_token };
      try {
        await navigator.locks.request(deviceKey, () => saveDevice(device));
        return begin(device, null, name);
      } catch {
        /* The browser may have stopped accepting writes. */
      }
    }
    if (remember)
      $('notice').textContent = 'Zařízení se nepodařilo zapamatovat. Přihlášení je dočasné.';
    try {
      sessionStorage.setItem(tabKey, JSON.stringify(record));
    } catch {
      $('storageWarning').hidden = false;
    }
    return begin(record, null, name);
  }
  function start() {
    let view;
    try {
      view = JSON.parse(sessionStorage.getItem(tabKey));
    } catch {}
    const device = readDevice();
    if (device && navigator.locks) return begin(device, view?.id === device.id ? view : null);
    if (view?.token && view.deadline > Date.now())
      return begin({ token: view.token, deadline: view.deadline }, view);
    logout();
  }
  $('retry').onclick = () => validate(active);
  window.addEventListener('storage', (e) => {
    if (active?.id && (e.key === deviceKey || e.key === null) && readDevice()?.id !== active.id)
      logout('Přihlášení v jiné kartě se změnilo.', false);
  });
  window.addEventListener('pagehide', () => {
    persist();
    if (active) {
      // A history entry may outlive logout or a different login in the same tab.
      active.suspended = true;
      active.pages.clear();
      shield();
    }
  });
  window.addEventListener('offline', () => {
    if (active?.ready) active.recovery = {};
    connection();
  });
  window.addEventListener('online', () => {
    connection();
    if (gate.open || active?.ready) validate(active);
  });
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || !active) return;
    if (!active.id) {
      let saved;
      try { saved = JSON.parse(sessionStorage.getItem(tabKey)); } catch {}
      if (saved?.token !== active.token) return logout('Přihlas se prosím znovu.', false);
    }
    validate(active);
  });
  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) {
      persist();
      shield();
    } else validate(active);
  });
  return {
    start,
    logout,
    rpc,
    get role() {
      return role;
    },
    get busy() {
      return !!active?.checking;
    },
    get current() {
      return active?.identity ?? null;
    },
  };
}
