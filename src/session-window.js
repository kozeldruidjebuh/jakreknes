// Scheduling hint only. The API independently authorizes every request.
// Keep one instance per signed-in session. Discard it on logout or account change.
export function createSessionWindow(clock = () => performance.now()) {
  const maxDuration = 30 * 24 * 60 * 60 * 1000;
  let deadline = null;
  let cutoff = null;

  function remainingMs() {
    if (deadline === null) return 0;
    return Math.max(0, Math.floor(deadline - clock()));
  }

  async function sync(rpc) {
    // Count the entire round trip against the budget, even on a slow network.
    const start = clock();
    const data = await rpc('session_window');
    const parse = (value) =>
      typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
    const now = parse(data?.server_now);
    const end = parse(data?.expires_at);
    if (!Number.isFinite(end - now) || end - now > maxDuration) {
      deadline = start;
      throw new Error('Neplatný čas relace.');
    }
    // A refresh may shorten the original session, never extend it.
    cutoff = Math.min(cutoff ?? end, end);
    deadline = Math.min(deadline ?? Infinity, start + (cutoff - now));
    return remainingMs();
  }

  return { sync, remainingMs };
}
