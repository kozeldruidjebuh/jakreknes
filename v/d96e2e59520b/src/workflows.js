import { attachSheet, phoneLayout } from './sheet.js';
import { recovery, protectDraft } from './idea-recovery.js';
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
  goal_online: 'K ověření stromu nebo šablony potřebuješ připojení. Koncept zůstává uložený.',
  idea_offline: 'K ověření seznamu a šablony potřebuješ připojení. Původní koncept zůstává uložený.',
  idea_changed: 'Seznam, šablona nebo koncept se mezitím změnily. Znovu otevři přehled.',
  transfer_changed: 'Podklady se nepodařilo znovu ověřit nebo se změnily. Zavři porovnání a znovu otevři koncept.',
  changed_series: 'Série, aktivita nebo nápad se změnily. Koncept zůstává uložený.',
  series_online: 'K ověření původní série nebo nápadu potřebuješ připojení.',
  changed_collision: 'Aktivity nebo nápady se změnily. Původní koncept zůstává uložený.',
  changed_booking: 'Nabídka se změnila nebo už není dostupná. Koncept zůstává uložený.',
  offer_unavailable: 'Nabídku nelze teď otevřít. Zkontroluj oprávnění a obnov kalendář.',
  private_list: 'Zapni zobrazení tajných nápadů a ověř dostupnost soukromého seznamu.',
  missing_list: 'Cílový seznam už není dostupný. Koncept zůstává uložený.',
  missing_template: 'Původní verze šablony není dostupná. Koncept zůstává uložený.',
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
  const cancel = element(head, 'button');
  cancel.setAttribute('aria-label', 'Zavřít');
  element(cancel, 'span', 'Zavřít');
  let canDismiss = () => true;
  cancel.onclick = () => { if (canDismiss()) close(); };
  if (host) head.remove();
  else attachSheet(dialog, controller.signal);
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
    alert.textContent = '';
    if (!status.dataset.persistent) status.textContent = '';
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

  async function open(kind, saved, initial, copy = false) {
    const spec = definitions.get(kind);
    if (!spec || !store.active()) throw new Error('expired');
    const ui = workflowModal(spec.title, store);
    spec.signal?.addEventListener('abort', () => ui.close(), { signal: ui.signal });
    const mobile = matchMedia(phoneLayout);
    const progress = document.createElement('div');
    progress.className = 'jr-progress';
    progress.setAttribute('aria-hidden', 'true');
    ui.content.before(progress);
    const segments = [...spec.steps, 'Souhrn'].map(() => element(progress, 'span'));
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
    let edited = false, protection;
    if (spec.confirmDiscard) ui.beforeDismiss(() =>
      !edited || !!pending || confirm('Zahodit neuložené změny zadání?'));
    const markDirty = () => {
      edited = true;
      dirty = true;
      if (protection) protection.edit();
      else ui.status.textContent = '';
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
        if (!ui.live()) return;
        const tiles = invalid.hidden ? invalid.closest('label')?.nextElementSibling : null;
        if (tiles?.classList.contains('ib-options')) {
          ui.alert.textContent = 'Vyber možnost pro pole „' + tiles.getAttribute('aria-label') + '“.';
          tiles.querySelector('button').focus();
        } else invalid.reportValidity();
      });
      return false;
    }
    function draw() {
      segments.forEach((segment, i) => segment.classList.toggle('reached', i <= step));
      panels.forEach((field, i) => { field.hidden = mobile.matches && step !== i; });
      review.hidden = mobile.matches && step !== last;
      if (!review.hidden) summarize();
      ui.heading.textContent = spec.title + (mobile.matches ? ' · ' + (step + 1) + '/' + (last + 1) : '');
      back.hidden = !mobile.matches || step === 0;
      next.hidden = !mobile.matches || step === last;
      const quick = spec.quickCreate && mobile.matches && step === 0;
      if (spec.quickCreate) {
        next.textContent = quick ? 'Doplnit' : 'Další';
        next.classList.toggle('wf-primary', !quick);
        progress.hidden = quick;
        if (quick) ui.heading.textContent = spec.title;
      }
      send.hidden = (!editor.submit && !editor.commit) || (mobile.matches && step !== last && !quick);
    }
    function move(delta) {
      if (delta > 0 && !validate(step)) return;
      step += delta;
      protection?.edit();
      draw();
      ui.dialog.scrollTop = 0;
      ui.heading.focus({ preventScroll: true });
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
      if (protection) {
        await protection.save(copy);
        version = protection.version();
        dirty = edited = protection.dirty();
        if (!dirty) ui.status.textContent = 'Koncept uložen · verze ' + version.rev;
        return;
      }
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
      if (protection && !navigator.onLine) {
        ui.alert.textContent = 'Odeslání vyžaduje připojení. Koncept můžeš dál upravovat.';
        return;
      }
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
        if (protection) {
          if (['goal', 'tree'].includes(kind) || (['task', 'gift'].includes(kind) && !version.rev && !protection.dirty())) protection.edit();
          await protection.sync();
          if (!ui.live()) return;
          version = protection.version();
          dirty = protection.dirty();
          if (dirty) {
            ui.alert.textContent = 'Před odesláním vyřeš synchronizaci konceptu.';
            return;
          }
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
        if (editor.atomicDraft) {
          pending.draftId = version.rev ? version.id : null;
          pending.rev = version.rev;
          protection.lock(true);
        }
      }
      if (!receipt) {
        const response = await editor.submit(structuredClone(pending));
        if (!ui.live()) return;
        if (response?.confirmed === false) {
          pending = null;
          protection?.lock(false);
          for (const field of panels) field.disabled = false;
          saveButton.hidden = false;
          send.textContent = spec.submitLabel || 'Odeslat';
          draw();
          ui.alert.textContent = response.reason || 'Odeslání nebylo potvrzeno. Zkontroluj údaje.';
          return;
        }
        if (response?.confirmed !== true) throw new Error('unknown_result');
        receipt = response;
      }
      if (version.rev && !editor.atomicDraft) await store.complete(version);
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
    if (editor.atomicDraft) {
      ui.status.dataset.persistent = 'true';
      const undo = ui.button(ui.actions, 'Vrátit ruční verzi', () => {
        if (!pending) protection.revert();
      });
      const local = ui.button(ui.actions, 'Upřednostnit místní údaje', () => protection.reconcile('local'));
      const remote = ui.button(ui.actions, 'Upřednostnit údaje z účtu', () => protection.reconcile('remote'));
      local.hidden = remote.hidden = true;
      const merge = ui.button(ui.actions, 'Sloučit změny', () => protection.reconcile());
      undo.hidden = merge.hidden = true;
      protection = protectDraft({
        auth, store, initial: version, signal: ui.signal, merge: editor.merge,
        read: () => draftBody(step, editor.read()),
        apply(body) {
          editor.apply(body);
          step = Math.min(body.step, last);
          draw();
        },
        status(text, manual) {
          ui.status.textContent = text;
          undo.hidden = !manual || !!pending;
        },
        conflict(value, choose) {
          fork.hidden = merge.hidden = !value;
          local.hidden = remote.hidden = !choose;
        },
      });
      protection.lock = value => { undo.disabled = value; };
      const baseDismiss = () => {
        if (pending || protection.safe()) return true;
        return confirm('Poslední změny ještě nejsou uložené. Přesto zavřít a riskovat jejich ztrátu?');
      };
      ui.beforeDismiss(baseDismiss);
    }
    mobile.addEventListener('change', () => { if (!pending) draw(); }, { signal: ui.signal });
    try {
      draw();
      if (saved?.issues.length) warn(saved.issues);
      ui.dialog.showModal();
      if (copy || spec.prefilled) protection?.edit();
    } catch (error) {
      ui.close();
      throw error;
    }
    return ui.result;
  }

  function browse(onlyKind) {
    if (!store.active()) throw new Error('expired');
    const titles = { idea: 'Koncepty nápadů', task: 'Koncepty úkolů', gift: 'Koncepty dárků', goals: 'Koncepty stromů a cílů' };
    const ui = workflowModal(titles[onlyKind] || 'Moje koncepty', store);
    ui.content.className = 'wf-list';
    const protectedKind = ['idea', 'task', 'gift', 'goals'].includes(onlyKind);
    let last;
    const localIds = new Set();
    const more = ui.button(ui.actions, 'Načíst další', load);
    async function load() {
      if (protectedKind && !last) {
        try {
          const db = await recovery(auth);
          const local = await db.list();
          if (!ui.live()) return;
          for (const row of local) {
            if (onlyKind === 'goals' ? !definitions.has(row.kind) : row.kind !== onlyKind) continue;
            localIds.add(row.id);
            const date = new Date(row.updated_at).toLocaleString('cs-CZ');
            ui.button(ui.content, 'V zařízení · ' + date, async () => {
              hideSecrets();
              const spec = definitions.get(row.kind);
              // Some editors refresh labels in place. Compare the original
              // snapshot again after their asynchronous reference checks.
              const saved = structuredClone(row);
              const result = await spec.restore(saved.body, saved);
              if (result === false) return;
              if (!await db.matches(row)) {
                ui.alert.textContent = 'Místní kopie se změnila. Zavři a znovu otevři přehled.';
                return;
              }
              if (ui.live()) ui.close(restored(saved, result));
            });
          }
        } catch {
          ui.alert.textContent = 'Místní koncepty se nepodařilo načíst.';
        }
      }
      if (protectedKind && !navigator.onLine) {
        ui.status.textContent = 'Offline · zobrazuji pouze místní změny.';
        more.hidden = true;
        return;
      }
      let rows;
      do {
        rows = await store.list(last);
        if (!ui.live()) return;
        last = rows.at(-1);
        more.hidden = rows.length < 30;
        rows = rows.filter(row => !localIds.has(row.id));
        if (onlyKind) rows = rows.filter(row => onlyKind === 'goals' ? definitions.has(row.kind) : row.kind === onlyKind);
      } while (!more.hidden && !rows.length);
      if (!ui.content.childElementCount && !rows.length) ui.status.textContent = 'Zatím nemáš žádné koncepty.';
      for (const row of rows) {
        const spec = definitions.get(row.kind);
        const date = new Date(row.updated_at).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' });
        const label = (spec?.draftLabel ?? spec?.title ?? 'Nedostupný editor') + ' · ' + date + ' · v' + row.rev;
        ui.button(ui.content, label, async () => {
          hideSecrets();
          const saved = await store.get(row.id, protectedKind);
          if (!ui.live()) return;
          if (saved.kind !== row.kind) throw new Error('invalid_draft');
          const result = await spec.restore?.(saved.body, saved);
          if (result === false) return;
          if (ui.live()) ui.close(restored(saved, result));
        }).disabled = !spec;
      }

    }
    ui.dialog.showModal();
    ui.run(load);
    return ui.result;
  }
  function restored(saved, result) {
    return result?.copy ? open(saved.kind, null, result.copy, true) : open(saved.kind, saved);
  }
  async function resume(saved) {
    const spec = definitions.get(saved.kind);
    if (!spec || !store.active()) throw new Error('expired');
    const result = await spec.restore?.(saved.body, saved);
    if (result !== false) return restored(saved, result);
  }
  return { start: (kind, initial) => open(kind, null, initial), browse, resume };
}
