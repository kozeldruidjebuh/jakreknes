const fields = new Set((
  'name title description place note memo link icon usage kind scope visibility conditions rule ' +
  'count frequency interval until weekdays timezone date startTime endTime price currency budget ' +
  'mode category branch gate participants history reason duration offset'
).split(' '));
const kinds = new Set('offer booking merge replacement series idea task gift tree goal'.split(' '));
export const isDraftKind = kind => kinds.has(kind);
const types = new Set('list personal_list idea personal_idea activity gift slot offer task category tree goal format'.split(' '));
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const credentials = /eyJ[\w-]+\.[\w-]+\.[\w-]+|bearer\s+|(?:(?:access|refresh)[_-]?token|authorization|apikey)[^a-z0-9]*[:=]/i;
const revision = (v) => Number.isSafeInteger(v) && v >= 0;
const invalid = () => { throw new Error('invalid_draft'); };

function scalar(value) {
  if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value;
  if (typeof value !== 'string' || credentials.test(value)) invalid();
  return value;
}

// Only explicit form values cross the session boundary. Never serialize the whole view.
export function draftBody(step, data) {
  if (!revision(step) || step > 999 || !data?.fields || Array.isArray(data.fields) ||
      typeof data.fields !== 'object') invalid();
  const body = { schema: 1, step, fields: {} };
  for (const [key, value] of Object.entries(data.fields)) {
    if (!fields.has(key)) invalid();
    body.fields[key] = scalar(value);
  }
  if (data.answers !== undefined) {
    if (!Array.isArray(data.answers) || data.answers.length > 200) invalid();
    body.answers = data.answers.map(scalar);
  }
  if (data.refs !== undefined) {
    if (!Array.isArray(data.refs) || data.refs.length > 100) invalid();
    body.refs = data.refs.map(({ type, id, rev }) => {
      if (!types.has(type) || typeof id !== 'string' ||
          !(type === 'format' ? /^[a-z0-9_-]{1,80}$/i : uuid).test(id) ||
          !(type === 'offer' ? typeof rev === 'string' && uuid.test(rev) : revision(rev))) invalid();
      return { type, id, rev };
    });
  }
  for (const key of ['start', 'end']) {
    if (data[key] == null) continue;
    // utc() returns ISO timestamps with zero milliseconds; the RPC accepts whole seconds.
    const time = typeof data[key] === 'string' ? data[key].replace(/\.000Z$/, 'Z') : data[key];
    if (typeof time !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(time) ||
        !Number.isFinite(Date.parse(time))) invalid();
    body[key] = time;
  }
  return body;
}

export function createDraftStore(auth) {
  const identity = auth.current;
  const active = () => !!identity && identity === auth.current;
  async function call(p_action, p_data, work = false) {
    if (!active()) throw new Error('expired');
    const result = await auth.rpc(work ? 'idea_work' : 'drafts', { p_action, p_data });
    if (!active()) throw new Error('expired');
    if (['not_found', 'conflict'].includes(result?.status)) throw new Error(result.status);
    return result;
  }
  return {
    active,
    async list(last) {
      const { items } = await call('list', last ? { before: last.updated_at, id: last.id } : {});
      return items.map(({ id, kind, rev, updated_at }) => ({ id, kind, rev, updated_at }));
    },
    async get(id, work = false) {
      const row = await call('get', { id }, work);
      if (row.manual) row.manual = draftBody(row.manual.step, row.manual);
      if (row.status !== 'ok' || row.id !== id || !kinds.has(row.kind) ||
          !revision(row.rev) || !uuid.test(row.submission_id) || row.body?.schema !== 1 ||
          !Array.isArray(row.issues)) invalid();
      return { ...row, body: draftBody(row.body.step, row.body) };
    },
    async save({ id, kind, rev }, step, data, mode) {
      if (!uuid.test(id) || !kinds.has(kind) || !revision(rev)) invalid();
      const saved = await call(mode ?? 'save', { id, kind, expected: rev, body: draftBody(step, data) }, !!mode);
      if (saved.status !== 'ok' || saved.id !== id || saved.rev !== rev + 1 ||
          !uuid.test(saved.submission_id)) invalid();
      return { id, kind, rev: saved.rev, submission_id: saved.submission_id };
    },
    async complete({ id, rev, submission_id }) {
      const done = await call('complete', { id, expected: rev, submission_id });
      if (done.status !== 'completed' || done.id !== id || done.rev !== rev) invalid();
    },
  };
}
