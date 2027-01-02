import { scenes, sceneKey } from './tree-scenes.js';
import { iconSvg } from './icon-picker.js';
import { mark } from './marks.js';

export function appearance(panel, initial) {
  const box = document.createElement('div');
  box.className = 'ta-picker gm-rpg';
  box.innerHTML =
    '<input type="hidden" name="wallpaper"><div class="ta-options" role="group" aria-label="Tapeta">' +
    Object.entries(scenes)
      .map(
        ([id, name]) =>
          '<button type="button" class="gm-rpg" data-scene="' +
          id +
          '" aria-label="' +
          name +
          '" title="' +
          name +
          '">' +
          mark('yes') +
          '</button>',
      )
      .join('') +
    '</div><strong aria-live="polite"></strong><div class="ta-preview" aria-hidden="true"><i>' +
    iconSvg('flag') +
    '</i><i>' +
    iconSvg('mountains') +
    '</i><i>' +
    mark('locked') +
    '</i></div>';
  panel.append(box);
  const input = box.querySelector('input');
  function choose(key) {
    box.dataset.scene = input.value = sceneKey(key);
    box.querySelector('strong').textContent = scenes[input.value];
    for (const b of box.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.scene === input.value));
  }
  choose(initial);
  box.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    choose(b.dataset.scene);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return input;
}

export function editAppearance(root, tree, auth, reload) {
  if (!tree.editable || !Number.isSafeInteger(tree.wallpaperRev)) return;
  const trigger = document.createElement('button');
  trigger.textContent = 'Vzhled';
  trigger.dataset.appearance = '';
  root.querySelector('.ge-tools').prepend(trigger);
  trigger.onclick = () => {
    trigger.closest('dialog').close();
    const dlg = document.createElement('dialog');
    dlg.className = 'tr-sheet jr-sheet ta-dialog';
    dlg.setAttribute('aria-label', 'Vzhled stromu');
    dlg.innerHTML = '<h3>Vzhled stromu</h3>';
    root.append(dlg);
    const input = appearance(dlg, tree.wallpaper);
    dlg.insertAdjacentHTML(
      'beforeend',
      '<p role="alert"></p><div class="ta-actions"><button>Zrušit</button><button class="wf-primary">Uložit vzhled</button></div>',
    );
    dlg.onclose = () => dlg.remove();
    dlg.querySelector('.ta-actions button').onclick = () => dlg.close();
    let pending = false;
    dlg.oncancel = (e) => {
      if (pending) e.preventDefault();
    };
    dlg.querySelector('.wf-primary').onclick = async () => {
      if (pending) return;
      if (input.value === tree.wallpaper) return dlg.close();
      pending = dlg.inert = true;
      try {
        const result = await auth.rpc('tree_wallpaper', {
          p_tree: tree.id,
          p_expected: tree.wallpaperRev,
          p_scene: input.value,
        });
        if (result?.id !== tree.id || result.wallpaper !== input.value) throw Error();
        if (!dlg.isConnected) return;
        dlg.close();
        if (!root.hidden) reload();
      } catch (e) {
        dlg.querySelector('p').textContent = e.reason || 'Uložení se nepodařilo ověřit. Obnov strom.';
      } finally {
        pending = dlg.inert = false;
      }
    };
    dlg.showModal();
  };
}

export function goalTiles(select) {
  if (!select) return;
  const label = select.closest('label');
  const group = document.createElement('div');
  group.className = 'ib-options ta-tiles';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label.firstChild.textContent);
  label.after(group);
  select.hidden = true;
  for (const option of select.options) {
    if (!option.value) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = option.textContent;
    button.dataset.value = option.value;
    button.onclick = (e) => {
      e.preventDefault();
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      select.dispatchEvent(new Event('input', { bubbles: true }));
    };
    group.append(button);
  }
  function sync() {
    [...group.children].forEach((b) =>
      b.setAttribute('aria-pressed', String(select.value === b.dataset.value)),
    );
  }
  select.addEventListener('change', sync);
  sync();
}
