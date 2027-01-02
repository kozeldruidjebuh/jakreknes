import { createLibrary } from './library.js';

export function webLink(value) {
  if (
    typeof value !== 'string' ||
    !/^https?:\/\//.test(value) ||
    /[\s\\]/u.test(value) ||
    value.length > 2048
  )
    return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

// Restore the exact definition used when saving, including retired fields.
export function ideaDraft(row, definition) {
  const { kind, version, values, usage, icon } = row.profile;
  if (definition.kind !== kind || definition.version !== version)
    throw new Error('Template version mismatch');
  const fields = { ...values };
  for (const key of ['link', 'note', 'place']) {
    if (row[key] && definition.fields.some((field) => field.key === key)) fields[key] = row[key];
  }
  return {
    kind,
    version,
    title: row.title,
    values: structuredClone(fields),
    usage,
    icon: icon ?? null,
    ...(row.private ? { memo: row.memo } : {}),
  };
}

function reference({ id, rev }) {
  if (!id || !Number.isSafeInteger(rev) || rev < 1) throw new TypeError('Invalid revision');
  return { id, rev };
}
function destination(list) {
  const { id, rev } = reference(list);
  if (typeof list.private !== 'boolean') throw new TypeError('Missing visibility');
  return { parent: id, parent_rev: rev, private: list.private };
}
function content({ title, kind, version, values, usage, icon, memo }, personal) {
  if (!title?.trim() || !kind || !Number.isSafeInteger(version) || version < 1)
    throw new TypeError('Invalid idea');
  return { title: title.trim(), kind, version, values, usage, icon, ...(personal ? { memo } : {}) };
}

export function createIdeas(auth) {
  const library = createLibrary(auth);
  function call(name, p_action, p_data) {
    if (p_action !== 'list' && p_action !== 'history') library.clear();
    return auth.rpc(name, { p_action, p_data });
  }
  return {
    library,
    templates: ({ kind, version } = {}) => call('templates', 'list', { kind, version }),
    createTemplate: ({ name, fields, private: personal }) =>
      call('templates', 'create', { name, fields, private: personal }),
    reviseTemplate: ({ kind, version, name, fields }) =>
      call('templates', 'revise', { kind, version, name, fields }),
    history: ({ id }) => call('idea', 'history', { id }),
    createOnce(list, draft, request, draftId) {
      library.clear();
      return auth.rpc('idea_once', {
        p_request: request, p_draft: draftId,
        p_data: { ...destination(list), ...content(draft, list.private) },
      });
    },
    create: (list, draft) =>
      call('idea', 'create', { ...destination(list), ...content(draft, list.private) }),
    edit: (row, draft, { changeTemplate = false } = {}) =>
      call('idea', 'edit', {
        ...reference(row),
        ...content(draft, row.private),
        change_template: changeTemplate === true,
      }),
    duplicate(row, list, usage = 'once') {
      if (row.private && !list.private) throw new Error('Preview required');
      return call('idea', 'duplicate', { ...reference(row), ...destination(list), usage });
    },
    withdraw(row) {
      if (row.private) throw new TypeError('Invalid interest');
      return call('idea', 'withdraw', reference(row));
    },
    interest(row, interested) {
      if (row.private || typeof interested !== 'boolean') throw new TypeError('Invalid interest');
      return call('idea', 'interest', { ...reference(row), interested });
    },
    icon: (row, icon) => call('idea', 'icon', { ...reference(row), icon }),
  };
}
