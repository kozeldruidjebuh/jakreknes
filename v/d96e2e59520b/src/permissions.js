import { $ } from './ui.js';

const original = [false, true, true, false];
const reciprocal = [true, true, true, true];
const labels = ['Daniel nabízí', 'Daniel rezervuje', 'Gabriela nabízí', 'Gabriela rezervuje'];
const same = (a, b) => a.every((value, i) => value === b[i]);

// Only an absent RPC means that this deployment still uses the original API.
export async function loadCalendar(rpc, span) {
  try {
    return await rpc('calendar_v3', span);
  } catch (error) {
    if (error.status !== 404 || error.code !== 'PGRST202') throw error;
    return { slots: await rpc('calendar_v2', span), rights: null };
  }
}

export function capabilities(role, rights) {
  const flags = rights?.flags ?? original;
  const offset = role === 'Daniel' ? 0 : 2;
  $('permissions').hidden = !rights;
  $('proposal').hidden = !rights?.pending;
  $('rightsLabel').textContent = rights?.pending ? 'Oprávnění · návrh' : 'Oprávnění';
  return { offer: flags[offset], book: flags[offset + 1] };
}

export function setupPermissions(auth, refresh) {
  const dialog = $('rights');
  const content = $('rightsContent');
  const message = $('rightsMessage');
  let serial = 0;
  let version;
  let busy = false;
  function show(state) {
    version = state.version;
    const { flags, pending, mine } = state;
    const rows = labels.map(
      (label, i) =>
        '<tr><th scope="row">' +
        label +
        '</th><td>' +
        (flags[i] ? 'Ano' : 'Ne') +
        '</td><td>' +
        (pending
          ? pending[i]
            ? 'Ano'
            : 'Ne'
          : '<input type="checkbox" aria-label="' + label + '">') +
        '</td></tr>',
    );
    content.innerHTML =
      (pending
        ? '<p>' + (mine ? 'Návrh čeká na druhého.' : 'Druhý člen páru navrhuje změnu.') + '</p>'
        : '<select aria-label="Režim"><option>Gabriela nabízí, Daniel rezervuje</option><option>Oba nabízejí i rezervují</option><option>Vlastní</option></select>') +
      '<table><thead><tr><th>Oprávnění</th><th>Platí</th><th>Návrh</th></tr></thead><tbody>' +
      rows.join('') +
      '</tbody></table>' +
      (pending
        ? mine
          ? '<button data-op="withdraw">Stáhnout návrh</button>'
          : '<button data-op="decline">Odmítnout</button><button class="primary" data-op="accept">Přijmout návrh</button>'
        : '<button class="primary" data-op="propose">Odeslat návrh</button>');
    if (pending) return;
    const inputs = [...content.querySelectorAll('input')];
    const mode = content.querySelector('select');
    function sync() {
      const values = inputs.map((i) => i.checked);
      mode.selectedIndex = same(values, original) ? 0 : same(values, reciprocal) ? 1 : 2;
      content.querySelector('button').disabled = same(values, flags);
    }
    function fill(values) {
      inputs.forEach((box, i) => (box.checked = values[i]));
      sync();
    }
    fill(flags);
    inputs.forEach((box) => (box.onchange = sync));
    mode.onchange = () => {
      if (mode.selectedIndex < 2) fill(mode.selectedIndex ? reciprocal : original);
      else inputs[0].focus();
    };
  }
  async function send(action) {
    if (busy || !auth.current) return;
    const active = auth.current,
      request = ++serial;
    const args = { p_action: action };
    if (action !== 'read') args.p_version = version;
    if (action === 'propose')
      args.p_flags = [...content.querySelectorAll('input')].map((box) => box.checked);
    busy = true;
    content.inert = true;
    message.textContent = action === 'read' ? 'Načítám…' : 'Ukládám…';
    try {
      const data = await auth.rpc('permissions', args);
      if (active !== auth.current || request !== serial) return;
      show(data);
      message.textContent = {
        read: '',
        accept: 'Změna platí.',
        decline: 'Návrh odmítnut.',
        withdraw: 'Návrh stažen.',
        propose: 'Návrh odeslán.',
      }[action];
      if (action !== 'read') await refresh();
    } catch (error) {
      if (active !== auth.current || request !== serial) return;
      if (error.status === 401) return auth.logout();
      content.innerHTML = '<button data-op="read">Obnovit nastavení</button>';
      message.textContent = error.reason || 'Stav nelze ověřit. Obnov nastavení.';
    } finally {
      if (request === serial) {
        busy = false;
        content.inert = false;
      }
    }
  }
  content.onclick = (e) => {
    if (e.target.dataset.op) send(e.target.dataset.op);
  };
  $('permissions').onclick = () => {
    $('preferences').close();
    dialog.showModal();
    send('read');
  };
  function clear() {
    serial++;
    busy = false;
    dialog.close();
    content.replaceChildren();
    message.textContent = '';
  }
  $('closeRights').onclick = () => dialog.close();
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.onclose = () => {
    if (!busy) content.replaceChildren();
  };
  return clear;
}
