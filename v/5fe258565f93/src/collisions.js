import { calendarWork } from './calendar-work.js';
import { baseline, compareSeriesCollision, readSeriesCollision, matchOccurrences, parseSeriesCollision, seriesCollisionBody } from './series-collision-draft.js';
import { reviewTransfer } from './calendar-transfer.js';
import { compareCollision, collisionBody, parseCollision, sourceKey } from './collision-draft.js';
import { adjustTime } from './adjust-interval.js';
import { wall, utc } from './time.js';
import { calendarFile } from './ics.js';

const labels = {
  slot: 'Rezervace',
  superseded: 'Nahrazeno jiným návrhem',
  offer: 'Nabídka',
  booking: 'Rezervace',
  plan: 'Plán',
  change: 'Změna',
  series: 'Série',
  merge: 'Sloučení',
  alternative: 'Alternativa',
  series_collision: 'Změny série',
  booking_merge: 'Sloučení s rezervací',
  offer_merge: 'Sloučení nabídek',
  protected: 'Chráněný průběh',
  confirmed: 'Potvrzeno',
  open: 'Dostupná nabídka',
  suspended: 'Pozastaveno',
  pending: 'Čeká na rozhodnutí',
  past: 'Minulost',
  accepted: 'Přijato',
  declined: 'Odmítnuto',
  withdrawn: 'Staženo',
  replaced: 'Nahrazeno',
  blocked: 'Blokováno jiným termínem',
  permissions: 'Chybí oprávnění',
  expired: 'Termín už začal',
};
const local = (t) => wall(t).replace(' ', 'T');
const stamp = (t) => wall(t).replace(/(\d+)-(\d+)-(\d+)/, '$3.$2.$1');
const interval = (x) => stamp(x.start) + ' – ' + stamp(x.end);
const key = (x) => ({ kind: x.kind, id: x.id });
const plans = (v) =>
  v.sources.filter((x) => x.hits.includes(1) && ['plan', 'booking'].includes(x.kind));
const fail = (reason) => {
  throw { reason };
};
const windowOf = ({ start, end }) => ({
  start: new Date(start).toISOString(),
  end: new Date(end).toISOString(),
});

function el(tag, ...children) {
  const node = document.createElement(tag);
  node.append(...children);
  return node;
}
function input(parent, label, type, value = '') {
  const i = el('input');
  i.type = type;
  i.value = value;
  if (type === 'datetime-local') i.step = 900;
  parent.append(el('label', label, i));
  return i;
}
function select(parent, label, options) {
  const s = el('select');
  for (const [id, name] of options) s.add(new Option(name, id));
  parent.append(el('label', label, s));
  return s;
}
function card(x, caption = '') {
  const b = x.body || x;
  const title = [
    caption,
    labels[x.kind],
    x.number && 'Výskyt č. ' + x.number,
    labels[x.state],
    x.author,
  ]
    .filter(Boolean)
    .join(' · ');
  const details = [
    b.title,
    b.activity?.label,
    b.idea?.title,
    ...(b.activities || []),
    b.custom,
    b.where || b.place,
    ...(x.ideas || b.ideas || []).map((i) => i.title),
  ].filter(Boolean);
  const node = el('article', el('strong', title), el('p', interval(x)), details.join(' · '));
  if (x.id) node.append(el('small', ' · ' + x.id));
  if (x.body?.blocked_by)
    node.append(
      el('p', 'Blokuje ' + (labels[x.body.blocked_kind] || 'termín') + ' · ' + x.body.blocked_by),
    );
  return node;
}
function context(parent, v) {
  for (const x of [...v.sources, ...v.pending])
    parent.append(card(x, x.hits.length ? '' : 'Související'));
}
function showPlan(parent, plan) {
  for (const row of plan.rows) {
    for (const x of row.sources) {
      const effect =
        x.kind === 'offer'
          ? 'Pozastavení a po přijetí nahrazení'
          : plan.input.mode === 'merge' && x.id === row.source
            ? 'Změna při přijetí'
            : 'Zrušení celého termínu při přijetí';
      parent.append(card(x, effect));
    }
    for (const x of row.overlaps) parent.append(card(x, 'Další překryv nabídky'));
    parent.append(card(row, 'Výsledek'));
  }
}

