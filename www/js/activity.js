// Usage numbers kept online: overall (More page), per user (profile) and per user for the admin.
import { esc } from './lib/ui.js';
import { rpc } from './lib/cloud.js';
import { MENUS } from './menus.js';
import { fmtWhen } from './messages.js';

export const nf = (n) => Number(n || 0).toLocaleString('en-IN');
export const pc = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '-');
const menuName = (id) => MENUS.find((m) => m.id === id)?.name || id;
const RESULT = { valid: 'Passed', invalid: 'Did not pass', unsigned: 'No signature', error: 'Could not read' };

export const blankStats = () => ({ since: null, checked: 0, valid: 0, invalid: 0, unsigned: 0, error: 0, copies: 0, tools: 0, users: 0, types: {}, menus: {}, recent: [] });
const norm = (s) => ({ ...blankStats(), ...(s || {}), types: s?.types || {}, menus: s?.menus || {}, recent: s?.recent || [] });

/** Which numbers: 'overall' | 'me' | {user: id}. The last good answer is kept for offline use. */
export async function loadStats(which) {
  const key = 'tl:stats:' + (typeof which === 'string' ? which : which.user);
  try {
    const s = which === 'overall' ? await rpc('trustleaf_stats_overall')
      : which === 'me' ? await rpc('trustleaf_my_stats')
      : await rpc('trustleaf_admin_user_stats', { p_user: which.user });
    try { localStorage.setItem(key, JSON.stringify(s)); } catch {}
    return { stats: norm(s), cached: false };
  } catch (e) {
    let c = null; try { c = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
    if (c) return { stats: norm(c), cached: true };
    throw e;
  }
}
export { norm as normStats };

export function describeEvent(e) {
  if (e.kind === 'check') return `Checked ${esc(e.doc_type || 'a document')} <b class="r-${esc(e.result)}">${RESULT[e.result] || ''}</b>`;
  if (e.kind === 'copy') return `Downloaded verified copy${e.n > 1 ? ' × ' + e.n : ''}`;
  return `Used <b>${esc(menuName(e.tool))}</b>`;
}

/** Tiles, per-menu and per-document rows, and (when present) the recent history. */
export function activityHTML(s, { history = true } = {}) {
  s = norm(s);
  const menus = Object.entries(s.menus).sort((a, b) => b[1] - a[1]);
  const types = Object.entries(s.types).sort((a, b) => b[1].n - a[1].n);
  return `<div class="act-tiles">
      <div><b>${nf(s.checked)}</b><span>documents checked</span></div>
      <div><b>${pc(s.valid, s.checked)}</b><span>passed</span></div>
      <div><b>${nf(s.copies)}</b><span>verified copies</span></div>
      <div><b>${nf(s.tools)}</b><span>tool files made</span></div></div>
    <details class="act-d"><summary>By menu <small>${menus.length}</small></summary>
    ${menus.length ? `<div class="act-rows">${menus.map(([id, n]) => `<div><span>${esc(menuName(id))}</span><b>${nf(n)}</b></div>`).join('')}</div>` : '<p class="fine">Nothing used yet.</p>'}</details>
    <details class="act-d"><summary>By document type <small>${types.length}</small></summary>
    ${types.length ? `<div class="act-rows">${types.map(([name, t]) => `<div><span>${esc(name)}</span><b>${nf(t.n)} · ${pc(t.ok, t.n)} passed</b></div>`).join('')}</div>` : '<p class="fine">No documents checked yet.</p>'}</details>
    ${history ? `<details class="act-d"><summary>Recent activity <small>${s.recent.length}</small></summary>${s.recent.length ? `<div class="act-hist">${s.recent.map((e) => `<div><span>${describeEvent(e)}</span><small>${esc(fmtWhen(e.at))}</small></div>`).join('')}</div>` : '<p class="fine">No activity yet.</p>'}</details>` : ''}`;
}
