// Reusable verifier: drop zone → animated step-by-step progress → result card with Download.
// Used by the Verify tab (batch mode) and by every document page.
import { el, esc, dropzone, toast, statusIcon, ICONS } from './lib/ui.js';
import { validatePdf } from './core/pdfsig.js';
<<<<<<< HEAD
import { loadTrust, downloadOfficialRoots, syncOnlineRoots } from './trust.js';
=======
import { loadTrust, downloadOfficialRoots } from './trust.js';
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
import { fetchBytes, fetchOnce, online, saveFile, downloadFile, shareFile } from './lib/platform.js';
import { makeVerifiedCopy, openPdf, closePdf, passwordFor, rememberPassword } from './lib/pdf.js';
import { makeDecrypter, isEncrypted } from './core/pdfcrypt.js';
import { openViewerModal } from './lib/viewer.js';
import { renderPage } from './lib/pdf.js';
import { jszip } from './lib/vendor.js';
import { kb } from './lib/img.js';
import { detectDocType } from './data.js';
import { recordCheck, recordCopy } from './lib/stats.js';
<<<<<<< HEAD
import { isAdmin } from './lib/auth.js';
=======
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533

export const MAX_MB = 25;

/* ---------------- trust roots ---------------- */
let rootsPromise = null;
export async function ensureRoots(force = false) {
  const t = await loadTrust();
  if ((t.list.length && !force) || !online()) return t;
<<<<<<< HEAD
  if (!isAdmin()) { await syncOnlineRoots(); return loadTrust(true); }   // users receive the roots the admin shares
=======
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
  rootsPromise = rootsPromise || downloadOfficialRoots(fetchOnce).finally(() => { rootsPromise = null; });
  const r = await rootsPromise;
  if (r.added.length) toast(`Added ${r.added.join(', ')} from cca.gov.in`, 'ok');
  else if (r.errors.length && force) toast('Could not reach cca.gov.in — check your connection', 'bad');
  return loadTrust();
}

/* ---------------- helpers ---------------- */
const STEPS = [
  ['read', 'Reading signature…'],
  ['integrity', 'Checking integrity…'],
  ['chain', 'Checking issuer chain…'],
  ['revocation', 'Checking revocation…'],
  ['view', 'Preparing your verified view…'],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const statusOf = (r) => (r.valid ? 'valid' : r.signed ? 'invalid' : 'unsigned');
const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '—');
const copyName = (n) => n.replace(/\.pdf$/i, '') + '_verified_copy.pdf';

// Big result emblems (Adobe-style tick, cross, exclamation)
const EMBLEM = {
  ok: `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="#F6FBF7" stroke="#18B04B" stroke-width="6"/>
    <polygon points="33,51 44,62 66,33 71,38 45,73 27,57" fill="#000" transform="translate(2.5,3)"/>
    <polygon points="33,51 44,62 66,33 71,38 45,73 27,57" fill="#18B04B" stroke="#0a2a0a" stroke-width="1.2" stroke-linejoin="miter"/></svg>`,
  bad: `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="#FFF6F3" stroke="#C4553C" stroke-width="6"/>
    <path d="M35 35l30 30M65 35L35 65" stroke="#C4553C" stroke-width="9" stroke-linecap="round"/></svg>`,
  warn: `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="#FFF9EC" stroke="#D99A2B" stroke-width="6"/>
    <path d="M50 27v30" stroke="#D99A2B" stroke-width="9" stroke-linecap="round"/><circle cx="50" cy="71" r="5.5" fill="#D99A2B"/></svg>`,
};

/* ---------------- panel ---------------- */
/**
 * @param {{batch?: boolean, docType?: object}} opts
 * @returns {HTMLElement}
 */
