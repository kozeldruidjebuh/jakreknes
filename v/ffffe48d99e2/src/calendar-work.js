import { createDraftStore } from './drafts.js';
import { protectDraft } from './idea-recovery.js';

// Keep the editor alive between steps. A preview is never a draft submission.
export function calendarWork(auth, kind, saved, read, status, apply) {
  const store = createDraftStore(auth);
  const controller = new AbortController();
  const work = protectDraft({
    auth, store, signal: controller.signal, read, status, apply,
    initial: saved ?? { id: crypto.randomUUID(), kind, rev: 0 },
    conflict() {},
  });
  const close = () => controller.abort();
  return {
    close,
    edit: () => work.edit(),
    safe: () => work.safe(),
    revert: work.revert,
    async save(copy = false) {
      await work.save(copy);
      if (!work.dirty()) status('Soukromý koncept uložen · verze ' + work.version().rev, true);
    },
    async flush() {
      await work.sync();
      if (work.dirty() || !store.active() || controller.signal.aborted)
        throw { reason: 'Nejdřív dokonči synchronizaci konceptu.' };
      const version = work.version();
      return version.rev ? version : null;
    },
  };
}

// A lost response must retry the exact reviewed revision, including its request ID.
export function calendarRequest(version, data) {
  return { p_draft: version.id, p_expected: version.rev, p_request: version.submission_id,
    p_kind: version.kind, p_data: data };
}

export async function submitCalendar(rpc, request) {
  const result = await rpc('calendar_once', request);
  if (!result?.id) throw new Error('unknown_result');
  return result;
}

export const uncertain = error =>
  !(error?.status >= 400 && error.status < 500 && error.status !== 408);
