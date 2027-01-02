import { utc, wall } from './time.js';

const step = 15 * 60000;
const fields = ['start', 'end'];
const local = (stamp) => wall(stamp).replace(' ', 'T');
const instant = (text) => utc(...text.split('T'));
const invalid = (reason) => {
  throw { reason };
};

export function editable(slot, rights) {
  if (!slot || Date.parse(slot.exportData.start) <= Date.now() || slot.record?.proposal)
    return false;
  if (slot.occurrence && slot.occurrence.status !== 'planned') return false;
  if (slot.event) return !!rights.offer;
  if (!slot.booked) return !!(rights.offer && slot.own && slot.version);
  return !!slot.record && (rights.offer || rights.book);
}

// Never normalize an ambiguous local time or shorten a range at a clock change.
export function shift(source, mode, steps) {
  const target = {};
  for (const field of fields) {
    const stamp =
      Date.parse(source[field]) + (mode === 'move' || mode === field ? steps * step : 0);
    target[field] = instant(local(stamp));
    if (Date.parse(target[field]) !== stamp) invalid('Zvol čas po 15 minutách.');
  }
  if (target.end <= target.start) invalid('Konec musí být později než začátek.');
  return target;
}

// Apply the same wall-clock edits to each actual occurrence, preserving exceptions.
export function seriesRows(rows, original, target) {
  const ms = (text) => Date.parse(text + ':00Z');
  return rows.map((row) => {
    const result = { place: row.place };
    for (const field of fields) {
      const delta = ms(local(target[field])) - ms(local(original[field]));
      result[field] = new Date(ms(row[field]) + delta).toISOString().slice(0, 16);
      instant(result[field]);
    }
    if (result.start >= result.end) invalid('U některého výskytu vychází konec před začátkem.');
    return result;
  });
}

