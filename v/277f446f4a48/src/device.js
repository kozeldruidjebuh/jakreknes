import { rotate } from './api.js';
export const deviceKey = 'jr.device.v1';
export const expired = () => Object.assign(new Error('Přihlášení skončilo.'), { status: 401 });
export function canRemember() {
  if (!navigator.locks || !crypto.randomUUID) return false;
  try {
    const probe = deviceKey + '.probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}
export function readDevice() {
  try {
    const data = JSON.parse(localStorage.getItem(deviceKey));
    if (data?.id && data.token && data.refresh && Number.isFinite(data.deadline)) return data;
  } catch {}
  return null;
}
export function forgetDevice(id) {
  if (readDevice()?.id === id) localStorage.removeItem(deviceKey);
}
export function saveDevice(data) {
  localStorage.setItem(deviceKey, JSON.stringify(data));
}
// One refresh per browser origin. Never restore a session removed while awaiting Auth.
export function freshDevice(id, rejected) {
  return navigator.locks.request(deviceKey, async () => {
    const stored = readDevice();
    if (stored?.id !== id) throw expired();
    if (stored.deadline > Date.now() && stored.token !== rejected) return stored;
    let data;
    try {
      data = await rotate(stored.refresh);
    } catch (error) {
      if ([400, 401, 403].includes(error.status)) throw expired();
      throw error;
    }
    if (!data?.access_token || !data.refresh_token || !(data.expires_in > 0)) throw expired();
    if (readDevice()?.id !== id) throw expired();
    const next = {
      id,
      token: data.access_token,
      refresh: data.refresh_token,
      deadline: Date.now() + Math.max(1, data.expires_in - 10) * 1000,
    };
    saveDevice(next);
    return next;
  });
}
