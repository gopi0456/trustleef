// TrustLeaf — app shell, router and views.
<<<<<<< HEAD
import { el, esc, $, $$, dropzone, toast, confirmBox, ICONS } from './lib/ui.js';
import { loadTrust, importCerts, removeCert, downloadOfficialRoots, syncOnlineRoots, shareRoots, shareAllLocal, unshareRoot } from './trust.js';
=======
import { el, esc, $, $$, dropzone, toast, ICONS } from './lib/ui.js';
import { loadTrust, importCerts, removeCert, downloadOfficialRoots } from './trust.js';
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
import { fetchOnce, isNative, openExternal } from './lib/platform.js';
import { TOOLS } from './tools.js';
import { DOC_TYPES, MARKS, DOC_GROUPS, ISSUERS, CAS, GUIDES, CHANGELOG } from './data.js';
import { verifierPanel, ensureRoots } from './verifier.js';
import { getStats, flush as flushStats } from './lib/stats.js';
import { loadStats, normStats, nf as nfmt, activityHTML } from './activity.js';
import { BUILD } from './version.js';
import { auth, can, isAdmin, timeLeft, updateAvailable, forceUpdate, refresh, hasToken, onAuth } from './lib/auth.js';
import { renderAuth, renderLock, renderForceUpdate } from './authpage.js';
import { renderProfile, accessText } from './profile.js';
import { renderAdmin } from './admin.js';
import { MENUS } from './menus.js';

export { BUILD };
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : '—');

const view = $('#view');
const MAX_MB = 25;

const LEAF = (cls = '', rot = 0) => `<svg class="leaf ${cls}" style="transform:rotate(${rot}deg)" viewBox="0 0 120 70" aria-hidden="true">
  <defs><linearGradient id="lg${rot}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7DC15A"/><stop offset=".55" stop-color="#3E8E3A"/><stop offset="1" stop-color="#1F5A2A"/></linearGradient></defs>
  <path d="M4 36C26 6 78-2 116 30 80 64 30 66 4 36z" fill="url(#lg${rot})"/>
  <path d="M8 36C44 32 80 30 112 31" stroke="#CFE8A8" stroke-width="1.6" fill="none" opacity=".8"/>
  <path d="M34 34l14-14M52 33l16-16M70 32l14-12M40 36l12 12M58 35l14 13M76 33l12 10" stroke="#CFE8A8" stroke-width="1" opacity=".55"/></svg>`;

