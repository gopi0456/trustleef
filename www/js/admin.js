// Admin panel — users, menu access, app update, sign-up settings.
import { el, esc, toast, modal, confirmBox } from './lib/ui.js';
import { rpc, SUPABASE_URL, SUPABASE_KEY } from './lib/cloud.js';
import { auth, now, refresh } from './lib/auth.js';
import { openExternal } from './lib/platform.js';
import { MENUS } from './menus.js';
import { bubbles, fmtWhen } from './messages.js';
import { loadStats, activityHTML } from './activity.js';
import { BUILD } from './version.js';

const DAY = 86400000;
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'never');
const sw = (on, attrs = '') => `<button type="button" class="sw ${on ? 'on' : ''}" role="switch" aria-checked="${!!on}" ${attrs}><i></i></button>`;

function status(u) {
  if (u.disabled) return { t: 'Disabled', c: 'bad', k: 'disabled' };
  if (u.role === 'admin') return { t: 'Admin', c: 'gold', k: 'admin' };
  if (!u.expires_at) return { t: 'No expiry', c: 'ok', k: 'active' };
  const ms = new Date(u.expires_at).getTime() - now();
  if (ms <= 0) return { t: 'Expired', c: 'bad', k: 'expired' };
  const d = Math.ceil(ms / DAY);
  return { t: `${d}d left`, c: d <= 7 ? 'warn' : 'ok', k: d <= 7 ? 'soon' : 'active' };
}
function uploadError(x) {
  let m = ''; try { m = JSON.parse(x.responseText).message || ''; } catch {}
  if (x.status === 413) return 'The file is too big for your Supabase storage limit. Raise it in Supabase > Storage > Settings.';
  if (x.status === 400 || x.status === 401 || x.status === 403) return 'Upload was refused (' + (m || x.status) + '). Run trustleaf_update_1_7_2_upload_and_menus.sql in Supabase, then try again.';
  return 'Upload failed (' + (m || x.status) + ').';
}
const initial = (u) => (u.full_name || u.username).trim()[0]?.toUpperCase() || '?';

