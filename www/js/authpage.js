// Sign in / create account, the "closed" page and the "please update" page.
import { el, esc, toast } from './lib/ui.js';
import { messageBox } from './messages.js';
import { auth, login, register, publicInfo, refresh, logout, whyLocked, timeLeft } from './lib/auth.js';
import { openExternal } from './lib/platform.js';
import { BUILD } from './version.js';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const brand = (sub) => `<div class="auth-brand"><div class="auth-mark">CL</div><h1 class="serif">TrustLeaf</h1><p>${esc(sub)}</p></div>`;

export function renderAuth(view, done) {
  let mode = 'login', busy = false, months = 1, open = true;
  const root = el(`<section class="auth">
    ${brand('Verify signed PDFs · everyday document tools')}
    <div class="auth-card card-cream pad">
      <div class="seg" role="tablist"><button type="button" data-m="login" class="on">Sign in</button><button type="button" data-m="register">Create account</button></div>
      <form novalidate>
        <label class="field reg" hidden><span>Your name</span><input class="input" name="name" autocomplete="name" placeholder="Full name"></label>
        <label class="field"><span>Username</span><input class="input" name="u" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username" placeholder="e.g. ravi.kumar"></label>
        <label class="field"><span>Password</span><div class="pwrow"><input class="input" name="p" type="password" autocomplete="current-password" placeholder="Password"><button type="button" class="eye">Show</button></div></label>
        <label class="field reg" hidden><span>Confirm password</span><input class="input" name="p2" type="password" autocomplete="new-password" placeholder="Type it again"></label>
        <p class="error" role="alert" hidden></p>
        <button class="btn gold wide" type="submit">Sign in</button>
      </form>
      <p class="fine note"></p>
    </div>
    <p class="fine center">Build ${esc(BUILD)}</p>
  </section>`);
  view.append(root);
  const $q = (s) => root.querySelector(s);
  const form = $q('form'), err = $q('.error'), submit = $q('button[type=submit]'), note = $q('.note');
  const showErr = (m) => { err.textContent = m; err.hidden = !m; };
  const setMode = (m) => {
    mode = m; showErr('');
    root.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    root.querySelectorAll('.reg').forEach((x) => { x.hidden = m !== 'register'; });
    form.p.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    submit.textContent = m === 'login' ? 'Sign in' : 'Create my account';
    note.textContent = m === 'register'
      ? (open ? 'Choose a username nobody else has. The admin can open the popular tools for your account.' : 'New registrations are closed right now.')
      : 'Forgot your password? Ask the admin to set a new one.';
  };
  root.querySelector('.seg').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); };
  $q('.eye').onclick = (e) => { const s = form.p.type === 'password'; form.p.type = s ? 'text' : 'password'; e.target.textContent = s ? 'Hide' : 'Show'; };
  setMode('login');
  publicInfo().then((i) => { months = i?.config?.signup_months ?? 1; open = i?.config?.signup_open !== false; setMode(mode); }).catch(() => {});

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const u = form.u.value.trim().toLowerCase(), p = form.p.value;
    if (!u || !p) return showErr('Enter your username and password.');
    if (mode === 'register') {
      if (!/^[a-z0-9._-]{3,24}$/.test(u)) return showErr('Username must be 3–24 letters, numbers, dot, dash or underscore.');
      if (p.length < 6) return showErr('Password must be at least 6 characters.');
      if (p !== form.p2.value) return showErr('The two passwords do not match.');
    }
    busy = true; showErr(''); submit.disabled = true; submit.textContent = 'Please wait…';
    try {
      if (mode === 'login') await login(u, p); else await register(u, p, form.name.value);
      toast(mode === 'login' ? `Welcome back${auth.user?.full_name ? ', ' + auth.user.full_name.split(' ')[0] : ''}` : 'Account created', 'ok');
      done();
    } catch (x) {
      showErr(x.message);
      busy = false; submit.disabled = false; submit.textContent = mode === 'login' ? 'Sign in' : 'Create my account';
    }
  };
}

/** A menu that is closed for this user (access ended / switched off / needs internet). */
export function renderLock(view, name, retry) {
  const why = whyLocked(), c = auth.config?.contact;
  const copy = {
    expired: [`Your access has ended`, `The popular tools are switched off for your account. Send a message to the admin below and ask to renew.`],
    off: [`${esc(name)} is switched off`, `The admin has not given your account access to this menu. Other menus you have access to still work.`],
    online: [`Please connect to the internet`, `TrustLeaf needs to check your account again. Connect to the internet once and tap the button below.`],
  }[why];
  const n = el(`<section class="lockpage card-green-gold pad">
    <div class="lock-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></div>
    <h2 class="serif">${copy[0]}</h2>
    <p>${copy[1]}</p>
    ${c ? `<p class="lock-contact">Or contact: <b>${esc(c)}</b></p>` : ''}
    <div class="row gap wrap"><button class="btn gold" data-re>Check again</button><a class="btn ghost-light" href="#/profile">My profile</a></div>
  </section>`);
  n.querySelector('[data-re]').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    try { await refresh(); } catch (x) { toast(x.message, 'bad'); }
    retry();
  };
  view.append(n);
  if (why === 'expired' || why === 'off') view.append(messageBox({ hint: 'Write to the admin. Replies appear here.' }));
}

/** The admin marked a newer version as required. */
export function renderForceUpdate(view) {
  const r = auth.release || {};
  const n = el(`<section class="lockpage card-green-gold pad">
    <div class="lock-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/></svg></div>
    <h2 class="serif">Please update TrustLeaf</h2>
    <p>Version <b>${esc(r.version)}</b>${r.released_at ? ` (${esc(fmtDate(r.released_at))})` : ''} is required. You have ${esc(BUILD)}.</p>
    ${r.notes ? `<p class="lock-notes">${esc(r.notes)}</p>` : ''}
    <div class="row gap wrap">${r.apk_url ? '<button class="btn gold" data-dl>Download update</button>' : '<p class="lock-contact">The download link is not ready yet — please contact the admin.</p>'}<button class="btn ghost-light" data-re>Check again</button><button class="btn ghost-light" data-out>Sign out</button></div>
    <p class="fine">After the download, open the file and tap Install. Android may ask you to allow installs from your browser or file manager — that is normal for apps outside the Play Store.</p>
  </section>`);
  const dl = n.querySelector('[data-dl]'); if (dl) dl.onclick = () => openExternal(r.apk_url);
  n.querySelector('[data-re]').onclick = async () => { try { await refresh(); } catch {} location.reload(); };
  n.querySelector('[data-out]').onclick = () => logout();
  view.append(n);
}
