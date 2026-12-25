const $ = (id) => document.getElementById(id);
const title = (s) => s[0].toUpperCase() + s.slice(1);
const escapeText = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const plain = (t) => t.toLocaleLowerCase('cs').normalize('NFD').replace(/\p{M}/gu, '');
const safe = (v) =>
  escapeText(String(v ?? ''))
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export { $, title, escapeText, plain, safe };
