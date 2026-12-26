const api = 'https://ekfykrlqjkomhdfqydlq.supabase.co';
const apikey = 'sb_publishable_GlnMJ-7qzqzA5kAZ39-H7A_YM-o83UX';
async function post(path, body, token) {
  const headers = { apikey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(api + path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  const result = await r.json().catch(() => null);
  if (!r.ok)
    throw {
      status: r.status,
      code: result?.code,
      retryAfter: result?.retry_after,
      reason: result?.code === 'P0001' ? result.message : '',
    };
  return result;
}

export const login = (name, code, remember = false) =>
  post('/functions/v1/calendar-login', {
    name,
    code,
    ...(code && remember ? { remember: true } : {}),
  });
export const rotate = (refresh_token) =>
  post('/auth/v1/token?grant_type=refresh_token', { refresh_token });
export const signOut = (token) => post('/auth/v1/logout?scope=local', {}, token);
export const request = (token, name, args = {}) => post('/rest/v1/rpc/jr_' + name, args, token);
