// Photo editor — crop, straighten, rotate/flip, adjustments, filters, draw, text, undo/redo, export.
// Edits are non-destructive where possible (adjustments, filters, straighten, layers) and only "baked" on export.
import { el, esc, toast, resultPanel, ICONS } from './lib/ui.js';
import { decodeImage, toCanvas, makeCanvas, canvasBlob, encodeToTarget, enhanceDocument, removeBackground, kb } from './lib/img.js';
import { pdfLib } from './lib/vendor.js';
import { openViewerModal } from './lib/viewer.js';
import { PAGE_SIZES, openPdf, renderPage, closePdf } from './lib/pdf.js';
import { modal } from './lib/ui.js';
import { BUILD } from './version.js';

const SV = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = {
  crop: SV('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'),
  adjust: SV('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  filter: SV('<circle cx="9" cy="9" r="6"/><circle cx="15" cy="15" r="6"/>'),
  draw: SV('<path d="M3 21c3 0 4-3 6-3s3 2 5 2"/><path d="M14.5 4.5l5 5L10 19H5v-5z"/>'),
  text: SV('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  export: SV('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>'),
  undo: SV('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  redo: SV('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
  rotL: SV('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  rotR: SV('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>'),
  flipH: SV('<path d="M12 3v18M8 7l-5 5 5 5V7zM16 7l5 5-5 5V7z"/>'),
  flipV: SV('<path d="M3 12h18M7 8l5-5 5 5H7zM7 16l5 5 5-5H7z"/>'),
  reset: SV('<path d="M3 12a9 9 0 1 0 9-9"/><path d="M3 4v5h5"/>'),
  eraser: SV('<path d="M20 20H9L4 15a2 2 0 0 1 0-3l8-8a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-7 7"/><path d="M8 11l6 6"/>'),
  layers: SV('<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17.5l9 5 9-5"/>', 1.8),
  copy: SV('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'),
  dup: SV('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11M14.5 11.5v6M11.5 14.5h6"/>'),
  eye: SV('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: SV('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4.3-1"/>'),
  merge: SV('<path d="M12 3v10M8 9l4 4 4-4"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'),
  up: SV('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down: SV('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  dropper: SV('<path d="M14.5 4.5l5 5"/><path d="M17 2.5a2.1 2.1 0 0 1 3 3l-2.5 2.5-3-3z"/><path d="M15 8L6 17l-2.5 3.5L7 18l9-9"/>'),
  clone: SV('<path d="M9 3h6v4H9z"/><path d="M12 7v4"/><path d="M5 11h14v4H5z"/><path d="M7 15v3a3 3 0 0 0 3 3h4a3 3 0 0 0 3-3v-3"/>'),
  stamp: SV('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  target: SV('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  trash: SV('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
};

const ADJ = [
  ['brightness', 'Brightness', -100, 100], ['contrast', 'Contrast', -100, 100], ['saturation', 'Saturation', -100, 100],
  ['warmth', 'Warmth', -100, 100], ['fade', 'Fade', 0, 100], ['hue', 'Hue', -180, 180], ['blur', 'Blur', 0, 20], ['vignette', 'Vignette', 0, 100],
];
const FILTERS = [
  ['none', 'Original', {}], ['vivid', 'Vivid', { saturation: 35, contrast: 12 }], ['warm', 'Golden', { warmth: 40, saturation: 10 }],
  ['cool', 'Cool', { warmth: -40 }], ['fade', 'Matte', { fade: 35, saturation: -15 }], ['bw', 'B & W', { gray: 1, contrast: 10 }],
  ['noir', 'Noir', { gray: 1, contrast: 45, brightness: -5 }], ['sepia', 'Sepia', { sepia: 0.85 }], ['forest', 'Forest', { hue: -12, saturation: 20, warmth: 10, vignette: 30 }],
  ['pop', 'Pop', { saturation: 60, contrast: 25, brightness: 4 }],
];
const RATIOS = [['free', 'Free', 0], ['1:1', 'Square', 1], ['4:5', '4:5', 4 / 5], ['3:4', '3:4', 3 / 4], ['16:9', '16:9', 16 / 9], ['passport', 'Passport 35×45', 35 / 45]];
const COLORS = ['#ffffff', '#000000', '#F6DE9C', '#D4AF61', '#E53935', '#43A047', '#1E88E5', '#FDD835', '#8E24AA', '#0D3B2E'];
// [css family, label, group, Google Fonts name (online fonts only)]
const FONTS = [
  ['Poppins, Roboto, sans-serif', 'Sans', 'Built-in'], ['"Montserrat", sans-serif', 'Modern', 'Built-in'], ['"DM Sans", sans-serif', 'Clean', 'Built-in'],
  ['"Anton", sans-serif', 'Poster', 'Built-in'], ['"Archivo Black", sans-serif', 'Heavy', 'Built-in'], ['"Bitter", serif', 'Slab', 'Built-in'],
  ['"Crimson Text", serif', 'Book', 'Built-in'], ['"Gelasio", serif', 'Classic', 'Built-in'], ['Georgia, "Noto Serif", serif', 'Serif', 'Built-in'],
  ['"Comic Relief", cursive', 'Comic', 'Built-in'], ['"Anonymous Pro", monospace', 'Mono', 'Built-in'], ['cursive', 'Script', 'Built-in'],
];
// Online fonts: add a name here and it appears in the list. Each downloads once (needs internet the first time).
const ONLINE = {
  'తెలుగు · Telugu': ['Noto Sans Telugu', 'Noto Serif Telugu', 'Ramabhadra', 'Mandali', 'NTR', 'Gurajada', 'Suranna', 'Mallanna', 'Tenali Ramakrishna',
    'Sree Krushnadevaraya', 'Ramaraja', 'Gidugu', 'Dhurjati', 'Timmana', 'Ponnala', 'Peddana', 'Suravaram', 'Lakki Reddy', 'Ravi Prakash',
    'Hind Guntur', 'Anek Telugu', 'Baloo Tammudu 2', 'Chathura', 'Akaya Telivigala'],
  'Typewriter': ['Special Elite', 'Courier Prime', 'Cutive Mono', 'IBM Plex Mono', 'Space Mono', 'Syne Mono'],
  'Handwriting': ['Dancing Script', 'Great Vibes', 'Pacifico', 'Satisfy', 'Caveat', 'Kalam', 'Sacramento', 'Allura'],
  'Display': ['Bebas Neue', 'Oswald', 'Playfair Display', 'Lobster', 'Permanent Marker', 'Righteous', 'Abril Fatface', 'Alfa Slab One'],
};
for (const [group, names] of Object.entries(ONLINE)) {
  const generic = group === 'Typewriter' ? 'monospace' : group === 'Handwriting' ? 'cursive' : 'sans-serif';
  for (const n of names) FONTS.push([`"${n}", ${generic}`, n, group, n]);
}
const TELUGU_RE = /[\u0C00-\u0C7F]/;
const fontLinks = new Map();
/** Load an online font's stylesheet once, then the glyphs needed for `text`. Resolves even when offline. */
function ensureFont(family, text = 'Aa') {
  const f = FONTS.find((x) => x[0] === family);
  if (!f || !f[3]) return document.fonts?.load(`700 40px ${family}`, text).catch(() => {}) || Promise.resolve();
  if (!fontLinks.has(f[3])) {
    fontLinks.set(f[3], new Promise((ok) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f[3]).replace(/%20/g, '+')}&display=swap`;
      l.onload = ok; l.onerror = ok;
      document.head.append(l);
      setTimeout(ok, 8000);
    }));
  }
  return fontLinks.get(f[3]).then(() => Promise.all([`400 40px ${family}`, `700 40px ${family}`].map((q) => document.fonts?.load(q, text).catch(() => {}))));
}
// make sure bundled fonts are ready before they are drawn on the canvas
const fontsReady = Promise.all(FONTS.filter((f) => !f[3]).flatMap(([f]) => [`500 40px ${f}`, `700 40px ${f}`].map((q) => document.fonts?.load(q).catch(() => {})))).catch(() => {});
const MAX_SIDE = 2400;

const blankAdj = () => Object.fromEntries([...ADJ.map(([k]) => [k, 0]), ['angle', 0]]);

export function photoEditor(root) {
  let base = null;           // current geometry-baked image (canvas)
  let draw = null;           // drawing layer (same size as base)
  let adj = blankAdj();
  let preset = 'none';
  let layers = [];           // text: {type:'text', text, x, y, size, color, font, bold, shadow, bg} · image: {type:'image', img, x, y, scale, rot, opacity, flip}
  let selecting = false, savedRatio = 0, selFor = 'copy', placing = false, showAllLayers = false;
  let picking = null; // 'brush' | 'text' while the colour dropper is active
  let sel = -1;
  let tab = 'adjust';
  let fileName = 'photo';
  let brush = { size: 12, color: '#E53935', erase: false, mode: 'brush', soft: true, pScale: 100 };
  let cloneSrc = null, cloneOff = null, settingSrc = false, pattern = null, paintL = null, lastStamp = null;
  let crop = null;           // {x,y,w,h} in base px when crop tab active
  let ratio = 0;
  const hist = [], fut = [];

  const ui = el(`<div class="pe">
    <div class="pe-open">
      <button class="scan-btn cam" data-cam><span>${ICONS.image}</span><b>Take photo</b><small>Camera</small></button>
      <button class="scan-btn" data-gal><span>${ICONS.images}</span><b>Open photo / PDF</b><small>Photo or PDF · JPG, PNG, HEIC, PDF</small></button>
    </div>
    <button class="pe-openbar" hidden><span>${ICONS.images}</span><b>Take or open another photo</b><i class="pe-chev">▾</i></button>
    <p class="pe-build">Photo editor · build ${BUILD} · opens photos and PDFs</p>
    <div class="pe-work" hidden>
      <div class="pe-stick">
      <div class="pe-top">
        <button class="pe-ic" data-undo aria-label="Undo">${IC.undo}</button>
        <button class="pe-ic" data-redo aria-label="Redo">${IC.redo}</button>
        <span class="pe-info"></span>
        <button class="pe-ic" data-compare aria-label="Hold to compare">${ICONS.swap}</button>
        <button class="pe-ic" data-new aria-label="Open another">${ICONS.images}</button>
      </div>
      <div class="pe-stagebox">
      <div class="pe-zoom"><button data-z="out" aria-label="Zoom out">−</button><span>100%</span><button data-z="in" aria-label="Zoom in">+</button><button data-z="fit" aria-label="Fit">⤢</button></div>
      <div class="pe-stage"><div class="pe-wrap"><canvas class="pe-cv"></canvas><div class="pe-crop" hidden><div class="pe-box"><span class="pe-grid"></span><i data-h="n"></i><i data-h="s"></i><i data-h="e"></i><i data-h="w"></i><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i><b class="pe-move">✥</b></div></div><div class="pe-loupe" hidden><span></span><em></em></div></div></div>
      </div>
      </div>
      <div class="pe-sheet" hidden>
        <div class="pe-sheet-head"><span class="pe-drag" aria-hidden="true"></span><b class="pe-sheet-title">Tools</b>
          <button class="pe-sheet-btn pe-pop" data-s="pop" aria-label="Pop out or dock"></button><button class="pe-sheet-btn" data-s="min" aria-label="Minimise">–</button><button class="pe-sheet-btn" data-s="x" aria-label="Close">✕</button></div>
        <div class="pe-panel"></div>
        <span class="pe-resize" aria-label="Resize" title="Drag to resize"></span>
      </div>
      <nav class="pe-tabs">
        ${[['crop', 'Crop'], ['adjust', 'Adjust'], ['filter', 'Filters'], ['draw', 'Draw'], ['text', 'Layers'], ['export', 'Save']].map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${IC[k === 'text' ? 'layers' : k]}<span>${l}</span></button>`).join('')}
      </nav>
      <div class="pe-out stack"></div>
    </div>
  </div>`);
  const cv = ui.querySelector('.pe-cv');
  const ctx = cv.getContext('2d');
  const panel = ui.querySelector('.pe-panel');
  const cropEl = ui.querySelector('.pe-crop'), boxEl = ui.querySelector('.pe-box');
  const info = ui.querySelector('.pe-info');
  const out = ui.querySelector('.pe-out');
  const loupe = ui.querySelector('.pe-loupe');
  const openbar = ui.querySelector('.pe-openbar');
  const stage = ui.querySelector('.pe-stage');
  const zl = ui.querySelector('.pe-zoom span');
  const sheet = ui.querySelector('.pe-sheet');
  const sheetTitle = sheet.querySelector('.pe-sheet-title');
  const TAB_TITLES = { crop: 'Crop & rotate', adjust: 'Adjust', filter: 'Filters', draw: 'Draw · Clone · Pattern', text: 'Layers', export: 'Save' };
  let sheetPos = null; // {x, y} once the user drags it
  function placeSheet() {
    if (!sheetPos) { sheet.style.left = ''; sheet.style.top = ''; sheet.style.bottom = ''; return; }
    const r = sheet.getBoundingClientRect();
    const x = Math.min(Math.max(4, sheetPos.x), window.innerWidth - r.width - 4);
    const y = Math.min(Math.max(4, sheetPos.y), window.innerHeight - 60);
    sheet.style.left = `${x}px`; sheet.style.top = `${y}px`; sheet.style.bottom = 'auto';
  }
  // drag the pop-up by its header
  let sdrag = null;
  sheet.querySelector('.pe-sheet-head').addEventListener('pointerdown', (e) => {
    if (e.target.closest('.pe-sheet-btn') || !floating) return;
    const r = sheet.getBoundingClientRect();
    sdrag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    sheet.querySelector('.pe-sheet-head').setPointerCapture(e.pointerId);
    sheet.classList.add('dragging');
  });
  sheet.querySelector('.pe-sheet-head').addEventListener('pointermove', (e) => {
    if (!sdrag) return;
    sheetPos = { x: e.clientX - sdrag.dx, y: e.clientY - sdrag.dy };
    placeSheet();
  });
  sheet.querySelector('.pe-sheet-head').addEventListener('pointerup', () => { sdrag = null; sheet.classList.remove('dragging'); });
  sheet.querySelector('.pe-sheet-head').addEventListener('dblclick', () => { sheetPos = null; sheet.style.width = sheet.style.height = sheet.style.maxHeight = ''; placeSheet(); });
  // resize the floating pop-up from its bottom-right grip
  let rz = null;
  const grip = sheet.querySelector('.pe-resize');
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const r = sheet.getBoundingClientRect();
    if (!sheetPos) sheetPos = { x: r.left, y: r.top };
    rz = { x: e.clientX, y: e.clientY, w: r.width, h: r.height };
    grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener('pointermove', (e) => {
    if (!rz) return;
    const w = Math.max(240, Math.min(window.innerWidth - 8, rz.w + e.clientX - rz.x));
    const h = Math.max(120, Math.min(window.innerHeight - 16, rz.h + e.clientY - rz.y));
    sheet.style.width = `${w}px`; sheet.style.height = `${h}px`; sheet.style.maxHeight = 'none';
    placeSheet();
  });
  grip.addEventListener('pointerup', () => { rz = null; });
  sheet.querySelector('[data-s=min]').onclick = () => { sheet.classList.toggle('mini'); sheet.querySelector('[data-s=min]').textContent = sheet.classList.contains('mini') ? '▢' : '–'; };
  sheet.querySelector('[data-s=x]').onclick = () => setCollapsed(true);
  // Docked (default): tools sit under the photo, which stays pinned at the top while the tools scroll.
  // Pop-out: a floating box you can drag over the editor (lives in <body> so 'fixed' works).
  let floating = false;
  try { floating = localStorage.getItem('tl.pe.float') === '1'; } catch {}
  function setFloating(v) {
    floating = v;
    try { localStorage.setItem('tl.pe.float', v ? '1' : '0'); } catch {}
    sheet.classList.toggle('floating', v);
    sheet.classList.toggle('docked', !v);
    const pop = sheet.querySelector('[data-s=pop]');
    pop.innerHTML = v ? '⤓' : '⧉';
    pop.title = v ? 'Dock under the photo' : 'Pop out (float over the photo)';
    ui.querySelector('.pe-work').classList.toggle('pe-float-room', v);
    if (v) { document.body.append(sheet); placeSheet(); setTimeout(photoToTop, 60); }
    else { ui.querySelector('.pe-stick').after(sheet); sheet.style.left = sheet.style.top = sheet.style.bottom = sheet.style.width = sheet.style.height = sheet.style.maxHeight = ''; }
    requestAnimationFrame(sizeCanvas);
  }
  sheet.querySelector('[data-s=pop]').onclick = () => { setFloating(!floating); toast(floating ? 'Tools float — drag the top bar to move them' : 'Tools docked under the photo', 'ok'); };
  setFloating(floating);
  /** Scroll so the photo sits at the top of the screen (page title and open buttons move out of view). */
  function photoToTop() {
    if (!base || ui.querySelector('.pe-work').hidden) return;
    const y = ui.querySelector('.pe-work').getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }
  /* Keyboard: Android's keyboard itself can't be moved by an app, so when it opens while you type in the
     pop-up, the pop-up jumps right above the keyboard and the photo shrinks to fit in the space above. */
  const vv = window.visualViewport;
  let fullH = vv ? vv.height : window.innerHeight, kbOn = false;
  function onViewport() {
    if (!document.body.contains(ui)) return;
    const h = vv ? vv.height : window.innerHeight;
    if (h > fullH) fullH = h;
    const open = h < fullH * 0.78;
    const focusInSheet = sheet.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    const want = open && focusInSheet && !sheet.hidden;
    if (want) {
      document.body.classList.add('pe-kb');
      sheet.classList.add('kb');
      const top = (vv ? vv.offsetTop : 0);
      const sh = Math.min(sheet.scrollHeight, Math.round(h * 0.46));
      if (floating) {
        sheet.style.maxHeight = `${sh}px`; sheet.style.height = `${sh}px`;
        sheet.style.top = `${top + h - sh - 4}px`; sheet.style.bottom = 'auto';
        sheet.style.left = '6px'; sheet.style.width = `${window.innerWidth - 12}px`;
        document.documentElement.style.setProperty('--pe-kb-stage', `${Math.max(120, h - sh - 90)}px`);
      } else {
        document.documentElement.style.setProperty('--pe-kb-stage', `${Math.max(110, Math.round(h * 0.34))}px`);
      }
      if (!kbOn) { kbOn = true; photoToTop(); requestAnimationFrame(sizeCanvas); }
      setTimeout(() => document.activeElement?.scrollIntoView?.({ block: 'nearest' }), 80);
    } else if (kbOn) {
      kbOn = false;
      document.body.classList.remove('pe-kb');
      sheet.classList.remove('kb');
      sheet.style.maxHeight = sheet.style.height = sheet.style.width = '';
      if (floating) placeSheet(); else sheet.style.top = sheet.style.left = sheet.style.bottom = '';
      requestAnimationFrame(sizeCanvas);
    }
  }
  (vv || window).addEventListener('resize', onViewport);
  sheet.addEventListener('focusin', () => setTimeout(onViewport, 350));
  sheet.addEventListener('focusout', () => setTimeout(onViewport, 200));
  const cleanup = () => { if (!document.body.contains(ui)) { sheet.remove(); document.body.classList.remove('pe-kb'); (vv || window).removeEventListener('resize', onViewport); window.removeEventListener('hashchange', cleanup); } };
  window.addEventListener('hashchange', () => setTimeout(cleanup, 0));
  let zoom = 1, collapsed = false;
  openbar.onclick = () => {
    const o = ui.querySelector('.pe-open');
    o.hidden = !o.hidden;
    openbar.classList.toggle('open', !o.hidden);
  };

  /* ---------- tools panel minimise / maximise ---------- */
  function setCollapsed(v) {
    collapsed = v;
    sheet.hidden = v || !base;
    if (!v) { sheet.classList.remove('mini'); sheet.querySelector('[data-s=min]').textContent = '–'; requestAnimationFrame(placeSheet); }
    ui.querySelectorAll('.pe-tabs button').forEach((b) => b.classList.toggle('open', !v && b.dataset.tab === tab));
    requestAnimationFrame(sizeCanvas);
  }

  /* ---------- zoom (persists while drawing, cropping and dragging text) ---------- */
  function fitWidth() {
    const avail = stage.clientWidth - 20;
    const maxH = kbOn ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pe-kb-stage')) - 20 || window.innerHeight * 0.3 : window.innerHeight * (floating || collapsed ? 0.62 : 0.34);
    return Math.max(120, Math.min(avail, maxH * (base.width / base.height)));
  }
  function sizeCanvas() {
    if (!base) return;
    requestAnimationFrame(() => document.documentElement.style.setProperty('--pe-stick-h', `${ui.querySelector('.pe-stick').offsetHeight}px`));
    cv.style.width = `${Math.round(fitWidth() * zoom)}px`;
    zl.textContent = `${Math.round(zoom * 100)}%`;
    stage.classList.toggle('zoomed', zoom > 1.01);
  }
  function setZoom(z, cx, cy) {
    if (!base) return;
    const r = stage.getBoundingClientRect();
    cx = cx ?? r.width / 2; cy = cy ?? r.height / 2;
    const px = (stage.scrollLeft + cx) / Math.max(1, stage.scrollWidth);
    const py = (stage.scrollTop + cy) / Math.max(1, stage.scrollHeight);
    zoom = Math.min(6, Math.max(1, z));
    sizeCanvas();
    stage.scrollLeft = px * stage.scrollWidth - cx;
    stage.scrollTop = py * stage.scrollHeight - cy;
  }
  ui.querySelector('.pe-zoom').onclick = (e) => {
    const z = e.target.closest('[data-z]')?.dataset.z;
    if (z === 'in') setZoom(zoom * 1.35); if (z === 'out') setZoom(zoom / 1.35); if (z === 'fit') setZoom(1);
  };
  // two fingers: pinch to zoom + move around; one finger keeps drawing / dragging text / moving the crop box
  let pinch = null;
  const d2 = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  stage.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      cancelGesture();
      const r = stage.getBoundingClientRect(), [mx, my] = mid(e.touches);
      pinch = { d: d2(e.touches), z: zoom, mx, my, cx: mx - r.left, cy: my - r.top };
    }
  }, { passive: true });
  stage.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const [mx, my] = mid(e.touches);
    setZoom(pinch.z * (d2(e.touches) / pinch.d), pinch.cx, pinch.cy);
    stage.scrollLeft -= mx - pinch.mx; stage.scrollTop -= my - pinch.my;
    pinch.mx = mx; pinch.my = my;
  }, { passive: false });
  stage.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; });
  stage.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); const r = stage.getBoundingClientRect(); setZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX - r.left, e.clientY - r.top); } }, { passive: false });
  stage.addEventListener('dblclick', () => { if (tab !== 'draw' && tab !== 'text') setZoom(zoom > 1.2 ? 1 : 2.2); });
  window.addEventListener('resize', () => requestAnimationFrame(sizeCanvas));

  /* ---------- open ---------- */
  const pick = (capture) => new Promise((res) => {
    const i = el(`<input type="file" hidden accept="${capture ? 'image/*' : 'image/*,.heic,.heif,application/pdf,.pdf'}" ${capture ? 'capture="environment"' : ''}>`);
    document.body.append(i);
    i.onchange = () => { res(i.files[0]); i.remove(); };
    i.click();
  });
  async function open(file) {
    if (!file) return;
    try {
      pdfPage = null;
      if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name || '')) {
        base = await pdfToCanvas(file);
        if (!base) return;
      } else {
        const img = await decodeImage(file);
        const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        base = toCanvas(img, img.naturalWidth * s, img.naturalHeight * s);
      }
      draw = makeCanvas(base.width, base.height);
      adj = blankAdj(); preset = 'none'; layers = []; sel = -1; hist.length = 0; fut.length = 0;
      fileName = (file.name || 'photo').replace(/\.[^.]+$/, '');
      ui.querySelector('.pe-open').hidden = true;
      openbar.hidden = false; openbar.classList.remove('open');
      ui.querySelector('.pe-work').hidden = false;
      zoom = 1; setCollapsed(false);
      if (floating) setTimeout(photoToTop, 120);
      out.replaceChildren();
      snapshot();
      setTab('adjust');
    } catch (e) { toast(`Couldn't open that image (${e.message})`, 'bad'); }
  }
  /** Render one page of a PDF (asks for the password and the page) into a canvas. */
  let pdfPage = null; // {w, h} in points, when editing a PDF page
  async function pdfToCanvas(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await openPdf(bytes);
    let n = 1;
    if (doc.numPages > 1) {
      n = await modal(`<h3 class="serif">Which page?</h3><p>${esc(file.name)} has ${doc.numPages} pages.</p>
        <div class="pe-pages">${Array.from({ length: doc.numPages }, (_, i) => `<button class="pe-chip" data-n="${i + 1}">${i + 1}</button>`).join('')}</div>
        <div class="row gap end"><button class="btn ghost" data-x>Cancel</button></div>`, {
        onMount(box, close) { box.onclick = (e) => { const b = e.target.closest('[data-n]'); if (b) close(+b.dataset.n); if (e.target.closest('[data-x]')) close(null); }; },
      });
      if (!n) { await closePdf(doc); return null; }
    }
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    pdfPage = { w: vp.width, h: vp.height, n, of: doc.numPages };
    const r = await renderPage(doc, n, MAX_SIDE / Math.max(vp.width, vp.height), MAX_SIDE);
    await closePdf(doc);
    toast(`Page ${n} of ${doc.numPages} opened for editing`, 'ok');
    return r.canvas;
  }
  ui.querySelector('[data-cam]').onclick = async () => open(await pick(true));
  ui.querySelector('[data-gal]').onclick = async () => open(await pick(false));
  ui.querySelector('[data-new]').onclick = async () => open(await pick(false));

  /* ---------- history ---------- */
  const copy = (c) => { const n = makeCanvas(c.width, c.height); n.getContext('2d').drawImage(c, 0, 0); return n; };
  function snapshot() {
    hist.push({ base, draw: copy(draw), adj: { ...adj }, preset, layers: layers.map((t) => ({ ...t })) });
    if (hist.length > 25) hist.shift();
    fut.length = 0;
    updateHist();
  }
  function restore(s) { base = s.base; draw = copy(s.draw); adj = { ...s.adj }; preset = s.preset; layers = s.layers.map((t) => ({ ...t })); sel = -1; render(); setTab(tab); }
  function updateHist() {
    ui.querySelector('[data-undo]').disabled = hist.length < 2;
    ui.querySelector('[data-redo]').disabled = !fut.length;
    if (base) info.textContent = `${base.width} × ${base.height}`;
  }
  ui.querySelector('[data-undo]').onclick = () => { if (hist.length < 2) return; fut.push(hist.pop()); restore(hist[hist.length - 1]); updateHist(); };
  ui.querySelector('[data-redo]').onclick = () => { if (!fut.length) return; const s = fut.pop(); hist.push(s); restore(s); updateHist(); };

  /* ---------- rendering ---------- */
  const effective = () => {
    const p = (FILTERS.find((f) => f[0] === preset) || FILTERS[0])[2];
    const e = { ...adj };
    for (const k of Object.keys(p)) if (k in e) e[k] += p[k];
    e.gray = p.gray || 0; e.sepia = p.sepia || 0;
    return e;
  };
  function filterCss(e, scale) {
    const f = [];
    const b = 1 + e.brightness / 200 + e.fade / 500;
    f.push(`brightness(${b.toFixed(3)})`);
    f.push(`contrast(${(1 + e.contrast / 150 - e.fade / 250).toFixed(3)})`);
    f.push(`saturate(${Math.max(0, 1 + e.saturation / 100).toFixed(3)})`);
    if (e.hue) f.push(`hue-rotate(${e.hue}deg)`);
    if (e.gray) f.push(`grayscale(${e.gray})`);
    if (e.sepia) f.push(`sepia(${e.sepia})`);
    if (e.blur) f.push(`blur(${(e.blur * scale).toFixed(2)}px)`);
    return f.join(' ');
  }

  /** Paint everything into ctx at a given scale of the base image. */
  function paint(g, W, H, scale, { preview = false, original = false } = {}) {
    g.save();
    g.clearRect(0, 0, W, H);
    const e = original ? { ...blankAdj(), gray: 0, sepia: 0 } : effective();
    g.filter = filterCss(e, scale);
    if (e.angle) {
      const a = (e.angle * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
      const cover = Math.max((W * c + H * s) / W, (W * s + H * c) / H);
      g.translate(W / 2, H / 2); g.rotate(a); g.scale(cover, cover);
      g.drawImage(base, -W / 2, -H / 2, W, H);
      g.setTransform(1, 0, 0, 1, 0, 0);
    } else g.drawImage(base, 0, 0, W, H);
    g.filter = 'none';
    if (!original) {
      if (e.warmth) {
        g.globalCompositeOperation = 'soft-light';
        g.fillStyle = e.warmth > 0 ? `rgba(255,150,40,${(e.warmth / 100) * 0.55})` : `rgba(40,130,255,${(-e.warmth / 100) * 0.55})`;
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'source-over';
      }
      if (e.fade) { g.fillStyle = `rgba(255,248,235,${(e.fade / 100) * 0.18})`; g.fillRect(0, 0, W, H); }
      if (e.vignette > 0) {
        const rg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2);
        rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, `rgba(0,0,0,${(e.vignette / 100) * 0.75})`);
        g.fillStyle = rg; g.fillRect(0, 0, W, H);
      }
      g.drawImage(draw, 0, 0, W, H);
      if (preview && tab === 'draw' && brush.mode === 'clone' && cloneSrc) {
        const sx = (cloneLive ? cloneLive[0] : cloneSrc.x) * scale, sy = (cloneLive ? cloneLive[1] : cloneSrc.y) * scale, r = Math.max(8, (brushPx() / 2) * scale);
        g.save(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 3;
        g.beginPath(); g.arc(sx, sy, r, 0, Math.PI * 2); g.moveTo(sx - r - 6, sy); g.lineTo(sx + r + 6, sy); g.moveTo(sx, sy - r - 6); g.lineTo(sx, sy + r + 6); g.stroke(); g.restore();
      }
      layers.forEach((L, i) => {
        if (L.hidden) return;
        if (L.type === 'image') drawImageLayer(g, L, scale, e, preview && i === sel);
        else drawText(g, L, scale, preview && i === sel);
      });
    }
    g.restore();
  }

  function contentBox(L) {
    if (L._cbFor === L.img) return L._cb;
    const W = L.img.width, H = L.img.height;
    const s = Math.min(1, 400 / Math.max(W, H));
    const c = makeCanvas(Math.max(1, W * s), Math.max(1, H * s));
    c.getContext('2d').drawImage(L.img, 0, 0, c.width, c.height);
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    L._cb = x1 < 0 ? [0, 0, W, H] : [x0 / s, y0 / s, (x1 - x0 + 1) / s, (y1 - y0 + 1) / s];
    L._cbFor = L.img;
    return L._cb;
  }
  function highlight(g, x, y, w, h) {
    // bold, easy-to-see selection frame with corner markers, sized in screen pixels
    const u = Math.max(1, cv.width / (cv.clientWidth || cv.width));
    g.save();
    g.fillStyle = 'rgba(246,222,156,.14)'; g.fillRect(x, y, w, h);
    g.lineWidth = 5 * u; g.strokeStyle = 'rgba(0,0,0,.6)'; g.strokeRect(x, y, w, h);
    g.lineWidth = 2.5 * u; g.setLineDash([9 * u, 6 * u]); g.strokeStyle = '#F6DE9C'; g.strokeRect(x, y, w, h); g.setLineDash([]);
    const m = 6 * u;
    g.fillStyle = '#F6DE9C'; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 1.5 * u;
    for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) { g.fillRect(cx - m, cy - m, 2 * m, 2 * m); g.strokeRect(cx - m, cy - m, 2 * m, 2 * m); }
    g.restore();
  }
  function drawImageLayer(g, L, scale, e, selected) {
    const w = L.img.width * L.scale * scale, h = L.img.height * L.scale * scale;
    const a = ((L.rot || 0) * Math.PI) / 180;
    g.save();
    g.filter = filterCss(e, scale);
    g.globalAlpha = L.opacity ?? 1;
    g.translate(L.x * scale, L.y * scale); g.rotate(a); if (L.flip) g.scale(-1, 1);
    g.drawImage(L.img, -w / 2, -h / 2, w, h);
    g.filter = 'none'; g.globalAlpha = 1;
    const cb = contentBox(L), k = L.scale * scale;
    // drawn in the layer's own (rotated / mirrored) space, so it hugs the visible pixels
    if (selected) highlight(g, -w / 2 + cb[0] * k - 4, -h / 2 + cb[1] * k - 4, cb[2] * k + 8, cb[3] * k + 8);
    g.restore();
    // hit box (axis-aligned) around the visible content, in base pixels
    const ccx = (cb[0] + cb[2] / 2 - L.img.width / 2) * L.scale * (L.flip ? -1 : 1), ccy = (cb[1] + cb[3] / 2 - L.img.height / 2) * L.scale;
    const ca = Math.cos(a), sa = Math.sin(a);
    const cx = L.x + ccx * ca - ccy * sa, cy = L.y + ccx * sa + ccy * ca;
    const c = Math.abs(ca), s2 = Math.abs(sa), cw = cb[2] * L.scale, ch = cb[3] * L.scale;
    const bw = cw * c + ch * s2, bh = cw * s2 + ch * c;
    L._box = [cx - bw / 2, cy - bh / 2, bw, bh];
  }
  function textLines(t) { return String(t.text || ' ').split('\n'); }
  function drawText(g, t, scale, selected) {
    const fs = t.size * scale;
    g.font = `${t.bold ? 700 : 500} ${fs}px ${t.font}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = textLines(t);
    const lh = fs * 1.2;
    const w = Math.max(...lines.map((l) => g.measureText(l).width));
    const h = lh * lines.length;
    const x = t.x * scale, y = t.y * scale;
    if (t.bg) { g.fillStyle = 'rgba(0,0,0,.45)'; roundRect(g, x - w / 2 - fs * 0.3, y - h / 2 - fs * 0.15, w + fs * 0.6, h + fs * 0.3, fs * 0.25); g.fill(); }
    if (t.shadow) { g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = fs * 0.18; g.shadowOffsetY = fs * 0.06; }
    g.fillStyle = t.color;
    lines.forEach((l, i) => g.fillText(l, x, y - h / 2 + lh * (i + 0.5)));
    g.shadowColor = 'transparent';
    t._box = [t.x - w / 2 / scale, t.y - h / 2 / scale, w / scale, h / scale];
    if (selected) highlight(g, x - w / 2 - 8, y - h / 2 - 8, w + 16, h + 16);
  }
  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  let raf = 0, showOriginal = false;
  function render() {
    if (!base) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const ps = Math.min(1, 1400 / Math.max(base.width, base.height));
      const W = Math.round(base.width * ps), H = Math.round(base.height * ps);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      paint(ctx, W, H, ps, { preview: true, original: showOriginal });
      sizeCanvas();
      if (crop) placeCropBox();
    });
  }
  const cmp = ui.querySelector('[data-compare]');
  const holdOn = () => { showOriginal = true; render(); }, holdOff = () => { showOriginal = false; render(); };
  cmp.addEventListener('pointerdown', holdOn); cmp.addEventListener('pointerup', holdOff); cmp.addEventListener('pointerleave', holdOff);

  /* ---------- coordinates ---------- */
  const toBase = (e) => {
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * base.width, ((e.clientY - r.top) / r.height) * base.height];
  };

  /* ---------- geometry ---------- */
  function transformBase(fn, w, h) {
    const nb = makeCanvas(w, h), nd = makeCanvas(w, h);
    fn(nb.getContext('2d'), base); fn(nd.getContext('2d'), draw);
    return [nb, nd];
  }
  function rotate90(dir) {
    const W = base.width, H = base.height;
    const mapT = (t) => ({ ...(dir > 0 ? { ...t, x: H - t.y, y: t.x } : { ...t, x: t.y, y: W - t.x }), rot: t.type === 'image' ? (t.rot || 0) + dir * 90 : t.rot });
    [base, draw] = transformBase((g, src) => { g.translate(H / 2, W / 2); g.rotate((dir * Math.PI) / 2); g.drawImage(src, -W / 2, -H / 2); }, H, W);
    layers = layers.map(mapT);
    snapshot(); render(); if (tab === 'crop') startCrop();
  }
  function flip(horizontal) {
    const W = base.width, H = base.height;
    [base, draw] = transformBase((g, src) => { if (horizontal) { g.translate(W, 0); g.scale(-1, 1); } else { g.translate(0, H); g.scale(1, -1); } g.drawImage(src, 0, 0); }, W, H);
    layers = layers.map((t) => (horizontal ? { ...t, x: W - t.x, ...(t.type === 'image' ? { flip: !t.flip, rot: -(t.rot || 0) } : {}) } : { ...t, y: H - t.y, ...(t.type === 'image' ? { flip: !t.flip, rot: 180 - (t.rot || 0) } : {}) }));
    snapshot(); render();
  }
  function bakeAngle() {
    if (!adj.angle) return;
    const W = base.width, H = base.height;
    const a = (adj.angle * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const cover = Math.max((W * c + H * s) / W, (W * s + H * c) / H);
    const nb = makeCanvas(W, H), g = nb.getContext('2d');
    g.translate(W / 2, H / 2); g.rotate(a); g.scale(cover, cover); g.drawImage(base, -W / 2, -H / 2);
    base = nb; adj.angle = 0;
  }
  function startCrop() {
    const W = base.width, H = base.height;
    if (ratio) {
      let w = W, h = w / ratio;
      if (h > H) { h = H; w = h * ratio; }
      crop = { x: (W - w) / 2, y: (H - h) / 2, w, h };
    } else crop = { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 };
    cropEl.hidden = false;
    placeCropBox();
  }
  function placeCropBox() {
    const W = base.width, H = base.height;
    Object.assign(boxEl.style, { left: `${(crop.x / W) * 100}%`, top: `${(crop.y / H) * 100}%`, width: `${(crop.w / W) * 100}%`, height: `${(crop.h / H) * 100}%` });
  }
  function applyCrop() {
    bakeAngle();
    const { x, y, w, h } = crop;
    const r = (n) => Math.round(n);
    [base, draw] = transformBase((g, src) => g.drawImage(src, r(x), r(y), r(w), r(h), 0, 0, r(w), r(h)), r(w), r(h));
    layers = layers.map((t) => ({ ...t, x: t.x - x, y: t.y - y }));
    crop = null; cropEl.hidden = true;
    snapshot(); render(); setTab('crop');
    toast('Cropped', 'ok');
  }
  // crop box dragging
  let drag = null;
  cropEl.addEventListener('pointerdown', (e) => {
    if (!crop || pinch || (e.pointerType === 'touch' && !e.isPrimary)) return;
    const h = e.target.dataset.h;
    const [bx, by] = toBase(e);
    if (!h && !boxEl.contains(e.target)) return;
    drag = { h, bx, by, start: { ...crop } };
    cropEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  cropEl.addEventListener('pointermove', (e) => {
    if (!drag || pinch) return;
    const [bx, by] = toBase(e);
    const dx = bx - drag.bx, dy = by - drag.by, s = drag.start, W = base.width, H = base.height, min = 40;
    let { x, y, w, h } = s;
    if (!drag.h) { x = Math.min(Math.max(0, s.x + dx), W - s.w); y = Math.min(Math.max(0, s.y + dy), H - s.h); }
    else {
      if (drag.h.includes('e')) w = Math.max(min, Math.min(W - s.x, s.w + dx));
      if (drag.h.includes('s')) h = Math.max(min, Math.min(H - s.y, s.h + dy));
      if (drag.h.includes('w')) { const nx = Math.min(Math.max(0, s.x + dx), s.x + s.w - min); w = s.w + (s.x - nx); x = nx; }
      if (drag.h.includes('n')) { const ny = Math.min(Math.max(0, s.y + dy), s.y + s.h - min); h = s.h + (s.y - ny); y = ny; }
      if (ratio && (drag.h === 'n' || drag.h === 's')) {
        w = Math.min(W, h * ratio); h = w / ratio;
        x = Math.min(Math.max(0, s.x + (s.w - w) / 2), W - w);
        if (drag.h === 'n') y = s.y + s.h - h;
      } else if (ratio) {
        h = w / ratio;
        if (drag.h.includes('n')) y = s.y + s.h - h;
        if (y < 0) { y = 0; h = s.y + s.h; w = h * ratio; }
        if (y + h > H) { h = H - y; w = h * ratio; }
        if (drag.h.includes('w')) x = s.x + s.w - w;
        if (x < 0) { x = 0; w = s.x + s.w; h = w / ratio; }
        if (x + w > W) { w = W - x; h = w / ratio; }
      }
    }
    crop = { x, y, w, h };
    placeCropBox();
  });
  cropEl.addEventListener('pointerup', () => { drag = null; });

  /* ---------- drawing & text interaction on the canvas ---------- */
  let stroke = null, textDrag = null;
  function cancelGesture() {
    if (stroke) { const last = hist[hist.length - 1]; if (last) draw = copy(last.draw); stroke = null; render(); }
    if (textDrag) textDrag = null;
    drag = null;
  }
  cv.addEventListener('pointerdown', (e) => {
    if (!base || pinch || (e.pointerType === 'touch' && !e.isPrimary)) return;
    const [bx, by] = toBase(e);
    if (picking) { pickAt(e); cv.setPointerCapture(e.pointerId); return; }
    if (tab === 'draw' && selecting) return;
    if (tab === 'draw' && settingSrc) {
      cloneSrc = { x: bx, y: by }; cloneOff = null; settingSrc = false; cv.classList.remove('picking');
      toast('Source set — now paint where you want it copied', 'ok'); setTab('draw'); return;
    }
    if (tab === 'draw' && (brush.mode === 'clone' || brush.mode === 'stamp')) {
      if (brush.mode === 'clone' && !cloneSrc) { toast('First tap “Set source point”, then tap what you want to copy', 'bad'); return; }
      if (brush.mode === 'stamp' && !pattern) { toast('First select a pattern area', 'bad'); return; }
      const L = targetLayer();
      stroke = { last: [bx, by], L, special: brush.mode };
      if (brush.mode === 'clone' && !cloneOff) cloneOff = [bx - cloneSrc.x, by - cloneSrc.y];
      cv.setPointerCapture(e.pointerId);
      if (brush.mode === 'clone') cloneDab(L, bx, by); else { lastStamp = null; stampAt(L, bx, by); }
      render(); return;
    }
    if (tab === 'draw') {
      stroke = { last: [bx, by] };
      cv.setPointerCapture(e.pointerId);
      dot(bx, by); render();
    } else if (tab === 'text') {
      if (selecting) return;
      if (placing) { placeText(bx, by); return; }
      let hit = -1;
      for (let i = layers.length - 1; i >= 0; i--) {
        const t = layers[i];
        if (!t.hidden && t._box && bx >= t._box[0] - 10 && bx <= t._box[0] + t._box[2] + 10 && by >= t._box[1] - 10 && by <= t._box[1] + t._box[3] + 10) { hit = i; break; }
      }
      if (hit >= 0) { sel = hit; textDrag = { dx: bx - layers[hit].x, dy: by - layers[hit].y, sx: e.clientX, sy: e.clientY, moved: false }; cv.setPointerCapture(e.pointerId); }
      else if (sel >= 0 && layers[sel]) {
        // a layer is selected: drag from anywhere on the photo moves it (easier with a finger)
        textDrag = { dx: bx - layers[sel].x, dy: by - layers[sel].y, sx: e.clientX, sy: e.clientY, moved: false, loose: true };
        cv.setPointerCapture(e.pointerId);
      }
      render(); if (hit >= 0) setTab('text');
    }
  });
  cv.addEventListener('pointermove', (e) => {
    if (pinch) return;
    if (picking && e.buttons) { pickAt(e); return; }
    if (stroke && stroke.special) {
      const [bx, by] = toBase(e);
      const [lx, ly] = stroke.last;
      const dist = Math.hypot(bx - lx, by - ly);
      if (stroke.special === 'clone') {
        const step = Math.max(1, brushPx() * 0.22);
        for (let d = step; d <= dist; d += step) cloneDab(stroke.L, lx + ((bx - lx) * d) / dist, ly + ((by - ly) * d) / dist);
        if (dist >= step) stroke.last = [bx, by];
      } else { stampAt(stroke.L, bx, by); stroke.last = [bx, by]; }
      render();
      return;
    }
    if (stroke) {
      const [bx, by] = toBase(e);
      const g = draw.getContext('2d');
      g.globalCompositeOperation = brush.erase ? 'destination-out' : 'source-over';
      g.strokeStyle = brush.color; g.lineWidth = brush.size * (base.width / 1000); g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(...stroke.last); g.lineTo(bx, by); g.stroke();
      stroke.last = [bx, by];
      render();
    } else if (textDrag && sel >= 0) {
      const [bx, by] = toBase(e);
      if (Math.hypot(e.clientX - textDrag.sx, e.clientY - textDrag.sy) > 6) textDrag.moved = true;
      if (textDrag.moved) { layers[sel].x = bx - textDrag.dx; layers[sel].y = by - textDrag.dy; render(); }
    }
  });
  const endPointer = (e) => {
    if (picking && e && e.type === 'pointerup') { finishPick(); return; }
    if (stroke) { if (stroke.L) { stroke.L._thumb = null; stroke.L._cbFor = null; } stroke = null; cloneLive = null; snapshot(); render(); }
    if (textDrag) {
      const t = textDrag; textDrag = null;
      if (t.moved) snapshot();
      else if (t.loose) { sel = -1; setTab('text'); } // plain tap on empty photo deselects
    }
  };
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  /* ---------- clone stamp & pattern brush (paint into their own layer) ---------- */
  let cloneLive = null;
  const brushPx = () => brush.size * (base.width / 1000) * 3;
  function targetLayer() {
    let L = paintL && layers.includes(paintL) ? paintL : null;
    if (L && (L.scale !== 1 || L.rot || L.flip || L.img.width !== base.width || L.img.height !== base.height || Math.abs(L.x - base.width / 2) > 0.5 || Math.abs(L.y - base.height / 2) > 0.5)) L = null;
    if (!L) {
      const n = layers.filter((x) => x.name && x.name.startsWith(brush.mode === 'clone' ? 'Clone' : 'Pattern')).length + 1;
      L = { type: 'image', name: `${brush.mode === 'clone' ? 'Clone' : 'Pattern'} ${n}`, img: makeCanvas(base.width, base.height), x: base.width / 2, y: base.height / 2, scale: 1, rot: 0, opacity: 1, flip: false };
      layers.push(L);
    } else {
      L.img = copy(L.img); // copy-on-write so Undo can restore the previous strokes
    }
    paintL = L;
    return L;
  }
  function sourceImage() {
    // what the clone brush copies from: the photo plus the drawing layer
    if (!sourceImage.c || sourceImage.b !== base) { sourceImage.c = copy(base); sourceImage.b = base; }
    const c = sourceImage.c; const g = c.getContext('2d'); g.drawImage(base, 0, 0); g.drawImage(draw, 0, 0);
    return c;
  }
  let srcCache = null;
  function cloneDab(L, x, y) {
    if (!srcCache || stroke?.srcStamp !== srcCache.stamp) { srcCache = { c: sourceImage(), stamp: Symbol('s') }; if (stroke) stroke.srcStamp = srcCache.stamp; }
    const d = Math.max(4, Math.round(brushPx())), r = d / 2;
    const sx = x - cloneOff[0], sy = y - cloneOff[1];
    cloneLive = [sx, sy];
    const t = makeCanvas(d, d), g = t.getContext('2d');
    g.drawImage(srcCache.c, sx - r, sy - r, d, d, 0, 0, d, d);
    g.globalCompositeOperation = 'destination-in';
    const rg = g.createRadialGradient(r, r, brush.soft ? r * 0.35 : r * 0.92, r, r, r);
    rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, d, d);
    L.img.getContext('2d').drawImage(t, x - r, y - r);
  }
  function stampAt(L, x, y) {
    const w = (pattern.width * brush.pScale) / 100, h = (pattern.height * brush.pScale) / 100;
    if (lastStamp && Math.hypot(x - lastStamp[0], y - lastStamp[1]) < Math.min(w, h) * 0.9) return;
    L.img.getContext('2d').drawImage(pattern, x - w / 2, y - h / 2, w, h);
    lastStamp = [x, y];
  }

  /* ---------- colour dropper ---------- */
  let picked = null;
  function pickAt(e) {
    const r = cv.getBoundingClientRect();
    const px = Math.round(((e.clientX - r.left) / r.width) * cv.width), py = Math.round(((e.clientY - r.top) / r.height) * cv.height);
    const x0 = Math.max(0, Math.min(cv.width - 3, px - 1)), y0 = Math.max(0, Math.min(cv.height - 3, py - 1));
    const d = ctx.getImageData(x0, y0, 3, 3).data;
    let R = 0, G = 0, B = 0;
    for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
    const hex = '#' + [R, G, B].map((v) => Math.round(v / 9).toString(16).padStart(2, '0')).join('');
    picked = hex;
    const wr = cv.parentElement.getBoundingClientRect();
    loupe.hidden = false;
    loupe.style.left = `${e.clientX - wr.left}px`;
    loupe.style.top = `${e.clientY - wr.top}px`;
    loupe.querySelector('span').style.background = hex;
    loupe.querySelector('em').textContent = hex.toUpperCase();
  }
  function finishPick() {
    loupe.hidden = true;
    const target = picking; picking = null;
    cv.classList.remove('picking');
    if (!picked) return setTab(tab);
    if (target === 'brush') { brush.color = picked; brush.erase = false; }
    if (target === 'text' && layers[sel]) { layers[sel].color = picked; snapshot(); }
    toast(`Colour picked ${picked.toUpperCase()}`, 'ok');
    picked = null;
    setTab(tab);
  }
  function startPick(target) {
    picking = target; picked = null;
    cv.classList.add('picking');
    stage.style.touchAction = 'none';
    toast('Slide on the photo to pick a colour');
  }
  const dropperBtn = (target, cur) => {
    const b = el(`<button class="pe-dropper"><span style="background:${cur}"></span>${IC.dropper}<b>Pick colour from photo</b></button>`);
    b.onclick = () => startPick(target);
    return b;
  };

  function dot(x, y) {
    const g = draw.getContext('2d');
    g.globalCompositeOperation = brush.erase ? 'destination-out' : 'source-over';
    g.fillStyle = brush.color; g.beginPath(); g.arc(x, y, (brush.size * (base.width / 1000)) / 2, 0, Math.PI * 2); g.fill();
  }

  /* ---------- panels ---------- */
  const chipRow = (opts, cur, cb, cls = '') => {
    const r = el(`<div class="pe-chips ${cls}">${opts.map(([v, l]) => `<button class="pe-chip ${v === cur ? 'on' : ''}" data-v="${esc(v)}">${l}</button>`).join('')}</div>`);
    r.onclick = (e) => { const b = e.target.closest('.pe-chip'); if (!b) return; r.querySelectorAll('.pe-chip').forEach((x) => x.classList.toggle('on', x === b)); cb(b.dataset.v); };
    return r;
  };
  const slider = (label, min, max, val, step, oninput, onchange, reset = 0) => {
    const s = el(`<label class="pe-slider"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}"><b>${val}</b></label>`);
    const i = s.querySelector('input'), b = s.querySelector('b');
    i.oninput = () => { b.textContent = i.value; oninput(+i.value); };
    i.onchange = () => onchange && onchange(+i.value);
    s.ondblclick = () => { i.value = reset; b.textContent = reset; oninput(reset); onchange && onchange(reset); };
    return s;
  };
  const stepper = (label, min, max, val, step, oninput, onchange) => {
    const s = el(`<div class="pe-stepper"><span>${label}</span><button type="button" data-d="-1" aria-label="Smaller">−</button><input type="number" inputmode="numeric" min="${min}" max="${max}" step="${step}" value="${val}"><button type="button" data-d="1" aria-label="Bigger">+</button></div>`);
    const i = s.querySelector('input');
    const set = (v, commit) => { v = Math.max(min, Math.min(max, Math.round(v))); i.value = v; oninput(v); if (commit) onchange && onchange(v); };
    i.oninput = () => { if (i.value !== '' && !Number.isNaN(+i.value)) oninput(Math.max(min, Math.min(max, +i.value))); };
    i.onchange = () => set(+i.value || min, true);
    let timer = null, rep = null;
    const stop = () => { if (timer || rep) { clearTimeout(timer); clearInterval(rep); timer = rep = null; onchange && onchange(+i.value); } };
    s.querySelectorAll('button').forEach((b) => {
      b.onpointerdown = (e) => {
        e.preventDefault();
        const d = +b.dataset.d * step;
        set(+i.value + d);
        timer = setTimeout(() => { rep = setInterval(() => set(+i.value + d * 2), 70); }, 380);
      };
      b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
    });
    return s;
  };
  const swatches = (cur, cb) => {
    const r = el(`<div class="pe-swatches">${COLORS.map((c) => `<button style="--c:${c}" class="${c === cur ? 'on' : ''}" data-c="${c}" aria-label="${c}"></button>`).join('')}<label class="pe-pick" aria-label="Custom colour"><input type="color" value="${cur}"></label></div>`);
    r.onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; r.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); cb(b.dataset.c); };
    r.querySelector('input').oninput = (e) => cb(e.target.value);
    return r;
  };

  function setTab(t) {
    tab = t;
    ui.querySelectorAll('.pe-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    sheetTitle.textContent = TAB_TITLES[t] || 'Tools';
    if (base && !collapsed) { sheet.hidden = false; sheet.classList.remove('mini'); sheet.querySelector('[data-s=min]').textContent = '–'; ui.querySelectorAll('.pe-tabs button').forEach((b) => b.classList.toggle('open', b.dataset.tab === t)); }
    if (selecting && t !== (selFor === 'pattern' ? 'draw' : 'text')) { selecting = false; ratio = savedRatio; }
    if (t !== 'draw') { settingSrc = false; paintL = null; cv.classList.remove('picking'); }
    if (t !== 'text' && placing) { placing = false; cv.classList.remove('placing'); }
    if (t !== 'crop' && crop && !selecting) { crop = null; cropEl.hidden = true; }
    stage.style.touchAction = t === 'draw' || t === 'text' || t === 'crop' ? 'none' : 'pan-x pan-y';
    panel.replaceChildren();
    panel.classList.remove('pe-anim'); void panel.offsetWidth; panel.classList.add('pe-anim');
    if (!base) return;
    ({ crop: cropPanel, adjust: adjustPanel, filter: filterPanel, draw: drawPanel, text: textPanel, export: exportPanel })[t]();
    render();
  }
  ui.querySelector('.pe-tabs').onclick = (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    if (b.dataset.tab === tab && base) { setCollapsed(!collapsed && !sheet.classList.contains('mini')); return; }
    if (collapsed) setCollapsed(false);
    setTab(b.dataset.tab);
  };

  function cropPanel() {
    if (!crop) startCrop();
    panel.append(
      chipRow(RATIOS.map(([v, l]) => [v, l]), RATIOS.find((r) => r[2] === ratio)?.[0] || 'free', (v) => { ratio = RATIOS.find((r) => r[0] === v)[2]; startCrop(); }),
      slider('Straighten', -15, 15, adj.angle, 0.5, (v) => { adj.angle = v; render(); }, () => snapshot()),
      el(`<div class="pe-row">
        <button class="pe-act" data-a="rl">${IC.rotL}<span>Left</span></button>
        <button class="pe-act" data-a="rr">${IC.rotR}<span>Right</span></button>
        <button class="pe-act" data-a="fh">${IC.flipH}<span>Flip</span></button>
        <button class="pe-act" data-a="fv">${IC.flipV}<span>Flip ↕</span></button>
      </div>`),
      el(`<button class="btn gold wide" data-apply>${IC.crop} Apply crop</button>`),
    );
    panel.onclick = (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'rl') rotate90(-1); if (a === 'rr') rotate90(1); if (a === 'fh') flip(true); if (a === 'fv') flip(false);
      if (e.target.closest('[data-apply]')) applyCrop();
    };
  }
  function adjustPanel() {
    panel.onclick = null;
    const grid = el('<div class="pe-sliders"></div>');
    for (const [k, l, mn, mx] of ADJ) grid.append(slider(l, mn, mx, adj[k], 1, (v) => { adj[k] = v; render(); }, () => snapshot()));
    const tools = el(`<div class="pe-row">
      <button class="pe-act" data-x="auto">${ICONS.sparkle}<span>Auto fix</span></button>
      <button class="pe-act" data-x="doc">${ICONS.doc}<span>Clean document</span></button>
      <button class="pe-act" data-x="bg">${ICONS.palette}<span>Remove background</span></button>
      <button class="pe-act" data-x="reset">${IC.reset}<span>Reset</span></button>
    </div>`);
    tools.onclick = (e) => {
      const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
      if (x === 'auto') Object.assign(adj, { brightness: 8, contrast: 14, saturation: 12, warmth: 4 });
      if (x === 'doc') base = enhanceDocument(base, 'document');
      if (x === 'bg') base = removeBackground(base, 42, 2);
      if (x === 'reset') { adj = { ...blankAdj(), angle: adj.angle }; preset = 'none'; }
      snapshot(); setTab('adjust');
    };
    panel.append(tools, grid, el('<p class="pe-hint">Double-tap a slider to reset it · hold ⇄ at the top to compare with the original</p>'));
  }
  function filterPanel() {
    panel.onclick = null;
    const row = el('<div class="pe-filters"></div>');
    const s = Math.min(1, 160 / Math.max(base.width, base.height));
    const tw = Math.round(base.width * s), th = Math.round(base.height * s);
    const keep = preset;
    for (const [id, label] of FILTERS) {
      preset = id;
      const c = makeCanvas(tw, th);
      paint(c.getContext('2d'), tw, th, s);
      const b = el(`<button class="pe-fil ${id === keep ? 'on' : ''}"><img src="${c.toDataURL('image/jpeg', 0.7)}" alt=""><span>${label}</span></button>`);
      b.onclick = () => { preset = id; row.querySelectorAll('.pe-fil').forEach((x) => x.classList.toggle('on', x === b)); snapshot(); render(); };
      row.append(b);
    }
    preset = keep;
    panel.append(row);
  }
  function drawPanel() {
    panel.onclick = null;
    if (selecting && selFor === 'pattern') {
      const box = el(`<div class="stack">
        <p class="pe-hint">Drag the box over what you want to repeat — an eye, a flower, a logo… Drag a gold corner or edge to resize it.</p>
        <button class="btn gold wide" data-p="use">${IC.copy} Use as pattern</button>
        <button class="btn ghost-light wide" data-p="cancel">${IC.reset} Cancel</button></div>`);
      box.onclick = (e) => {
        const a = e.target.closest('[data-p]')?.dataset.p;
        if (a === 'use') usePattern();
        if (a === 'cancel') { selecting = false; ratio = savedRatio; crop = null; cropEl.hidden = true; setTab('draw'); }
      };
      panel.append(box);
      return;
    }
    const modes = chipRow([['brush', `${IC.draw} Brush`], ['erase', `${IC.eraser} Eraser`], ['clone', `${IC.clone} Clone`], ['stamp', `${IC.stamp} Pattern`]], brush.mode, (v) => {
      brush.mode = v; brush.erase = v === 'erase'; paintL = null; settingSrc = false; cv.classList.remove('picking'); setTab('draw');
    });
    panel.append(modes);
    if (brush.mode === 'clone') {
      const src = el(`<button class="pe-dropper ${settingSrc ? 'armed' : ''}"><span class="src-dot ${cloneSrc ? 'set' : ''}">${IC.target}</span><b>${settingSrc ? 'Now tap the spot to copy from…' : cloneSrc ? 'Change source point' : 'Set source point'}</b></button>`);
      src.onclick = () => { settingSrc = true; cloneOff = null; cv.classList.add('picking'); stage.style.touchAction = 'none'; setTab('draw'); toast('Tap the spot you want to copy from — e.g. an eye'); };
      panel.append(
        el('<p class="pe-hint">Clone copies one part of the photo onto another as you paint — like Photoshop’s Clone Stamp. The strokes go into their own layer.</p>'),
        src,
        chipRow([['soft', 'Soft edge'], ['hard', 'Hard edge']], brush.soft ? 'soft' : 'hard', (v) => (brush.soft = v === 'soft')),
        slider('Brush size', 2, 80, brush.size, 1, (v) => { brush.size = v; render(); }, null, 12),
        el(`<button class="btn ghost-light wide" data-new>${IC.layers} Start a new clone layer</button>`));
      panel.querySelector('[data-new]').onclick = () => { paintL = null; cloneOff = null; toast('Next strokes go into a new layer', 'ok'); };
      return;
    }
    if (brush.mode === 'stamp') {
      const pick = el(`<button class="pe-dropper">${pattern ? `<img class="pat" src="${pattern.toDataURL()}" alt="">` : `<span class="src-dot">${IC.stamp}</span>`}<b>${pattern ? 'Choose another pattern area' : 'Select a pattern area'}</b></button>`);
      pick.onclick = () => startSelect('pattern');
      panel.append(
        el('<p class="pe-hint">Select a box (an eye, a flower, a logo), then tap or drag on the photo to stamp it again and again. The stamps go into their own layer.</p>'),
        pick,
        slider('Pattern size %', 10, 300, brush.pScale, 1, (v) => (brush.pScale = v), null, 100),
        el(`<button class="btn ghost-light wide" data-new>${IC.layers} Start a new pattern layer</button>`));
      panel.querySelector('[data-new]').onclick = () => { paintL = null; toast('Next stamps go into a new layer', 'ok'); };
      return;
    }
    panel.append(
      el('<p class="pe-hint">Draw directly on the photo with your finger</p>'),
      dropperBtn('brush', brush.color),
      swatches(brush.color, (c) => { brush.color = c; brush.erase = false; panel.querySelector('.pe-dropper span').style.background = c; }),
      slider('Size', 2, 80, brush.size, 1, (v) => (brush.size = v), null, 12),
      el(`<button class="btn ghost-light wide" data-clear>${IC.trash} Clear drawing</button>`),
    );
    panel.querySelector('[data-clear]').onclick = () => { draw = makeCanvas(base.width, base.height); snapshot(); render(); };
  }
  /* ---------- layers (text + copied areas), like Photoshop ---------- */
  function addText() {
    placing = true; sel = -1;
    cv.classList.add('placing');
    setTab('text');
    toast('Tap on the photo where the text should go');
  }
  function placeText(x, y) {
    placing = false; cv.classList.remove('placing');
    layers.push({ type: 'text', name: 'Text', text: 'Your text', x, y, size: Math.round(base.width / 12), color: '#ffffff', font: FONTS[0][0], bold: true, shadow: true, bg: false });
    sel = layers.length - 1; snapshot(); setTab('text');
    setTimeout(() => panel.querySelector('textarea')?.select(), 50);
  }
  function flashSel() {
    let n = 0;
    const L = layers[sel]; if (!L) return;
    const iv = setInterval(() => { L.hidden = !L.hidden && n < 5; n++; render(); if (n > 5) { L.hidden = false; render(); clearInterval(iv); } }, 140);
  }
  function duplicate(i) {
    const L = layers[i];
    const d = { ...L, x: L.x + base.width * 0.04, y: L.y + base.height * 0.04, name: `${L.name || 'Layer'} copy`, hidden: false };
    layers.splice(i + 1, 0, d); sel = i + 1; snapshot(); setTab('text');
    toast('Layer duplicated — drag it into place', 'ok');
    flashSel();
  }
  function moveLayer(i, dir) {
    const j = i + dir; if (j < 0 || j >= layers.length) return;
    [layers[i], layers[j]] = [layers[j], layers[i]]; sel = j; snapshot(); setTab('text');
  }
  function mergeLayer(i) {
    const L = layers[i];
    const nb = copy(base), g = nb.getContext('2d');
    const w = L.img.width * L.scale, h = L.img.height * L.scale;
    g.save(); g.globalAlpha = L.opacity ?? 1; g.translate(L.x, L.y); g.rotate(((L.rot || 0) * Math.PI) / 180); if (L.flip) g.scale(-1, 1);
    g.drawImage(L.img, -w / 2, -h / 2, w, h); g.restore();
    base = nb; layers.splice(i, 1); sel = -1; snapshot(); setTab('text');
    toast('Merged into the photo', 'ok');
  }
  function startSelect(purpose = 'copy') {
    selFor = purpose;
    selecting = true; savedRatio = ratio; ratio = 0;
    const W = base.width, H = base.height;
    crop = { x: W * 0.3, y: H * 0.3, w: W * 0.4, h: H * 0.4 };
    cropEl.hidden = false; placeCropBox(); setTab(purpose === 'pattern' ? 'draw' : 'text');
  }
  function usePattern() {
    const r = (n) => Math.round(n);
    const { x, y, w, h } = crop;
    const c = makeCanvas(r(w), r(h)), g = c.getContext('2d');
    g.drawImage(base, r(x), r(y), r(w), r(h), 0, 0, r(w), r(h));
    g.drawImage(draw, r(x), r(y), r(w), r(h), 0, 0, r(w), r(h));
    pattern = c; paintL = null;
    selecting = false; ratio = savedRatio; crop = null; cropEl.hidden = true;
    setTab('draw');
    toast('Pattern ready — tap or drag on the photo to stamp it', 'ok');
  }
  function copySelection(cut) {
    const r = (n) => Math.round(n);
    const { x, y, w, h } = crop;
    const c = makeCanvas(r(w), r(h)), g = c.getContext('2d');
    g.drawImage(base, r(x), r(y), r(w), r(h), 0, 0, r(w), r(h));
    g.drawImage(draw, r(x), r(y), r(w), r(h), 0, 0, r(w), r(h));
    if (cut) {
      const nb = copy(base); const bg = nb.getContext('2d'); bg.fillStyle = '#ffffff'; bg.fillRect(r(x), r(y), r(w), r(h)); base = nb;
      draw.getContext('2d').clearRect(r(x), r(y), r(w), r(h));
    }
    layers.push({ type: 'image', name: cut ? 'Cut area' : 'Copied area', img: c, x: Math.min(base.width - w / 2, x + w / 2 + (cut ? 0 : Math.max(w * 0.35, base.width * 0.08))), y: Math.min(base.height - h / 2, y + h / 2 + (cut ? 0 : Math.max(h * 0.35, base.height * 0.08))), scale: 1, rot: 0, opacity: 1, flip: false });
    sel = layers.length - 1;
    selecting = false; ratio = savedRatio; crop = null; cropEl.hidden = true;
    snapshot(); setTab('text');
    toast(cut ? 'Cut — drag it to its new place' : 'Copied — drag it anywhere on the photo', 'ok');
    flashSel();
  }
  function layerList() {
    if (!layers.length) return el('<p class="pe-hint">No layers yet — add text or copy an area of the photo.</p>');
    const list = el(`<div class="pe-layers"><p class="pe-lh">Layers <small>top first</small></p></div>`);
    for (let i = layers.length - 1; i >= 0; i--) {
      const L = layers[i];
      const thumb = L.type === 'image' ? `<img src="${L._thumb || (L._thumb = toCanvas(L.img, 64, (64 * L.img.height) / L.img.width).toDataURL())}" alt="">` : `<span class="pe-tt" style="color:${L.color};font-family:${L.font}">T</span>`;
      const row = el(`<div class="pe-layer ${i === sel ? 'on' : ''} ${L.hidden ? 'off' : ''}">
        <button class="pe-lsel">${thumb}<span>${esc(L.type === 'text' ? (L.text || 'Text').split('\n')[0].slice(0, 22) : L.name)}</span></button>
        <button data-l="vis" aria-label="Show or hide">${L.hidden ? IC.eyeOff : IC.eye}</button>
        <button data-l="up" aria-label="Bring forward" ${i === layers.length - 1 ? 'disabled' : ''}>${IC.up}</button>
        <button data-l="down" aria-label="Send backward" ${i === 0 ? 'disabled' : ''}>${IC.down}</button>
        <button data-l="dup" aria-label="Duplicate">${IC.dup}</button>
        <button data-l="del" aria-label="Delete">${IC.trash}</button>
      </div>`);
      row.onclick = (e) => {
        const a = e.target.closest('[data-l]')?.dataset.l;
        if (!a) { sel = i; setTab('text'); return; }
        if (a === 'vis') { L.hidden = !L.hidden; snapshot(); setTab('text'); }
        if (a === 'up') moveLayer(i, 1);
        if (a === 'down') moveLayer(i, -1);
        if (a === 'dup') duplicate(i);
        if (a === 'del') { layers.splice(i, 1); sel = -1; snapshot(); setTab('text'); }
      };
      list.append(row);
    }
    return list;
  }
  function fontDropdown(t) {
    const cur = FONTS.find((f) => f[0] === t.font) || [t.font, 'Font'];
    const sampleOf = () => esc((t.text || 'Text').split('\n')[0].slice(0, 18) || 'Text');
    const q = (v) => v.replace(/'/g, '&#39;');
    const b = el(`<button class="pe-fontdd"><span class="pe-fd-l">Font</span><span class="pe-fd-v" style='font-family:${q(cur[0])}'>${sampleOf()}</span><small>${esc(cur[1])}</small><i>▾</i></button>`);
    if (cur[3]) ensureFont(cur[0], t.text).then(() => { b.querySelector('.pe-fd-v').style.fontFamily = cur[0]; });
    b.onclick = () => {
      const sample = sampleOf();
      const teluguSample = TELUGU_RE.test(t.text) ? sample : `తెలుగు ${sample}`;
      const groups = [...new Set(FONTS.map((f) => f[2]))];
      return modal(`<div class="pe-fontlist-head"><h3 class="serif">Choose a font</h3><button class="vw-close" data-x aria-label="Close">✕</button></div>
        <input class="input pe-fsearch" placeholder="Search fonts…" type="search">
        <div class="pe-fontlist">${groups.map((g) => `<p class="pe-fgroup">${esc(g)}${g === 'Built-in' ? ' <small>works offline</small>' : ' <small>downloads once</small>'}</p>` +
          FONTS.filter((f) => f[2] === g).map(([f, l]) => `<button class="pe-fl ${f === t.font ? 'on' : ''}" data-f='${q(f)}' data-n="${esc(l.toLowerCase())}"><span style='font-family:${q(f)}'>${g.startsWith('తెలుగు') ? teluguSample : sample}</span><small>${esc(l)}</small></button>`).join('')).join('')}</div>`, {
        onMount(box, close) {
          box.classList.add('pe-fontmodal');
          // fetch online previews only when they scroll into view
          const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { ensureFont(e.target.dataset.f, e.target.textContent); io.unobserve(e.target); } }), { root: box.querySelector('.pe-fontlist') });
          box.querySelectorAll('.pe-fl').forEach((x) => io.observe(x));
          box.querySelector('.pe-fsearch').oninput = (e) => {
            const v = e.target.value.trim().toLowerCase();
            box.querySelectorAll('.pe-fl').forEach((x) => { x.hidden = !!v && !x.dataset.n.includes(v); });
          };
          box.querySelector('.pe-fl.on')?.scrollIntoView({ block: 'center' });
          box.onclick = async (e) => {
            if (e.target.closest('[data-x]')) { io.disconnect(); return close(null); }
            const x = e.target.closest('[data-f]'); if (!x) return;
            t.font = x.dataset.f;
            io.disconnect(); close(t.font);
            await ensureFont(t.font, t.text);
            snapshot(); render(); setTab('text');
          };
        },
      });
    };
    return b;
  }
  function fontGrid(t) {
    const g = el(`<div class="pe-fonts">${FONTS.map(([f, l]) => `<button class="pe-font ${f === t.font ? 'on' : ''}" data-f='${f.replace(/'/g, '&#39;')}' style='font-family:${f.replace(/'/g, '&#39;')}'>Aa ${esc((t.text || 'Text').split('\n')[0].slice(0, 6))}<small>${l}</small></button>`).join('')}</div>`);
    g.onclick = async (e) => {
      const b = e.target.closest('[data-f]'); if (!b) return;
      g.querySelectorAll('.pe-font').forEach((x) => x.classList.toggle('on', x === b));
      t.font = b.dataset.f;
      await document.fonts?.load(`700 40px ${t.font}`).catch(() => {});
      snapshot(); render();
    };
    return g;
  }
  function textPanel() {
    panel.onclick = null;
    if (selecting) {
      const box = el(`<div class="stack">
        <p class="pe-hint">Drag the box over the area to copy — background, a face, a stamp, a signature… Drag a gold corner or edge to resize it, or the middle to move it.</p>
        <button class="btn gold wide" data-c="copy">${IC.copy} Copy as new layer</button>
        <div class="pe-row two"><button class="pe-act" data-c="cut">${IC.merge}<span>Cut &amp; move<br><small>leaves white behind</small></span></button><button class="pe-act" data-c="cancel">${IC.reset}<span>Cancel</span></button></div>
      </div>`);
      box.onclick = (e) => {
        const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
        if (c === 'copy') copySelection(false);
        if (c === 'cut') copySelection(true);
        if (c === 'cancel') { selecting = false; ratio = savedRatio; crop = null; cropEl.hidden = true; setTab('text'); }
      };
      panel.append(box);
      return;
    }
    if (placing) {
      const c = el(`<div class="stack"><p class="pe-sel-hint">✚ Tap on the photo where the text should go</p><button class="btn ghost-light wide">${IC.reset} Cancel</button></div>`);
      c.querySelector('button').onclick = () => { placing = false; cv.classList.remove('placing'); setTab('text'); };
      panel.append(c);
      return;
    }
    const top = el(`<div class="pe-row two">
      <button class="pe-act" data-n="text">${IC.text}<span>Add text</span></button>
      <button class="pe-act" data-n="copy">${IC.copy}<span>Copy an area</span></button></div>`);
    top.onclick = (e) => { const n = e.target.closest('[data-n]')?.dataset.n; if (n === 'text') addText(); if (n === 'copy') startSelect('copy'); };
    const L = layers[sel];
    if (!L) { showAllLayers = false; panel.append(top, layerList(), el('<p class="pe-hint">Tap a layer on the photo (or in the list) to select it · drag it to move</p>')); return; }
    // a layer is selected → show just its tools; the full list folds into one bar
    const kind = L.type === 'text' ? 'Text' : (L.name || 'Image');
    const bar = el(`<button class="pe-focusbar"><span class="pe-fb-k">${L.type === 'text' ? 'T' : '▣'}</span><span class="pe-fb-n">${esc(L.type === 'text' ? (L.text || 'Text').split('\n')[0].slice(0, 24) : kind)}</span><small>${showAllLayers ? 'Hide layers ▴' : `All layers (${layers.length}) ▾`}</small></button>`);
    bar.onclick = () => { showAllLayers = !showAllLayers; setTab('text'); };
    panel.append(bar);
    if (showAllLayers) panel.append(top, layerList());
    panel.append(el('<p class="pe-sel-hint">✥ Drag on the photo to move it · tap an empty spot to deselect</p>'));
    sheetTitle.textContent = L.type === 'text' ? 'Text layer' : `${kind} layer`;
    const actions = el(`<div class="pe-row two"><button class="pe-act" data-x="dup">${IC.dup}<span>Duplicate</span></button><button class="pe-act" data-x="del">${IC.trash}<span>Delete</span></button></div>`);
    actions.onclick = (e) => { const x = e.target.closest('[data-x]')?.dataset.x; if (x === 'dup') duplicate(sel); if (x === 'del') { layers.splice(sel, 1); sel = -1; snapshot(); setTab('text'); } };
    if (L.type === 'image') {
      const merge = el(`<button class="btn ghost-light wide">${IC.merge} Merge into photo</button>`);
      merge.onclick = () => mergeLayer(sel);
      const flipB = el(`<button class="btn ghost-light wide">${IC.flipH} Flip</button>`);
      flipB.onclick = () => { L.flip = !L.flip; snapshot(); render(); };
      panel.append(
        stepper('Size %', 5, 400, Math.round(L.scale * 100), 5, (v) => { L.scale = v / 100; render(); }, () => snapshot()),
        slider('Rotate', -180, 180, L.rot || 0, 1, (v) => { L.rot = v; render(); }, () => snapshot()),
        slider('Opacity', 10, 100, Math.round((L.opacity ?? 1) * 100), 1, (v) => { L.opacity = v / 100; render(); }, () => snapshot(), 100),
        actions, flipB, merge);
      return;
    }
    const t = L;
    const ta = el(`<textarea class="input pe-ta" rows="2">${esc(t.text)}</textarea>`);
    let fontT = 0;
    ta.oninput = () => { t.text = ta.value; render(); clearTimeout(fontT); fontT = setTimeout(() => ensureFont(t.font, t.text).then(render), 250); };
    ta.onchange = () => { snapshot(); };
    const toggles = chipRow([['bold', '<b>B</b> Bold'], ['shadow', 'Shadow'], ['bg', 'Label']], '', () => {});
    toggles.querySelectorAll('.pe-chip').forEach((b) => b.classList.toggle('on', !!t[b.dataset.v]));
    toggles.onclick = (e) => { const b = e.target.closest('.pe-chip'); if (!b) return; t[b.dataset.v] = !t[b.dataset.v]; b.classList.toggle('on', t[b.dataset.v]); snapshot(); render(); };
    panel.append(ta,
      fontDropdown(t),
      toggles,
      dropperBtn('text', t.color),
      swatches(t.color, (c) => { t.color = c; render(); }),
      stepper('Size', 6, Math.round(base.width / 2), t.size, 2, (v) => { t.size = v; render(); }, () => snapshot()),
      actions);
  }
  function exportPanel() {
    panel.onclick = null;
    let fmt = pdfPage ? 'pdf' : 'jpg', q = 92, pct = 100, target = 0, mode = 'color', page = pdfPage ? 'orig' : 'a4';
    const est = el('<p class="pe-hint"></p>');
    const upd = () => { const w = Math.round((base.width * pct) / 100), h = Math.round((base.height * pct) / 100); est.textContent = `Output ${w} × ${h} px`; };
    const name = el(`<label class="field"><span>File name</span><input class="input" value="${esc(fileName)}_edited"></label>`);
    const tgt = el('<label class="field"><span>Max size in KB (optional · JPG and PDF)</span><input class="input" type="number" min="10" placeholder="e.g. 200"></label>');
    tgt.querySelector('input').oninput = (e) => (target = +e.target.value || 0);
    const pageRow = chipRow([...(pdfPage ? [['orig', 'Original page size']] : []), ['a4', 'A4 page'], ['img', 'Same as image']], page, (v) => (page = v));
    pageRow.hidden = fmt !== 'pdf';
    const save = el(`<button class="btn gold wide big">${IC.export} Save</button>`);
    save.onclick = async () => {
      save.disabled = true;
      try {
        const W = Math.round((base.width * pct) / 100), H = Math.round((base.height * pct) / 100);
        let c = makeCanvas(W, H);
        const g = c.getContext('2d');
        if (fmt !== 'png' || mode === 'bw') { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }
        const tmp = makeCanvas(W, H);
        paint(tmp.getContext('2d'), W, H, pct / 100);
        g.drawImage(tmp, 0, 0);
        // colour mode
        if (mode === 'gray') { const t2 = makeCanvas(W, H), g2 = t2.getContext('2d'); g2.filter = 'grayscale(1)'; g2.drawImage(c, 0, 0); c = t2; }
        if (mode === 'bw') c = enhanceDocument(c, 'bw');
        const base_ = (name.querySelector('input').value || 'photo').replace(/[^\w\-]+/g, '_');
        let blob, fname;
        if (fmt === 'pdf') {
          const jpg = target ? (await encodeToTarget(c, { maxKB: target * 0.96 })).blob : await canvasBlob(c, 'image/jpeg', q / 100);
          const { PDFDocument } = await pdfLib();
          const doc = await PDFDocument.create();
          const img = await doc.embedJpg(await jpg.arrayBuffer());
          let pw, ph;
          if (page === 'orig' && pdfPage) { pw = pdfPage.w; ph = pdfPage.h; } else if (page === 'img') { pw = (W * 72) / 150; ph = (H * 72) / 150; } else { [pw, ph] = PAGE_SIZES.A4; if (W > H) [pw, ph] = [ph, pw]; }
          const m = page === 'a4' ? 18 : 0, sc = Math.min((pw - 2 * m) / W, (ph - 2 * m) / H);
          doc.addPage([pw, ph]).drawImage(img, { x: (pw - W * sc) / 2, y: (ph - H * sc) / 2, width: W * sc, height: H * sc });
          doc.setProducer('TrustLeaf'); doc.setTitle(base_);
          const bytes = await doc.save();
          blob = new Blob([bytes], { type: 'application/pdf' }); fname = `${base_}.pdf`;
          const view = el(`<button class="btn ghost-light wide">${ICONS.book} View &amp; zoom</button>`);
          view.onclick = () => openViewerModal(new Uint8Array(bytes), { title: fname });
          out.replaceChildren(resultPanel(blob, fname, { note: `${mode === 'bw' ? 'black & white · ' : mode === 'gray' ? 'grayscale · ' : ''}${W}×${H}` }), view);
        } else {
          if (fmt === 'jpg' && target) blob = (await encodeToTarget(c, { maxKB: target })).blob;
          else blob = await canvasBlob(c, fmt === 'png' ? 'image/png' : fmt === 'webp' ? 'image/webp' : 'image/jpeg', q / 100);
          fname = `${base_}.${fmt}`;
          out.replaceChildren(resultPanel(blob, fname, { note: `${mode === 'bw' ? 'black & white · ' : mode === 'gray' ? 'grayscale · ' : ''}${W}×${H}` }));
        }
        out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) { toast(e.message, 'bad'); }
      save.disabled = false;
    };
    panel.append(
      el('<p class="pe-lh">Format</p>'),
      chipRow([['pdf', 'PDF'], ['jpg', 'JPG'], ['png', 'PNG (keeps transparency)'], ['webp', 'WebP']], fmt, (v) => { fmt = v; pageRow.hidden = v !== 'pdf'; }),
      pageRow,
      el('<p class="pe-lh">Colour</p>'),
      chipRow([['color', 'Original colour'], ['gray', 'Grayscale'], ['bw', 'Black & white (scan)']], mode, (v) => (mode = v)),
      slider('Quality', 40, 100, q, 1, (v) => (q = v), null, 92),
      slider('Resize %', 10, 100, pct, 1, (v) => { pct = v; upd(); }, null, 100),
      est, tgt, name, save);
    upd();
  }

  root.append(ui);
  fontsReady.then(() => render());
}
