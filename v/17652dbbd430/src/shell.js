import { attachSheet, phoneLayout } from './sheet.js';
import { $ } from './ui.js';

export function setupShell(auth, bell) {
  // Keep the last row reachable with large text, rotation and browser insets.
  const tabs = $('tabs');
  const mobile = matchMedia(phoneLayout);
  function measureTabs() {
    const height = tabs.offsetHeight;
    if (mobile.matches && height)
      document.documentElement.style.setProperty('--tabs-height', height + 'px');
    else document.documentElement.style.removeProperty('--tabs-height');
  }
  if (window.ResizeObserver) new ResizeObserver(measureTabs).observe(tabs);
  mobile.addEventListener('change', measureTabs);
  const panel = $('preferences');
  const resetSheet = attachSheet(panel, null, { persistent: true });
  const appearance = $('appearance');
  function openSettings(showThemes = false) {
    $('emailPrefs').hidden = $('bell').hidden;
    $('space').open = false;
    appearance.open = showThemes;
    resetSheet();
    panel.showModal();
    panel.scrollTop = 0;
  }
  const controls = [...document.querySelectorAll('button[data-theme]')];
  let revision = 0,
    local = false;
  const valid = (value) => ['light', 'nature', 'dark'].includes(value);
  function paint(value) {
    document.body.dataset.theme = value;
    $('themeName').textContent = { light: 'Světlý', nature: 'Přírodní', dark: 'Tmavý' }[value];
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
        if (value && !panel.open) openSettings(true);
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
  $('settings').onclick = () => openSettings();
  $('closePrefs').onclick = () => panel.close();
  $('emailPrefs').onclick = () => {
    panel.close();
    bell.preferences();
  };
  return {
    load() {
      $('profileName').textContent = auth.role;
      $('profileInitial').textContent = $('avatar').textContent = auth.role.slice(0, 1).toUpperCase();
      $('settings').title = auth.role + ' · Nastavení';
      return theme();
    },
    clear() {
      $('profileName').textContent = $('profileInitial').textContent = $('avatar').textContent = '';
      $('accessUntil').hidden = $('proposal').hidden = true;
      $('accessUntil').textContent = '';
      $('settings').title = 'Nastavení';
      revision++;
      local = false;
      panel.close();
      paint('light');
      $('themeStatus').textContent = '';
    },
  };
}