export function handles(block, slot, open) {
  const wrapper = document.createElement('div');
  wrapper.className = 'adjustable';
  wrapper.style.gridColumn = block.style.gridColumn;
  wrapper.style.gridRow = block.style.gridRow;
  const controls = document.createElement('div');
  controls.className = 'adjust-handles';
  const hint = document.createElement('span');
  hint.className = 'adjust-hint';
  hint.hidden = true;
  wrapper.append(block, controls, hint);
  let active;
  for (const [mode, label] of [
    ['move', '↕ Posun'],
    ['start', 'Od'],
    ['end', 'Do'],
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.adjust = mode;
    b.textContent = label;
    b.setAttribute('aria-label', label + ' · ' + block.getAttribute('aria-label'));
    controls.append(b);
    let suppress = false;
    function cancel() {
      if (active?.b !== b) return;
      const { id } = active;
      active = null;
      hint.hidden = true;
      suppress = true;
      if (b.hasPointerCapture(id)) b.releasePointerCapture(id);
    }
    function update(e) {
      if (active?.b !== b || active.id !== e.pointerId) return;
      if (Math.abs(e.clientX - active.x) > 65) {
        cancel();
        return;
      }
      const count = Math.round((e.clientY - active.y) / 12);
      active.target = null;
      try {
        const target = shift(slot.exportData, mode, count);
        active.target = count ? target : null;
        hint.textContent = wall(target.start) + ' – ' + wall(target.end);
      } catch (err) {
        hint.textContent = err.reason;
      }
    }
    b.onpointerdown = (e) => {
      if (active) {
        active.cancel();
        return;
      }
      if (e.button !== 0 || !e.isPrimary) return;
      suppress = false;
      b.focus({ preventScroll: true });
      active = { b, id: e.pointerId, x: e.clientX, y: e.clientY, cancel };
      b.setPointerCapture(e.pointerId);
      hint.hidden = false;
      update(e);
    };
    b.onpointermove = update;
    b.onpointerup = (e) => {
      update(e);
      if (active?.b !== b || active.id !== e.pointerId) return;
      const { target, y } = active;
      cancel();
      if (target) open(target, mode);
      else if (Math.abs(e.clientY - y) < 5) open(slot.exportData, mode);
    };
    b.onlostpointercapture = b.onpointercancel = cancel;
    b.onkeydown = (e) => {
      if (e.key === 'Escape' && active?.b === b) { e.preventDefault(); cancel(); }
    };
    b.onclick = (e) => {
      if (!suppress || e.detail === 0) open(slot.exportData, mode);
    };
  }
  return wrapper;
}

export function adjustTime(slot, target, mode, isSeries, ui) {
  const {
    screen,
    button,
    back,
    input,
    select,
    el,
    card,
    context,
    preview,
    rpc,
    command,
    editor,
    catalog,
    refresh,
  } = ui;
  const source = slot.exportData;
  const kind = slot.event ? 'plan' : slot.booked ? 'booking' : 'offer';
  const current = { start: source.start, end: source.end };
  const edit = screen('Změnit čas · Praha');
  edit.append(
    card(
      { ...current, body: slot.record?.body || { title: slot.plan || slot.allowed.join(' · ') } },
      'Původní čas',
    ),
  );
  const start = input(edit, 'Od', 'datetime-local', local(target.start));
  const end = input(edit, 'Do', 'datetime-local', local(target.end));
  const action = select(edit, 'Upravit', [
    ['move', 'Celý termín'],
    ['start', 'Začátek'],
    ['end', 'Konec'],
  ]);
  action.value = mode;
  function read() {
    if (!start.value || !end.value || !start.checkValidity() || !end.checkValidity())
      invalid('Zkontroluj čas po 15 minutách.');
    return { start: instant(start.value), end: instant(end.value) };
  }
  for (const [n, label] of [
    [-1, '−15 min'],
    [1, '+15 min'],
  ])
    button(edit, label, () => {
      const result = shift(read(), action.value, n);
      start.value = local(result.start);
      end.value = local(result.end);
    });
  const scope = isSeries
    ? select(edit, 'Rozsah série', [
        ['', 'Vyber rozsah'],
        ['one', 'Tento výskyt'],
        ['following', 'Tento a následující'],
        ['future', 'Všechny budoucí'],
      ])
    : null;
  if (kind === 'offer')
    edit.append(
      el('p', 'Po odeslání se nabídka pozastaví. Druhý člověk schvaluje novou rezervaci.'),
    );
  if (kind === 'plan')
    edit.append(el('p', 'Náhrada plánu vyžaduje překryv s původním časem a souhlas druhého.'));
  const call = (p_action, p_data) => rpc('series', { p_action, p_data });
  const stale = 'Původní termín se změnil. Zavři náhled a obnov kalendář.';
  const iso = (x) => new Date(x).toISOString();
  const original = { start: iso(current.start), end: iso(current.end) };
  const submit = (box, name, args, verify) => {
    button(
      box,
      'Odeslat ke schválení',
      async () => {
        try {
          if (verify) await verify();
          const result = await rpc(name, args);
          if (name === 'series' ? !result?.id : result?.rev !== slot.record.rev + 1)
            throw new Error();
          screen('Odesláno ke schválení').append(el('p', 'Do přijetí platí původní čas.'));
        } catch (error) {
          if (error.status === 401) throw error;
          screen('Změna není potvrzená').append(
            el(
              'p',
              error.reason || 'Výsledek nelze ověřit. Před dalším návrhem zkontroluj kalendář.',
            ),
          );
        }
        await refresh();
      },
      true,
    );
  };
  button(
    edit,
    'Zkontrolovat změnu',
    async () => {
      const next = read();
      if (next.start <= new Date().toISOString() || next.end <= next.start)
        invalid('Zvol budoucí začátek a pozdější konec.');
      if (next.start === original.start && next.end === original.end) invalid('Čas se nezměnil.');
      if (scope && !scope.value) invalid('Vyber rozsah série.');
      const view = await preview(original, next);
      const src = view.sources.find(
        (x) => x.kind === kind && x.id === slot.id && x.hits.includes(1),
      );
      if (
        !src ||
        iso(src.start) !== original.start ||
        iso(src.end) !== original.end ||
        src.state !== (kind === 'offer' ? 'open' : 'confirmed') ||
        !!src.series !== !!isSeries ||
        (kind === 'booking' &&
          (src.rev.change !== slot.record.rev || (!view.rights.offer && !view.rights.book))) ||
        (kind === 'offer' &&
          (src.rev.offer !== slot.version ||
            !view.rights.offer ||
            src.author !== view.rights.role)) ||
        (kind === 'plan' && (!view.rights.offer || !src.hits.includes(2)))
      )
        invalid(
          kind === 'plan' && !src?.hits.includes(2)
            ? 'Náhrada musí zasahovat do původního plánu.'
            : stale,
        );
      const overlaps = view.sources.filter((x) => x !== src && x.hits.includes(2));
      const conflict = overlaps.some((x) => x.kind === 'booking' || x.kind === 'plan');
      const review = screen('Kontrola změny');
      back(review, edit);
      review.append(card(src, 'Stále platí'), card(next, 'Navrženo'));
      context(review, { sources: overlaps, pending: view.pending });
      const plansAt = (snapshot, hit) =>
        snapshot.sources.filter(
          (x) => ['plan', 'booking'].includes(x.kind) && x.hits.includes(hit),
        );
      const originals = plansAt(view, 2);
      if (conflict) {
        review.append(
          el('p', 'Čas zasahuje jiný potvrzený termín. Pro běžnou změnu vyber jiný čas.'),
        );
        if (
          !view.rights.offer ||
          !originals.includes(src) ||
          originals.some((x) => x.series || x.state !== 'confirmed')
        )
          return;
        button(review, 'Připravit náhradu všech dotčených plánů', () => {
          const replacement = screen('Náhrada celých plánů');
          back(replacement, review);
          replacement.append(
            el('p', 'Po přijetí se zruší všechny uvedené plány včetně částí mimo nový čas.'),
          );
          for (const row of originals) replacement.append(card(row, 'Zruší se celý termín'));
          prepare(replacement, true);
        });
        return;
      }
      review.append(el('p', 'Přijetí může znepřístupnit celé překrývající se nabídky.'));
      if (scope) {
        const request = { anchor: slot.id, scope: scope.value };
        const source = await call('scope', request);
        if (!source?.some((x) => x.id === slot.id && x.rev === slot.record.rev)) invalid(stale);
        const rows = seriesRows(source, original, next);
        const plan = await call('preview', { ...request, mode: 'edit', source, rows });
        if (plan.rows.length !== source.length) invalid(stale);
        for (const [i, row] of plan.rows.entries()) {
          review.append(
            el(
              'p',
              'Výskyt ' +
                source[i].number +
                ' · ' +
                source[i].start.replace('T', ' ') +
                ' – ' +
                source[i].end.replace('T', ' '),
            ),
            el(
              'p',
              '→ ' +
                row.start.replace('T', ' ') +
                ' – ' +
                row.end.replace('T', ' ') +
                ' · ' +
                row.place +
                ' · překryvy nabídek ' +
                row.overlaps,
            ),
          );
          if (row.error) review.append(el('strong', row.error));
        }
        if (plan.valid) submit(review, 'series', { p_action: 'submit', p_data: plan });
        return;
      }
      if (kind === 'booking') {
        const { activities, custom, place, where, ideas } = slot.record.body;
        const body = {
          ...next,
          activities,
          custom,
          place,
          where,
          ideas: ideas.map(({ id, version }) => ({ id, version })),
        };
        review.append(card({ ...body, ideas }, 'Po přijetí'));
        submit(
          review,
          'booking',
          { p_slot: slot.id, p_rev: slot.record.rev, p_action: 'propose', p_data: body },
          async () => {
            if (JSON.stringify(await preview(original, next)) !== JSON.stringify(view))
              invalid('Náhled se změnil. Zkontroluj termíny znovu.');
          },
        );
        return;
      }
      prepare(review, kind === 'plan');

      function prepare(review, alt) {
        const items = catalog();
        const pool = (alt ? originals : [src]).flatMap((x) =>
          x.kind === 'plan'
            ? [{ id: x.id, title: x.body.title, version: x.rev.content }]
            : x.ideas || [],
        );
        const readBody = editor(review, button, [], items, pool, next);
        button(
          review,
          'Zkontrolovat obsah',
          async () => {
            const { body } = readBody();
            const snapshot = alt ? await preview(next) : view;
            const affected = plansAt(snapshot, 1);
            if (
              alt &&
              (affected.length !== originals.length ||
                affected.some(
                  (x, i) =>
                    x.kind !== originals[i].kind ||
                    x.id !== originals[i].id ||
                    x.series ||
                    x.state !== 'confirmed' ||
                    JSON.stringify(x.rev) !== JSON.stringify(originals[i].rev),
                ))
            )
              invalid(stale);
            const final = screen('Potvrzení návrhu');
            back(final, review);
            for (const x of alt ? affected : [src])
              final.append(
                card(x, alt ? 'Po přijetí se zruší celý plán' : 'Po odeslání se nabídka pozastaví'),
              );
            final.append(
              card(
                {
                  ...next,
                  ...body,
                  activities: body.ids.map((id) => items.find((x) => x.id === id).label),
                  ideas: body.ideas.map((i) =>
                    pool.find((x) => x.id === i.id && x.version === i.version),
                  ),
                },
                'Nová rezervace po přijetí',
              ),
            );
            context(final, {
              ...snapshot,
              sources: snapshot.sources.filter((x) =>
                alt ? !affected.includes(x) : x.id !== src.id,
              ),
            });
            command(
              final,
              'Odeslat ke schválení',
              alt ? 'alternative' : 'offer_merge',
              'submit',
              {
                preview: snapshot,
                body,
                ...(alt
                  ? { replace: affected.map(({ kind, id }) => ({ kind, id })) }
                  : { sources: [src.id], target: view.windows.at(-1) }),
              },
              alt ? affected : [src],
            );
          },
          true,
        );
      }
    },
    true,
  );
}
