import { createDraftStore, draftBody } from './drafts.js';

const opened = new Set();
export function clearWorkflows() {
  for (const close of [...opened].reverse()) close();
}

function element(parent, tag, text = '', className = '') {
  const item = document.createElement(tag);
  item.textContent = text;
  item.className = className;
  parent.append(item);
  return item;
}

const messages = {
  conflict: 'Jinde už je novější verze. Úpravy zůstaly tady. Můžeš je uložit jako samostatnou kopii.',
  not_found: 'Koncept už není dostupný.',
  invalid_draft: 'Tuto verzi konceptu nelze bezpečně zpracovat.',
  expired: 'Přihlášení vypršelo.',
};

export function workflowModal(title, store, host) {
  const dialog = element(host || document.body, host ? 'section' : 'dialog', '', 'workflow');
  dialog.setAttribute('aria-label', title);
  const head = element(dialog, 'div', '', 'wf-head');
  const heading = element(head, 'h2', title);
  heading.tabIndex = -1;
  let resolve;
  const result = new Promise((done) => { resolve = done; });
  const controller = new AbortController();
  const live = () => !controller.signal.aborted && store.active();
  function close(value) {
    if (!opened.delete(close)) return;
    controller.abort();
    if (!host) dialog.close();
    dialog.remove();
    resolve(value);
  }
  opened.add(close);
  const cancel = element(head, 'button', 'Zavřít');
  let canDismiss = () => true;
  cancel.onclick = () => { if (canDismiss()) close(); };
  if (host) head.remove();
  const content = element(dialog, 'div');
  const alert = element(dialog, 'p');
  alert.setAttribute('role', 'alert');
  const status = element(dialog, 'p');
  status.setAttribute('role', 'status');
  const actions = element(dialog, 'div', '', 'wf-actions');
  let busy = false;
  dialog.oncancel = (e) => {
    e.preventDefault();
    if (!busy && canDismiss()) close();
  };
  async function run(fn) {
    if (busy || !live()) return;
    busy = true;
    alert.textContent = status.textContent = '';
    cancel.disabled = actions.inert = true;
    try {
      const work = fn();
      if (work?.then) content.inert = true;
      await work;
    } catch (error) {
      if (live()) {
        alert.textContent = messages[error?.message] ?? 'Akci se nepodařilo ověřit. Zkus to znovu.';
        alert.scrollIntoView({ block: 'nearest' });
      }
    } finally {
      busy = false;
      cancel.disabled = content.inert = actions.inert = false;
    }
  }
  function button(parent, text, fn, primary = false) {
    const b = element(parent, 'button', text, primary ? 'wf-primary' : '');
    b.type = 'button';
    b.onclick = () => run(fn);
    return b;
  }
  return { dialog, heading, content, status, alert, actions, result, close, live, run, button,
    beforeDismiss(fn) { canDismiss = fn; }, signal: controller.signal };
}