export function verifierPanel({ batch = false, docType = null } = {}) {
  const state = { queue: [], running: false, docType };
  const wrap = el('<div class="stack verifier"></div>');
  const list = el('<div class="stack"></div>');
  const bar = el(`<div class="batchbar row gap wrap" hidden>
      <button class="btn ghost-light small" data-csv>${ICONS.download} CSV</button>
      <button class="btn ghost-light small" data-json>${ICONS.download} JSON</button>
      <button class="btn gold small" data-zip>${ICONS.zip} ZIP of copies</button>
      <button class="btn ghost-light small" data-clear>${ICONS.trash} Clear</button></div>`);
  const dz = dropzone({
    accept: 'application/pdf,.pdf', multiple: batch,
    title: docType ? `Drop your ${docType.name} PDF` : 'Drop or choose PDFs',
    hint: `Up to ${MAX_MB} MB${batch ? ' each · many at once' : ''} · password-protected OK`, icon: 'shield',
  }, (files) => enqueue(state, files, list, bar));
  const badges = el(`<div class="badges"><span>Roots: CCA India 2022</span><span>Password files supported</span><span>Nothing uploaded</span></div>`);
  wrap.append(dz, badges);
  if (batch) {
    wrap.append(bar);
    bar.querySelector('[data-csv]').onclick = () => exportReport(state, 'csv');
    bar.querySelector('[data-json]').onclick = () => exportReport(state, 'json');
    bar.querySelector('[data-zip]').onclick = () => exportZip(state);
    bar.querySelector('[data-clear]').onclick = () => { state.queue.length = 0; list.replaceChildren(); bar.hidden = true; };
  }
  wrap.append(list);
  wrap._recheck = () => { for (const q of state.queue) if (q.bytes && q.status !== 'password') { q.status = 'queued'; q.copy = null; q.copyBytes = null; } runQueue(state); };
  return wrap;
}

function enqueue(state, files, list, bar) {
  if (!files.length) return;
  for (const f of files) {
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) { toast(`${f.name} is not a PDF`, 'bad'); continue; }
    const item = { file: f, status: 'reading' };
    item.node = progressCard(item);
    state.queue.push(item);
    list.prepend(item.node);
    if (f.size > MAX_MB * 1048576) { item.status = 'error'; item.error = `Larger than ${MAX_MB} MB`; renderResult(state, item); continue; }
    precheck(state, item);
  }
  bar.hidden = !state.queue.length;
  item0Scroll(list);
}

/** Read the file; if it needs a password, ask for it first (before any progress). */
async function precheck(state, item) {
  try {
    item.bytes = new Uint8Array(await item.file.arrayBuffer());
    const text = new TextDecoder('latin1').decode(item.bytes.subarray(0, Math.min(item.bytes.length, 4 * 1048576)))
      + new TextDecoder('latin1').decode(item.bytes.subarray(Math.max(0, item.bytes.length - 262144)));
    if (isEncrypted(text) && passwordFor(item.bytes) == null) {
      const full = new TextDecoder('latin1').decode(item.bytes);
      try { await makeDecrypter(full, ''); rememberPassword(item.bytes, ''); }
      catch (e) { if (e.message === 'PASSWORD') { item.status = 'password'; showPasswordCard(state, item, full); return; } }
    }
    item.status = 'queued';
  } catch (e) { item.status = 'error'; item.error = e.message; renderResult(state, item); return; }
  runQueue(state);
}

const LOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.6"/></svg>`;
const EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;

function showPasswordCard(state, item, fullText) {
  const d = state.docType;
  const hint = d?.password || 'e-Aadhaar: the first 4 letters of your name in CAPITALS followed by your birth year — e.g. Priya, born 1998 → PRIY1998. e-PAN: your date of birth as DDMMYYYY.';
  const card = el(`<article class="vpass card-green-gold">
    <div class="vpass-head"><span class="vpass-lock">${LOCK}</span><div><b>This PDF is password-protected</b><small>${esc(item.file.name)}</small></div></div>
    <p class="vpass-hint">${esc(hint)}</p>
    <form class="vpass-form">
      <div class="vpass-row"><input class="input" type="password" autocomplete="off" autocapitalize="characters" placeholder="Enter the PDF password"><button type="button" class="vpass-eye" aria-label="Show password">${EYE}</button></div>
      <p class="vpass-err" hidden>That password didn't open the file — check capitals and the year.</p>
      <div class="vpass-actions"><button class="btn gold" type="submit">${LOCK} Unlock &amp; validate</button><button class="btn ghost-light" type="button" data-x>Cancel</button></div>
    </form>
    <p class="fine">The password is used only on this phone to open the file.</p>
  </article>`);
  const input = card.querySelector('input');
  const err = card.querySelector('.vpass-err');
  card.querySelector('.vpass-eye').onclick = () => { input.type = input.type === 'password' ? 'text' : 'password'; input.focus(); };
  card.querySelector('[data-x]').onclick = () => {
    item.status = 'locked';
    renderResult(state, item);
  };
  card.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = card.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await makeDecrypter(fullText, input.value);
      rememberPassword(item.bytes, input.value);
      item.status = 'queued';
      const p = progressCard(item); card.replaceWith(p); item.node = p;
      runQueue(state);
    } catch (ex) {
      err.hidden = false;
      card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      btn.disabled = false; input.select();
    }
  };
  item.node.replaceWith(card);
  item.node = card;
  setTimeout(() => input.focus(), 250);
}

