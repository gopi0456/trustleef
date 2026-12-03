// Profile: who am I, my menus, contact admin, password, and the app update download.
import { el, esc, toast } from './lib/ui.js';
import { auth, can, isAdmin, timeLeft, updateAvailable, refresh, logout } from './lib/auth.js';
import { rpc } from './lib/cloud.js';
import { openExternal } from './lib/platform.js';
import { BUILD, BUILD_DATE } from './version.js';
import { MENUS } from './menus.js';
import { messageBox } from './messages.js';
import { loadStats, activityHTML } from './activity.js';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

// No countdown or end date is shown to users: when the period ends the menus simply switch off.
export function accessText() {
  if (isAdmin() || auth.active) return { big: 'Active', sub: '', cls: 'ok' };
  return { big: 'Access ended', sub: 'Contact the admin to renew', cls: 'bad' };
}

export function updateCard({ compact = false } = {}) {
  const r = auth.release || {}, newer = updateAvailable();
  const c = el(`<section class="upd ${newer ? 'new' : ''} card-${newer ? 'green-gold' : 'cream'} pad">
    <div class="upd-head"><span class="tile-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/></svg></span>
      <div><h3 class="serif">${newer ? `Update ${esc(r.version)} is ready` : 'App updates'}</h3>
      <p class="fine">${newer ? `Released ${esc(fmtDate(r.released_at))}${r.force ? ' · required' : ''}` : r.version ? `You have the latest version.` : 'No update has been published yet.'}</p></div></div>
    <div class="kv"><span>Installed</span><b>${esc(BUILD)} · ${esc(fmtDate(BUILD_DATE))}</b></div>
    ${r.version ? `<div class="kv"><span>Latest</span><b>${esc(r.version)}${r.released_at ? ' · ' + esc(fmtDate(r.released_at)) : ''}</b></div>` : ''}
    ${newer && r.notes ? `<p class="upd-notes">${esc(r.notes)}</p>` : ''}
    <div class="row gap wrap">
      ${r.apk_url && (newer || !compact) ? `<button class="btn ${newer ? 'gold' : 'ghost'}" data-dl>${newer ? 'Download update' : 'Download the app again'}</button>` : ''}
      <button class="btn ${newer ? 'ghost-light' : 'ghost'} small" data-check>Check for updates</button>
    </div>
    ${newer ? '<p class="fine">When the download finishes, open the file and tap Install. If Android asks, allow installs from your browser or file manager.</p>' : ''}
  </section>`);
  const dl = c.querySelector('[data-dl]'); if (dl) dl.onclick = () => openExternal(r.apk_url);
  c.querySelector('[data-check]').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    try { await refresh(); toast(updateAvailable() ? 'A new version is available' : 'You are up to date', 'ok'); } catch (x) { toast(x.message, 'bad'); }
    c.replaceWith(updateCard({ compact }));
  };
  return c;
}

export function renderProfile(view, ctx) {
  const u = auth.user, a = accessText();
  view.append(ctx.header('My profile', 'Account, access and app updates', true));
  const initial = (u.full_name || u.username).trim()[0]?.toUpperCase() || '?';
  view.append(el(`<section class="idcard card-green-gold pad">
    <div class="avatar">${esc(initial)}</div>
    <div><h2 class="serif">${esc(u.full_name || u.username)}</h2><p>@${esc(u.username)} · <span class="pill ${isAdmin() ? 'gold' : ''}">${isAdmin() ? 'Admin' : 'User'}</span></p>
    <p class="fine">Member since ${esc(fmtDate(u.created_at))}${auth.offline ? ' · offline (saved info)' : ''}</p></div></section>`));
  if (a.cls === 'bad') view.append(el(`<section class="access bad card-cream pad"><small>Access to popular tools</small><b class="serif">Access ended</b><p>The popular tools are switched off. Send a message to the admin below to renew.${auth.config?.contact ? ' Or contact: ' + esc(auth.config.contact) : ''}</p></section>`));
  view.append(updateCard());

  const menus = el(`<section class="card-cream pad"><h3 class="serif">Your menus</h3><div class="mchips">${MENUS.map((m) => `<span class="mchip ${can(m.id) ? 'on' : ''}">${can(m.id) ? '✓' : '🔒'} ${esc(m.name)}</span>`).join('')}</div></section>`);
  view.append(menus);

  const act = el('<section class="card-cream pad act"><h3 class="serif">My activity</h3><p class="fine">Loading…</p></section>');
  view.append(act);
  loadStats('me').then(({ stats, cached }) => { act.innerHTML = `<h3 class="serif">My activity</h3><p class="fine">What you have checked and used with this account${cached ? ' (saved copy, offline)' : ''}.</p>${activityHTML(stats)}`; })
    .catch((x) => { act.innerHTML = `<h3 class="serif">My activity</h3><p class="fine">${esc(x.message)}</p>`; });

  view.append(messageBox());

  const pw = el(`<section class="card-cream pad"><h3 class="serif">Change password</h3>
    <form novalidate class="stack">
      <label class="field"><span>Current password</span><input class="input" type="password" name="o" autocomplete="current-password"></label>
      <label class="field"><span>New password</span><input class="input" type="password" name="n" autocomplete="new-password" placeholder="At least 6 characters"></label>
      <label class="field"><span>New password again</span><input class="input" type="password" name="n2" autocomplete="new-password"></label>
      <p class="error" hidden></p>
      <button class="btn gold" type="submit">Change password</button>
    </form></section>`);
  const f = pw.querySelector('form'), er = pw.querySelector('.error');
  f.onsubmit = async (e) => {
    e.preventDefault(); er.hidden = true;
    if (f.n.value.length < 6) { er.textContent = 'New password must be at least 6 characters.'; er.hidden = false; return; }
    if (f.n.value !== f.n2.value) { er.textContent = 'The two new passwords do not match.'; er.hidden = false; return; }
    try { await rpc('trustleaf_change_password', { p_old: f.o.value, p_new: f.n.value }); f.reset(); toast('Password changed', 'ok'); }
    catch (x) { er.textContent = x.message; er.hidden = false; }
  };
  view.append(pw);

  const row = el('<div class="stack"></div>');
  if (isAdmin()) row.append(el('<a class="btn gold wide" href="#/admin">Open admin panel</a>'));
  const out = el('<button class="btn ghost-light wide">Sign out</button>');
  out.onclick = () => logout();
  row.append(out);
  view.append(row);
}
