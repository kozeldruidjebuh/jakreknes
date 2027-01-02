import { panel } from './household.js';
import { recovery } from './idea-recovery.js';
import { iconField, iconLabel, iconSvg } from './icon-picker.js';
import { createWorkflows, workflowModal } from './workflows.js';
import { createDraftStore } from './drafts.js';

const uuid = (v) => typeof v === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const rev = (n) => Number.isSafeInteger(n) && n > 0;
const node = (tag, text = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
const caption = (row) => (row.stale ? 'Nápad už není dostupný v této verzi' : row.title);
const changed = 'Dárek se mezitím změnil. Obnov přehled a zkontroluj novější verzi.';
const failure = (e) =>
  e?.reason ||
  (e?.code === 'PGRST202'
    ? 'Zásoba zatím není na serveru dostupná.'
    : 'Zásobu se nepodařilo načíst. Zkus to znovu.');

export function giftBody(row) {
  return {
    fields: {
      mode: row?.idea ? 'idea' : 'text',
      title: row?.idea ? '' : (row?.title ?? ''),
      note: row?.idea ? '' : (row?.note ?? ''),
      icon: row?.icon ?? 'gift',
    },
    answers: [
      row?.id ?? crypto.randomUUID(),
      row?.rev ?? 0,
      row?.active ?? true,
      row?.idea ?? null,
      row?.version ?? null,
      row?.idea ? row.title : null,
    ],
  };
}

export function giftCommand({ fields, answers }, request) {
  const [id, expected, active, idea, version] = answers;
  if (
    !uuid(id) ||
    !uuid(request) ||
    !(expected === 0 || rev(expected)) ||
    typeof active !== 'boolean' ||
    !fields.icon
  )
    throw new Error('invalid_draft');
  const base = { id, expected, active, request, icon: fields.icon };
  if (fields.mode === 'idea' && uuid(idea) && rev(version)) return { ...base, idea, version };
  if (
    fields.mode === 'text' &&
    typeof fields.title === 'string' &&
    fields.title.trim() &&
    fields.title.length <= 200 &&
    typeof fields.note === 'string' &&
    fields.note.length <= 4000
  )
    return { ...base, title: fields.title.trim(), note: fields.note };
  throw new Error('invalid_draft');
}

// A source switch or a new stock revision needs an explicit review.
export function mergeGifts(base, local, remote, prefer) {
  if (
    !base ||
    [local, remote].some(
      (body) =>
        body.fields.mode !== base.fields.mode ||
        [0, 1, 3, 4, 5].some((i) => body.answers?.[i] !== base.answers?.[i]),
    )
  )
    return null;
  const result = structuredClone(local);
  for (const [part, key] of [
    ['fields', 'title'],
    ['fields', 'note'],
    ['fields', 'icon'],
    ['answers', 2],
  ]) {
    const a = base[part][key],
      b = local[part][key],
      c = remote[part][key];
    if (b === c || a === c) continue;
    if (a === b || prefer === 'remote') result[part][key] = c;
    else if (prefer !== 'local') return null;
  }
  return result;
}

function giftEditor(browser, request, lookup, shared, live, auth) {
  return {
    title: 'Dárek do zásoby',
    submitLabel: 'Uložit dárek',
    steps: ['Obsah dárku', 'Ikona a dostupnost'],
    async restore(body) {
      if (!Array.isArray(body.answers) || !uuid(body.answers[0])) throw new Error('invalid_draft');
      const [id, expected, , idea, version] = body.answers;
      if (!navigator.onLine) return;
      if (expected) body.conflict = (await lookup(id))?.rev !== expected;
      if (idea) {
        const row = await shared(idea, version);
        body.answers[5] = row?.title ?? null;
      }
    },
    mount({ panels: [content, style], body, changed: dirty, signal }) {
      content.closest('dialog').classList.add('gift-editor');
      const fields = body.fields;
      let [id, expected, active, idea, version, name] = body.answers;
      if (navigator.onLine) recovery(auth).catch(() => {});
      let stale = body.conflict;
      content.innerHTML = `
      <input type="hidden" name="mode"><div class="gb-grid"><button type="button" data-mode="idea">Společný nápad</button><button type="button" data-mode="text">Vlastní dárek</button></div>
      <div data-text><label>Název<input name="title" maxlength="200" required></label>
      <label>Poznámka<textarea name="note" rows="4" maxlength="4000"></textarea></label></div>
      <div data-source><p></p><button type="button">Vybrat společný nápad</button></div>
      <p role="alert"></p>`;
      const mode = content.querySelector('[name=mode]'),
        title = content.querySelector('[name=title]'),
        note = content.querySelector('textarea');
      const typed = content.querySelector('[data-text]'),
        picked = content.querySelector('[data-source]'),
        alert = content.querySelector('[role=alert]');
      const check = node('input');
      check.type = 'checkbox';
      check.checked = active;
      style.innerHTML = iconField(fields.icon || 'gift', true);
      let icon = style.querySelector('input[name=icon]');
      const toggle = node('label');
      toggle.append(check, ' Aktivní');
      style.append(toggle, node('p', 'Dárek vidíš jen ty. Jeho uložením ho nikomu neslibuješ.'));
      mode.value = fields.mode;
      title.value = fields.title ?? '';
      note.value = fields.note ?? '';
      const conflict = node('div');
      const copy = node('button', 'Vytvořit samostatný dárek');
      copy.type = 'button';
      conflict.append(node('p', changed), copy);
      content.prepend(conflict);
      function draw() {
        for (const b of content.querySelectorAll('[data-mode]'))
          b.setAttribute('aria-pressed', String(b.dataset.mode === mode.value));
        conflict.hidden = !stale;
        typed.hidden = title.disabled = note.disabled = mode.value === 'idea';
        picked.hidden = !typed.hidden;
        picked.querySelector('p').textContent = name
          ? name + ' · verze ' + version
          : idea
            ? 'Nápad se změnil. Vyber ho znovu.'
            : 'Zatím není vybraný nápad.';
        alert.textContent = '';
      }
      draw();
      for (const b of content.querySelectorAll('[data-mode]'))
        b.onclick = () => {
          mode.value = b.dataset.mode;
          draw();
          dirty();
        };
      copy.onclick = () => {
        id = crypto.randomUUID();
        expected = 0;
        stale = false;
        draw();
        dirty();
      };
      picked.querySelector('button').onclick = () =>
        browser.pick(
          (row) => {
            if (!live() || signal.aborted || row.private !== false || !rev(row.content_rev)) return;
            idea = row.id;
            version = row.content_rev;
            name = row.title;
            draw();
            dirty();
          },
          [],
          true,
        );
      return {
        atomicDraft: true,
        merge: mergeGifts,
        apply(next) {
          const [target, revision, enabled, source, sourceRev] = next.answers;
          if (target !== id || revision !== expected) throw new Error('invalid_draft');
          if (idea !== source || version !== sourceRev) {
            // A previously selected idea may have changed since the checkpoint.
            idea = source;
            version = sourceRev;
            name = null;
          }
          check.checked = enabled;
          mode.value = next.fields.mode;
          title.value = next.fields.title;
          note.value = next.fields.note;
          style.querySelector('.icon-field').outerHTML = iconField(next.fields.icon, true);
          icon = style.querySelector('input[name=icon]');
          draw();
        },
        read: () => ({
          fields: { mode: mode.value, icon: icon.value, title: title.value, note: note.value },
          answers: [id, expected, check.checked, idea, version, name],
        }),
        summary: () =>
          [
            mode.value === 'idea' ? name || 'Vyber společný nápad' : title.value || 'Doplň název',
            mode.value === 'text' ? note.value : '',
            iconLabel(icon.value) + ' · ' + (check.checked ? 'Aktivní' : 'Neaktivní'),
            stale ? changed : '',
          ]
            .filter(Boolean)
            .join('\n'),
        validate(i) {
          if (i !== 0) return true;
          alert.textContent = stale
            ? changed
            : mode.value === 'idea'
              ? !name
                ? 'Vyber aktuální společný nápad.'
                : ''
              : !title.value.trim()
                ? 'Doplň název.'
                : '';
          return !alert.textContent;
        },
        async submit({ body, request: token, draftId, rev }) {
          let cmd;
          try {
            cmd = giftCommand(body, token);
          } catch {
            return { confirmed: false, reason: 'Zkontroluj obsah dárku.' };
          }
          try {
            const saved = await request('gift_once', {
              p_draft: draftId,
              p_expected: rev,
              p_request: token,
            });
            if (saved?.id !== cmd.id || saved.rev !== cmd.expected + 1 || saved.active !== cmd.active)
              throw new Error('unknown_result');
            return { confirmed: true, value: saved };
          } catch (e) {
            if (e?.status >= 400 && e.status < 500 && e.status !== 408) {
              return {
                confirmed: false,
                reason: e.reason || 'Dárek se nepodařilo uložit. Zkontroluj oprávnění a obsah.',
              };
            }
            throw e;
          }
        },
      };
    },
  };
}

// Management and the assignment picker use the same session-scoped dialog.
// Picking returns an exact stock reference. No reward is created here.
export function openGiftStock(
  auth,
  browser,
  { pick = false, create = false, host, signal, resume, initial, connect } = {},
) {
  const ui = workflowModal(pick ? 'Vybrat dárek' : 'Moje zásoba dárků', createDraftStore(auth), host);
  signal?.addEventListener('abort', () => ui.close(), { once: true });
  ui.dialog.classList.add('gift-stock');
  async function request(name, args) {
    if (!ui.live()) throw new Error('expired');
    const data = await auth.rpc(name, args);
    if (!ui.live()) throw new Error('expired');
    return data;
  }
  const call = (p_action, p_data) => request('gifts', { p_action, p_data });
  const lookup = async (id) => (await call('get', { id })).items.find((x) => x.id === id);
  async function shared(id, version) {
    const data = await request('browser_v2', {
      p_scope: 'items',
      p_id: id,
      p_include_private: false,
      p_filters: { private: false },
    });
    return data.rows.find(
      (x) =>
        x.id === id &&
        x.private === false &&
        ['open', 'scheduled'].includes(x.state) &&
        x.content_rev === version,
    );
  }
  const flow = createWorkflows(
    auth,
    { gift: giftEditor(browser, request, lookup, shared, ui.live, auth) },
    () => {},
  );
  if (resume) return flow.resume(resume).finally(() => ui.close());
  const bar = node('div');
  bar.className = 'gift-bar';
  const search = node('form');
  search.className = 'gift-bar';
  search.innerHTML = `<input type="search" aria-label="Hledat v zásobě" maxlength="200" placeholder="Název nebo poznámka" autocomplete="off">
 <button type="submit">Hledat</button>
 <label>Ukázat<select name="active"><option value="active">Jen aktivní</option><option value="all">Zahrnout neaktivní</option></select></label>`;
  const query = search.querySelector('input'),
    filter = search.querySelector('select');
  const list = node('div'),
    page = node('div'),
    count = node('p');
  count.setAttribute('aria-live', 'polite');
  page.className = 'gift-bar';
  list.className = 'gift-list';
  ui.content.append(
    ...(connect ? [] : [node('p', 'Jen pro tebe. Každý dárek můžeš použít opakovaně.'), bar, search]),
    ui.alert,
    ui.status,
    count,
    list,
    page,
  );
  const limit = 20;
  let generation = 0,
    offset = 0,
    term = '';
  function button(parent, text, fn, primary) {
    return ui.button(
      parent,
      text,
      async () => {
        try {
          await fn();
        } catch (e) {
          if (ui.live()) ui.alert.textContent = failure(e);
        }
      },
      primary,
    );
  }
  async function load(start = 0) {
    const token = ++generation;
    term = query.value.trim();
    list.replaceChildren();
    page.replaceChildren();
    count.textContent = 'Načítám zásobu…';
    try {
      const selectedFilter = filter.value;
      const result = await call('list', {
        query: term,
        include_inactive: selectedFilter === 'all',
        limit,
        offset: start,
      });
      if (token !== generation) return;
      // The dialog ignores change events while a previous load is in flight.
      if (filter.value !== selectedFilter) return load();
      if (!result.items.length && start > 0) return load(0);
      offset = start;
      count.textContent =
        connect && result.count && result.count <= limit
          ? ''
          : result.count
            ? start + 1 + '–' + (start + result.items.length) + ' z ' + result.count
            : term
              ? 'Žádný dárek neodpovídá hledání.'
              : filter.value === 'all'
                ? 'Zásoba je zatím prázdná.'
                : 'V zásobě zatím nemáš aktivní dárky.';
      for (const row of result.items) render(row);
      if (start) button(page, 'Předchozí', () => load(start - limit));
      if (start + result.items.length < result.count) button(page, 'Další', () => load(start + limit));
      ui.dialog.scrollTop = 0;
    } catch (e) {
      if (!ui.live()) return;
      if (token !== generation) return;
      count.textContent = failure(e);
      button(page, 'Zkusit znovu', () => load(start));
    }
  }
  async function saved(result) {
    if (!ui.live() || !result) return;
    if (pick && result.active) return choose(result);
    if (pick) filter.value = 'all';
    await load();
    if (!ui.live()) return;
    ui.status.textContent = result.active ? 'Dárek uložen v zásobě.' : 'Dárek uložen jako neaktivní.';
    if (pick) ui.status.textContent += ' Pro přidělení ho výslovně vyber.';
  }
  async function current(row) {
    const latest = await lookup(row.id);
    if (latest?.rev === row.rev) return latest;
    await load();
    ui.alert.textContent = changed;
  }
  async function choose(row) {
    const latest = await current(row);
    if (!latest) return;
    if (latest.stale) {
      ui.alert.textContent = 'Nejdřív obnov nápad v dárku.';
      return;
    }
    ui.close({
      id: latest.id,
      rev: latest.rev,
      include_inactive: !latest.active,
      title: latest.title,
      icon: latest.icon,
    });
  }
  function render(row) {
    const card = node('article'),
      heading = node('div'),
      actions = node('div');
    heading.className = 'gift-name';
    actions.className = 'gift-bar';
    heading.innerHTML = iconSvg(row.icon);
    heading.append(node('strong', caption(row)));
    card.append(
      heading,
      node(
        'small',
        (row.active ? 'Aktivní' : 'Neaktivní') +
          ' · ' +
          (row.idea ? 'Společný nápad' : 'Vlastní dárek') +
          ' · v' +
          row.rev,
      ),
    );
    if (row.note) {
      const details = node('details');
      details.append(node('summary', 'Poznámka'), node('p', row.note));
      card.append(details);
    }
    if (pick) button(actions, 'Vybrat', () => choose(row), true).disabled = row.stale;
    button(actions, 'Upravit', async () => {
      const latest = await current(row);
      if (latest) await saved(await flow.start('gift', giftBody(latest)));
    });
    const toggle = {
      id: row.id,
      expected: row.rev,
      active: !row.active,
      request: crypto.randomUUID(),
    };
    const change = button(actions, row.active ? 'Deaktivovat' : 'Aktivovat', async () => {
      try {
        const result = await call('active', toggle);
        if (result?.id !== row.id || result.rev !== row.rev + 1 || result.active !== toggle.active)
          throw new Error();
        await load();
      } catch (e) {
        if (!ui.live()) return;
        if (e?.status >= 400 && e.status < 500 && e.status !== 408) {
          await load();
          ui.alert.textContent = e.reason || changed;
        } else {
          change.textContent = 'Ověřit změnu';
          ui.alert.textContent = 'Výsledek není známý. Ověř stejnou změnu nebo obnov zásobu.';
        }
      }
    });
    if (connect) {
      const summary = node('button');
      summary.type = 'button';
      summary.className = 'rw-card';
      const badge = node('span');
      badge.className = 'rw-icon';
      badge.innerHTML = iconSvg(row.icon || 'gift');
      const text = node('span');
      text.append(
        node('strong', caption(row)),
        node('small', row.active ? (row.idea ? 'Společný nápad' : 'Vlastní dárek') : 'Neaktivní'),
      );
      summary.append(badge, text, node('span', '›'));
      summary.onclick = () => {
        const section = panel(ui.dialog)(caption(row), '', () => {});
        const details = Array.from(card.children).slice(1).map((child) => child.cloneNode(true));
        section.append(...details, actions);
        actions.onclick = (event) => {
          if (event.target.closest('button')) section.closest('dialog')?.close();
        };
      };
      list.append(summary);
      return;
    }
    card.append(actions);
    list.append(card);
  }
  if (connect) {
    connect({
      refresh: () => load(offset),
      filter: (value, kind) => {
        query.value = value;
        filter.value = kind === 'all' ? 'all' : 'active';
        return load();
      },
      drafts: () => ui.run(async () => saved(await flow.browse('gift'))),
    });
  } else {
    button(bar, 'Nový dárek', async () => saved(await flow.start('gift', giftBody())), true);
    button(bar, 'Koncepty dárků', async () => saved(await flow.browse('gift')));
    button(bar, 'Obnovit', () => load(offset)).dataset.stockRefresh = '';
  }
  search.onsubmit = (e) => {
    e.preventDefault();
    ui.run(() => load());
  };
  filter.onchange = () => ui.run(() => load());
  query.onsearch = () => {
    if (!query.value && term) ui.run(() => load());
  };
  if (!host) ui.dialog.showModal();
  ui.run(async () => {
    if (initial) {
      const result = await flow.start('gift', initial);
      if (!result) return load();
      return saved(result);
    }
    if (!pick || !create) return load();
    const result = await flow.start('gift', giftBody());
    if (!result) return ui.close();
    await saved(result);
  });
  return ui.result;
}