function editor(parent, button, original, items, ideas, fixed) {
  const box = el('fieldset', el('legend', 'Výsledek · pražský čas'));
  parent.append(box);
  const start = input(box, 'Od', 'datetime-local'),
    end = input(box, 'Do', 'datetime-local');
  if (fixed) {
    start.value = local(fixed.start);
    end.value = local(fixed.end);
    start.readOnly = end.readOnly = true;
  }
  for (const [label, x] of original)
    button(box, label, () => {
      start.value = local(x.start);
      end.value = local(x.end);
      start.dispatchEvent(new Event('input', { bubbles: true }));
    });
  box.append(el('h3', 'Základní aktivity'));
  const activities = items.filter((i) => i.active).map((i) => [input(box, i.label, 'checkbox'), i]);
  const custom = activities.some(([, i]) => i.custom)
    ? input(box, 'Upřesnění vlastní aktivity', 'text')
    : null;
  const place = select(box, 'Místo', [
    ['', 'Vyber místo'],
    ...['Braník', 'Vršovice', 'Jiné'].map((p) => [p, p]),
  ]);
  const where = input(box, 'Jiné místo', 'text');
  const unique = new Map(ideas.map((i) => [i.id + ':' + (i.version ?? i.content_rev), i]));
  if (unique.size) box.append(el('h3', 'Nápady · volitelné'));
  const picks = [...unique.values()].map((i) => [
    input(box, i.title + ' · verze ' + (i.version ?? i.content_rev ?? '?'), 'checkbox'),
    i,
  ]);
  const read = () => {
    if (
      !start.value ||
      !end.value ||
      !start.checkValidity() ||
      !end.checkValidity() ||
      end.value <= start.value
    )
      fail('Zvol začátek a pozdější konec po 15 minutách.');
    const chosen = activities.filter(([c]) => c.checked).map(([, i]) => i);
    const own = chosen.some((i) => i.custom);
    if (
      !chosen.length ||
      !place.value ||
      (own && !custom.value.trim()) ||
      (place.value === 'Jiné' && !where.value.trim())
    )
      fail('Vyber aktivity, místo a doplň vlastní údaje.');
    const body = {
      ids: chosen.map((i) => i.id),
      place: place.value,
      where: place.value === 'Jiné' ? where.value.trim() : null,
      custom: own ? custom.value.trim() : null,
      ideas: picks
        .filter(([c]) => c.checked)
        .map(([, i]) => ({ id: i.id, version: i.version ?? i.content_rev })),
    };
    if (
      body.ideas.some((i) => !i.version) ||
      new Set(body.ideas.map((i) => i.id)).size !== body.ideas.length
    )
      fail('Vyber jednu platnou verzi každého nápadu.');
    return { start: start.value, end: end.value, body };
  };
  const ideaKey = i => i.id + ':' + (i.version ?? i.content_rev);
  read.snapshot = () => ({
    start: start.value, end: end.value, place: place.value, where: where.value,
    custom: custom?.value ?? '',
    ids: activities.filter(([c]) => c.checked).map(([,i]) => i.id),
    ideas: picks.filter(([c]) => c.checked).map(([,i]) => ideaKey(i)),
  });
  read.restore = data => {
    if (data.ids.some(id => !activities.some(([,i]) => i.id === id)) ||
        data.ideas.some(key => !unique.has(key)) || (data.custom && !custom))
      fail('Výběr aktivit nebo nápadů se změnil. Původní koncept zůstává uložený.');
    start.value = data.start;
    end.value = data.end;
    place.value = data.place;
    where.value = data.where;
    if (custom) custom.value = data.custom;
    for (const [c,i] of activities) c.checked = data.ids.includes(i.id);
    for (const [c,i] of picks) c.checked = data.ideas.includes(ideaKey(i));
  };
  return read;
}

