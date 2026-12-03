// TrustLeaf cloud — a tiny Supabase client (no library needed).
// The project address and publishable key are kept scrambled (not plain text in the source).
// They are still readable by anyone who opens the app, so the real protection is in the database:
// every table is locked and only the trustleaf_* functions answer, each checking a signed-in session.
const unscramble = (t) => atob(t).split('').reverse().join('');
export const SUPABASE_URL = unscramble('b2MuZXNhYmFwdXMuanR0ZXpsam12bW9mbHlkZ3hsdXMvLzpzcHR0aA==');
export const SUPABASE_KEY = unscramble('eE5PaDQ1em9fd2lKQjNrbV9pTGM5dUg5Rk1EcjVDbl9lbGJhaHNpbGJ1cF9icw==');

// Capacitor swaps window.fetch for a native one; the browser's own fetch is kept here.
const rawFetch = (...a) => (window.CapacitorWebFetch || window.fetch).apply(window, a);

const TOKEN_KEY = 'tl:session';
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || null; } catch { return null; } };
export const setToken = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {} };

const MESSAGES = {
  bad_login: 'Wrong username or password.',
  locked: 'Too many wrong tries. Please wait 10 minutes and try again.',
  account_disabled: 'This account has been switched off by the admin.',
  username_taken: 'That username is already taken — pick another.',
  bad_username: 'Username must be 3–24 letters, numbers, dot, dash or underscore.',
  weak_password: 'Password must be at least 6 characters.',
  signup_closed: 'New registrations are closed right now. Please contact the admin.',
  invalid_session: 'Please sign in again.',
  not_admin: 'Only the admin can do that.',
  cannot_self: 'You cannot do that to your own account.',
  bad_old_password: 'The current password is not correct.',
  empty_message: 'Please type a message first.',
  too_many_messages: 'You have sent many messages today. Please wait for the admin to reply.',
  offline: 'No internet connection. Please connect and try again.',
};

export class CloudError extends Error {
  constructor(code, message) { super(message || MESSAGES[code] || code); this.code = code; this.offline = code === 'offline'; }
}

/** Call a trustleaf_* database function. The signed-in token is added automatically. */
export async function rpc(name, args = {}, { auth = true, timeout = 15000 } = {}) {
  const body = { ...args };
  if (auth) body.p_token = getToken();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await rawFetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch {
    throw new CloudError('offline');
  } finally { clearTimeout(timer); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const code = (data && (data.message || data.error)) || `http_${res.status}`;
    if (res.status === 404 && /function|schema cache/i.test(String(code))) throw new CloudError('not_setup', 'The database is not set up yet — run supabase/trustleaf_setup.sql in Supabase first.');
    throw new CloudError(String(code), MESSAGES[code] || (/^[a-z_]+$/.test(code) ? code : 'Something went wrong. Please try again.'));
  }
  return data;
}
