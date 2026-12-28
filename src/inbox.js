// The server supplies the recipient from the authenticated session.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function eventId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new TypeError('Invalid event ID');
  return value;
}

function item({ id, kind, object_id, revision, created_at, read_at, reaction, resolved_at }) {
  if (
    typeof kind !== 'string' ||
    !/^[a-z]+(?:_[a-z]+)*(?:\.[a-z]+)*$/.test(kind) ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !['none', 'pending', 'answered', 'closed'].includes(reaction) ||
    [created_at, read_at, resolved_at].some(
      (v) => v !== null && (typeof v !== 'string' || !Number.isFinite(Date.parse(v))),
    ) ||
    created_at === null ||
    ['answered', 'closed'].includes(reaction) !== (resolved_at !== null)
  )
    throw new TypeError('Invalid event');
  return {
    id: eventId(id),
    kind,
    object_id: eventId(object_id),
    revision,
    created_at,
    read_at,
    reaction,
    resolved_at,
  };
}

export function createInbox(rpc) {
  async function call(p_action, p_id = null) {
    const { unread, items, more } = await rpc(p_action === 'page' ? 'notifications' : 'inbox', {
      p_action,
      p_id,
    });
    if (!Number.isSafeInteger(unread) || unread < 0 || !Array.isArray(items))
      throw new TypeError('Invalid inbox');
    return {
      unread,
      items: items.map(item),
      ...(p_action === 'page' ? { more: more === true } : {}),
    };
  }
  return {
    page: (after = null) => call('page', after === null ? null : eventId(after)),
    list: () => call('read'),
    detail: (id) => call('read', eventId(id)),
    markRead: (id) => call('seen', eventId(id)),
    markAllRead: () => call('seen_all'),
  };
}