const item0Scroll = (list) => setTimeout(() => list.firstElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);

/* ---------------- progress card ---------------- */
function progressCard(item) {
  const n = el(`<article class="vprog card-green-gold">
    <div class="vprog-head">${ICONS.pdf}<div><b>${esc(item.file.name)}</b><small>${kb(item.file.size)}</small></div><span class="vprog-pct">0%</span></div>
    <div class="vprog-bar"><i></i></div>
    <ol class="vsteps">${STEPS.map(([k, t]) => `<li data-k="${k}"><span class="vs-dot"></span><span class="vs-txt">${t}</span></li>`).join('')}</ol>
  </article>`);
  return n;
}

function makeStepper(item) {
  let last = Date.now();
  return async (key) => {
    const node = item.node;
    if (!node.classList.contains('vprog')) return;
    const idx = STEPS.findIndex(([k]) => k === key);
    const lis = [...node.querySelectorAll('.vsteps li')];
    if (idx < 0 || lis[idx].classList.contains('done') || lis[idx].classList.contains('active')) return;
    // keep each step on screen long enough to read
    const wait = 320 - (Date.now() - last);
    if (wait > 0) await sleep(wait);
    lis.forEach((li, i) => { li.classList.toggle('done', i < idx); li.classList.toggle('active', i === idx); });
    const pct = Math.round(((idx + 0.5) / STEPS.length) * 100);
    node.querySelector('.vprog-bar i').style.width = pct + '%';
    node.querySelector('.vprog-pct').textContent = pct + '%';
    last = Date.now();
  };
}

async function finishProgress(item) {
  const node = item.node;
  if (!node.classList.contains('vprog')) return;
  node.querySelectorAll('.vsteps li').forEach((li) => { li.classList.remove('active'); li.classList.add('done'); });
  node.querySelector('.vprog-bar i').style.width = '100%';
  node.querySelector('.vprog-pct').textContent = '100%';
  await sleep(380);
}

/* ---------------- pipeline ---------------- */
async function validateItem(item, trust, onStep) {
  trust = trust || await loadTrust();
  return validatePdf(item.bytes, { trust: trust.set, trustCerts: trust.certs, fetcher: online() ? fetchBytes : null, password: passwordFor(item.bytes), onStep });
}

async function runQueue(state) {
  if (state.running) return;
  state.running = true;
  const trust = await ensureRoots();
  let item;
  while ((item = state.queue.find((q) => q.status === 'queued'))) {
    item.status = 'checking';
    if (!item.node.classList.contains('vprog')) { const p = progressCard(item); item.node.replaceWith(p); item.node = p; }
    const step = makeStepper(item);
    try {
      item.bytes = item.bytes || new Uint8Array(await item.file.arrayBuffer());
      item.report = await validateItem(item, trust, step);
      await step('view');
      await prepareView(item);
      item.status = item.locked ? 'locked' : statusOf(item.report);
      item.docType = detectDocType(item.report.primary);
    } catch (e) { item.status = 'error'; item.error = e.message; }
    await finishProgress(item);
    renderResult(state, item);
  }
  state.running = false;
}

