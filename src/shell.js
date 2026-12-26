import { $ } from './ui.js';

export function setupShell(auth, bell) {
  const panel = $('preferences');
  const controls = [...document.querySelectorAll('button[data-theme]')];
  let revision = 0,
    local = false;
  const valid = (value) => ['light', 'nature', 'dark'].includes(value);
  function paint(value) {
    document.body.dataset.theme = value;
    controls.forEach((button) =>
      button.setAttribute('aria-pressed', String(button.dataset.theme === value)),
    );
  }
  async function theme(value) {
    const key = 'jr.theme.' + auth.role.toLowerCase();
    const id = ++revision;
    const message = $('themeStatus');
    message.textContent = value ? 'Ukládám…' : '';
    if (value) paint(value);
    try {
      if (!local) {
        const result = await auth.rpc('theme', value ? { p_theme: value } : {});
        if (id !== revision) return;
        if (!valid(result)) throw new TypeError();
        paint(result);
        message.textContent = value ? 'Motiv uložen.' : '';
        return;
      }
    } catch (error) {
      if (id !== revision) return;
      if (error.status === 401) return auth.logout();
      if (error.status !== 404 || error.code !== 'PGRST202') {
        message.textContent = value
          ? 'Uložení se nepodařilo. Motiv platí jen do odhlášení.'
          : 'Motiv se nepodařilo načíst.';
        if (value && !panel.open) panel.showModal();
        return;
      }
      local = true;
    }
    try {
      if (value) localStorage.setItem(key, value);
      const saved = localStorage.getItem(key);
      paint(valid(saved) ? saved : 'light');
      message.textContent = 'Motiv se ukládá jen v tomto prohlížeči.';
    } catch {
      message.textContent = 'Motiv platí jen do odhlášení.';
    }
  }
  controls.forEach(
    (button) =>
      (button.onclick = async () => {
        if (!auth.current || button.hasAttribute('aria-disabled')) return;
        controls.forEach((b) => b.setAttribute('aria-disabled', 'true'));
        try {
          await theme(button.dataset.theme);
        } finally {
          controls.forEach((b) => b.removeAttribute('aria-disabled'));
        }
      }),
  );
  $('settings').onclick = () => {
    $('emailPrefs').hidden = $('bell').hidden;
    panel.showModal();
  };
  $('closePrefs').onclick = () => panel.close();
  $('emailPrefs').onclick = () => {
    panel.close();
    bell.preferences();
  };
  return {
    load: () => theme(),
    clear() {
      revision++;
      local = false;
      panel.close();
      paint('light');
      $('themeStatus').textContent = '';
    },
  };
}