const SEAL = `<svg class="seal" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="sg" cx=".35" cy=".3"><stop offset="0" stop-color="#F7E2A6"/><stop offset=".6" stop-color="#D4AF61"/><stop offset="1" stop-color="#9C7428"/></radialGradient></defs>
  <path d="M32 2l6 6 8-2 3 8 8 3-2 8 6 6-6 6 2 8-8 3-3 8-8-2-6 6-6-6-8 2-3-8-8-3 2-8-6-6 6-6-2-8 8-3 3-8 8 2z" fill="url(#sg)"/>
  <circle cx="32" cy="32" r="17" fill="#0D3B2E"/><path d="M24 32.5l5.5 5.5L41 26.5" stroke="#F8EBD6" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const tagline = (t) => `<div class="tagline"><i></i><span>${t}</span><i></i></div>`;

/* ---------------- Router ---------------- */
const routes = [
  [/^#?\/?$/, home],
  [/^#\/verify$/, verify],
  [/^#\/documents$/, () => library('documents')],
  [/^#\/tools$/, toolsList],
  [/^#\/tool\/([\w-]+)$/, toolPage],
  [/^#\/library(?:\/(\w+))?$/, library],
  [/^#\/guides$/, guides],
  [/^#\/guide\/([\w-]+)$/, guidePage],
  [/^#\/doc\/([\w-]+)$/, docPage],
  [/^#\/more$/, more],
  [/^#\/trust$/, trustPage],
  [/^#\/profile$/, () => renderProfile(view, { header })],
  [/^#\/admin$/, adminRoute],
];

function adminRoute() {
  if (!isAdmin()) { location.hash = '#/'; return; }
  renderAdmin(view, { header });
}

// which menu (admin-controlled) a page belongs to
function gateFor(h) {
  let m;
  if (/^#\/verify$/.test(h) || /^#\/doc\//.test(h)) return 'verify';
  if (/^#\/(documents|library)/.test(h)) return 'library';
  if ((m = h.match(/^#\/tool\/([\w-]+)$/))) return m[1];
  return null;
}
const menuName = (id) => MENUS.find((m) => m.id === id)?.name || 'This menu';

function route() {
  const h = location.hash || '#/';
  // 1) not signed in → login / register
  if (!auth.user) {
    document.body.classList.add('noauth');
    view.replaceChildren(); view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
<<<<<<< HEAD
    renderAuth(view, async () => { location.hash = '#/'; await Promise.race([syncOnlineRoots(), new Promise((r) => setTimeout(r, 4000))]); route(); });
=======
    renderAuth(view, () => { location.hash = '#/'; route(); });
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
    window.scrollTo(0, 0);
    return;
  }
  document.body.classList.remove('noauth');
  // 2) the admin made a newer version compulsory
  if (forceUpdate()) { view.replaceChildren(); renderForceUpdate(view); document.body.classList.add('noauth'); return; }
  const need = gateFor(h);
  for (const [re, fn0] of routes) {
    const m = h.match(re);
    if (m) {
      // 3) access ended / menu switched off → closed page instead of the tool
      const closed = need && !can(need);
      const fn = closed ? () => { view.append(header(menuName(need), 'Not available on your account', true)); renderLock(view, menuName(need), route); } : fn0;
      view.replaceChildren();
      view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
      fn(...(closed ? [] : m.slice(1)));
      window.scrollTo(0, 0);
      const tab = h.split('/')[1] || '';
      const map = { '': 'home', documents: 'library', verify: 'verify', tools: 'tools', tool: 'tools', library: 'library', doc: 'library', guides: 'more', guide: 'more', more: 'more', trust: 'more', profile: 'more', admin: 'more' };
      $$('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === map[tab]));
      movePill();
      return;
    }
  }
  location.hash = '#/';
}

function header(title, sub = '', back = false) {
  return el(`<header class="page-head">
    ${back ? `<a class="back" href="javascript:history.back()" aria-label="Back">${ICONS.back}</a>` : ''}
    <div><p class="handle">@trustleaf</p><h1 class="serif">${esc(title)}</h1>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div></header>`);
}

/* ---------------- Home ---------------- */
function home() {
  const menu = [
    { gate: 'verify', href: '#/verify', icon: 'shield', name: 'Verify a signed PDF', desc: 'Five checks against India\'s CCA root · verified copy with a green tick', big: true },
    { gate: 'scan', href: '#/tool/scan', icon: 'image', name: 'Scan documents', desc: 'Scan many pages, add PDFs, reorder and compress into one PDF', big: true },
    { gate: 'editor', href: '#/tool/editor', icon: 'sliders', name: 'Photo editor', desc: 'Crop, straighten, adjust, filters, draw and add text — then save as JPG, PNG or WebP', big: true },
    { gate: 'library', href: '#/library/documents', icon: 'book', name: 'Find your document', desc: `${DOC_TYPES.length} document types with their own validate page` },
    { href: '#/tools', icon: 'tools', name: 'All tools', desc: `${TOOLS.length} PDF, photo and image tools` },
    { href: '#/more', icon: 'more', name: 'More', desc: 'Your numbers, trust store, guides' },
  ];
  const popular = ['compress-pdf', 'pdf-to-jpg', 'jpg-to-pdf', 'exam-photo', 'photo-bg', 'signature', 'compress-image', 'passport-sheet'].map((id) => TOOLS.find((t) => t.id === id)).filter(Boolean);
  view.append(el(`<div class="home2">
    <header class="page-head"><div><p class="handle">@trustleaf</p><h1 class="serif">Popular tools</h1><p class="sub">Everything runs on your phone · nothing is uploaded</p></div></header>
    ${accountChip()}${updateBanner()}
    <div class="menu-grid">${menu.map((m) => `<a class="mtile ${lockedCls(m.gate)} ${m.big ? 'big card-green-gold' : 'card-cream'}" href="${m.href}"><span class="tile-icon">${ICONS[m.icon]}</span><b>${esc(m.name)}</b><small>${esc(m.desc)}</small>${m.big ? '<span class="go">→</span>' : ''}${lockBadge(m.gate)}</a>`).join('')}</div>
    <h3 class="section-title serif">Document tools</h3>
    <div class="tool-grid">${popular.map(tile).join('')}</div>
    <a class="btn ghost-light wide" href="#/tools">All tools →</a>
  </div>`));
}

const LOCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const lockedCls = (id) => (id && !can(id) ? 'locked' : '');
const lockBadge = (id) => (id && !can(id) ? `<span class="lockbadge" title="Not available">${LOCK_SVG}</span>` : '');

function accountChip() {
  const a = accessText(), u = auth.user;
  const ini = (u.full_name || u.username).trim()[0]?.toUpperCase() || '?';
  return `<a class="acct ${a.cls}" href="#/profile"><span class="avatar sm">${esc(ini)}</span><span class="at"><b>${esc(u.full_name || u.username)}</b><small>${a.cls === 'bad' ? 'Access ended · tap to contact admin' : 'Signed in · tap for profile'}</small></span><span class="chev">›</span></a>`;
}
function updateBanner() {
  if (!updateAvailable()) return '';
  const r = auth.release;
  return `<a class="updbanner" href="#/profile"><b>Update ${esc(r.version)} is ready</b><small>Tap to download it from your profile</small><span>↓</span></a>`;
}

const tile = (t) => `<a class="tile card-cream ${lockedCls(t.id)}" href="#/tool/${t.id}">${lockBadge(t.id)}<span class="tile-icon">${ICONS[t.icon]}</span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></a>`;

/* ---------------- Verify ---------------- */
function rootsBanner(onReady) {
<<<<<<< HEAD
  const admin = isAdmin();
  const b = el(`<div class="banner card-cream">
    <span class="banner-icon">${ICONS.key}</span>
    <div><b>${admin ? "Get India's root certificate" : 'Trusted certificates are loading'}</b><p>${admin
      ? 'The chain check needs the official <i>CCA India 2022</i> root. Tap below and the app downloads it from cca.gov.in for you (internet needed, one time only).'
      : 'The trusted root certificates are kept up to date for you by the admin. Connect to the internet and tap below to load them.'}</p>
    <div class="row gap"><button class="btn gold small" data-get>${admin ? 'Download from cca.gov.in' : 'Load certificates'}</button></div></div></div>`);
  b.querySelector('[data-get]').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = admin ? 'Downloading…' : 'Loading…';
    const t = await ensureRoots(true);
    if (t.list.length) { b.remove(); onReady(); } else { e.target.disabled = false; e.target.textContent = 'Try again'; if (!admin) toast('No certificates are published yet - please ask the admin', 'bad'); }
=======
  const b = el(`<div class="banner card-cream">
    <span class="banner-icon">${ICONS.key}</span>
    <div><b>Get India's root certificate</b><p>The chain check needs the official <i>CCA India 2022</i> root. Tap below and the app downloads it from cca.gov.in for you (internet needed, one time only).</p>
    <div class="row gap"><button class="btn gold small" data-get>Download from cca.gov.in</button></div></div></div>`);
  b.querySelector('[data-get]').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Downloading…';
    const t = await ensureRoots(true);
    if (t.list.length) { b.remove(); onReady(); } else { e.target.disabled = false; e.target.textContent = 'Try again'; }
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
  };
  return b;
}

let verifyPanel = null; // keep results when switching tabs
async function verify() {
  view.append(header('Validate Indian government PDF signatures', 'Five checks · CCA India trust chain · nothing uploaded'));
  verifyPanel = verifyPanel || verifierPanel({ batch: true });
  const trust = await ensureRoots();
  if (!trust.list.length) view.append(rootsBanner(() => verifyPanel._recheck()));
  view.append(verifyPanel, el(`<p class="fine">Only the certifying authorities' public revocation lists are downloaded. Your document never leaves this phone.</p>`));
}

