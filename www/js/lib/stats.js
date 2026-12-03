// Running totals kept on this phone only (localStorage). Nothing about a document's contents is stored —
// just counts per result and per document type.
import { store } from './platform.js';
import { rpc, getToken } from './cloud.js';

const blank = () => ({ since: new Date().toISOString(), checked: 0, valid: 0, invalid: 0, unsigned: 0, error: 0, copies: 0, tools: 0, types: {} });

export function getStats() {
  const s = store.get('stats', null);
  return s ? { ...blank(), ...s, types: s.types || {} } : blank();
}

function save(s) { store.set('stats', s); }

// ---- online record: every action is queued here and sent to the account's history ----
const QK = 'tl:evq';
const readQ = () => { try { return JSON.parse(localStorage.getItem(QK) || '[]'); } catch { return []; } };
const writeQ = (q) => { try { localStorage.setItem(QK, JSON.stringify(q.slice(-300))); } catch {} };
let timer = null, sending = false;
function push(ev) {
  if (!getToken()) return;
  writeQ([...readQ(), { ...ev, at: new Date().toISOString() }]);
  clearTimeout(timer); timer = setTimeout(flush, 1500);
}
/** Sends queued events; whatever cannot be sent (offline) stays queued for next time. */
export async function flush() {
  if (sending || !getToken()) return;
  const q = readQ(); if (!q.length) return;
  sending = true;
  try {
    const batch = q.slice(0, 50);
    await rpc('trustleaf_log_events', { p_events: batch });
    writeQ(readQ().slice(batch.length));
    if (readQ().length) { clearTimeout(timer); timer = setTimeout(flush, 500); }
  } catch (e) { if (e?.code === 'invalid_session') writeQ([]); }
  sending = false;
}
const toolId = () => (location.hash.match(/^#\/tool\/([^/?]+)/) || [])[1] || 'other';

/** status: 'valid' | 'invalid' | 'unsigned' | 'error' */
export function recordCheck(status, typeName) {
  const s = getStats();
  s.checked++;
  s[status] = (s[status] || 0) + 1;
  if (typeName && status !== 'unsigned' && status !== 'error') {
    const t = s.types[typeName] || { n: 0, ok: 0 };
    t.n++;
    if (status === 'valid') t.ok++;
    s.types[typeName] = t;
  }
  save(s);
  push({ k: 'check', d: typeName || null, r: status });
}

export function recordCopy(n = 1) { const s = getStats(); s.copies += n; save(s); push({ k: 'copy', n }); }
export function recordTool() { const s = getStats(); s.tools++; save(s); push({ k: 'tool', t: toolId() }); }
export function resetStats() { save(blank()); }
