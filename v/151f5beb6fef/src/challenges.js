import { safe } from './ui.js';
import { mark } from './marks.js';
import { iconSvg } from './icon-picker.js';
import { panel } from './household.js';
import { day, fmt, tomorrow, utc } from './time.js';

const labels = { once: 'Jednorázová', count: 'Postupová', streak: 'Denní série' };
const owners = { both: 'Oba', daniel: 'Dan', gabriela: 'Gabriela' };
const icons = { once: 'flag', count: 'target', streak: 'fire' };
const date = (k) => fmt(day(k), { day: 'numeric', month: 'short', year: 'numeric' });
const choice = (id, label, style = '') =>
  `<button type="button" class="${style}" data-choice="${id}">${label}</button>`;
export function limitError(kind, goal, due, today) {
  if (!due) return '';
  const days = (Date.parse(due) - Date.parse(today)) / 86400000 + 1;
  if (!Number.isInteger(days) || days < 1) return 'Vyber dnešek nebo pozdější den.';
  if (kind === 'streak' && goal > days) return 'Na celou sérii potřebuješ alespoň ' + goal + ' dní.';
  return '';
}
export function progressBar(c) {
  if (c.kind === 'once')
    return (
      '<span class="ch-once">' +
      mark(c.status === 'done' ? 'achieved' : 'open') +
      ' ' +
      (c.ready ? 'Cíl dosažen' : c.status === 'done' ? 'Splněno' : 'Jeden krok') +
      '</span>'
    );
  const pieces = Math.min(c.goal, 12);
  const bars = Array.from(
    { length: pieces },
    (_, i) =>
      '<i class="ch-piece"><svg width="100%" height="100%"><rect height="100%" width="' +
      Math.max(0, Math.min(100, ((pieces * c.amount) / c.goal - i) * 100)) +
      '%"/></svg></i>',
  ).join('');
  return (
    '<span class="ch-meter"><span class="ch-track" aria-hidden="true">' +
    bars +
    '</span><b>' +
    c.amount +
    ' / ' +
    c.goal +
    '</b></span>'
  );
}
function meta(c, today) {
  const limit = !c.due ? '' : c.due === today ? 'Dnes' : 'Do ' + date(c.due);
  return [
    owners[c.target],
    c.ready ? 'K odeslání' : c.status === 'done' ? 'Hotovo' : c.status === 'expired' ? 'Čas vypršel' : limit,
    c.kind === 'streak' && c.today && c.status === 'active' ? 'Dnes ✓' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
function card(c, today) {
  const title = safe(c.title);
  return `<article class="ch-card ch-${c.kind} ch-${c.status}">
 <button data-ch-id="${c.id}" class="ch-main"><span class="ch-badge">${iconSvg(c.status === 'done' ? 'trophy' : icons[c.kind])}</span>
 <span><strong>${title}</strong><small>${safe(meta(c, today))}</small>${progressBar(c)}</span></button>
 ${c.canMark ? `<button class="ch-quick" data-ch-mark="${c.id}" aria-label="${c.kind === 'count' ? 'Přidat bod' : 'Splnit'} · ${title}">${mark(c.kind === 'count' ? 'plus' : 'yes')}</button>` : ''}</article>`;
}
const rules = [
  ['task_source', 'tasks', 'Kategorie úkolů'],
  ['idea_source', 'ideas', 'Seznam nápadů'],
];
export function sourceLabel(c, sources) {
  return rules
    .flatMap(([field, key]) =>
      c[field] ? [sources?.[key]?.find((x) => x.id === c[field])?.name || 'Nedostupný zdroj'] : [],
    )
    .join(' + ');
}
function editRules(show, c, sources, save, back) {
  const values = { task_source: c.task_source || null, idea_source: c.idea_source || null };
  function overview() {
    show(
      'Počítat automaticky',
      '<div class="ch-detail">' +
        rules
          .map(([field, key, label]) =>
            choice(
              field,
              label +
                ' · ' +
                safe(
                  values[field]
                    ? sources[key].find((x) => x.id === values[field])?.name || 'Nedostupný zdroj'
                    : 'Vypnuto',
                ),
            ),
          )
          .join('') +
        '<p>Počítají se nová splnění. Body můžeš přidávat i ručně.</p>' +
        (values.idea_source && c.target !== 'both' ? '<p>U nápadů je potřeba potvrdit účast.</p>' : '') +
        choice('apply', 'Uložit', 'primary') +
        '</div>',
      (a, dlg) => {
        if (a === 'apply') return save(values, dlg);
        const [field, key, label] = rules.find((r) => r[0] === a);
        const entries = sources[key];
        show(
          label,
          '<div class="ch-detail">' +
            (entries.length ? '' : '<p>Zatím tu nic není.</p>') +
            entries.map((x) => choice(x.id, safe(x.name), values[field] === x.id ? 'primary' : '')).join('') +
            choice('off', 'Vypnout') +
            '</div>',
          (id) => {
            values[field] = id === 'off' ? null : id;
            overview();
          },
          overview,
        );
      },
      back,
    );
  }
  overview();
}
export function challengePage(
  root,
  data,
  role,
  write,
  history = false,
  feedback = null,
  setHistory = () => {},
  visitGoal,
  node,
) {
  const visible = data.items.filter((c) => (c.status !== 'active') === history);
  const order = (c) => c.due || '9999-12-31';
  if (!history) visible.sort((a, b) => order(a).localeCompare(order(b)));
  const box = root.querySelector('.ch-view');
  const render = (past) => {
    setHistory(past);
    challengePage(root, data, role, write, past, null, setHistory, visitGoal);
  };
  box.innerHTML = `<div class="tb-bar ch-head"><button data-action="back" aria-label="Běžné úkoly">‹</button><h2>${history ? 'Historie výzev' : 'Výzvy'}</h2>
 <button data-ch-history aria-label="${history ? 'Aktivní výzvy' : 'Historie výzev'}" aria-pressed="${history}">${mark(history ? 'open' : 'pending')}</button>
 <button class="primary" data-ch-new aria-label="Nová výzva">${mark('plus')}</button></div>
 <div class="ch-list">${visible.map((c) => card(c, data.day)).join('') || '<p class="tb-empty">' + (history ? 'Zatím žádné ukončené výzvy.' : 'První výzvu přidáš přes ＋.') + '</p>'}</div>`;
  const find = (id) => data.items.find((c) => c.id === id);
  const goals = data.goals || [];
  const available = goals.filter(
    (g) => g.state === 'open' && !data.items.some((c) => c.status === 'active' && c.destination === g.node),
  );
  const destination = (c) => goals.find((g) => g.node === c.destination);
  const title = (g) => safe(g.name) + ' · ' + safe(g.title);
  const showGoal = (g) => choice('visit', '↗ ' + title(g));
  function link(c, g, show, back) {
    show(
      'Propojit s cílem',
      `<div class="ch-detail"><h3>${safe(c.title)} → ${title(g)}</h3><p>${safe(g.description)}</p><p>Po splnění odešleš cíl druhému ke schválení.</p>${choice('link', 'Propojit', 'primary')}</div>`,
      (_, dlg) => {
        dlg.close();
        change('link', c, { node: g.node, version: g.version });
      },
      back,
    );
  }
  function fromGoal() {
    const g = goals.find((g) => g.node === node);
    const show = panel(root);
    if (!g) return show('Cíl už není dostupný', '', () => {});
    const linked = data.items.filter((c) => c.destination === node);
    const free = data.items.filter((c) => !c.linked && c.status === 'active');
    function list() {
      show(
        g.title,
        '<div class="ch-detail">' +
          linked.map((c) => choice(c.id, safe(c.title) + ' · ' + safe(meta(c, data.day)))).join('') +
          (available.includes(g)
            ? (free.length ? choice('existing', 'Vybrat výzvu') : '') +
              choice('new', '＋ Nová výzva', 'primary')
            : linked.length
              ? ''
              : '<p>Bez propojené výzvy.</p>') +
          showGoal(g) +
          '</div>',
        (a, dlg) => {
          if (a === 'existing') return pick();
          dlg.close();
          if (a === 'new') return createChallenge(root, data.day, role, write, g, data.sources);
          if (a === 'visit') return visitGoal(g);
          detail(find(a));
        },
      );
    }
    function pick() {
      show(
        'Vybrat výzvu',
        '<div class="ch-detail">' + free.map((c) => choice(c.id, safe(c.title))).join('') + '</div>',
        (a) => link(find(a), g, show, pick),
        list,
      );
    }
    list();
  }
  const change = (action, c, extra = {}) => {
    if (['mark', 'submit'].includes(action) && c.linked && c.amount + 1 >= c.goal && !extra.signed) {
      const g = destination(c);
      if (g?.state !== 'open') return detail(c);
      return panel(root)(
        c.ready ? 'Odeslat cíl?' : 'Dokončit výzvu?',
        `<div class="ch-detail"><h3>${title(g)}</h3><p>${safe(g.description)}</p><p>Cíl odešleš druhému ke schválení. Poslední bod už nepůjde vrátit.</p>${choice('send', c.ready ? 'Odeslat ke schválení' : 'Splnit a odeslat', 'primary')}</div>`,
        (_, dlg) => {
          dlg.close();
          change(action, c, { signed: true });
        },
      );
    }
    write(
      action,
      { id: c.id, rev: c.rev, ...extra, day: data.day, request: crypto.randomUUID() },
      action === 'undo' ? false : history,
    );
  };
  if (feedback) {
    const c = find(feedback.id);
    const note = document.createElement('div');
    note.className = 'ch-note';
    note.setAttribute('role', 'status');
    note.innerHTML = feedback.signed
      ? 'Cíl čeká na schválení.'
      : feedback.action === 'rules'
        ? 'Pravidla uložena.'
        : feedback.action === 'link'
          ? 'Výzva propojena.'
          : feedback.action === 'unlink'
            ? 'Výzva odpojena.'
            : feedback.action === 'undo'
              ? 'Záznam vrácen.'
              : feedback.action === 'create'
                ? 'Výzva vytvořena.'
                : (c?.status === 'done' ? 'Výzva splněna!' : 'Zapsáno.') +
                  (c?.canUndo ? ' <button data-ch-undo>Zpět</button>' : '');
    box.querySelector('.ch-head').after(note);
  }
  box.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || root.inert) return;
    const d = b.dataset;
    if ('chHistory' in d) return render(!history);
    if ('chNew' in d) return createChallenge(root, data.day, role, write, null, data.sources);
    if ('chUndo' in d) return change('undo', find(feedback.id));
    if (d.chMark) return change('mark', find(d.chMark));
    if (!d.chId) return;
    detail(find(d.chId));
  };
  function detail(c) {
    const show = panel(root);
    const g = destination(c);
    const canFinish = !c.linked || c.amount + 1 < c.goal || g?.state === 'open';
    show(
      labels[c.kind],
      `<div class="ch-detail ch-${c.kind}"><h3>${safe(c.title)}</h3>${progressBar(c)}
   <p>${safe(meta(c, data.day))}</p>${c.due && c.status !== 'active' ? '<p>Termín · ' + date(c.due) + '</p>' : ''}
   ${c.kind === 'streak' ? '<p>Jeden bod za den. Po vynechání dne začínáš znovu.</p>' : ''}
   ${data.sources && c.status === 'active' && !c.ready ? choice('rules', 'Automaticky · ' + safe(sourceLabel(c, data.sources) || 'Vypnuto')) : ''}
   ${c.ready && canFinish ? (['both', role.toLowerCase()].includes(c.target) ? choice('submit', 'Odeslat cíl', 'primary') : '<p>Čeká na odeslání druhým.</p>') : ''}
   ${g ? showGoal(g) + (g.state === 'pending' ? '<p>Čeká na schválení.</p>' : g.state === 'achieved' ? '<p>Cíl splněn.</p>' : '') : c.linked ? '<p>Cíl se změnil.</p>' : available.length && c.status === 'active' ? choice('choose', 'Propojit s cílem') : ''}
   ${!canFinish && c.status === 'active' ? '<p>Pro samostatné dokončení odpoj cíl.</p>' : ''}
   ${c.linked && c.status !== 'done' ? choice('unlink', 'Odpojit cíl') : ''}
   ${c.canMark && canFinish ? choice('mark', c.kind === 'count' ? '＋ Přidat bod' : c.kind === 'once' ? '✓ Splnit' : '✓ Splnit dnes', 'primary') : ''}
   ${c.canUndo ? choice('undo', 'Vrátit poslední záznam') : ''}</div>`,
      (a, dlg) => {
        if (a === 'rules')
          return editRules(
            show,
            c,
            data.sources,
            (values, d) => {
              d.close();
              change('rules', c, values);
            },
            () => {
              dlg.close();
              detail(c);
            },
          );
        if (a === 'choose') {
          const pick = () =>
            show(
              'Vybrat cíl',
              '<div class="ch-detail">' + available.map((x) => choice(x.node, title(x))).join('') + '</div>',
              (id) =>
                link(
                  c,
                  available.find((x) => x.node === id),
                  show,
                  pick,
                ),
              () => {
                dlg.close();
                detail(c);
              },
            );
          return pick();
        }
        dlg.close();
        if (a === 'visit') return visitGoal(g);
        change(a, c);
      },
    );
  }
  if (node) fromGoal();
}
function createChallenge(root, today, role, write, goal, sources) {
  const show = panel(root);
  const draft = { day: today, target: role.toLowerCase(), due: null, title: '', kind: 'once', goal: 1 };
  if (goal) Object.assign(draft, { node: goal.node, version: goal.version, title: goal.title });
  const grid = (options) =>
    '<div class="ch-grid">' +
    Object.entries(options)
      .map(([id, name]) => choice(id, (icons[id] ? iconSvg(icons[id]) : '') + name))
      .join('') +
    '</div>';
  function type() {
    show('Nová výzva', grid(labels), (kind) => {
      if (kind !== draft.kind) draft.goal = kind === 'once' ? 1 : kind === 'count' ? 5 : 7;
      draft.kind = kind;
      name();
    });
  }
  function name() {
    const multi = draft.kind !== 'once';
    const s = show(
      labels[draft.kind],
      `<div class="ch-editor"><label>Název<input name="chTitle" maxlength="120" required placeholder="${draft.kind === 'streak' ? 'Každý den ven' : draft.kind === 'count' ? 'Přečíst knihy' : 'Vyjít na Sněžku'}"></label>
  ${multi ? '<label>' + (draft.kind === 'count' ? 'Kolikrát' : 'Dní v řadě') + '<input name="chGoal" type="number" inputmode="numeric" min="2" max="9999" step="1" required></label>' : ''}
  ${choice('next', 'Další', 'primary')}</div>`,
      () => {
        draft.title = title.value.trim();
        title.value = draft.title;
        if (!title.reportValidity() || (goal && !goal.reportValidity())) return;
        if (goal) draft.goal = +goal.value;
        who();
      },
      type,
    );
    const title = s.querySelector('[name=chTitle]'),
      goal = s.querySelector('[name=chGoal]');
    title.value = draft.title;
    if (goal) goal.value = draft.goal;
    s.oninput = () => {
      draft.title = title.value;
      if (goal) draft.goal = goal.value;
    };
  }
  function who() {
    show(
      'Pro koho?',
      grid(owners),
      (target) => {
        draft.target = target;
        limit();
      },
      name,
    ).oninput = null;
  }
  function limit() {
    show(
      'Časový limit',
      grid({ none: 'Bez limitu', date: 'Do data' }),
      (key) => {
        if (key === 'none') {
          draft.due = null;
          summary();
        } else deadline();
      },
      who,
    );
  }
  function deadline() {
    const s = show(
      'Do kdy?',
      `<div class="ch-editor"><input aria-label="Termín" type="date" min="${today}" required><p role="alert"></p>${choice('next', 'Další', 'primary')}</div>`,
      () => {
        if (!el.reportValidity()) return;
        const error = limitError(draft.kind, draft.goal, el.value, today);
        if (error) {
          s.querySelector('p').textContent = error;
          return;
        }
        draft.due = el.value;
        summary();
      },
      limit,
    );
    const el = s.querySelector('input');
    el.value = draft.due || '';
  }
  function summary() {
    show(
      'Shrnutí',
      `<div class="ch-detail"><h3>${safe(draft.title)}</h3><p>${labels[draft.kind]}${draft.kind === 'once' ? '' : ' · ' + draft.goal + (draft.kind === 'count' ? '×' : ' dní')}</p>
  <p>${draft.target === 'both' ? 'Oba · společný postup' : owners[draft.target]}</p>
  <p>${draft.due ? 'Do ' + date(draft.due) + ' včetně' : 'Bez limitu'}</p>
  ${goal ? '<p>↗ ' + safe(goal.name) + ' · ' + safe(goal.title) + '</p>' : ''}
  ${sources ? choice('rules', 'Automaticky · ' + safe(sourceLabel(draft, sources) || 'Vypnuto')) : ''}
  ${choice('save', 'Vytvořit výzvu', 'primary')}</div>`,
      (a, dlg) => {
        if (a === 'rules')
          return editRules(
            show,
            draft,
            sources,
            (values) => {
              Object.assign(draft, values);
              summary();
            },
            summary,
          );
        dlg.close();
        write('create', { ...draft, id: crypto.randomUUID(), request: crypto.randomUUID() }, false);
      },
      limit,
    );
  }
  type();
}

// Re-evaluate the calendar day on the server, also after a sleeping phone wakes up.
export function watchDay(root, serverDay, reload) {
  let timer;
  const midnight = Date.parse(utc(tomorrow(serverDay), '00:00'));
  const schedule = () => {
    timer = setTimeout(check, Math.max(1000, Math.min(90000000, midnight - Date.now() + 250)));
  };
  function check() {
    clearTimeout(timer);
    if (root.hidden || document.hidden) return;
    if (Date.now() < midnight) return schedule();
    if (root.inert || root.querySelector('dialog[open]') || !navigator.onLine) {
      timer = setTimeout(check, 5000);
      return;
    }
    reload();
  }
  document.addEventListener('visibilitychange', check);
  if (Date.now() < midnight) schedule();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
  };
}