/* ---------------- Tools ---------------- */
function toolsList() {
  view.append(header('Document tools', 'Runs on your phone · files are never uploaded'));
  for (const g of ['PDF', 'Photo', 'Image']) {
    view.append(el(`<h3 class="section-title serif">${g}</h3>`), el(`<div class="tool-grid">${TOOLS.filter((t) => t.group === g).map(tile).join('')}</div>`));
  }
  view.append(el(tagline('FAST &nbsp;•&nbsp; PRIVATE &nbsp;•&nbsp; FREE')));
}

function toolPage(id) {
  const t = TOOLS.find((x) => x.id === id);
  if (!t) return (location.hash = '#/tools');
  view.append(header(t.name, t.desc, true));
  const box = el('<div class="stack tool"></div>');
  view.append(box);
  try { t.render(box); } catch (e) { box.append(el(`<p class="error">${esc(e.message)}</p>`)); }
}

/* ---------------- Library ---------------- */
const markIcon = (d) => (d.mark === 'tested' ? `<span class="mk">${ICONS.check}</span>` : '');
const docChip = (d) => `<a class="dchip ${MARKS[d.mark].cls}" href="#/doc/${d.id}">${markIcon(d)}${esc(d.name)}</a>`;

function documentsSection(host) {
  const legend = el(`<div class="legend">${Object.entries(MARKS).map(([k, m]) => `<div class="lg-row"><span class="lg-sw ${m.cls}">${k === 'tested' ? `<span class="mk">${ICONS.check}</span>` : ''}</span><span>${esc(m.label)}</span></div>`).join('')}</div>`);
  const search = el(`<label class="dsearch">${ICONS.info.replace('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>', '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>')}<input type="search" placeholder="Document, portal or state — “income certificate”"></label>`);
  const chips = el('<div class="dchips"></div>');
  const all = el('<div class="stack" hidden></div>');
  const more = el(`<button class="dchip more">Show all ${DOC_TYPES.length} documents</button>`);
  const issuerCard = el(`<a class="issuer-card card-green-gold" href="#/library/issuers">
      <span class="tile-icon">${ICONS.building}</span>
      <h3 class="serif">Who signs India's documents</h3>
      <p>${ISSUERS.length} issuers TrustLeaf recognises by name, ${ISSUERS.filter((i) => i.site).length} with their official website, and the licensed certifying authorities behind them.</p>
      <span class="link">See the issuers →</span></a>`);
  const marks = el(`<details class="marks-help"><summary>What the marks mean</summary>
      <p>Every document gets exactly the same cryptographic check. The mark only records how much this document type has been tried with real files.</p>
      <ul>${Object.values(MARKS).map((m) => `<li>${esc(m.label)}</li>`).join('')}</ul></details>`);
  const drawFeatured = () => { chips.innerHTML = DOC_TYPES.filter((d) => d.featured).map(docChip).join(''); chips.append(more); };
  const drawAll = (q = '') => {
    const m = (d) => [d.name, d.issuer, d.group, d.source || ''].join(' ').toLowerCase().includes(q.toLowerCase());
    all.replaceChildren(...DOC_GROUPS.flatMap((g) => {
      const items = DOC_TYPES.filter((d) => d.group === g && m(d));
      return items.length ? [el(`<h3 class="section-title serif">${esc(g)} <small>${items.length}</small></h3>`), el(`<div class="dchips">${items.map(docChip).join('')}</div>`)] : [];
    }));
    if (!all.children.length) all.append(el('<p class="muted center">No document matches — try a portal or state name.</p>'));
  };
  more.onclick = () => { all.hidden = !all.hidden; more.textContent = all.hidden ? `Show all ${DOC_TYPES.length} documents` : 'Show fewer'; if (!all.hidden) drawAll(); };
  search.querySelector('input').oninput = (e) => {
    const q = e.target.value.trim();
    if (q) { chips.hidden = true; all.hidden = false; drawAll(q); } else { chips.hidden = false; all.hidden = more.textContent.startsWith('Show all'); if (!all.hidden) drawAll(); }
  };
  drawFeatured();
  host.append(legend, search, chips, all, issuerCard, marks);
}