// Create per authenticated session. Editors own their domain validation and submission.
export function createWorkflows(auth, editors, hideSecrets) {
  const store = createDraftStore(auth);
  const definitions = new Map(Object.entries(editors));

  async function open(kind, saved, initial) {
    const spec = definitions.get(kind);
    if (!spec || !store.active()) throw new Error('expired');
    const ui = workflowModal(spec.title, store);
    spec.signal?.addEventListener('abort', () => ui.close(), { signal: ui.signal });
    const mobile = matchMedia('(max-width: 760px)');
    const issuesBox = element(ui.content, 'div');
    issuesBox.setAttribute('role', 'alert');
    issuesBox.hidden = true;
    const panels = spec.steps.map((name) => {
      const field = element(ui.content, 'fieldset');
      element(field, 'legend', name);
      return field;
    });
    ui.content.className = 'wf-fields';
    const review = element(ui.content, 'div', '', 'wf-review');
    const last = panels.length;
    let step = Math.min(saved?.body.step ?? 0, last);
    let version = saved ?? { id: crypto.randomUUID(), kind, rev: 0 };
    let editor, dirty = !saved, pending, receipt;
    let edited = false;
    if (spec.confirmDiscard) ui.beforeDismiss(() =>
      !edited || !!pending || confirm('Zahodit neuložené změny zadání?'));
    const markDirty = () => {
      edited = true;
      dirty = true;
      ui.status.textContent = '';
      if (!mobile.matches || step === last) summarize();
    };
    try {
      editor = spec.mount({
        panels, body: saved?.body ?? initial, signal: ui.signal,
        refresh: () => { if (ui.live() && !review.hidden) summarize(); },
        changed: markDirty, nested: (name, data) => open(name, null, data),
      });
    } catch (error) {
      ui.close();
      throw error;
    }
    ui.content.addEventListener('input', markDirty);
    ui.content.addEventListener('change', markDirty);
    function summarize() {
      review.textContent = 'Souhrn\n' + editor.summary();
    }
    function validate(index) {
      const invalid = panels[index].querySelector(':invalid');
      if (!invalid && editor.validate?.(index) !== false) return true;
      step = index;
      draw();
      if (invalid) requestAnimationFrame(() => {
        if (ui.live()) invalid.reportValidity();
      });
      return false;
    }
    function draw() {
      panels.forEach((field, i) => { field.hidden = mobile.matches && step !== i; });
      review.hidden = mobile.matches && step !== last;
      if (!review.hidden) summarize();
      ui.heading.textContent = spec.title + (mobile.matches ? ' · ' + (step + 1) + '/' + (last + 1) : '');
      back.hidden = !mobile.matches || step === 0;
      next.hidden = !mobile.matches || step === last;
      send.hidden = (!editor.submit && !editor.commit) || (mobile.matches && step !== last);
    }
    function move(delta) {
      if (delta > 0 && !validate(step)) return;
      step += delta;
      draw();
      ui.dialog.scrollTop = 0;
      ui.heading.focus();
    }
    function warn(issues) {
      issuesBox.hidden = !issues.length;
      issuesBox.textContent = [...new Set(issues.map((issue) => ({
        check_reference: 'Některá položka se změnila nebo už není dostupná. Zkontroluj výběr.',
        check_time: 'Zkontroluj začátek a konec termínu.',
        review_overlap: 'Termín se překrývá s potvrzeným plánem.',
      }[issue.code] ?? 'Zkontroluj údaje konceptu.')))].join(' ');
      editor.issues?.(issues);
    }
    async function save(copy = false) {
      if (copy) {
        version = { id: crypto.randomUUID(), kind, rev: 0 };
        fork.hidden = true;
      }
      try {
        version = await store.save(version, step, editor.read());
        if (!ui.live()) return;
        dirty = edited = false;
        issuesBox.hidden = true;
        fork.hidden = true;
        ui.status.textContent = 'Koncept uložen · verze ' + version.rev;
      } catch (error) {
        if (error.message === 'conflict') fork.hidden = false;
        throw error;
      }
    }
    async function submit() {
      if (!pending) {
        for (let i = 0; i < last; i++) if (!validate(i)) return;
        // Existing endpoints without request IDs must never enter the retry path.
        if (editor.commit) {
          const outcome = await editor.commit();
          if (!ui.live()) return;
          if (outcome?.confirmed) ui.close(outcome.value);
          else if (outcome?.unknown) {
            for (const field of panels) field.disabled = true;
            pending = {};
            back.hidden = next.hidden = send.hidden = true;
            ui.alert.textContent = 'Výsledek není známý. Zavři editor a obnov přehled před dalším uložením.';
          } else ui.alert.textContent = outcome?.reason || 'Změny nebyly uloženy.';
          return;
        }
        if (version.rev && dirty) {
          ui.alert.textContent = 'Nejdřív ulož změny konceptu.';
          return;
        }
        let body = draftBody(step, editor.read());
        if (version.rev) {
          const fresh = await store.get(version.id);
          if (!ui.live()) return;
          if (fresh.rev !== version.rev || fresh.submission_id !== version.submission_id) {
            fork.hidden = false;
            throw new Error('conflict');
          }
          body = fresh.body;
          if (fresh.issues.length) {
            warn(fresh.issues);
            return;
          }
        }
        pending = { body, request: version.submission_id ?? version.id };
      }
      if (!receipt) {
        const response = await editor.submit(structuredClone(pending));
        if (!ui.live()) return;
        if (response?.confirmed === false) {
          pending = null;
          ui.alert.textContent = response.reason || 'Odeslání nebylo potvrzeno. Zkontroluj údaje.';
          return;
        }
        if (response?.confirmed !== true) throw new Error('unknown_result');
        receipt = response;
      }
      if (version.rev) await store.complete(version);
      ui.close(receipt.value);
    }
    const back = ui.button(ui.actions, 'Zpět', () => move(-1));
    const saveButton = ui.button(ui.actions, 'Uložit koncept', () => save());
    saveButton.hidden = !!editor.commit;
    const fork = ui.button(ui.actions, 'Uložit jako kopii', () => save(true));
    fork.hidden = true;
    const next = ui.button(ui.actions, 'Další', () => move(1), true);
    const send = ui.button(ui.actions, spec.submitLabel || 'Odeslat', async () => {
      try {
        await submit();
      } catch (error) {
        if (!pending) throw error;
        if (!ui.live()) return;
        for (const field of panels) field.disabled = true;
        back.hidden = next.hidden = saveButton.hidden = fork.hidden = true;
        if (receipt && ['conflict', 'not_found'].includes(error.message)) {
          send.hidden = true;
          ui.alert.textContent = 'Odesláno. Stav konceptu se mezitím změnil. Zkontroluj přehled konceptů.';
          return;
        }
        send.textContent = receipt ? 'Dokončit koncept' : 'Ověřit odeslání';
        ui.alert.textContent = receipt
          ? 'Odesláno. Nepodařilo se uzavřít koncept. Odeslání se nebude opakovat.'
          : 'Výsledek není známý. Ověř stejný požadavek před dalším krokem.';
      }
    }, true);
    mobile.addEventListener('change', () => { if (!pending) draw(); }, { signal: ui.signal });
    try {
      draw();
      if (saved?.issues.length) warn(saved.issues);
      ui.dialog.showModal();
    } catch (error) {
      ui.close();
      throw error;
    }
    return ui.result;
  }

  function browse(onlyKind) {
    if (!store.active()) throw new Error('expired');
    const titles = { task: 'Koncepty úkolů', gift: 'Koncepty dárků', goals: 'Koncepty stromů a cílů' };
    const ui = workflowModal(titles[onlyKind] || 'Moje koncepty', store);
    ui.content.className = 'wf-list';
    let last;
    const more = ui.button(ui.actions, 'Načíst další', load);
    async function load() {
      let rows;
      do {
        rows = await store.list(last);
        if (!ui.live()) return;
        last = rows.at(-1);
        more.hidden = rows.length < 30;
        if (onlyKind) rows = rows.filter(row => onlyKind === 'goals' ? definitions.has(row.kind) : row.kind === onlyKind);
      } while (!more.hidden && !rows.length);
      if (!ui.content.childElementCount && !rows.length) ui.status.textContent = 'Zatím nemáš žádné koncepty.';
      for (const row of rows) {
        const spec = definitions.get(row.kind);
        const date = new Date(row.updated_at).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' });
        const label = (spec?.draftLabel ?? spec?.title ?? 'Nedostupný editor') + ' · ' + date + ' · v' + row.rev;
        ui.button(ui.content, label, async () => {
          hideSecrets();
          const saved = await store.get(row.id);
          if (!ui.live()) return;
          if (saved.kind !== row.kind) throw new Error('invalid_draft');
          await spec.restore?.(saved.body);
          if (ui.live()) ui.close(open(saved.kind, saved));
        }).disabled = !spec;
      }

    }
    ui.dialog.showModal();
    ui.run(load);
    return ui.result;
  }
  return { start: (kind, initial) => open(kind, null, initial), browse };
}
