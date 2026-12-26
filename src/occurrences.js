import { participation } from './goal-play.js';
import { safe } from './ui.js';
import { button, readIdea } from './idea-fields.js';

const labels = {
  planned: 'Jak to proběhlo?',
  pending: 'Čeká na potvrzení',
  verified: 'Uskutečněno',
  missed: 'Neproběhlo',
  cancelled: 'Zrušeno',
};
export function occurrenceLabel(value) {
  return value.status === 'pending' ? 'Zkontrolovat průběh' : labels[value.status];
}
export function signature(row, choice, request = crypto.randomUUID()) {
  const confirm = choice === undefined;
  if (
    !row.ready ||
    !['pending', 'planned'].includes(row.status) ||
    (confirm && (row.status !== 'pending' || row.mine || !row.other))
  )
    throw { reason: 'Otevři aktuální záznam.' };
  const { selected, note } = confirm ? row : choice;
  if (
    !Array.isArray(selected) ||
    selected.some((key) => !row.options.some((x) => x.key === key)) ||
    new Set(selected).size !== selected.length ||
    typeof note !== 'string'
  )
    throw { reason: 'Zkontroluj výběr.' };
  if (!confirm && choice.missed !== (selected.length === 0))
    throw { reason: 'Označ skutečné aktivity, nebo zvol, že se termín nekonal.' };
  return {
    p_action: confirm ? 'confirm' : 'report',
    p_data: {
      id: row.id,
      rev: row.rev,
      request,
      signed: true,
      selected: [...selected],
      note: confirm ? note : note.trim(),
      missed: selected.length === 0,
    },
  };
}
const stamp = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  dateStyle: 'medium',
  timeStyle: 'short',
});
export async function showOccurrence({ auth, modal, run, definition, changed }, id, focus) {
  const body = modal('Průběh termínu'),
    dialog = body.closest('dialog');
  body.textContent = 'Načítám…';
  await run(dialog, async () => {
    let row = await auth.rpc('occurrence', { p_action: 'read', p_data: { id } });
    if (!body.isConnected) return;
    const rendered = await Promise.all(
      row.options.map(async (x) =>
        x.body ? readIdea(x.body, await definition(x.body), false) : safe(x.label),
      ),
    );
    if (!body.isConnected) return;
    const entries = row.options.map((x, i) => ({ key: x.key, html: rendered[i] }));
    const head = `<small>${stamp.formatRange(new Date(row.start), new Date(row.end))} · Praha</small><p>${safe(row.place)}</p>`;
    async function send(choice) {
      const result = await auth.rpc('occurrence', signature(row, choice));
      if (!body.isConnected) return;
      row = result;
      draw();
      changed(row);
    }
    function draw(edit = false) {
      const pending = row.status === 'pending',
        initial = row.status === 'planned';
      const selected = entries.filter((x) => row.selected.includes(x.key));
      const state = initial
        ? 'Co se skutečně uskutečnilo?'
        : pending
          ? row.mine
            ? 'Čeká na druhého'
            : 'Čeká na tvoje potvrzení'
          : labels[row.status];
      body.innerHTML = head + `<h3>${state}</h3>`;
      if (!row.ready || row.status === 'cancelled') {
        body.insertAdjacentHTML(
          'beforeend',
          '<p>Průběh lze potvrdit až po skončení platného termínu.</p>',
        );
        return;
      }
      if (initial || edit) {
        body.insertAdjacentHTML(
          'beforeend',
          '<p>Vyber jen to, co proběhlo. Druhý potvrdí stejný výběr i poznámku.</p><form class="oc-form">' +
            entries
              .map(
                (x, i) =>
                  `<div class="oc-option"><label><input type="checkbox" name="performed" value="${i}" ${row.selected.includes(x.key) ? 'checked' : ''}> ${safe(row.options[i].label)}</label>${row.options[i].body ? x.html : ''}</div>`,
              )
              .join('') +
            '<label class="oc-miss"><input type="checkbox" name="missed"> Termín se nekonal</label>' +
            `<label>Společná poznámka<textarea maxlength="1000" rows="2" name="note">${safe(row.note)}</textarea></label>` +
            '<button class="primary" type="submit">Potvrdit a poslat druhému</button>' +
            (edit ? button('back', 'Zpět') : '') +
            '</form>',
        );
        const form = body.querySelector('form');
        const missed = form.elements.missed;
        missed.onchange = () =>
          form.querySelectorAll('[name=performed]').forEach((x) => {
            x.disabled = missed.checked;
            if (missed.checked) x.checked = false;
          });
        form.onsubmit = (e) => {
          e.preventDefault();
          const data = new FormData(form);
          run(dialog, () =>
            send({
              selected: data.getAll('performed').map((i) => entries[i].key),
              note: data.get('note'),
              missed: missed.checked,
            }),
          );
        };
      } else {
        body.insertAdjacentHTML(
          'beforeend',
          '<div class="oc-checks"><span>' +
            (row.mine ? '✓' : '○') +
            ' Já</span><span>' +
            (row.other ? '✓' : '○') +
            ' Druhý</span></div>' +
            (selected.length
              ? '<h4>Potvrzovaný obsah</h4>' +
                selected.map((x) => '<div class="oc-option">' + x.html + '</div>').join('')
              : '<p>Termín se nekonal. Žádná aktivita se nezapočítá.</p>') +
            (row.note ? '<p class="oc-note">' + safe(row.note) + '</p>' : '') +
            (pending
              ? (!row.mine && row.other ? button('confirm', 'Potvrdit stejný průběh', true) : '') +
                button('change', 'Navrhnout opravu')
              : '<p>Oba jste potvrdili stejnou verzi.</p>'),
        );
      }
      if (row.status === 'verified') participation(body, auth, row, changed, focus);
      body.onclick = (e) => {
        const key = e.target.closest('[data-do]')?.dataset.do;
        if (key === 'confirm') run(dialog, () => send());
        if (key === 'change') draw(true);
        if (key === 'back') draw();
      };
      dialog.scrollTop = 0;
    }
    draw();
  });
}