/** Open the file (password already known), then build the verified copy for valid documents. */
async function prepareView(item) {
  item.locked = false;
  try {
    const doc = await openPdf(item.bytes);
    item.pages = doc.numPages;
    await closePdf(doc);
  } catch {
    item.locked = !!item.report.encrypted;
    return;
  }
  if (item.report.needsPassword && passwordFor(item.bytes) != null) item.report = await validateItem(item);
  if (item.report.valid) {
    item.copy = await makeVerifiedCopy(item.bytes, item.report, item.file.name);
    item.copyBytes = new Uint8Array(await item.copy.arrayBuffer());
  }
}

/* ---------------- result card ---------------- */
function summary(item) {
  const s = item.report?.primary;
  const type = item.docType && item.docType.id !== 'dsc' ? item.docType.name : 'Document';
  if (!s || !s.signer) return '';
  const by = s.signingTimeSource === 'Trusted timestamp' ? 'by a trusted timestamp' : "by the document's own clock";
  return `${esc(type)}, signed by <b>${esc(s.signer.name)}</b>.${s.signingTime && s.signingTimeSource !== 'Unknown' ? ` Signed on ${fmtDate(s.signingTime)} ${by}.` : ''}`;
}

function renderResult(state, item) {
  if (!item.recorded && ['valid', 'invalid', 'unsigned', 'error'].includes(item.status)) {
    item.recorded = true;
    recordCheck(item.status, item.docType ? item.docType.name : (item.report?.signed ? 'Other signed document' : null));
  }
  const r = item.report;
  const s = r?.primary;
  const firstFail = s?.checks?.find((c) => c.status === 'fail') || s?.checks?.find((c) => c.status === 'unknown');
  const V = {
    valid: ['ok', 'Signature valid', summary(item)],
    invalid: ['bad', 'Not valid', firstFail ? `<b>${esc(firstFail.label)}</b> — ${esc(firstFail.detail)}` : esc(s?.error || 'One or more checks failed.')],
    unsigned: ['warn', 'No digital signature', 'This PDF carries no digital signature. It may be a scan, a print-to-PDF or a re-saved copy — ask for the original download.'],
    error: ['bad', 'Could not check', esc(item.error || 'Unreadable file')],
    locked: ['warn', 'Password needed', 'This PDF is password-protected. Enter its password to check the signature and get your verified copy.'],
  }[item.status];
  const [cls, title, sub] = V;
  const chipsHtml = [
    r?.encrypted ? 'Password-protected file' : '',
    item.pages ? `${item.pages} page${item.pages > 1 ? 's' : ''}` : '',
    r?.signatures?.length > 1 ? `${r.signatures.length} signatures` : '',
  ].filter(Boolean).map((c) => `<span>${esc(c)}</span>`).join('');
  const node = el(`<article class="vres card-green-gold ${cls}">
    <div class="vres-emblem ${cls}">${EMBLEM[cls]}</div>
    <h3 class="vres-title">${esc(title)}</h3>
    <p class="vres-sub">${sub}</p>
    ${chipsHtml ? `<div class="badges center">${chipsHtml}</div>` : ''}
    <div class="vres-actions"></div>
    <div class="vres-view"></div>
    <div class="vres-file">${ICONS.pdf}<span>${esc(item.file.name)} · ${kb(item.file.size)}</span></div>
  </article>`);
  const actions = node.querySelector('.vres-actions');

  if (item.status === 'valid') {
    const dl = el(`<button class="btn gold wide big">${ICONS.download} Download verified copy</button>`);
    const share = el(`<button class="btn ghost-light">${ICONS.share} Share</button>`);
    dl.onclick = async () => {
      dl.disabled = true;
      try {
        item.copy = item.copy || await makeVerifiedCopy(item.bytes, r, item.file.name);
        const sv = await downloadFile(item.copy, copyName(item.file.name));
        recordCopy();
        dl.innerHTML = `${ICONS.check} Downloaded — download again`;
        dl.classList.add('done');
        toast(`Saved to ${sv.where}`, 'ok');
      } catch (e) { toast(e.message, 'bad'); }
      dl.disabled = false;
    };
    share.onclick = async () => {
      try { item.copy = item.copy || await makeVerifiedCopy(item.bytes, r, item.file.name); await shareFile(item.copy, copyName(item.file.name)); recordCopy(); }
      catch (e) { toast(e.message, 'bad'); }
    };
    actions.append(dl, share);
  } else if (item.status === 'locked') {
    const b = el(`<button class="btn gold wide">${LOCK} Enter password</button>`);
    b.onclick = () => showPasswordCard(state, item, new TextDecoder('latin1').decode(item.bytes));
    actions.append(b);
  } else if (item.status === 'invalid' && s?.chainCheck?.status === 'fail' && !s.error) {
    actions.append(el(`<a class="btn ghost-light" href="#/trust">${ICONS.key} Trust store</a>`));
  }

  // "This document" card
  const dt = item.docType && item.docType.id !== 'dsc' ? item.docType : null;
  if (r?.signed && dt) {
    const matches = s?.signer && dt.match.test([s.signer.subject, s.signer.org].join(' '));
    node.append(el(`<section class="thisdoc">
      <h4 class="mini">This document</h4>
      <div class="row gap wrap"><b class="thisdoc-name">${esc(dt.name)}</b><span class="pill-chip">${esc(dt.group)}</span></div>
      <a class="link" href="#/doc/${dt.id}">Read about this document type →</a>
      ${matches ? `<p class="thisdoc-ok">Signed by the authority this kind of document is issued by — ${esc(dt.issuer)}.</p>` : ''}
      ${dt.source ? `<p class="fine">Genuine copies come from ${esc(dt.source)}. Recognised from its signature and file structure, never from what is printed on the page.</p>` : ''}
    </section>`));
  }

  // details
  if (r) {
    const det = el(`<details class="vdetails"><summary>See all checks</summary></details>`);
    if (s?.signer) {
      det.append(el(`<dl class="facts">
        <div><dt>Signed by</dt><dd>${esc(s.signer.name)}${s.signer.org ? `<small>${esc(s.signer.org)}</small>` : ''}</dd></div>
        <div><dt>Signed on</dt><dd>${fmtDate(s.signingTime)}<small>${esc(s.signingTimeSource || '')}</small></dd></div>
        ${s.reason ? `<div><dt>Reason</dt><dd>${esc(s.reason)}</dd></div>` : ''}
        ${s.location ? `<div><dt>Location</dt><dd>${esc(s.location)}</dd></div>` : ''}
      </dl>`));
    }
    for (const sig of r.signatures) {
      det.append(el(`<div class="sigbox">
        <p class="sigbox-h">${sig.isTimestamp ? 'Document timestamp' : `Signature ${sig.index}`} ${sig.valid ? '<span class="tag ok">valid</span>' : '<span class="tag bad">not valid</span>'}</p>
        ${sig.error ? `<p class="error">${esc(sig.error)}</p>` : ''}
        <ul class="checks">${sig.checks.map((c) => `<li>${statusIcon(c.status)}<div><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></div></li>`).join('')}</ul>
        ${sig.chain ? `<h4 class="mini">Chain of trust</h4><ol class="chain">${[...sig.chain].reverse().map((c) => `
          <li class="${c.trusted ? 'trusted' : ''}"><span class="dot"></span><div><b>${esc(c.name)}</b><small>${esc(c.role)}${c.org ? ' · ' + esc(c.org) : ''} · valid ${fmtDay(c.notBefore)} → ${fmtDay(c.notAfter)}${c.trusted ? ' · trust anchor' : ''}</small></div></li>`).join('')}</ol>` : ''}
        ${sig.timestamp ? `<p class="fine">Timestamp: ${fmtDate(sig.timestamp.genTime)}${sig.timestamp.tsa ? ' by ' + esc(sig.timestamp.tsa) : ''}</p>` : ''}
        ${sig.notes.length ? `<p class="fine">${sig.notes.map(esc).join('<br>')}</p>` : ''}
      </div>`));
    }
    const hash = el(`<p class="hash"><span>SHA-256</span><code>${r.fileHash}</code></p>`);
    const copyHash = el(`<button class="btn ghost-light small">Copy hash</button>`);
    copyHash.onclick = () => navigator.clipboard?.writeText(r.fileHash).then(() => toast('SHA-256 copied', 'ok'));
    det.append(hash, copyHash);
    if (item.docType?.tip) det.append(el(`<p class="fine">💡 ${esc(item.docType.tip)}</p>`));
    node.append(det);
  }
  // zoomable document view (verified copy for valid files, the original otherwise)
  const viewHost = node.querySelector('.vres-view');
  const viewBytes = item.status === 'valid' ? item.copyBytes : (item.bytes && !['locked', 'error'].includes(item.status) ? item.bytes : null);
  if (viewBytes) {
    const title = item.status === 'valid' ? 'Your verified view' : 'Document preview';
    const thumb = el(`<button class="vres-thumb" aria-label="Open ${title}"><div class="thumb-ph"><div class="spinner"></div></div>
      <span class="thumb-cta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M11 8v6M8 11h6"/></svg> View &amp; zoom</span></button>`);
    thumb.onclick = () => openViewerModal(viewBytes, { title });
    viewHost.append(thumb, el(`<p class="vw-cap">${title} · tap to open, pinch to zoom</p>`));
    (async () => {
      try {
        const d = await openPdf(viewBytes);
        const { canvas } = await renderPage(d, 1, 1.4, 1100);
        await closePdf(d);
        thumb.querySelector('.thumb-ph').replaceWith(Object.assign(document.createElement('img'), { src: canvas.toDataURL('image/jpeg', 0.85), alt: 'Page 1' }));
      } catch { thumb.querySelector('.thumb-ph').innerHTML = '<span class="fine">Preview unavailable</span>'; }
    })();
  } else viewHost.remove();
  item.node.replaceWith(node);
  item.node = node;
}

