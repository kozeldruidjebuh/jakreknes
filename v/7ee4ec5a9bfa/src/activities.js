import { $, safe } from './ui.js';

export function activityChoices(items, selected, name) {
  if (!items.length)
    return '<p>V katalogu teď není žádná aktivní položka. Zapni ji v nastavení.</p>';
  return (
    '<div class="options activityChoices">' +
    items
      .map(
        (item) =>
          '<label><input type="checkbox" name="' +
          name +
          '" value="' +
          safe(item.id) +
          '"' +
          (selected.includes(item.id) ? ' checked' : '') +
          '><span>' +
          safe(item.label) +
          '</span></label>',
      )
      .join('') +
    '</div>'
  );
}

export function setupActivities(auth, calendar) {
  const dialog = $('activities'),
    body = $('activityBody'),
    status = $('activityStatus');
  let state,
    shared = false,
    busy = false,
    serial = 0;
  function show() {
    body.innerHTML =
      '<div class="activityTabs"><button data-mode="personal" aria-pressed="' +
      !shared +
      '">Moje předvolby</button><button data-mode="shared" aria-pressed="' +
      shared +
      '">Společný katalog</button></div>';
    if (!shared) {
      body.insertAdjacentHTML(
        'beforeend',
        '<p>Co má být předem vybrané, když nabízíš volno? U každého termínu můžeš výběr změnit.</p><form id="defaults">' +
          activityChoices(
            state.items.filter((i) => i.active),
            state.defaults,
            'default',
          ) +
          '<button class="primary">Uložit předvolby</button></form>',
      );
      return;
    }
    body.insertAdjacentHTML(
      'beforeend',
      '<p>Změny platí pro vás oba. Starší nabídky a rezervace zůstanou stejné.</p>' +
        '<button data-new class="primary">＋ Přidat aktivitu</button>' +
        state.items
          .map(
            (i) =>
              '<button class="activityRow" data-edit="' +
              safe(i.id) +
              '"><span>' +
              safe(i.label) +
              (i.custom ? '<small>Vlastní text při rezervaci</small>' : '') +
              '</span><small>' +
              (i.active ? 'Aktivní' : 'Vypnuto') +
              '　›</small></button>',
          )
          .join(''),
    );
  }
  function editor(item) {
    body.innerHTML =
      '<form id="editActivity"><h3>' +
      (item ? 'Upravit aktivitu' : 'Nová aktivita') +
      '</h3>' +
      '<label for="activityName">Název</label><input id="activityName" name="label" required maxlength="60" value="' +
      safe(item?.label) +
      '">' +
      (item?.custom ? '<p>Možnost zadat vlastní text zůstane i po změně názvu.</p>' : '') +
      '<label class="enabledActivity"><input type="checkbox" name="active" ' +
      (item?.active === false ? '' : 'checked') +
      '>Nabízet u nových termínů</label>' +
      '<p>Vypnutí odebere aktivitu i z předvoleb vás obou.</p><div class="row"><button type="button" data-cancel>Zpět</button><button class="primary">Uložit</button></div></form>';
    if (item) $('editActivity').dataset.id = item.id;
    $('activityName').focus();
  }
  async function send(action, extra = {}) {
    if (busy || !auth.current) return;
    const token = ++serial;
    busy = body.inert = true;
    $('reloadActivities').hidden = true;
    status.textContent = action === 'read' ? 'Načítám…' : 'Ukládám…';
    try {
      const data = await auth.rpc('activities', {
        p_action: action,
        ...(state ? { p_version: state.version } : {}),
        ...extra,
      });
      if (token !== serial) return;
      state = data;
      calendar.updateCatalog(data);
      show();
      status.textContent = action === 'read' ? '' : 'Uloženo.';
    } catch (error) {
      if (token !== serial) return;
      if (error.status === 401) return auth.logout();
      status.textContent = error.reason || 'Stav nelze ověřit. Načti aktivity znovu.';
      $('reloadActivities').hidden = false;
    } finally {
      if (token === serial) {
        busy = body.inert = false;
        if (status.textContent) status.scrollIntoView({ block: 'nearest' });
      }
    }
  }
  body.onclick = (e) => {
    const button = e.target.closest('button');
    if (!button || busy) return;
    status.textContent = '';
    if (button.dataset.mode) {
      const next = button.dataset.mode === 'shared';
      if (next === shared) return;
      shared = next;
      show();
      body.querySelector('[aria-pressed=true]').focus();
    } else if (button.hasAttribute('data-new')) editor();
    else if (button.dataset.edit) editor(state.items.find((i) => i.id === button.dataset.edit));
    else if (button.hasAttribute('data-cancel')) show();
  };
  body.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target,
      data = new FormData(form);
    if (form.id === 'defaults')
      return send('defaults', { p_ids: data.getAll('default'), p_revision: state.revision });
    const id = form.dataset.id;
    send(id ? 'edit' : 'add', {
      p_id: id || null,
      p_label: data.get('label').trim(),
      p_active: data.has('active'),
    });
  };
  $('openActivities').onclick = () => {
    $('preferences').close();
    dialog.showModal();
    send('read');
  };
  function clear() {
    serial++;
    state = null;
    busy = shared = body.inert = false;
    body.replaceChildren();
    status.textContent = '';
    $('reloadActivities').hidden = true;
    dialog.close();
  }
  $('reloadActivities').onclick = () => send('read');
  $('closeActivities').onclick = () => {
    if (!busy) clear();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    if (!busy) clear();
  };
  return clear;
}