export function collisionFlow(auth, catalog, refresh, newTime) {
  let dialog, work;
  function release() {
    work?.close();
    work = null;
  }
  function close() {
    release();
    dialog?.close();
    dialog?.remove();
    dialog = null;
  }
  function launch(task) {
    if (dialog?.open) return;
    const session = auth.current,
      d = (dialog = el('dialog'));
    d.className = 'workflow collision';
    d.setAttribute('aria-label', 'Kolize termínů');
    document.body.append(d);
    const current = () => session === auth.current && dialog === d;
    const alert = el('p');
    alert.setAttribute('role', 'alert');
    const content = el('div');
    let busy = false;
    async function run(fn) {
      if (busy || !current()) return;
      busy = true;
      content.inert = true;
      alert.textContent = 'Načítám…';
      try {
        await fn();
        alert.textContent = '';
      } catch (e) {
        if (!current()) return;
        if (e.status === 401) return auth.logout('Přihlas se prosím znovu.');
        alert.textContent = e.reason || 'Stav nelze ověřit. Zkus načíst nový náhled.';
        d.scrollTop = 0;
      } finally {
        busy = false;
        content.inert = false;
      }
    }
    function button(parent, label, fn, primary = false) {
      const b = el('button', label);
      b.type = 'button';
      if (primary) b.className = 'wf-primary';
      b.onclick = () => run(fn);
      parent.append(b);
      return b;
    }
    const header = el('div', el('strong', 'Kalendář'));
    header.className = 'wf-head';
    function leave() {
      if (work && !work.safe() && !confirm('Opustit dosud neuložené změny návrhu?')) return false;
      release();
      return true;
    }
    function dismiss() { if (leave()) close(); }
    button(header, 'Zavřít', dismiss);
    d.append(header, alert, content);
    d.oncancel = (e) => {
      e.preventDefault();
      if (!busy) dismiss();
    };
    d.showModal();
    function screen(title) {
      const box = el('section', el('h2', title));
      content.replaceChildren(box);
      d.scrollTop = 0;
      return box;
    }
    function back(box, previous, leaveEditor = false) {
      button(box, 'Zpět', () => {
        if (leaveEditor && !leave()) return;
        content.replaceChildren(previous);
        d.scrollTop = 0;
      });
    }
    async function rpc(name, args) {
      const data = await auth.rpc(name, args);
      if (!current()) throw new Error();
      return data;
    }
    const preview = (...p_windows) => rpc('collision_preview', { p_windows });
    function outcomes(box, result, sources) {
      for (const entry of result.offers || result.sources || []) {
        const o = entry.outcome;
        if (!o) continue;
        const id = entry.id || entry.original.id;
        const source = sources.find((x) => x.id === id);
        box.append(el('p', (source ? interval(source) : id) + ' · ' + labels[o.state]));
        if (o.state === 'blocked' && o.blocked_by && source)
          button(box, 'Ukázat blokující termín', async () => {
            const v = await preview(windowOf(source));
            const next = screen('Blokující termíny');
            next.append(el('p', labels[o.kind] + ' · ' + o.blocked_by));
            context(next, v);
            back(next, box);
          });
        if (['blocked', 'expired', 'permissions'].includes(o.state))
          button(box, 'Vybrat jiný čas', () => {
            close();
            newTime();
          });
      }
      const events = [...(result.updates || []), ...(result.cancelled || [])];
      if (events.length)
        button(box, 'Stáhnout změny (.ics)', () => {
          const file = calendarFile(
            events.map((x) => ({ ...x, created: new Date().toISOString() })),
          );
          const a = el('a');
          a.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar' }));
          a.download = 'zmeny.ics';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        });
    }
    function command(box, label, name, action, data, sources = [], booking = {}, saved) {
      const args = saved ? {
        p_draft: saved.id, p_expected: saved.rev, p_request: saved.submission_id,
        ...(name === 'series_collision' ? { p_kind: saved.kind } : { p_mode: name }),
        p_data: data, ...booking,
      } : { p_action: action, p_data: data, p_request: crypto.randomUUID(), ...booking };
      async function send() {
        if (!navigator.onLine) fail('K odeslání potřebuješ připojení.');
        let result;
        try {
          const endpoint = name === 'series_collision' ? 'series_collision_once' : 'collision_once';
          result = await rpc(saved ? endpoint : name, args);
          if (!result?.state) throw new Error();
        } catch (e) {
          if (!current() || e.status === 401) throw e;
          if (e.reason || (e.status >= 400 && e.status < 500 && e.status !== 408)) {
            const error = screen('Změnu se nepodařilo potvrdit');
            error.append(el('p', e.reason || 'Zkontroluj aktuální stav a oprávnění.'));
            button(error, 'Načíst znovu', () => {
              release();
              return task(api, true);
            });
            return;
          }
          const unknown = screen('Výsledek není ověřený');
          button(unknown, 'Ověřit stejný požadavek', send);
          return;
        }
        const done = screen(labels[result.state] || 'Rozhodnutí zpracováno');
        if (saved) release();
        await refresh();
        if (!current()) return;
        if (name === 'series_collision' && action !== 'submit') {
          const [detail] = await rpc('series_collisions', { p_id: result.id });
          outcomes(done, detail, sources);
        } else outcomes(done, result, sources);
      }
      button(box, label, send, action === 'submit' || action === 'accept');
    }
    const notice =
      'Do přijetí platí původní potvrzené termíny. Přijetím zanikají celé nahrazované plány i překrývající se volné nabídky, včetně částí mimo nový čas.';
    async function begin(range, offered, ideas, ordinary, recheck = false, saved, links) {
      const draft = { start: utc(range.date, range.start), end: utc(range.endDate, range.end) };
      const v = await preview(draft);
      const seriesSaved = saved?.body.fields.scope === 'series_collision'
        ? readSeriesCollision(saved) : null;
      let restored;
      if (!v.sources.length && !v.pending.length) {
        if (saved) fail('Překryv už neexistuje. Koncept zůstává uložený.');
        if (recheck) {
          const clear = screen('Čas je nyní bez překryvu');
          button(clear, 'Nabídnout samostatně', () => {
            close();
            return ordinary();
          });
          return;
        }
        close();
        return ordinary();
      }
      if (links && v.rights?.catalog !== links.catalog.version)
        fail('Katalog se mezitím změnil. Otevři koncept znovu.');
      const items = links?.catalog.items ?? catalog();
      const box = screen('Překryv termínů');
      box.append(
        card(
          {
            ...draft,
            activities: items.filter((i) => offered.includes(i.id)).map((i) => i.label),
            ideas,
          },
          'Rozpracovaná nabídka',
        ),
      );
      context(box, v);
      const hits = plans(v),
        offers = v.sources.filter((x) => x.hits.includes(1) && x.state === 'open');
      const groups = new Map();
      for (const x of hits)
        if (x.series) {
          if (!groups.has(x.series)) groups.set(x.series, []);
          groups.get(x.series).push(x);
        }
      const pool = [
        ...ideas,
        ...v.sources.flatMap((x) =>
          x.kind === 'plan'
            ? [{ id: x.id, title: x.body.title, version: x.rev.content }]
            : x.ideas || [],
        ),
      ];
      function missingSelections(rows, candidates) {
        const keys = new Set(candidates.map(i => i.id + ':' + (i.version ?? i.content_rev)));
        return rows.some(row => row.ids.some(id => !items.some(i => i.active && i.id === id)) ||
          row.ideas.some(key => !keys.has(key)) ||
          (row.custom && !items.some(i => i.active && i.custom)));
      }
      async function transfer(review, verifyScope) {
        const signature = value => JSON.stringify([value.sources, value.pending, value.rights]);
        return reviewTransfer(auth, saved, links ? links.review(review) : review, async () =>
          current() && (!links || await links.verify()) &&
          signature(await preview(draft)) === signature(v) && (!verifyScope || await verifyScope()));
      }
      if (saved && !seriesSaved) {
        try {
          restored = parseCollision(saved, v.sources);
        } catch (error) {
          if (!error.changed) throw error;
        }
        if (!restored || links?.changed || missingSelections([restored], pool)) {
          const copy = await transfer(compareCollision(saved, v.sources, items, pool));
          if (!current()) return;
          if (!copy) return close();
          saved = copy;
          restored = parseCollision(saved, v.sources);
        }
      }
      function attachDraft(edit, kind, initial, snapshot, restore) {
        const status = el('p');
        status.setAttribute('role','status');
        edit.append(status);
        let secondary;
        const undo = button(edit, 'Vrátit ruční verzi', () => {
          try { work.revert(); }
          catch { fail('Původní výběr se změnil. Zkontroluj termíny a nápady.'); }
        });
        undo.hidden = true;
        work = calendarWork(auth, kind, initial, snapshot, (text, manual) => {
          status.textContent = text;
          if (secondary) secondary.textContent = text;
          undo.hidden = !manual;
        }, restore);
        const active = work;
        edit.addEventListener('input', active.edit);
        edit.addEventListener('change', active.edit);
        async function saveDraft(copy) {
          try { await active.save(copy); }
          catch (e) {
            if (e.message === 'conflict') fail('Koncept má novější verzi. Otevři ji v přehledu nebo ulož kopii.');
            fail('Uložení se nezdařilo. Nezavírej návrh a zkus to znovu.');
          }
        }
        button(edit, 'Uložit koncept návrhu', () => saveDraft(false));
        button(edit, 'Uložit jako kopii', () => saveDraft(true));
        active.attachStatus = panel => {
          secondary = el('p', status.textContent);
          secondary.setAttribute('role','status');
          panel.append(secondary);
          button(panel, 'Uložit koncept návrhu', () => saveDraft(false));
        };
        return active;
      }
      if (seriesSaved && !groups.size) fail('Série už není dostupná. Koncept zůstává uložený.');
      if (groups.size) {
        const choices = [];
        for (const [id, rows] of groups) {
          box.append(el('h3', 'Série · ' + id));
          const anchor = select(
            box,
            'Od výskytu',
            rows.map((x) => [x.id, interval(x)]),
          );
          const scope = select(box, 'Rozsah', [
            ['', 'Vyber rozsah'],
            ['one', 'Tento výskyt'],
            ['following', 'Tento a následující'],
            ['future', 'Všechny budoucí'],
          ]);
          if (seriesSaved) {
            const previous = seriesSaved.scopes.find(s => rows.some(x => s.anchor === x.id));
            if (!previous || seriesSaved.scopes.length !== groups.size) fail('Změnil se rozsah sérií.');
            anchor.value = previous.anchor;
            scope.value = previous.mode;
          }
          choices.push(() => ({ anchor: anchor.value, mode: scope.value }));
        }
        async function prepareSeries(mode, previous) {
          if (!navigator.onLine) fail('K ověření rozsahu potřebuješ připojení.');
          const scopes = choices.map((f) => f());
          if (scopes.some((s) => !s.mode)) fail('Vyber rozsah každé série.');
          async function loadScope() {
            const all = [];
            for (const { anchor, mode: scope } of scopes) {
              const rows = await rpc('series', { p_action: 'scope', p_data: { anchor, scope } });
              if (!rows?.some(x => x.id === anchor)) fail('Výchozí výskyt už není dostupný. Koncept zůstává uložený.');
              all.push(...rows);
            }
            return all;
          }
          const all = await loadScope();
          if (previous) {
            let changed = links?.changed || missingSelections(previous.rows,
              [...pool, ...all.flatMap(y => y.body.ideas || [])]);
            try {
              parseSeriesCollision(saved, v.sources);
              matchOccurrences(previous.rows, all);
            } catch (error) {
              if (!error.reason) throw error;
              changed = true;
            }
            if (changed) {
              const review = compareSeriesCollision(saved, v.sources, all, items, pool);
              const copy = await transfer(review, async () =>
                JSON.stringify(await loadScope()) === JSON.stringify(all));
              if (!current()) return;
              if (!copy) return close();
              saved = copy;
              previous = parseSeriesCollision(copy, v.sources);
            }
          }
          const edit = screen(labels[mode] + ' · výskyty');
          back(edit, box, true);
          const kind = mode === 'merge' ? 'merge' : 'replacement';
          const selected = new Map();
          const reads = all.map((x) => {
            edit.append(card({ ...x, ...windowOf(x.body) }, 'Platí'));
            const join = select(edit, 'Výsledek', [
              ['', 'Samostatný řádek'],
              ...all.filter((y) => y !== x).map((y) => [y.id, 'Připojit k ' + interval(y.body)]),
            ]);
            const fields = el('div');
            edit.append(fields);
            join.onchange = () => (fields.hidden = !!join.value);
            const read = editor(
              fields,
              button,
              [
                ['Čas nabídky', draft],
                ['Čas výskytu', x.body],
              ],
              items,
              [...pool, ...all.flatMap((y) => y.body.ideas || [])],
            );
            const value = () => join.value
              ? { id: x.id, join: join.value }
              : { source: x.id, extra: [], ...read() };
            value.snapshot = () => ({ id: x.id, rev: x.rev, baseline: baseline(x), join: join.value,
              ...read.snapshot(), extra: selected.get(x.id) || [] });
            value.restore = row => {
              read.restore(row);
              join.value = row.join;
              fields.hidden = !!row.join;
              selected.set(x.id, row.extra);
            };
            return value;
          });
          function applySeries(state) {
            const ordered = matchOccurrences(state.rows, all);
            ordered.forEach((row,i) => reads[i].restore(row));
          }
          if (previous) {
            try { applySeries(previous); }
            catch (error) { content.replaceChildren(box); throw error; }
          }
          const snapshot = () => seriesCollisionBody(range, offered, v.rights?.catalog ?? 0,
            ideas, v.sources, mode, scopes, reads.map(f => f.snapshot()));
          const active = attachDraft(edit, kind, previous ? saved : null, snapshot,
            body => applySeries(parseSeriesCollision({ kind, body }, v.sources)));
          if (!previous) active.edit();
          button(
            edit,
            'Zkontrolovat překryvy',
            async () => {
              if (!navigator.onLine) fail('K ověření překryvů potřebuješ připojení.');
              const values = reads.map((f) => f()),
                rows = values.filter((x) => x.source);
              for (const x of values.filter((x) => x.join)) {
                const target = rows.find((y) => y.source === x.join);
                if (!target) fail('Připojuj výskyty jen k samostatným řádkům.');
                target.extra.push({ kind: 'booking', id: x.id });
              }
              const extras = el('section', el('h2', 'Další dotčené termíny'));
              back(extras, edit);
              const picks = [];
              for (const row of rows) {
                const original = all.find((x) => x.id === row.source).body;
                const impacts = await preview(windowOf(original), toUTC(row));
                extras.append(card(toUTC(row), 'Nový čas'));
                context(extras, impacts);
                for (const x of impacts.sources.filter(
                  (x) =>
                    x.hits.length &&
                    !x.series &&
                    (x.state === 'confirmed' || (mode === 'merge' && x.state === 'open')),
                )) {
                  picks.push([
                    input(
                      extras,
                      'Připojit · ' + labels[x.kind] + ' ' + interval(x) + ' · ' + x.id,
                      'checkbox',
                    ),
                    row,
                    x,
                  ]);
                }
              }
              const changed = [];
              for (const row of rows) {
                for (const old of selected.get(row.source) || []) {
                  const found = picks.find(([,r,x]) => r === row && sourceKey(x) === old.signature);
                  if (found) found[0].checked = true;
                  else changed.push(old);
                }
              }
              if (changed.length && !confirm('Některé připojené termíny se změnily nebo zmizely. Vynechat je a zkontrolovat nový výběr?')) return;
              const update = () => {
                for (const row of rows) selected.set(row.source, []);
                for (const [c,row,x] of picks) if (c.checked)
                  selected.get(row.source).push({ ...key(x), signature: sourceKey(x) });
                active.edit();
              };
              if (changed.length) update();
              extras.addEventListener('change', update);
              active.attachStatus(extras);
              content.replaceChildren(extras);
              d.scrollTop = 0;
              button(
                extras,
                'Zkontrolovat celou sérii',
                async () => {
                  if (!navigator.onLine) fail('Kontrola série vyžaduje připojení.');
                  const inputRows = structuredClone(rows);
                  for (const [c, row, x] of picks)
                    if (c.checked)
                      inputRows.find((y) => y.source === row.source).extra.push(key(x));
                  const plan = await rpc('series_collision_preview', {
                    p_data: { mode, scopes, rows: inputRows },
                  });
                  const version = await active.flush();
                  if (!version) fail('Nejdřív ulož koncept návrhu.');
                  const review = screen('Kontrola všech výskytů');
                  back(review, extras);
                  review.append(el('p', notice));
                  showPlan(review, plan);
                  command(review, 'Odeslat ke schválení', 'series_collision', 'submit', plan, [], {}, version);
                },
                true,
              );
            },
            true,
          );
        }
        for (const mode of ['merge','alternative'])
          button(box, mode === 'merge' ? 'Sloučit výskyty' : 'Navrhnout alternativu', () => prepareSeries(mode));
        if (seriesSaved) await prepareSeries(seriesSaved.mode, seriesSaved);
        return;
      }
      function prepare(name, booking, resume = false) {
        const edit = screen(labels[name]);
        back(edit, box, true);
        const choices = [];
        if (name === 'offer_merge') {
          edit.append(el('p', 'Vybrané nabídky se do rozhodnutí pozastaví.'));
          for (const x of offers)
            choices.push([
              input(edit, interval(x) + ' · ' + x.author + ' · ' + x.id, 'checkbox'),
              x,
            ]);
        }
        const read = editor(
          edit,
          button,
          [
            ['Čas nové nabídky', draft],
            ...v.sources.filter((x) => x.hits.length).map((x) => [interval(x), x]),
          ],
          items,
          pool,
        );
        const kind = name === 'alternative' ? 'replacement' : 'merge';
        const selection = () => choices.filter(([c]) => c.checked).map(([,x]) => x.id);
        const snapshot = () => collisionBody(range, offered, v.rights?.catalog ?? 0, ideas,
          name, booking, v.sources, read.snapshot(), selection());
        function apply(data) {
          read.restore(data);
          for (const [c,x] of choices) c.checked = data.selected.includes(x.id);
        }
        if (resume) {
          try { apply(restored); }
          catch (error) {
            content.replaceChildren(box);
            throw error;
          }
        }
        const active = attachDraft(edit, kind, resume ? saved : null, snapshot,
          body => apply(parseCollision({ kind, body }, v.sources)));
        button(
          edit,
          'Zkontrolovat návrh',
          async () => {
            if (!navigator.onLine) fail('K ověření překryvů potřebuješ připojení.');
            const result = read(),
              target = toUTC(result);
            const sources = choices.filter(([c]) => c.checked).map(([, x]) => x.id);
            if (choices.length && !sources.length) fail('Vyber nabídky ke sloučení.');
            const alt = name === 'alternative';
            const fresh = await preview(...(alt ? [target] : [draft, target]));
            const affected = alt
              ? plans(fresh)
              : fresh.sources.filter((x) =>
                  booking ? x.id === booking.id : sources.includes(x.id),
                );
            if (!affected.length || (choices.length && affected.length !== sources.length))
              fail('Chybí dotčený termín. Zkontroluj čas a otevři nový náhled.');
            if (affected.some((x) => x.series || !['confirmed', 'open'].includes(x.state)))
              fail('Chráněný termín nebo série. Začni znovu s vybraným časem.');
            const version = await active.flush();
            if (!version) fail('Nejdřív ulož koncept návrhu.');
            if (!current()) return;
            const review = screen('Kontrola návrhu');
            back(review, edit);
            review.append(el('p', notice));
            for (const x of affected)
              review.append(
                card(
                  x,
                  alt
                    ? 'Zruší se celý termín'
                    : booking
                      ? 'Platí do přijetí'
                      : 'Pozastaví se a po přijetí bude nahrazeno',
                ),
              );
            const body = result.body;
            review.append(
              card(
                {
                  ...target,
                  ...body,
                  activities: body.ids.map((id) => items.find((i) => i.id === id).label),
                  ideas: body.ideas.map((i) =>
                    pool.find((j) => j.id === i.id && (j.version ?? j.content_rev) === i.version),
                  ),
                },
                'Navrženo',
              ),
            );
            context(review, {
              ...fresh,
              sources: fresh.sources.filter((x) => !affected.includes(x)),
            });
            const data = {
              preview: fresh,
              body,
              ...(alt
                ? { replace: affected.map(key) }
                : { target: fresh.windows.at(-1), ...(!booking && { sources }) }),
            };
            command(
              review,
              'Odeslat ke schválení',
              name,
              'submit',
              data,
              affected,
              booking ? { p_slot: booking.id, p_rev: affected[0].rev.change } : {},
              version,
            );
          },
          true,
        );
      }
      if (restored) {
        const booking = hits.find(x => x.kind === 'booking' && x.id === restored.booking);
        if ((restored.mode === 'booking_merge' && !booking) ||
            (restored.mode === 'offer_merge' && !offers.length) ||
            (restored.mode === 'alternative' && !hits.length))
          fail('Zdroj návrhu už není dostupný.');
        prepare(restored.mode, booking, true);
      }
      if (offers.length) button(box, 'Sloučit nabídky', () => prepare('offer_merge'));
      for (const x of hits.filter((x) => x.kind === 'booking' && x.state === 'confirmed'))
        button(box, 'Sloučit s rezervací ' + interval(x), () => prepare('booking_merge', x));
      if (hits.length) {
        box.append(el('p', 'Pro nahrazení více plánů jedním termínem vyber alternativu.'));
        button(box, 'Navrhnout alternativu', () => prepare('alternative'));
      } else if (ordinary)
        button(box, 'Nabídnout samostatně', () => {
          close();
          return ordinary();
        });
    }
    function toUTC(x) {
      return { start: utc(...x.start.split('T')), end: utc(...x.end.split('T')) };
    }

    async function list(records) {
      const entries = [];
      for (const name of ['offer_merge', 'alternative', 'series_collision']) {
        for (const x of await rpc(name + 's', {})) entries.push([name, x]);
      }
      for (const c of records.filter((x) => x.proposal)) {
        for (const x of await rpc('booking_merges', { p_slot: c.id }))
          if (x.state === 'pending') entries.push(['booking_merge', x]);
      }
      const box = screen('Čekající návrhy');
      if (!entries.length)
        box.append(
          el(
            'p',
            'Žádné čekající návrhy v přehledu. Sloučení rezervací se načítají pro zobrazené období.',
          ),
        );
      for (const [name, x] of entries) {
        const time = x.plan?.rows[0] || x.proposal || x.windows?.[0] || x;
        button(
          box,
          labels[name] + ' · ' + interval(time) + (x.mine ? ' · Odesláno' : ' · K rozhodnutí'),
          () => open(name, x.id || x.slot, box),
        );
      }
    }
    async function open(name, id, previous) {
      const booking = name === 'booking_merge',
        alt = name === 'alternative';
      const rows = await rpc(name + 's', booking ? { p_slot: id } : { p_id: id });
      const x = booking ? rows.find((x) => x.state === 'pending') : rows[0];
      if (!x) fail('Návrh už není dostupný.');
      const pending = x.state === 'pending';
      const sources = x.plan
        ? x.plan.rows.flatMap((r) => r.sources)
        : booking
          ? [x.original]
          : x.sources.map((s) => s.original || s);
      const box = screen(labels[name] + ' · ' + labels[x.state]);
      if (previous) back(box, previous);
      if (pending) box.append(el('p', notice));
      if (x.plan) showPlan(box, x.plan);
      else {
        for (const s of sources)
          box.append(
            card(
              s,
              alt ? 'Náhrada celého termínu' : booking ? 'Původní rezervace' : 'Původní nabídka',
            ),
          );
        box.append(card(x.proposal || { ...x, ...x.windows?.[0] }, 'Navrženo'));
      }
      if (!pending) return outcomes(box, x, sources);
      if (name === 'offer_merge')
        box.append(
          el(
            'p',
            'Zdrojové nabídky jsou pozastavené. Po odmítnutí nebo stažení se obnoví jen dosud dostupné termíny.',
          ),
        );
      const ref = booking ? {} : { id: x.id, rev: x.rev };
      const args = booking ? { p_slot: id, p_rev: x.rev } : {};
      const actions = el('div');
      box.append(actions);
      command(
        actions,
        x.mine ? 'Stáhnout návrh' : 'Odmítnout',
        name,
        x.mine ? 'withdraw' : 'decline',
        ref,
        sources,
        args,
      );
      if (x.mine) return;
      let accept = ref;
      if (x.plan) accept = { ...ref, plan: x.plan };
      else {
        const fresh = await preview(...(x.windows || [windowOf(x)]));
        box.append(el('h3', 'Aktuální stav'));
        context(box, fresh);
        if (alt) {
          const current = plans(fresh);
          if (JSON.stringify(current) !== JSON.stringify(sources))
            fail('Dotčené plány se změnily. Je potřeba nový návrh.');
          accept = { ...ref, preview: fresh, replace: x.replace };
        }
      }
      command(box, 'Přijmout celý návrh', name, 'accept', accept, sources, args);
    }
    const adjust = (...args) =>
      adjustTime(...args, {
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
        refresh: () => current() && refresh(),
      });
    const api = { begin, list, open, adjust };
    run(() => task(api));
  }
  return {
    close,
    adjust: (...args) => launch((api) => api.adjust(...args)),
    resume: (range, offered, ideas, saved, links) => launch(api => api.begin(range, offered, ideas, null, true, saved, links)),
    begin: (...args) => launch((api, recheck) => api.begin(...args, recheck)),
    list: (records) => launch((api) => api.list(records)),
    open: (name, id) => launch((api) => api.open(name, id)),
  };
}