/* ---------------- batch exports ---------------- */
function reportRows(state) {
  return state.queue.filter((q) => !['queued', 'checking', 'reading', 'password'].includes(q.status)).map((q) => {
    const s = q.report?.primary;
    const st = (k) => s?.[k]?.status || '';
    return {
      file: q.file.name, size: q.file.size, result: q.status, document_type: q.docType?.name || '',
      signer: s?.signer?.name || '', signer_org: s?.signer?.org || '', signed_at: s?.signingTime ? new Date(s.signingTime).toISOString() : '',
      integrity: st('integrity'), coverage: st('coverage'), chain: st('chainCheck'), validity: st('validity'), revocation: st('revocation'),
      root: s?.chain?.at(-1)?.name || '', sha256: q.report?.fileHash || '', error: q.error || s?.error || '', checked_at: new Date().toISOString(),
    };
  });
}

async function exportReport(state, kind) {
  const rows = reportRows(state);
  if (!rows.length) return toast('Nothing checked yet');
  let blob;
  if (kind === 'json') blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
  else {
    const cols = Object.keys(rows[0]);
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    blob = new Blob([[cols.join(','), ...rows.map((r) => cols.map((c) => q(r[c])).join(','))].join('\r\n')], { type: 'text/csv' });
  }
  const s = await downloadFile(blob, `trustleaf_report_${new Date().toISOString().slice(0, 10)}.${kind}`);
  toast(`Saved to ${s.where}`, 'ok');
}

async function exportZip(state) {
  const valid = state.queue.filter((q) => q.status === 'valid');
  const p = el('<div class="toast show">Preparing ZIP…</div>');
  document.body.append(p);
  try {
    const JSZip = await jszip();
    const z = new JSZip();
    for (const q of valid) {
      q.copy = q.copy || await makeVerifiedCopy(q.bytes, q.report, q.file.name);
      z.file(copyName(q.file.name), q.copy);
    }
    const rows = reportRows(state);
    if (rows.length) z.file('report.json', JSON.stringify(rows, null, 2));
    const s = await downloadFile(await z.generateAsync({ type: 'blob' }), `trustleaf_${new Date().toISOString().slice(0, 10)}.zip`);
    recordCopy(valid.length);
    toast(`Saved to ${s.where}`, 'ok');
  } catch (e) { toast(e.message, 'bad'); }
  p.remove();
}

export { saveFile };
