// Who is signed in, until when, and which menus they may open.
import { rpc, getToken, setToken, CloudError } from './cloud.js';
import { BUILD } from '../version.js';

const CACHE = 'tl:me';
const OFFLINE_GRACE_MS = 3 * 24 * 3600 * 1000;   // without internet the saved answer is trusted for 3 days
const DAY = 86400000;

export const auth = {
  user: null,          // {id, username, full_name, role, expires_at, created_at}
  tools: new Set(),    // menu ids this user may open
  active: false,       // false once the period has ended
  release: null,       // {version, released_at, apk_url, notes, force}
  config: {},          // {signup_months, signup_open, contact}
  offset: 0,           // server clock − phone clock, so changing the phone date does not help
  offline: false,
  needsOnline: false,  // saved answer too old and no internet
  checkedAt: 0,
};

const listeners = new Set();
export const onAuth = (f) => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach((f) => { try { f(); } catch {} });

export const now = () => Date.now() + auth.offset;
export const isAdmin = () => auth.user?.role === 'admin';

export function cmpVersion(a, b) {
  const pa = String(a || '').split('.').map((n) => parseInt(n, 10) || 0), pb = String(b || '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

/** Time left: {ms, days, never, ended}. */
export function timeLeft() {
  const u = auth.user;
  if (!u) return { never: false, ended: true, days: 0, ms: 0 };
  if (u.role === 'admin' || !u.expires_at) return { never: true, ended: false, days: Infinity, ms: Infinity };
  const ms = new Date(u.expires_at).getTime() - now();
  return { never: false, ended: ms <= 0, ms, days: Math.max(0, Math.ceil(ms / DAY)) };
}

function apply(me, { fromCache = false } = {}) {
  auth.user = me.user;
  auth.release = me.release || null;
  auth.config = me.config || {};
  auth.tools = new Set(me.tools || []);
  if (!fromCache && me.server_time) auth.offset = new Date(me.server_time).getTime() - Date.now();
  // `active` is recomputed here so an expiry that passes while offline is honoured
  auth.active = isAdmin() || !timeLeft().ended;
  // after the period ends only the menus the admin keeps open stay available
  if (!auth.active) auth.tools = new Set(me.tools_after || me.tools || []);
}

/** May this user open this menu right now? */
export function can(toolId) {
  if (!auth.user || auth.needsOnline) return false;
  if (isAdmin()) return true;
  return auth.tools.has(toolId);
}

/** Why a menu is closed: 'expired' | 'off' | 'online' */
export function whyLocked() {
  if (auth.needsOnline) return 'online';
  if (!auth.active) return 'expired';
  return 'off';
}

export const updateAvailable = () => !!(auth.release?.version && cmpVersion(auth.release.version, BUILD) > 0);
export const forceUpdate = () => updateAvailable() && auth.release?.force === true && !isAdmin();

function saveCache(me) {
  try { localStorage.setItem(CACHE, JSON.stringify({ me, at: Date.now() })); } catch {}
}
function readCache() {
  try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { return null; }
}
function clearLocal() {
  setToken(null);
  try { localStorage.removeItem(CACHE); } catch {}
  auth.user = null; auth.tools = new Set(); auth.active = false; auth.needsOnline = false;
}

/** Ask the server who we are. Works offline from the saved answer (3-day grace). */
export async function refresh() {
  if (!getToken()) { clearLocal(); emit(); return false; }
  try {
    const me = await rpc('trustleaf_me', { p_version: BUILD });
    auth.offline = false; auth.needsOnline = false; auth.checkedAt = Date.now();
    apply(me); saveCache(me);
  } catch (e) {
    if (e.code === 'invalid_session') { clearLocal(); emit(); return false; }
    if (e instanceof CloudError && e.offline) {
      const c = readCache();
      if (!c) { clearLocal(); emit(); return false; }
      auth.offline = true;
      apply(c.me, { fromCache: true });
      auth.needsOnline = Date.now() - c.at > OFFLINE_GRACE_MS;
    } else {
      const c = readCache();
      if (!c) throw e;
      auth.offline = true; apply(c.me, { fromCache: true });
    }
  }
  emit();
  return true;
}

const deviceName = () => (navigator.userAgentData?.platform || navigator.platform || 'phone') + ' · ' + (window.Capacitor?.isNativePlatform?.() ? 'app' : 'web');

async function enter(res) {
  if (res?.error) throw new CloudError(res.error);
  setToken(res.token);
  auth.offline = false; auth.needsOnline = false; auth.checkedAt = Date.now();
  apply(res); saveCache(res);
  emit();
}

export async function login(username, password) {
  await enter(await rpc('trustleaf_login', { p_username: username, p_password: password, p_device: deviceName() }, { auth: false }));
}
export async function register(username, password, fullName) {
  await enter(await rpc('trustleaf_register', { p_username: username, p_password: password, p_full_name: fullName || '', p_device: deviceName() }, { auth: false }));
}
export async function logout() {
  try { await rpc('trustleaf_logout', {}, { timeout: 5000 }); } catch {}
  clearLocal(); emit();
}
export const hasToken = () => !!getToken();
export const publicInfo = () => rpc('trustleaf_public_info', {}, { auth: false, timeout: 8000 });
