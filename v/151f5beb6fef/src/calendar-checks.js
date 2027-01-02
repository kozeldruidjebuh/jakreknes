import { recovery } from './idea-recovery.js';

const labels = {
  offer: 'Nabídka', booking: 'Rezervace', series: 'Návrh série',
  merge: 'Návrh sloučení', replacement: 'Návrh alternativy',
};

export function checkMarker(name, args) {
  const kind = name === 'offer_once' ? 'offer'
    : ['calendar_once', 'series_collision_once'].includes(name) ? args.p_kind
    : name === 'collision_once' ? (args.p_mode === 'alternative' ? 'replacement' : 'merge')
    : null;
  if (!kind) return null;
  const { p_draft, p_expected, p_request } = args;
  return { token: p_request + '/' + p_expected, time: Date.now(),
    query: { p_draft, p_expected, p_request, p_kind: kind } };
}

export function checkText(kind, status) {
  if (status === 'recorded') {
    if (kind === 'booking') return 'Rezervace byla potvrzena.';
    if (kind === 'offer') return 'Nabídka byla uložena.';
    return 'Návrh byl odeslán ke schválení. Aktuální stav najdeš v kalendáři.';
  }
  if (status === 'open') return 'Koncept je zatím otevřený. Před dalším odesláním znovu ověř stav.';
  if (status === 'changed') return 'Verze konceptu se změnila. Zkontroluj kalendář a Moje koncepty.';
  if (status === 'unknown') return 'Chybí potvrzení zápisu. Zkontroluj kalendář a Moje koncepty.';
  return 'Výsledek se nepodařilo načíst. Ověř ho znovu po připojení.';
}

export function calendarChecks(auth, host) {
  let generation = 0;
  function clear() {
    generation++;
    host.replaceChildren();
    host.hidden = true;
  }
  // Persist the lookup key before dispatch. The original submit payload never goes into this store.
  async function rpc(name, args) {
    const marker = checkMarker(name, args);
    if (!marker) return auth.rpc(name, args);
    const identity = auth.current;
    let checks, first;
    try {
      checks = (await recovery(auth)).checks;
      first = await checks.add(marker);
    } catch {
      checks = null;
    }
    if (!identity || auth.current !== identity) throw { status: 401 };
    const remove = async () => {
      if (!checks) return;
      try {
        await checks.remove(marker.token);
        if (identity === auth.current && !host.hidden) await refresh();
      } catch { /* A later read can still verify the original receipt. */ }
    };
    let result;
    try {
      result = await auth.rpc(name, args);
    } catch (error) {
      // A rejected retry says nothing about an earlier attempt with a lost response.
      if (error?.status >= 400 && error.status < 500 && error.status !== 408) {
        if (first) await remove();
      }
      else if (!checks && identity === auth.current) {
        host.textContent = 'Výsledek nelze v tomto zařízení uchovat. Před zavřením ověř odeslání.';
        host.hidden = false;
      }
      throw error;
    }
    if (name === 'offer_once' ? typeof result === 'string' && result
      : name === 'calendar_once' ? result?.id : result?.state) await remove();
    return result;
  }

  async function refresh() {
    clear();
    const identity = auth.current;
    const pass = generation;
    const live = () => auth.current === identity && generation === pass;
    if (!identity) return;
    let checks, rows;
    try {
      if (!Object.keys(localStorage).some(k => k.startsWith('jr.check.'))) return;
      checks = (await recovery(auth)).checks;
      rows = await checks.list();
    } catch {
      if (live()) {
        host.hidden = false;
        host.textContent = 'Kontrola odeslání není dostupná. Po připojení obnov stránku.';
      }
      return;
    }
    if (!live() || !rows.length) return;
    host.hidden = false;
    const heading = document.createElement('strong');
    heading.textContent = 'Kontrola odeslání';
    host.append(heading);
    const reload = document.createElement('button');
    reload.textContent = 'Ověřit znovu';
    reload.onclick = refresh;
    host.append(reload);
    for (const { query, time, token } of rows) {
      if (!live()) return;
      const item = document.createElement('article');
      const text = document.createElement('p');
      item.append(labels[query.p_kind] + ' · ' + new Date(time).toLocaleString('cs-CZ'), text);
      text.textContent = 'Ověřuji…';
      host.append(item);
      let result;
      if (navigator.onLine) {
        try { result = await auth.rpc('calendar_status', query); }
        catch { /* Keep the marker during an outage. */ }
      }
      if (!live()) return;
      text.textContent = checkText(query.p_kind, result?.status);
      const dismiss = document.createElement('button');
      dismiss.textContent = 'Skrýt zprávu';
      dismiss.onclick = async () => {
        if (!live()) return;
        if (result?.status !== 'recorded' &&
          !confirm('Ukončit kontrolu na tomto zařízení? Koncept i kalendář zůstanou beze změny.')) return;
        try {
          await checks.remove(token);
          if (live()) await refresh();
        } catch { text.textContent = 'Zprávu se nepodařilo skrýt.'; }
      };
      item.append(dismiss);
    }
  }
  window.addEventListener('online', () => { if (!host.hidden) refresh(); });
  return { auth: Object.assign(Object.create(auth), { rpc }), clear, refresh };
}
