// Display only cards returned by the server. An announced surprise may have no content.
const uuid = (value) => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new TypeError('Invalid identifier');
  return value;
};
function revision(value, min = 1) {
  if (!Number.isSafeInteger(value) || value < min) throw new TypeError('Missing revision');
  return value;
}
export function promiseItem({ visibility, stock, idea, title, note = '' }) {
  if (!['open', 'surprise', 'hidden'].includes(visibility))
    throw new TypeError('Invalid visibility');
  if (stock !== undefined) {
    if (!stock || typeof stock.include_inactive !== 'boolean' || idea || title !== undefined || note)
      throw new TypeError('Invalid gift selection');
    return {
      visibility,
      gift: uuid(stock.id),
      rev: revision(stock.rev),
      include_inactive: stock.include_inactive,
    };
  }
  if (idea) {
    if (idea.private !== false) throw new TypeError('Select a shared item');
    return { visibility, idea: uuid(idea.id), version: revision(idea.content_rev) };
  }
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 200 ||
    typeof note !== 'string' ||
    note.length > 4000
  )
    throw new TypeError('Invalid promise');
  return { visibility, title, note };
}
function details(card, { mode, start, end, occurrence, note = '' }) {
  if (
    !['idea', 'existing', 'separate'].includes(mode) ||
    typeof note !== 'string' ||
    note.length > 1000
  )
    throw new TypeError('Invalid use');
  const data = { mode, note, source: card.source ?? null };
  if (mode === 'existing') return { ...data, occurrence: uuid(occurrence) };
  if (mode === 'idea' && !card.source) throw new TypeError('Missing source');
  if (!(Date.parse(start) < Date.parse(end))) throw new TypeError('Invalid interval');
  return { ...data, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}
export function rewardCommand(action, item, fields = {}, request = crypto.randomUUID()) {
  const data = { request: uuid(request) };
  if (action === 'promise') {
    if (
      !item.mine ||
      !['offered', 'accepted', 'reported'].includes(item.state) ||
      !Array.isArray(fields.items) ||
      !fields.items.length ||
      fields.items.length > 30
    )
      throw new TypeError('Invalid promise');
    data.task = uuid(item.id);
    data.rev = revision(item.rev);
    data.items = fields.items.map(promiseItem);
  } else {
    if (!item.earned || item.used || item.wrapped) throw new TypeError('Reward unavailable');
    data.id = uuid(item.id);
    data.rev = revision(item.rev, 0);
    const pending = item.claim?.decision === null;
    if (action === 'report') {
      if (pending) throw new TypeError('Pending confirmation');
      data.details = details(item, fields);
    } else {
      if (
        !pending ||
        !['withdraw', 'reject', 'confirm'].includes(action) ||
        (action === 'withdraw') !== item.claim.mine
      )
        throw new TypeError('Action unavailable');
      if (action === 'confirm') data.details = item.claim.details;
    }
    if (action === 'report' || action === 'confirm') {
      if (fields.signed !== true) throw new TypeError('Signature required');
      data.signed = true;
    }
  }
  return structuredClone({ p_action: action, p_data: data });
}
export function createRewards(rpc) {
  return {
    list({ origin = null, target = null, earned = false, offset = 0 } = {}) {
      if (origin !== null && !['task', 'achievement'].includes(origin))
        throw new TypeError('Invalid origin');
      return rpc('rewards', {
        p_action: 'list',
        p_data: {
          origin,
          target: target === null ? null : uuid(target),
          earned,
          offset: revision(offset, 0),
        },
      });
    },
    async unwrap(id) {
      const result = await rpc('unwrap', { p_reward: uuid(id) });
      if (result?.id !== id || !result.opened) throw new Error('Unconfirmed unwrap');
      return result;
    },
    get(id) {
      return rpc('rewards', { p_action: 'get', p_data: { id: uuid(id) } });
    },
    prepare(...args) {
      const command = rewardCommand(...args);
      return () => rpc('rewards', structuredClone(command));
    },
  };
}