export async function renderAdmin(view, ctx) {
  view.append(ctx.header('Admin panel', 'Users · menus · app updates', true));
  const tabsEl = el(`<div class="chips sticky">${[['users', 'Users'], ['messages', 'Messages'], ['menus', 'Menus'], ['update', 'App update'], ['settings', 'Settings']].map(([k, l]) => `<button class="chip ${k === 'users' ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>`);
  const body = el('<div class="stack"></div>');
  view.append(tabsEl, body);
  let users = [], tools = [], inbox = [], tab = 'users', filter = 'all', q = '';

  const load = async () => {
    // the app tells the database about every menu it has, so new menus appear here automatically
    await rpc('trustleaf_admin_sync_tools', { p_tools: MENUS });
    [users, tools, inbox] = await Promise.all([rpc('trustleaf_admin_users'), rpc('trustleaf_admin_tools'), rpc('trustleaf_admin_inbox')]);
    badge();
  };
  const reloadUsers = async () => { users = await rpc('trustleaf_admin_users'); };
  const reloadTools = async () => { tools = await rpc('trustleaf_admin_tools'); };
  const badge = () => {
    const n = inbox.reduce((a, i) => a + (i.unread || 0), 0), b = tabsEl.querySelector('[data-t="messages"]');
    if (b) b.innerHTML = `Messages${n ? ` <span class="nbadge">${n}</span>` : ''}`;
  };
  const reloadInbox = async () => { inbox = await rpc('trustleaf_admin_inbox'); badge(); };
  const draw = () => ({ users: drawUsers, messages: drawMessages, menus: drawMenus, update: drawUpdate, settings: drawSettings }[tab]());

  tabsEl.onclick = (e) => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    tab = b.dataset.t; tabsEl.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); draw();
  };

  /* ---------------- Users ---------------- */
  function drawUsers() {
    const counts = { total: users.length, active: 0, soon: 0, expired: 0, disabled: 0 };
    users.forEach((u) => { const k = status(u).k; if (k === 'expired') counts.expired++; else if (k === 'disabled') counts.disabled++; else { counts.active++; if (k === 'soon') counts.soon++; } });
    const stats = el(`<div class="adm-stats">
      <div class="card-green-gold"><b>${counts.total}</b><span>Users</span></div>
      <div class="card-green-gold"><b>${counts.active}</b><span>Active</span></div>
      <div class="card-green-gold"><b>${counts.soon}</b><span>Ending ≤ 7d</span></div>
      <div class="card-green-gold"><b>${counts.expired}</b><span>Expired</span></div></div>`);
    const top = el(`<div class="row gap"><input class="input search" type="search" placeholder="Search name or username" value="${esc(q)}"><button class="btn gold small" data-add>＋ Add</button></div>`);
    const fchips = el(`<div class="chips">${[['all', 'All'], ['active', 'Active'], ['soon', 'Ending soon'], ['expired', 'Expired'], ['disabled', 'Disabled']].map(([k, l]) => `<button class="chip ${k === filter ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>`);
    const list = el('<div class="stack"></div>');
    const paint = () => {
      const rows = users.filter((u) => {
        const s = status(u);
        const okF = filter === 'all' || (filter === 'active' && (s.k === 'active' || s.k === 'soon' || s.k === 'admin')) || s.k === filter;
        return okF && (!q || `${u.username} ${u.full_name}`.toLowerCase().includes(q));
      });
      list.replaceChildren(...(rows.length ? rows.map((u) => {
        const s = status(u);
        const c = el(`<button class="ucard card-cream"><span class="avatar sm">${esc(initial(u))}</span>
          <span class="ut"><b>${esc(u.full_name || u.username)}</b><small>@${esc(u.username)} · seen ${esc(fmtTime(u.last_seen_at))}</small></span>
          <span class="pill ${s.c}">${esc(s.t)}</span></button>`);
        c.onclick = () => openUser(u.id);
        return c;
      }) : [el('<p class="muted center">No users match.</p>')]));
    };
    top.querySelector('input').oninput = (e) => { q = e.target.value.trim().toLowerCase(); paint(); };
    top.querySelector('[data-add]').onclick = addUser;
    fchips.onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; fchips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); paint(); };
    body.replaceChildren(stats, top, fchips, list);
    paint();
  }

  function addUser() {
    modal(`<div class="um-head"><h3 class="serif">Add a user</h3><button class="um-x" data-x aria-label="Close">✕</button></div>
      <form class="stack" novalidate>
        <label class="field"><span>Username</span><input class="input" name="u" autocapitalize="none" autocomplete="off" placeholder="e.g. ravi.kumar"></label>
        <label class="field"><span>Name</span><input class="input" name="n" autocomplete="off" placeholder="Full name (optional)"></label>
        <label class="field"><span>Password</span><input class="input" name="p" type="text" autocomplete="off" placeholder="At least 6 characters"></label>
        <label class="field"><span>Access for (months, blank = ${auth.config?.signup_months ?? 1})</span><input class="input" name="m" type="number" min="1" max="120" inputmode="numeric"></label>
        <label class="field"><span>Role</span><select class="input" name="r"><option value="user">User</option><option value="admin">Admin (never expires)</option></select></label>
        <p class="error" hidden></p>
        <button class="btn gold wide" type="submit">Create user</button>
      </form>`, {
      onMount(box, close) {
        box.classList.add('um-box');
        box.querySelector('[data-x]').onclick = () => close();
        const f = box.querySelector('form'), er = box.querySelector('.error');
        f.onsubmit = async (e) => {
          e.preventDefault(); er.hidden = true;
          const months = parseInt(f.m.value, 10);
          const exp = months ? new Date(new Date().setMonth(new Date().getMonth() + months)).toISOString() : null;
          try {
            await rpc('trustleaf_admin_create_user', { p_username: f.u.value, p_password: f.p.value, p_full_name: f.n.value, p_role: f.r.value, p_expires_at: exp });
            await reloadUsers(); toast('User created', 'ok'); close(); drawUsers();
          } catch (x) { er.textContent = x.message; er.hidden = false; }
        };
      },
    });
  }

  function openUser(id) {
    modal('', {
      onMount(box, close) {
        box.classList.add('um-box');
        const act = async (fn, msg) => {
          try { await fn(); await reloadUsers(); if (msg) toast(msg, 'ok'); paint(); if (tab === 'users') drawUsers(); }
          catch (x) { toast(x.message, 'bad'); }
        };
        const paint = () => {
          const u = users.find((x) => x.id === id); if (!u) return close();
          const s = status(u), self = u.id === auth.user.id, adm = u.role === 'admin';
          const dateVal = u.expires_at ? new Date(u.expires_at).toLocaleDateString('en-CA') : '';
          box.innerHTML = `
          <div class="um-head"><span class="avatar sm">${esc(initial(u))}</span><div class="um-t"><h3 class="serif">${esc(u.full_name || u.username)}</h3><p>@${esc(u.username)} <span class="pill ${s.c}">${esc(s.t)}</span></p></div><button class="um-x" data-x aria-label="Close">✕</button></div>

          <section class="um-sec"><h4>Access period</h4>
            ${adm ? '<p class="fine">Admins never expire.</p>' : `
            <p class="um-state ${s.c}">${u.expires_at ? `${s.k === 'expired' ? 'Ended' : 'Until'} ${esc(fmt(u.expires_at))}` : 'No expiry'}</p>
            <div class="chips">${[1, 3, 6, 12].map((m) => `<button class="chip" data-ext="${m}">+${m} month${m > 1 ? 's' : ''}</button>`).join('')}<button class="chip" data-never>No expiry</button><button class="chip" data-end>End now</button></div>
            <div class="row gap"><input class="input" type="date" data-date value="${dateVal}"><button class="btn gold small" data-setdate>Set date</button></div>`}
          </section>

          <section class="um-sec swrow"><div><b>Account on</b><small>${self ? 'You cannot switch off your own account' : 'Off = cannot sign in, signed out everywhere'}</small></div>${sw(!u.disabled, `data-on ${self ? 'disabled' : ''}`)}</section>

          <section class="um-sec"><h4>Menu access</h4>
            <p class="fine">${adm ? 'Admins can open every menu.' : 'Tick the menus this user may open. <b>After expiry</b> keeps a menu open even when the period has ended.'}</p>
            ${adm ? '' : '<div class="row gap wrap"><button class="btn ghost small" data-allon>All on</button><button class="btn ghost small" data-alloff>All off</button><button class="btn ghost small" data-reset>Standard</button></div>'}
            <div class="cbgrid"><div class="cbh"><span>Menu</span><span>Open</span><span>After expiry</span></div>${tools.map((t) => {
              const ov = u.overrides?.[t.id], kp = u.keeps?.[t.id];
              const eff = adm ? true : ov !== undefined ? ov : t.default_access;
              const keep = adm ? true : kp !== undefined ? kp : t.after_expiry;
              return `<div class="cbr ${t.enabled ? '' : 'dim'}"><div><b>${esc(t.name)}</b><small>${esc(t.grp)}${t.enabled ? '' : ' · off for everyone'}${ov !== undefined || kp !== undefined ? ' · custom' : ''}</small></div>
                <label class="cb"><input type="checkbox" data-tool="${esc(t.id)}" ${eff ? 'checked' : ''} ${adm ? 'disabled' : ''}></label>
                <label class="cb"><input type="checkbox" data-keep="${esc(t.id)}" ${keep ? 'checked' : ''} ${adm ? 'disabled' : ''}></label></div>`;
            }).join('')}</div>
          </section>

          <section class="um-sec act" data-act><h4>Activity</h4><p class="fine">Loading…</p></section>

          <section class="um-sec"><h4>Set a new password</h4>
            <div class="row gap"><input class="input" data-pw type="text" autocomplete="off" placeholder="New password (6+)"><button class="btn gold small" data-setpw>Set</button></div>
            <p class="fine">The user is signed out and must use the new password.</p></section>

          <section class="um-sec"><h4>Name & role</h4>
            <div class="row gap"><input class="input" data-name value="${esc(u.full_name)}" placeholder="Full name"><button class="btn ghost small" data-savename>Save</button></div>
            ${self ? '' : `<button class="btn ghost small" data-role>${adm ? 'Make normal user' : 'Make admin'}</button>`}</section>

          <section class="um-sec kvs"><div class="kv"><span>Joined</span><b>${esc(fmt(u.created_at))}</b></div><div class="kv"><span>Last sign-in</span><b>${esc(fmtTime(u.last_login_at))}</b></div><div class="kv"><span>Last seen</span><b>${esc(fmtTime(u.last_seen_at))}</b></div><div class="kv"><span>App version</span><b>${esc(u.app_version || '—')}</b></div></section>
          ${self ? '' : '<button class="btn danger wide" data-del>Delete this user</button>'}`;
          bind(u);
        };
        const bind = (u) => {
          const $ = (s) => box.querySelector(s);
          $('[data-x]').onclick = () => close();
          box.querySelectorAll('[data-ext]').forEach((b) => { b.onclick = () => act(() => rpc('trustleaf_admin_extend', { p_id: id, p_months: +b.dataset.ext }), 'Access extended'); });
          const never = $('[data-never]'); if (never) never.onclick = () => act(() => rpc('trustleaf_admin_update_user', { p_id: id, p_patch: { expires_at: null } }), 'No expiry');
          const end = $('[data-end]'); if (end) end.onclick = async () => { if (await confirmBox('End access now?', `${esc(u.username)} will lose the popular tools immediately.`, 'End access')) act(() => rpc('trustleaf_admin_update_user', { p_id: id, p_patch: { expires_at: new Date().toISOString() } }), 'Access ended'); };
          const sd = $('[data-setdate]'); if (sd) sd.onclick = () => { const v = $('[data-date]').value; if (!v) return toast('Pick a date first', 'bad'); act(() => rpc('trustleaf_admin_update_user', { p_id: id, p_patch: { expires_at: new Date(`${v}T23:59:59`).toISOString() } }), 'Date saved'); };
          const on = $('[data-on]'); if (on && !on.disabled) on.onclick = () => act(() => rpc('trustleaf_admin_update_user', { p_id: id, p_patch: { disabled: !u.disabled } }), u.disabled ? 'Account switched on' : 'Account switched off');
          box.querySelectorAll('[data-tool]').forEach((b) => {
            if (b.disabled) return;
            b.onchange = () => {
              const t = tools.find((x) => x.id === b.dataset.tool);
              act(() => rpc('trustleaf_admin_set_access', { p_user: id, p_tool: t.id, p_allowed: b.checked === t.default_access ? null : b.checked }));
            };
          });
          box.querySelectorAll('[data-keep]').forEach((b) => {
            if (b.disabled) return;
            b.onchange = () => {
              const t = tools.find((x) => x.id === b.dataset.keep);
              act(() => rpc('trustleaf_admin_set_keep', { p_user: id, p_tool: t.id, p_keep: b.checked === t.after_expiry ? null : b.checked }));
            };
          });
          loadStats({ user: id }).then(({ stats }) => {
            const sec = $('[data-act]'); if (!sec) return;
            sec.innerHTML = `<h4>Activity</h4>${activityHTML(stats)}<button class="btn ghost small" data-clearact>Clear this user's history</button>`;
            sec.querySelector('[data-clearact]').onclick = async () => {
              if (!(await confirmBox('Clear history', 'This deletes the counts and activity list of this user.', 'Clear'))) return;
              try { await rpc('trustleaf_admin_clear_user_events', { p_user: id }); toast('History cleared', 'ok'); sec.innerHTML = '<h4>Activity</h4><p class="fine">Cleared.</p>'; } catch (x) { toast(x.message, 'bad'); }
            };
          }).catch((x) => { const sec = $('[data-act]'); if (sec) sec.innerHTML = `<h4>Activity</h4><p class="fine">${esc(x.message)}</p>`; });
          const ao = $('[data-allon]'); if (ao) ao.onclick = () => act(() => rpc('trustleaf_admin_set_access_many', { p_user: id, p_allowed: true }), 'All menus on');
          const af = $('[data-alloff]'); if (af) af.onclick = () => act(() => rpc('trustleaf_admin_set_access_many', { p_user: id, p_allowed: false }), 'All menus off');
          const rs = $('[data-reset]'); if (rs) rs.onclick = () => act(() => rpc('trustleaf_admin_reset_access', { p_user: id }), 'Menus back to standard');
          $('[data-setpw]').onclick = () => { const p = $('[data-pw]').value; if (p.length < 6) return toast('At least 6 characters', 'bad'); act(() => rpc('trustleaf_admin_set_password', { p_id: id, p_new: p }), 'Password changed'); };
          $('[data-savename]').onclick = () => act(() => rpc('trustleaf_admin_update_user', { p_id: id, p_patch: { full_name: $('[data-name]').value } }), 'Name saved');
          const role = $('[data-role]'); if (role) role.onclick = async () => { if (await confirmBox(u.role === 'admin' ? 'Make a normal user?' : 'Make admin?', u.role === 'admin' ? 'They will lose the admin panel and may expire.' : 'An admin can see and change every user.', 'Yes')) act(() => rpc('trustleaf_admin_update_user', { p_id: id, p_patch: { role: u.role === 'admin' ? 'user' : 'admin' } }), 'Role changed'); };
          const del = $('[data-del]'); if (del) del.onclick = async () => { if (await confirmBox('Delete this user?', `${esc(u.username)} and their access settings are removed for good.`, 'Delete')) { try { await rpc('trustleaf_admin_delete_user', { p_id: id }); await reloadUsers(); toast('User deleted', 'ok'); close(); drawUsers(); } catch (x) { toast(x.message, 'bad'); } } };
        };
        paint();
      },
    }).then(() => { if (tab === 'users') drawUsers(); });
  }

  /* ---------------- Menus ---------------- */
  function drawMenus() {
    const info = el(`<section class="card-cream pad"><h3 class="serif">Popular tools menus</h3>
      <p class="fine"><b>On</b> switches a menu on or off for everyone. <b>New users</b> is what users get unless you change it for one person. <b>After expiry</b> keeps the menu open even when a user's period has ended. The buttons under each menu change <b>all users</b> at once. Menus you add to the app appear here by themselves.</p></section>`);
    const rows = el(`<div class="stack">${tools.map((t) => `<div class="mcard card-cream">
      <div class="mrow2"><div class="mn"><b>${esc(t.name)}</b><small>${esc(t.grp)} · ${esc(t.id)}</small></div>
        <label><span>On</span>${sw(t.enabled, `data-id="${esc(t.id)}" data-k="enabled"`)}</label>
        <label><span>New users</span>${sw(t.default_access, `data-id="${esc(t.id)}" data-k="default_access"`)}</label>
        <label><span>After expiry</span>${sw(t.after_expiry, `data-id="${esc(t.id)}" data-k="after_expiry"`)}</label></div>
      <div class="bulk"><small>All users · open</small><button class="chip" data-all="${esc(t.id)}|allowed|true">Give</button><button class="chip" data-all="${esc(t.id)}|allowed|false">Remove</button><button class="chip" data-all="${esc(t.id)}|allowed|null">Standard</button></div>
      <div class="bulk"><small>All users · after expiry</small><button class="chip" data-all="${esc(t.id)}|keep|true">Keep</button><button class="chip" data-all="${esc(t.id)}|keep|false">Close</button><button class="chip" data-all="${esc(t.id)}|keep|null">Standard</button></div>
    </div>`).join('')}</div>`);
    rows.onclick = async (e) => {
      const ball = e.target.closest('[data-all]');
      if (ball) {
        const [tid, what, val] = ball.dataset.all.split('|'), t = tools.find((x) => x.id === tid);
        const word = { allowed: { true: 'give access to', false: 'remove access from', null: 'reset access for' }, keep: { true: 'keep open after expiry for', false: 'close after expiry for', null: 'reset after-expiry for' } }[what][val];
        if (!(await confirmBox(`${t.name}`, `This will ${word} <b>all users</b> (not admins).`, 'Apply'))) return;
        try { await rpc('trustleaf_admin_set_tool_all', { p_tool: tid, p_what: what, p_value: val === 'null' ? null : val === 'true' }); await reloadUsers(); toast('Done', 'ok'); }
        catch (x) { toast(x.message, 'bad'); }
        return;
      }
      const b = e.target.closest('.sw'); if (!b) return;
      const on = b.getAttribute('aria-checked') !== 'true';
      b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
      try { await rpc('trustleaf_admin_update_tool', { p_id: b.dataset.id, p_patch: { [b.dataset.k]: on } }); await reloadTools(); }
      catch (x) { toast(x.message, 'bad'); b.classList.toggle('on', !on); b.setAttribute('aria-checked', !on); }
    };
    body.replaceChildren(info, rows);
  }

  /* ---------------- App update ---------------- */
  function drawUpdate() {
    const r = auth.release || {};
    const used = {}; users.forEach((u) => { if (u.app_version) used[u.app_version] = (used[u.app_version] || 0) + 1; });
    const today = new Date().toLocaleDateString('en-CA');
    const card = el(`<section class="card-cream pad"><h3 class="serif">Publish an app update</h3>
      <p class="fine">Users on an older version see an update banner and a Download button on their Profile page. This phone has ${esc(BUILD)}.</p>
      <form class="stack" novalidate>
        <label class="field"><span>Latest version</span><input class="input" name="v" inputmode="decimal" placeholder="e.g. 1.7.1" value="${esc(r.version || '')}"></label>
        <label class="field"><span>Release date</span><input class="input" name="d" type="date" value="${esc(r.released_at || today)}"></label>
        <div class="upl">
          <b>Upload the APK</b>
          <p class="fine">Choose the new .apk file. It is uploaded to your Supabase storage and the link below is filled in for you.</p>
          <input type="file" data-file accept=".apk,application/vnd.android.package-archive,application/octet-stream" hidden>
          <div class="row gap wrap"><button class="btn gold small" type="button" data-pick>Choose APK file…</button><span class="fine" data-fname></span></div>
          <div class="prog" data-prog hidden><i></i></div>
        </div>
        <label class="field"><span>APK download link</span><input class="input" name="a" type="url" autocapitalize="none" placeholder="https://…supabase.co/storage/v1/object/public/trustleaf-apps/trustleaf.apk" value="${esc(r.apk_url || '')}"></label>
        <label class="field"><span>What’s new</span><textarea class="input" name="n" rows="3" placeholder="Short note for users">${esc(r.notes || '')}</textarea></label>
        <div class="swrow plain"><div><b>Force update</b><small>Older versions are blocked until the user updates</small></div>${sw(r.force, 'data-force')}</div>
        <p class="error" hidden></p>
        <div class="row gap wrap"><button class="btn gold" type="submit">Save & publish</button><button class="btn ghost small" type="button" data-test>Test link</button></div>
      </form></section>`);
    const f = card.querySelector('form'), er = card.querySelector('.error'), force = card.querySelector('[data-force]');
    force.onclick = () => { const on = force.getAttribute('aria-checked') !== 'true'; force.classList.toggle('on', on); force.setAttribute('aria-checked', on); };
    card.querySelector('[data-test]').onclick = () => f.a.value ? openExternal(f.a.value) : toast('Add the APK link first', 'bad');
    f.onsubmit = async (e) => {
      e.preventDefault(); er.hidden = true;
      const v = f.v.value.trim(), a = f.a.value.trim();
      if (v && !/^\d+(\.\d+){0,3}$/.test(v)) { er.textContent = 'Version looks like 1.7.1 — numbers and dots only.'; er.hidden = false; return; }
      if (a && !/^https:\/\//i.test(a)) { er.textContent = 'The APK link must start with https://'; er.hidden = false; return; }
      if (force.getAttribute('aria-checked') === 'true' && (!v || !a)) { er.textContent = 'A forced update needs a version and an APK link.'; er.hidden = false; return; }
      try {
        await rpc('trustleaf_admin_set_setting', { p_key: 'release', p_value: { version: v, released_at: f.d.value, apk_url: a, notes: f.n.value.trim(), force: force.getAttribute('aria-checked') === 'true' } });
        await refresh(); toast('Update published', 'ok'); drawUpdate();
      } catch (x) { er.textContent = x.message; er.hidden = false; }
    };
    const file = card.querySelector('[data-file]'), fname = card.querySelector('[data-fname]'), prog = card.querySelector('[data-prog]');
    card.querySelector('[data-pick]').onclick = () => file.click();
    file.onchange = async () => {
      const fl = file.files[0]; if (!fl) return;
      if (!/\.apk$/i.test(fl.name)) { er.textContent = 'Please choose a file that ends with .apk'; er.hidden = false; file.value = ''; return; }
      er.hidden = true; fname.textContent = `${fl.name} · ${(fl.size / 1048576).toFixed(1)} MB`;
      prog.hidden = false; const bar = prog.firstElementChild; bar.style.width = '2%';
      const pickBtn = card.querySelector('[data-pick]'); pickBtn.disabled = true;
      try {
        const safe = fl.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 70);
        const tk = await rpc('trustleaf_admin_upload_ticket');
        const path = `${tk.folder}${safe}`;
        await new Promise((ok, bad) => {
          const x = new XMLHttpRequest();
          x.open('POST', `${SUPABASE_URL}/storage/v1/object/${tk.bucket}/${path}`);
          x.setRequestHeader('apikey', SUPABASE_KEY);
          x.setRequestHeader('Authorization', `Bearer ${SUPABASE_KEY}`);
          x.setRequestHeader('Content-Type', 'application/vnd.android.package-archive');
          x.setRequestHeader('x-upsert', 'false');
          x.upload.onprogress = (ev) => { if (ev.lengthComputable) bar.style.width = Math.max(2, Math.round((ev.loaded / ev.total) * 100)) + '%'; };
          x.onload = () => (x.status >= 200 && x.status < 300 ? ok() : bad(new Error(uploadError(x))));
          x.onerror = () => bad(new Error('Upload failed - check your internet and try again.'));
          x.send(fl);
        });
        bar.style.width = '100%';
        f.a.value = `${SUPABASE_URL}/storage/v1/object/public/${tk.bucket}/${path}`;
        const m = fl.name.match(/(\d+\.\d+(?:\.\d+){0,2})/); if (m && !f.v.value.trim()) f.v.value = m[1];
        toast('APK uploaded. Check the version, then tap Save & publish.', 'ok');
      } catch (x) { er.textContent = x.message; er.hidden = false; prog.hidden = true; }
      pickBtn.disabled = false; file.value = '';
    };
    const help = el(`<section class="card-cream pad"><h3 class="serif">How updating works</h3>
      <ol class="steps">
        <li>Build the new app with <code>dev cap-build</code> and keep the .apk on your phone.</li>
        <li>Tap <b>Choose APK file…</b> above and pick it. Wait for the bar to reach 100%.</li>
        <li>Check the <b>version</b> (higher than the one users have), add a short note, and tap <b>Save & publish</b>.</li>
      </ol><p class="fine">Versions in use: ${Object.keys(used).length ? Object.entries(used).sort().map(([k, n]) => `${esc(k)} × ${n}`).join(' · ') : 'no data yet'}</p></section>`);
    body.replaceChildren(card, help);
  }

  /* ---------------- Messages ---------------- */
  function drawMessages() {
    const list = el('<div class="stack"></div>');
    if (!inbox.length) list.append(el('<p class="fine card-cream pad">No messages from users yet.</p>'));
    inbox.forEach((i) => {
      const r = el(`<button class="ucard card-cream ${i.unread ? 'unread' : ''}"><span class="avatar sm">${esc((i.full_name || i.username).trim()[0]?.toUpperCase() || '?')}</span>
        <span class="ut"><b>${esc(i.full_name || i.username)} <small>@${esc(i.username)}</small></b><small>${i.last_sender === 'admin' ? 'You: ' : ''}${esc((i.last_body || '').slice(0, 70))}</small></span>
        <span class="um">${i.unread ? `<span class="nbadge">${i.unread}</span>` : ''}<small>${esc(fmtWhen(i.last_at))}</small></span></button>`);
      r.onclick = () => openThread(i);
      list.append(r);
    });
    body.replaceChildren(list);
  }

  function openThread(i) {
    modal('', {
      onMount(box, close) {
        box.classList.add('um-box');
        box.innerHTML = `<div class="um-head"><span class="avatar sm">${esc((i.full_name || i.username).trim()[0]?.toUpperCase() || '?')}</span><div class="um-t"><h3 class="serif">${esc(i.full_name || i.username)}</h3><p>@${esc(i.username)}</p></div><button class="um-x" data-x aria-label="Close">✕</button></div>
          <div class="thread" data-th></div>
          <form class="stack" novalidate><textarea class="input" name="b" rows="3" maxlength="1000" placeholder="Write a reply"></textarea>
          <div class="row gap"><button class="btn gold" type="submit">Send reply</button><button class="btn ghost small" type="button" data-clear>Clear chat</button></div></form>`;
        const th = box.querySelector('[data-th]'), f = box.querySelector('form');
        const load = async () => { const l = await rpc('trustleaf_admin_thread', { p_user: i.user_id }); th.innerHTML = bubbles(l, 'admin'); th.scrollTop = th.scrollHeight; await reloadInbox(); };
        box.querySelector('[data-x]').onclick = () => { close(); if (tab === 'messages') drawMessages(); };
        f.onsubmit = async (e) => {
          e.preventDefault(); const b = f.b.value.trim(); if (!b) return;
          try { await rpc('trustleaf_admin_reply', { p_user: i.user_id, p_body: b }); f.reset(); await load(); } catch (x) { toast(x.message, 'bad'); }
        };
        box.querySelector('[data-clear]').onclick = async () => {
          if (!(await confirmBox('Delete this whole conversation?'))) return;
          try { await rpc('trustleaf_admin_clear_thread', { p_user: i.user_id }); close(); await reloadInbox(); drawMessages(); } catch (x) { toast(x.message, 'bad'); }
        };
        load().catch((x) => toast(x.message, 'bad'));
      },
    });
  }

  /* ---------------- Settings ---------------- */
  function drawSettings() {
    const c = auth.config || {};
    const card = el(`<section class="card-cream pad"><h3 class="serif">Registration</h3>
      <form class="stack" novalidate>
        <label class="field"><span>Free access for new users (months)</span><input class="input" name="m" type="number" min="1" max="36" inputmode="numeric" value="${c.signup_months ?? 1}"></label>
        <div class="swrow plain"><div><b>Allow new registrations</b><small>Off = only you can add users</small></div>${sw(c.signup_open !== false, 'data-open')}</div>
        <label class="field"><span>Extra contact shown to users (optional)</span><input class="input" name="c" maxlength="120" placeholder="e.g. WhatsApp 98xxxxxx12" value="${esc(c.contact || '')}"></label>
        <p class="error" hidden></p>
        <button class="btn gold" type="submit">Save settings</button>
      </form></section>`);
    const f = card.querySelector('form'), er = card.querySelector('.error'), open = card.querySelector('[data-open]');
    open.onclick = () => { const on = open.getAttribute('aria-checked') !== 'true'; open.classList.toggle('on', on); open.setAttribute('aria-checked', on); };
    f.onsubmit = async (e) => {
      e.preventDefault(); er.hidden = true;
      const m = parseInt(f.m.value, 10);
      if (!(m >= 1 && m <= 36)) { er.textContent = 'Months must be between 1 and 36.'; er.hidden = false; return; }
      try {
        await rpc('trustleaf_admin_set_setting', { p_key: 'config', p_value: { signup_months: m, signup_open: open.getAttribute('aria-checked') === 'true', contact: f.c.value.trim() } });
        await refresh(); toast('Settings saved', 'ok');
      } catch (x) { er.textContent = x.message; er.hidden = false; }
    };
    body.replaceChildren(card);
  }

  body.append(el('<p class="muted center">Loading…</p>'));
  try { await load(); draw(); }
  catch (x) {
    const r = el(`<section class="card-cream pad"><h3 class="serif">Could not load</h3><p>${esc(x.message)}</p><button class="btn gold small">Try again</button></section>`);
    r.querySelector('button').onclick = async () => { body.replaceChildren(el('<p class="muted center">Loading…</p>')); try { await load(); draw(); } catch (y) { toast(y.message, 'bad'); body.replaceChildren(r); } };
    body.replaceChildren(r);
  }
}
