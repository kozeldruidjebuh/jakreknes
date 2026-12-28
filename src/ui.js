const $ = (id) => document.getElementById(id);
const title = (s) => s[0].toUpperCase() + s.slice(1);
const escapeText = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const plain = (t) => t.toLocaleLowerCase('cs').normalize('NFD').replace(/\p{M}/gu, '');
const safe = (v) =>
  escapeText(String(v ?? ''))
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export { $, title, escapeText, plain, safe };

export function showPage(tab) {
  const pages = {
    showCal: ['Kalendář', document.querySelector('main')],
    showPlans: ['Nápady', $('board')],
    showTasks: ['Úkoly', $('taskBoard')],
    showGifts: ['Dárky', $('giftBoard')],
    showGoals: ['Úspěchy', $('goalBoard')],
  };
  for (const [id, [name, pane]] of Object.entries(pages)) {
    const active = id === tab;
    if (id === 'showPlans' && !active && !pane.hidden) pane.dispatchEvent(new Event('leaveplans'));
    if (id === 'showGifts' && !active && !pane.hidden) pane.dispatchEvent(new Event('leavegifts'));
    pane.hidden = !active;
    $(id).classList.toggle('chosen', active);
    if (active) {
      $(id).setAttribute('aria-current', 'page');
      $('pageTitle').textContent = name;
      document.title = document.querySelector('.brand').textContent.trim() + ' · ' + name;
    } else $(id).removeAttribute('aria-current');
  }
}