function library(tab = 'documents') {
  view.append(header(tab === 'documents' ? 'Find your document' : 'Library', tab === 'documents' ? `${DOC_TYPES.length} document types · tap one to validate it` : 'Issuers and certifying authorities'));
  const tabs = el(`<div class="chips sticky">${[['documents', 'Documents'], ['issuers', 'Issuers'], ['cas', 'Certificate authorities']].map(([k, l]) => `<a class="chip ${k === tab ? 'on' : ''}" href="#/library/${k}">${l}</a>`).join('')}</div>`);
  view.append(tabs);
  if (tab === 'documents') { documentsSection(view); return; }
  const search = el('<input class="input search" type="search" placeholder="Search…">');
  const list = el('<div class="stack"></div>');
  view.append(search, list);
  const draw = (q = '') => {
    const m = (s) => (s || '').toLowerCase().includes(q.toLowerCase());
    if (tab === 'issuers') {
      list.replaceChildren(...ISSUERS.filter((i) => m(i.name) || m(i.docs)).map((i) => {
        const docs = DOC_TYPES.filter((d) => d.site && i.site && d.site === i.site);
        const n = el(`<div class="lib card-cream"><span class="tile-icon">${ICONS.building}</span><div><b>${esc(i.name)}</b><small>${esc(i.docs)}</small>
          ${docs.length ? `<div class="dchips small">${docs.map(docChip).join('')}</div>` : ''}
          <button class="link" data-site>${esc(i.site.replace(/^https?:\/\//, ''))} ↗</button></div></div>`);
        n.querySelector('[data-site]').onclick = () => openExternal(i.site);
        return n;
      }));
    } else {
      list.replaceChildren(el('<p class="fine">Licensed CAs change over time — the authoritative list is on cca.gov.in.</p>'), ...CAS.filter((c) => m(c.name)).map((c) => {
        const n = el(`<button class="lib ${c.root ? 'card-green-gold' : 'card-cream'}"><span class="tile-icon">${c.root ? ICONS.shield : ICONS.key}</span><div><b>${esc(c.name)}</b>${c.note ? `<small>${esc(c.note)}</small>` : ''}${c.site ? `<p class="link">${esc(c.site.replace(/^https?:\/\//, ''))} ↗</p>` : ''}</div></button>`);
        if (c.site) n.onclick = () => openExternal(c.site);
        return n;
      }));
    }
  };
  search.oninput = () => draw(search.value);
  draw();
}

async function docPage(id) {
  const d = DOC_TYPES.find((x) => x.id === id);
  if (!d) return (location.hash = '#/library');
  view.append(header(`Validate your ${d.name} PDF signature`, MARKS[d.mark].label, true));
  const trust = await ensureRoots();
  const panel = verifierPanel({ docType: d });
  if (!trust.list.length) view.append(rootsBanner(() => panel._recheck()));
  view.append(panel);
  const facts = el(`<div class="dfacts">
      <div class="card-cream"><small>Genuine copies come from</small><b>${esc(d.source || '—')}</b></div>
      <div class="card-cream"><small>Signed by</small><b>${esc(d.issuer)}</b><a class="link" href="#/library/issuers">Issuers →</a></div>
      <div class="card-cream"><small>Official website</small>${d.site ? `<button class="link big" data-site>${esc(d.site.replace(/^https?:\/\//, ''))} ↗</button>` : '<b>—</b>'}</div>
      <div class="card-cream"><small>Recognised automatically</small><b>${d.match.source !== '$^' ? 'Yes — from its signature' : 'No — shown as a signed document'}</b></div>
    </div>`);
  const site = facts.querySelector('[data-site]');
  if (site) site.onclick = () => openExternal(d.site);
  view.append(facts, el(`<section class="card-green-gold pad prose light"><p>${esc(d.about || '')}</p></section>`));
  view.append(el(`<div class="stack">${d.sections.map((s, i) => `<details class="dsec card-cream" ${i === 0 ? 'open' : ''}><summary>${esc(s.t)}</summary><div class="prose">${s.h}</div></details>`).join('')}</div>`));
  const more = DOC_TYPES.filter((x) => x !== d && (x.featured || x.group === d.group)).slice(0, 8);
  view.append(el(`<h3 class="section-title serif">More document guides</h3>`), el(`<div class="dchips">${more.map(docChip).join('')}<a class="dchip more" href="#/library/documents">All supported documents →</a></div>`));
}

/* ---------------- Guides ---------------- */
function guides() {
  view.append(header('Guides', 'Plain-language help on signed documents', true));
  view.append(el(`<div class="stack">${GUIDES.map((g) => `<a class="lib card-cream" href="#/guide/${g.id}"><span class="tile-icon">${ICONS.book}</span><div><b>${esc(g.title)}</b><small>${g.mins} min read</small></div></a>`).join('')}</div>`));
}

function guidePage(id) {
  const g = GUIDES.find((x) => x.id === id);
  if (!g) return (location.hash = '#/guides');
  view.append(header(g.title, `${g.mins} min read`, true));
  view.append(el(`<article class="prose card-cream pad">${g.body}</article>`));
}

/* ---------------- Trust store ---------------- */
async function trustPage() {
<<<<<<< HEAD
  const admin = isAdmin();
  view.append(header('Trust store', admin ? 'Root certificates the chain check accepts' : 'Root certificates TrustLeaf trusts', true));
  const info = el(`<div class="card-cream pad prose">
    <p>Signatures are accepted only when their chain ends at a certificate listed here. Tap <b>Download from cca.gov.in</b> to fetch all the official CCA India roots (2022, 2022 SPL and the older 2015, 2014, 2011, 2007, 2002 ones) automatically, or import a .cer file yourself.</p>
    <p class="fine">To confirm a root is genuine, compare its fingerprint below with the one CCA sends to verifyroot@cca.gov.in.</p>
    <label class="field inline"><input type="checkbox" data-share checked> <span>Share new roots with all phones</span></label>
    <div class="row gap wrap"><button class="btn gold small" data-get>Download from cca.gov.in</button><button class="btn ghost small" data-open>Open cca.gov.in</button><button class="btn ghost small" data-shareall>Share all with every phone</button></div></div>`);
  const readOnly = el('<div class="card-cream pad prose"><p>A document passes only when its signature chain ends at one of these official roots published by the Controller of Certifying Authorities (CCA), Government of India. The list is kept up to date for you.</p></div>');
  if (admin) {
=======
  view.append(header('Trust store', 'Root certificates the chain check accepts', true));
  const info = el(`<div class="card-cream pad prose">
    <p>Signatures are accepted only when their chain ends at a certificate listed here. Tap <b>Download from cca.gov.in</b> to fetch the official CCA India 2022, 2014 and 2015 roots automatically, or import a .cer file yourself.</p>
    <p class="fine">To confirm a root is genuine, compare its fingerprint below with the one CCA sends to verifyroot@cca.gov.in.</p>
    <div class="row gap wrap"><button class="btn gold small" data-get>Download from cca.gov.in</button><button class="btn ghost small" data-open>Open cca.gov.in</button></div></div>`);
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
  info.querySelector('[data-open]').onclick = () => openExternal('https://cca.gov.in/root_certificate.html');
  info.querySelector('[data-get]').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Downloading…';
    const r = await downloadOfficialRoots(fetchOnce);
<<<<<<< HEAD
    if (r.added.length && info.querySelector('[data-share]').checked) { try { await shareAllLocal(); toast('Shared with all phones', 'ok'); } catch (x) { toast('Not shared: ' + x.message, 'bad'); } }
    const failed = r.errors.length ? ` · ${r.errors.length} could not be downloaded (${r.errors.map((x) => x.split(':')[0].replace('CCA India ', '')).join(', ')}) - tap again later` : '';
    toast((r.added.length ? `Added ${r.added.join(', ')}` : r.errors.length ? 'Could not reach cca.gov.in' : 'Already up to date') + (r.added.length ? failed : ''), r.errors.length && !r.added.length ? 'bad' : 'ok');
    e.target.disabled = false; e.target.textContent = 'Download from cca.gov.in';
    draw();
  };
  info.querySelector('[data-shareall]').onclick = async (e) => {
    e.target.disabled = true;
    try { const n = await shareAllLocal(); toast(n ? `${n} root${n > 1 ? 's' : ''} shared with all phones` : 'Nothing to share yet - download or import first', n ? 'ok' : 'bad'); draw(); }
    catch (x) { toast(x.message, 'bad'); }
    e.target.disabled = false;
  };
  }
  const list = el('<div class="stack"></div>');
  const dz = dropzone({ accept: '.cer,.crt,.der,.pem,.p7b,.p7c,application/x-x509-ca-cert,application/pkix-cert,*/*', title: 'Import certificate', hint: '.cer, .crt, .der, .pem or .p7b', icon: 'key' }, async (files) => {
    for (const f of files) {
      try {
        const added = await importCerts(f);
        let msg = added.length ? `Added ${added.map((c) => c.subject.map.CN).join(', ')}` : 'Already in trust store';
        if (info.querySelector('[data-share]').checked && importCerts.last?.length) { try { await shareRoots(importCerts.last); msg += ' · shared with all phones'; } catch (x) { msg += ' · not shared: ' + x.message; } }
        toast(msg, 'ok');
      }
=======
    toast(r.added.length ? `Added ${r.added.join(', ')}` : r.errors.length ? 'Could not reach cca.gov.in' : 'Already up to date', r.errors.length && !r.added.length ? 'bad' : 'ok');
    e.target.disabled = false; e.target.textContent = 'Download from cca.gov.in';
    draw();
  };
  const list = el('<div class="stack"></div>');
  const dz = dropzone({ accept: '.cer,.crt,.der,.pem,.p7b,.p7c,application/x-x509-ca-cert,application/pkix-cert,*/*', title: 'Import certificate', hint: '.cer, .crt, .der, .pem or .p7b', icon: 'key' }, async (files) => {
    for (const f of files) {
      try { const added = await importCerts(f); toast(added.length ? `Added ${added.map((c) => c.subject.map.CN).join(', ')}` : 'Already in trust store', 'ok'); }
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
      catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); }
    }
    draw();
  });
  const draw = async () => {
    const t = await loadTrust(true);
    list.replaceChildren(...(t.list.length ? t.list.map((i) => {
      const n = el(`<div class="lib card-green-gold"><span class="tile-icon">${ICONS.shield}</span><div>
        <b>${esc(i.cert.subject.map.CN || i.cert.subject.text)}</b>
<<<<<<< HEAD
        <small>${esc(i.cert.subject.map.O || '')} · valid ${fmtDay(i.cert.notBefore)} → ${fmtDay(i.cert.notAfter)}${admin ? ' · ' + (i.source === 'shared' ? 'shared with all phones' : i.source) : ''}</small>
        ${admin ? `<code class="fp">${i.fp.match(/.{2}/g).join(':')}</code>` : `<span class="pill ${new Date(i.cert.notAfter) > new Date() ? 'gold' : ''}">${new Date(i.cert.notAfter) > new Date() ? 'Current' : 'Expired - kept for older documents'}</span>`}
        ${admin && i.source !== 'bundled' ? `<button class="btn ghost-light small" data-rm>${i.source === 'shared' ? 'Stop sharing' : 'Remove'}</button>` : ''}</div></div>`);
      const rm = n.querySelector('[data-rm]');
      if (rm) rm.onclick = async () => {
        if (i.source === 'shared') { if (!(await confirmBox('Stop sharing this root?', 'It is removed from every phone the next time they open the app.', 'Stop sharing'))) return; try { await unshareRoot(i.fp); } catch (x) { return toast(x.message, 'bad'); } }
        else await removeCert(i.fp);
        draw();
      };
      return n;
    }) : [el('<p class="muted center">No trusted roots yet.</p>')]));
  };
  view.append(...(admin ? [info, dz, list] : [readOnly, list]));
=======
        <small>${esc(i.cert.subject.map.O || '')} · valid ${fmtDay(i.cert.notBefore)} → ${fmtDay(i.cert.notAfter)} · ${i.source}</small>
        <code class="fp">${i.fp.match(/.{2}/g).join(':')}</code>
        ${i.source === 'imported' ? '<button class="btn ghost-light small" data-rm>Remove</button>' : ''}</div></div>`);
      const rm = n.querySelector('[data-rm]');
      if (rm) rm.onclick = async () => { await removeCert(i.fp); draw(); };
      return n;
    }) : [el('<p class="muted center">No trusted roots yet.</p>')]));
  };
  view.append(info, dz, list);
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
  draw();
}

/* ---------------- More ---------------- */
const nf = (n) => n.toLocaleString('en-IN');
const pc = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '—');

function numbersCard(s, note = '') {
  const since = s.since ? new Date(s.since).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : 'today';
  const failed = s.invalid + s.error;
  const who = s.users ? `${nf(s.users)} user${s.users > 1 ? 's' : ''}` : 'all users';
  return el(`<section class="numbers card-green-gold">
    <h3 class="serif">TrustLeaf in numbers</h3>
    <p class="muted-l">Running totals of every document checked by ${who} since ${since}. Counts only - nothing about any document or person is kept.${note}</p>
    <div class="num"><b class="count" data-n="${s.checked}">${nf(s.checked)}</b><span>documents checked</span></div>
    <div class="num ok"><b>${pc(s.valid, s.checked)}</b><span>passed</span><p>The signature is genuine and its issuer chain reached the CCA India root.</p></div>
    <div class="num"><b>${pc(failed, s.checked)}</b><span>did not pass</span><p>Mostly copies that were re-saved, compressed or scanned after signing — the file changed, so the signature no longer matches it. <a class="link" href="#/guide/resave">Why that happens</a></p></div>
    <div class="num"><b>${pc(s.unsigned, s.checked)}</b><span>carried no signature</span><p>Scans, photos, printouts and QR-only documents have nothing cryptographic to check.</p></div>
    <div class="num"><b class="count" data-n="${s.copies}">${nf(s.copies)}</b><span>verified display copies delivered</span></div>
    <div class="num"><b class="count" data-n="${s.tools}">${nf(s.tools)}</b><span>files made ready for upload by the tools</span></div>
  </section>`);
}

function typesCard(s) {
  const rows = Object.entries(s.types).sort((a, b) => b[1].n - a[1].n);
  const known = new Map(DOC_TYPES.map((d) => [d.name, d]));
  return el(`<section class="types card-green-gold"><details class="more-d">
    <summary class="serif">Checked by everyone, by document <small>${rows.length}</small></summary>
    <p class="muted-l">Recognised from the signer and file format, never from what is printed on the page. Where a type has its own guide, its name opens it. A type marked as signing outside the CCA hierarchy can't pass here — its guide says where it is checked instead.</p>
    ${rows.length ? `<div class="trows">${rows.map(([name, t]) => {
      const d = known.get(name);
      const label = d ? `<a href="#/doc/${d.id}">${esc(name)}</a>` : esc(name);
      return `<div class="trow"><span>${label}</span><span>${nf(t.n)} · ${pc(t.ok, t.n)} passed</span></div>`;
    }).join('')}</div>` : '<p class="muted-l center">No documents checked yet — verify one and it shows up here.</p>'}
  </details></section>`);
}

function menusCard(s) {
  const rows = Object.entries(s.menus).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return el('<span hidden></span>');
  const name = (id) => MENUS.find((m) => m.id === id)?.name || id;
  return el(`<section class="types card-green-gold"><details class="more-d"><summary class="serif">Most used menus <small>${rows.length}</small></summary>
    <p class="muted-l">How many times each popular tool has been used by everyone.</p>
    <div class="trows">${rows.map(([id, n]) => `<div class="trow"><span>${esc(name(id))}</span><span>${nf(n)}</span></div>`).join('')}</div></details></section>`);
}

// count-up animation for the big numbers
function animateCounts(root) {
  root.querySelectorAll('.count').forEach((b) => {
    const n = +b.dataset.n; if (!n) return;
    const t0 = performance.now(), dur = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); b.textContent = nf(Math.round(n * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

function more() {
  view.append(header('More'));
  const slot = el('<div class="stack"></div>');
  const paint = (st, note = '') => { slot.replaceChildren(numbersCard(st, note), menusCard(st), typesCard(st)); animateCounts(slot); };
  paint(normStats(getStats()), ' (counting this phone only until the online numbers load)');
  view.append(slot);
  loadStats('overall').then(({ stats, cached }) => paint(stats, cached ? ' Showing the last saved numbers (offline).' : '')).catch(() => {});
  const items = [
    ['#/profile', 'user', 'My profile', 'Contact admin · app updates · password'],
    ...(isAdmin() ? [['#/admin', 'key', 'Admin panel', 'Users, menu access, app updates']] : []),
<<<<<<< HEAD
    ['#/trust', 'key', 'Trust store', isAdmin() ? 'Manage root certificates' : 'Root certificates in use'],
=======
    ['#/trust', 'key', 'Trust store', 'Manage root certificates'],
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
    ['#/guides', 'book', 'Guides', 'Results, re-saving, CCA chain, Adobe fix'],
    ['#/library/cas', 'shield', 'Certificate authorities', 'India\'s licensed CAs'],
  ];
  view.append(el(`<div class="stack">${items.map(([h, i, t, s]) => `<a class="lib card-cream" href="${h}"><span class="tile-icon">${ICONS[i]}</span><div><b>${t}</b><small>${s}</small></div></a>`).join('')}</div>`));
  view.append(el(`<section class="card-green-gold pad prose light">
    <h3 class="serif">About TrustLeaf</h3>
    <p class="fine">Build ${BUILD}</p>
    <p>TrustLeaf checks the digital signatures on Indian government PDFs — e-Aadhaar, e-District certificates, DigiLocker documents, e-PAN and more — against the Controller of Certifying Authorities' trust hierarchy, and bundles everyday document tools for exam forms and portals.</p>
    <h4>Privacy</h4><p>Files are processed on your phone and are not uploaded. To check revocation, the app downloads public CRL files from the certifying authorities named in the certificate.</p>
    <h4>Verified display copy</h4><p>The original document at full quality, without its password, with the signature box showing “Signature valid” and a green tick. Its properties record the verification time and the original file's SHA-256. The original PDF remains the signed record.</p>
    <h4>Disclaimer</h4><p>TrustLeaf is independent and not affiliated with UIDAI, CCA, the Government of India or any state government.</p>
  </section>`), el(tagline('NATURAL &nbsp;•&nbsp; SECURE &nbsp;•&nbsp; PREMIUM')));
}

/* ---------------- Motion ---------------- */
// gold pill that slides to the active tab
function movePill() {
  const pill = $('.tab-pill'), on = $('.tabbar a.on');
  if (!pill) return;
  if (!on) { pill.style.opacity = 0; return; }
  pill.style.opacity = 1;
  pill.style.width = `${on.offsetWidth}px`;
  pill.style.transform = `translateX(${on.offsetLeft}px)`;
}
window.addEventListener('resize', movePill);

// material-style ripple on anything tappable
document.addEventListener('pointerdown', (e) => {
  const t = e.target.closest('.btn, .chip, .dchip, .tile, .lib, .tabbar a, .vw-btn, .drop');
  if (!t || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = t.getBoundingClientRect();
  const size = Math.max(r.width, r.height) * 2.2;
  const rip = document.createElement('span');
  rip.className = 'ripple';
  rip.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
  if (getComputedStyle(t).position === 'static') t.style.position = 'relative';
  t.style.overflow = t.classList.contains('drop') ? '' : 'hidden';
  t.appendChild(rip);
  setTimeout(() => rip.remove(), 650);
}, { passive: true });

/* ---------------- Boot ---------------- */
window.addEventListener('hashchange', route);

async function boot() {
  view.innerHTML = '<div class="splash"><div class="auth-mark">CL</div><p>Opening TrustLeaf…</p></div>';
<<<<<<< HEAD
  if (hasToken()) { try { await refresh(); } catch {} flushStats(); await Promise.race([syncOnlineRoots(), new Promise((r) => setTimeout(r, 4000))]); }
=======
  if (hasToken()) { try { await refresh(); } catch {} flushStats(); }
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
  route();
}
boot();

// keep the account fresh: when the app comes back to the front and every 10 minutes
let lastCheck = Date.now();
async function recheck(force = false) {
  if (!auth.user || (!force && Date.now() - lastCheck < 60000)) return;
  lastCheck = Date.now();
  try { await refresh(); } catch {}
<<<<<<< HEAD
  flushStats(); syncOnlineRoots();
=======
  flushStats();
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
  // only re-draw when something the user is looking at has just been closed
  const need = gateFor(location.hash || '#/');
  if (!auth.user || forceUpdate() || (need && !can(need))) route();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheck(); });
setInterval(() => recheck(true), 10 * 60 * 1000);
onAuth(() => { if (!auth.user) route(); });

if (isNative()) {
  const App = window.Capacitor?.Plugins?.App;
  App?.addListener('backButton', () => {
    if (document.querySelector('.modal-back')) return document.querySelector('.modal-back').click();
    const pop = document.querySelector('.vw-modal');
    if (pop) return pop.close();
    const full = document.querySelector('.viewer.vw-full');
    if (full) return full.exitFull();
    if ((location.hash || '#/') === '#/') App.exitApp(); else history.back();
  });
}
