// The server determines the pair and both participants from the session.
// Keep a prepared command for retries until the outcome is known.
const actions = new Set([
  'category_create',
  'category_update',
  'offer',
  'accept',
  'decline',
  'change',
  'approve',
  'reject',
  'withdraw',
  'report',
  'return',
  'confirm',
  'cancel',
  'ack',
]);
const proposal = new Set(['approve', 'reject', 'withdraw']);
const uuid = (value) => {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value))
    throw new TypeError('Invalid identifier');
  return value;
};
function revision(n) {
  if (!Number.isSafeInteger(n) || n < 1) throw new TypeError('Missing revision');
  return n;
}
export function taskCommand(action, item, fields = {}, request = crypto.randomUUID()) {
  if (!actions.has(action)) throw new TypeError('Invalid task action');
  const data = { request: uuid(request) };
  if (action !== 'category_create' && action !== 'offer') {
    data.id = uuid(item?.id);
    data.rev = revision(item?.rev);
    if (action !== 'category_update') {
      if (!Array.isArray(item.actions) || !item.actions.includes(action))
        throw new TypeError('Action unavailable');
      data.version = revision((proposal.has(action) ? item.pending : item.current)?.version);
    }
  }
  if (action === 'category_create' || action === 'category_update') {
    data.name = fields.name;
    if (action === 'category_update') data.active = fields.active;
  }
  if (action === 'offer' || action === 'change') {
    data.category = uuid(fields.category?.id);
    data.categoryRev = revision(fields.category?.rev);
    data.description = fields.description;
    data.conditions = fields.conditions ?? '';
  }
  if (action === 'confirm' || action === 'return') {
    if (item.report?.version !== data.version) throw new TypeError('Report version mismatch');
    data.report = uuid(item.report.id);
  }
  if (action === 'report' || action === 'return') data.note = fields.note ?? '';
  return Object.freeze({ p_action: action, p_data: Object.freeze(data) });
}
export function createTasks(rpc) {
  const read = (p_action, p_data = {}) => rpc('tasks', { p_action, p_data });
  return {
    categories: () => read('categories'),
    get: (id) => read('get', { id: uuid(id) }),
    list: ({ category, state, side, query = '', waiting = false, offset = 0 } = {}) => {
      if (!Number.isSafeInteger(offset) || offset < 0) throw new TypeError('Invalid offset');
      return read('list', {
        category: category ? uuid(category) : null,
        state: state ?? null,
        side: side ?? null,
        query,
        waiting,
        offset,
      });
    },
    prepare(...args) {
      const command = taskCommand(...args);
      return () => rpc('tasks', command);
    },
  };
}
