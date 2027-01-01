import { safe } from './ui.js';
import { wall, utc } from './time.js';

const local = (t) => wall(t).replace(' ', 'T');
const stamp = (t) => {
  const [date, time] = wall(t).split(' ');
  return date.split('-').reverse().join('.') + ' ' + time;
};
const button = (key, label, style = '') =>
  `<button type="button" class="${style}" data-change="${key}">${label}</button>`;
function summary(d) {
  return (
    `<p><b>${stamp(d.start)} – ${wall(d.start).slice(0, 10) === wall(d.end).slice(0, 10) ? wall(d.end).slice(11) : stamp(d.end)}</b><br>${safe(d.activities.map((x) => (x === 'Jiné' ? d.custom : x)).join(' · '))} · ${safe(d.place === 'Jiné' ? d.where : d.place)}</p>` +
    d.ideas
      .map((x) => `<button type="button" data-body="${safe(x.id)}">${safe(x.title)} ↗</button>`)
      .join('')
  );
}
export function changePanel(c, canOffer) {
  if (!c) return '';
  let html = '';
  if (c.state === 'cancelled') {
    const attention = !c.mine && !c.ack;
    const request = c.restore === 'requested';
    html =
      `<h3>Zrušeno · čas už neblokuje</h3>${summary(c.body)}` +
      `<button type="button" data-export="${safe(c.id)}">Stáhnout zrušení (.ics)</button><small>Ruční import nemusí původní termín odstranit.</small>` +
      (attention ? button('ack', 'Beru zrušení na vědomí', 'primary') : '') +
      (request
        ? `<p>${c.owner ? 'Můžeš obnovit svou původní nabídku.' : 'Obnovení čeká na autora nabídky.'} Aktivity k obnovení · ${safe(c.allowed.map((v) => (v === 'Jiné' ? c.other : v)).join(', '))}</p>` +
          (c.owner
            ? (canOffer
                ? button('restore', 'Znovu nabídnout čas')
                : '<p>Chybí oprávnění nabízet.</p>') + button('refuse', 'Neobnovovat')
            : '')
        : c.restore === 'restored'
          ? '<p>Čas byl znovu nabídnut.</p>'
          : c.restore === 'refused'
            ? '<p>Obnovení bylo odmítnuto.</p>'
            : '');
    if (!attention && !(request && c.owner))
      html = '<details><summary>Historie · zrušená rezervace</summary>' + html + '</details>';
  } else {
    if (Date.parse(c.body.end) <= Date.now()) return '';
    if (c.proposal)
      html =
        `<div class="change-preview"><h3>Návrh změny</h3><b>Stále platí</b>${summary(c.body)}<b>Navrženo</b>${summary(c.proposal)}<p>Nový čas zatím není blokovaný. Při přijetí přestanou platit celé kolidující nabídky.</p>` +
        (c.merge
          ? `<button type="button" data-merge-slot="${safe(c.id)}">Zkontrolovat sloučení</button>`
          : c.mine
            ? button('withdraw', 'Stáhnout návrh')
            : button('accept', 'Přijmout změnu', 'primary') +
              button('decline', 'Odmítnout změnu')) +
        '</div>';
    if (!c.proposal || (c.mine && !c.merge))
      html += button('edit', c.proposal ? 'Upravit návrh' : c.body.activities.length ? 'Navrhnout změnu' : 'Doplnit plán');
    html +=
      '<details><summary>Zrušit rezervaci</summary><p>Čas se uvolní ihned. Druhý dostane oznámení.</p>' +
      button('cancel', 'Zrušit bez obnovení', 'danger') +
      (!c.owner || canOffer
        ? button(
            'reoffer',
            c.owner ? 'Zrušit a znovu nabídnout' : 'Zrušit a požádat o obnovení',
            'danger',
          )
        : '') +
      '</details><div data-editor></div>';
  }
  return `<section class="booking-actions ${c.state === 'cancelled' ? 'cancel-history' : ''}" data-booking="${safe(c.id)}">${html}<p role="alert"></p></section>`;
}
export function changeData(data, ideas) {
  const instant = (key) => utc(...data.get(key).split('T'));
  const start = instant('start'),
    end = instant('end');
  if (start >= end) throw { reason: 'Konec musí být později než začátek.' };
  const activities = data.getAll('activities');
  if (!activities.length) throw { reason: 'Vyber alespoň jednu aktivitu.' };
  return {
    start,
    end,
    activities,
    custom: data.get('custom'),
    place: data.get('place'),
    where: data.get('where'),
    ideas: ideas.map(({ id, version }) => ({ id, version })),
  };
}
function editor(root, c, browser, submit) {
  const d = c.proposal || c.body;
  let ideas = [...d.ideas];
  root.innerHTML = `<form class="change-editor"><h3>Stále platí</h3>${summary(c.body)}<h3>Nový návrh · Praha</h3>
 <label>Od<input type="datetime-local" required step="900" name="start" value="${local(d.start)}"></label>
 <label>Do<input type="datetime-local" required step="900" name="end" value="${local(d.end)}"></label>
 <fieldset><legend>Aktivity</legend>${c.allowed.map((x) => `<label><input type="checkbox" name="activities" value="${safe(x)}" ${d.activities.includes(x) ? 'checked' : ''}>${safe(x === 'Jiné' ? c.other : x)}</label>`).join('')}</fieldset>
 <input aria-label="Vlastní aktivita" placeholder="Vlastní aktivita" name="custom" maxlength="150" value="${safe(d.custom)}">
 <label>Místo<select name="place">${['Vršovice', 'Braník', 'Jiné'].map((x) => `<option ${d.place === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
 <input aria-label="Vlastní místo" placeholder="Vlastní místo" name="where" maxlength="150" value="${safe(d.where)}">
 <h3>Připojené nápady</h3><div data-items></div>${button('add', 'Přidat společný nápad')}
 <p>Původní rezervace platí až do přijetí změny.</p>
 <button class="primary" type="submit">Odeslat návrh</button>${button('close', 'Zavřít')}</form>`;
  const form = root.querySelector('form');
  const update = () => {
    const data = new FormData(form);
    for (const [name, show] of [
      ['custom', data.getAll('activities').includes('Jiné')],
      ['where', data.get('place') === 'Jiné'],
    ]) {
      const el = form.elements.namedItem(name);
      el.hidden = !show;
      el.required = show;
    }
  };
  update();
  form.onchange = update;
  const render = () => {
    form.querySelector('[data-items]').innerHTML = ideas
      .map((x, i) => button('remove' + i, 'Odebrat · ' + safe(x.title)))
      .join('');
  };
  render();
  form.onclick = (e) => {
    const key = e.target.dataset.change;
    if (!key) return;
    e.stopPropagation();
    if (key === 'close') root.replaceChildren();
    if (key.startsWith('remove')) {
      ideas.splice(Number(key.slice(6)), 1);
      render();
    }
    if (key === 'add')
      browser.pick(
        (row) => {
          if (row.daniel !== 'yes' || row.gabriela !== 'yes') {
            alert('Vyber nápad, o který máte oba zájem.');
            return;
          }
          ideas.push(
            c.body.ideas.find((x) => x.id === row.id) || { ...row, version: row.content_rev },
          );
          render();
        },
        ideas.map((x) => x.id),
      );
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    submit('propose', () => changeData(new FormData(form), ideas));
  };
  form.scrollIntoView({ block: 'nearest' });
}
export function bindChanges(box, records, browser, send) {
  for (const section of box.querySelectorAll('[data-booking]')) {
    const c = records.find((x) => x.id === section.dataset.booking);
    const warning = section.querySelector('[role=alert]');
    let busy = false;
    async function submit(action, read = () => ({})) {
      if (busy) return;
      busy = true;
      warning.textContent = '';
      try {
        const payload = read();
        section.inert = true;
        await send({ p_action: action, p_slot: c.id, p_rev: c.rev, p_data: payload });
      } catch (e) {
        warning.textContent = e.reason || 'Akci se nepodařilo dokončit. Obnov kalendář.';
        warning.scrollIntoView({ block: 'nearest' });
      } finally {
        busy = false;
        section.inert = false;
      }
    }
    section.onclick = (e) => {
      const { change, body } = e.target.dataset;
      if (body)
        return browser.attachment(
          [...c.body.ideas, ...(c.proposal?.ideas || [])].find((x) => x.id === body),
        );
      if (!change) return;
      if (change === 'edit')
        return editor(section.querySelector('[data-editor]'), c, browser, submit);
      if (
        ['cancel', 'reoffer'].includes(change) &&
        !confirm(e.target.textContent + '? Zrušení platí ihned.')
      )
        return;
      submit(change);
    };
  }
}
