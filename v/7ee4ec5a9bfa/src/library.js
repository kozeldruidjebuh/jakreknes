const actions = new Set([
  'group',
  'rename_group',
  'list',
  'edit_list',
  'target',
  'clear_target',
  'new_private',
  'edit_private',
  'move_private',
  'copy_private',
  'save_private_copy',
  'move_shared',
]);

function freezePreview(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezePreview(child);
    Object.freeze(value);
  }
  return value;
}

// One pending preview per session. Keep the ticket out of the rendering layer.
export function createLibrary(auth) {
  let pending,
    generation = 0;
  function invalidate() {
    pending = null;
    generation++;
  }
  async function page(scope = 'groups', { parent = null, id = null, query = '', offset = 0 } = {}) {
    if (
      !['groups', 'lists', 'items', 'history'].includes(scope) ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      throw new TypeError('Invalid page');
    const { count, rows } = await auth.rpc('library', {
      p_scope: scope,
      p_parent: parent,
      p_id: id,
      p_query: query,
      p_offset: offset,
    });
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      !Array.isArray(rows) ||
      rows.length > 40 ||
      rows.length > count
    )
      throw new TypeError('Invalid results');
    return { count, rows };
  }
  async function organize(action, data) {
    if (!actions.has(action)) throw new TypeError('Invalid action');
    invalidate();
    return auth.rpc('organize', { p_action: action, p_data: data });
  }
  function disclose(p_action, p_data) {
    return auth.rpc('disclose', { p_action, p_data });
  }
  async function preview(request) {
    invalidate();
    const session = auth.current,
      version = generation;
    if (!session || !['list', 'copy', 'move'].includes(request.mode))
      throw new TypeError('Invalid request');
    const { ticket, expires, preview: data } = await disclose('preview', request);
    if (version !== generation || session !== auth.current) throw new Error('Stale preview');
    if (
      typeof ticket !== 'string' ||
      !ticket ||
      !Number.isFinite(Date.parse(expires)) ||
      data?.mode !== request.mode ||
      !data.name ||
      !data.group_name ||
      !Array.isArray(data.items) ||
      (data.mode !== 'list' &&
        (data.destination !== request.destination || data.items.length !== 1))
    )
      throw new TypeError('Invalid preview');
    const view = freezePreview({ ...data, expires });
    pending = { session, ticket, view };
    return view;
  }
  async function finish(view, confirm) {
    if (!pending || pending.view !== view || pending.session !== auth.current)
      throw new Error('Stale preview');
    const { ticket } = pending;
    invalidate();
    return confirm
      ? disclose('confirm', { ticket, confirmed: true })
      : disclose('cancel', { ticket });
  }
  return {
    page,
    organize,
    preview,
    confirm: (view) => finish(view, true),
    cancel: (view) => finish(view, false),
    clear: invalidate,
  };
}
