// Small UI kit: escaping, DOM helpers, toasts, modals, drop zones, cropper, result panels.
import { saveFile, shareFile, listFolders, cleanFolder } from './platform.js';
import { kb, renderCrop } from './img.js';
import { recordTool } from './stats.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(msg, kind = '') {
  const t = el(`<div class="toast ${kind}">${esc(msg)}</div>`);
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 2800);
}

export function modal(html, { onMount } = {}) {
  return new Promise((resolve) => {
    const m = el(`<div class="modal-back"><div class="modal card-cream">${html}</div></div>`);
    document.body.appendChild(m);
    const close = (v) => { m.classList.remove('show'); setTimeout(() => m.remove(), 250); resolve(v); };
    m.addEventListener('click', (e) => { if (e.target === m) close(null); });
    requestAnimationFrame(() => m.classList.add('show'));
    onMount && onMount(m.firstElementChild, close);
  });
}

export function askPassword(title) {
  return modal(`
    <h3 class="serif">${esc(title)}</h3>
    <p class="muted">The password is used only on this phone to open the file. e-Aadhaar: first 4 letters of your name in CAPITALS + year of birth.</p>
    <input class="input" type="password" autocomplete="off" placeholder="Password">
    <div class="row gap end"><button class="btn ghost" data-x>Cancel</button><button class="btn gold" data-ok>Unlock</button></div>`, {
    onMount(box, close) {
      const i = box.querySelector('input');
      setTimeout(() => i.focus(), 100);
      box.querySelector('[data-x]').onclick = () => close(null);
      box.querySelector('[data-ok]').onclick = () => close(i.value);
      i.onkeydown = (e) => { if (e.key === 'Enter') close(i.value); };
    },
  });
}

export function confirmBox(title, body, okLabel = 'Continue') {
  return modal(`<h3 class="serif">${esc(title)}</h3><p>${body}</p>
    <div class="row gap end"><button class="btn ghost" data-x>Cancel</button><button class="btn gold" data-ok>${esc(okLabel)}</button></div>`, {
    onMount(box, close) { box.querySelector('[data-x]').onclick = () => close(false); box.querySelector('[data-ok]').onclick = () => close(true); },
  });
}

/** Drop zone + picker + paste. onFiles receives File[] */
export function dropzone({ accept = '*/*', multiple = true, title = 'Choose files', hint = '', icon = 'upload' }, onFiles) {
  const z = el(`<label class="drop">
      <input type="file" accept="${esc(accept)}" ${multiple ? 'multiple' : ''} hidden>
      <span class="drop-icon">${ICONS[icon] || ICONS.upload}</span>
      <span class="drop-title serif">${esc(title)}</span>
      <span class="drop-hint">${esc(hint)}</span>
      <span class="btn gold small">Browse</span>
    </label>`);
  const input = z.querySelector('input');
  input.onchange = () => { if (input.files.length) onFiles([...input.files]); input.value = ''; };
  z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', (e) => { e.preventDefault(); z.classList.remove('over'); if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]); });
  z._paste = (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && document.body.contains(z)) onFiles(f); };
  document.addEventListener('paste', z._paste);
  return z;
}

export function progress(label = 'Working…') {
  const p = el(`<div class="progress"><div class="spinner"></div><span>${esc(label)}</span></div>`);
  p.set = (t) => { p.querySelector('span').textContent = t; };
  return p;
}

/**
 * "Save in folder" picker. Files always go inside Documents/TrustLeaf; the optional folder is a
 * sub-folder there. Existing folders show as chips, typing filters them, and a new name is created.
 */
export function folderPicker() {
  const n = el(`<div class="fpick"><span class="fp-l">Save in folder</span>
    <div class="fp-in"><small>Documents / TrustLeaf /</small><input class="input" maxlength="40" placeholder="(none)  type a name to pick or create" autocomplete="off"></div>
    <div class="fp-chips"></div><small class="fp-note"></small></div>`);
  const inp = n.querySelector('input'), chips = n.querySelector('.fp-chips'), note = n.querySelector('.fp-note');
  let all = [];
  const draw = () => {
    const q = cleanFolder(inp.value).toLowerCase();
    const list = all.filter((f) => !q || f.toLowerCase().includes(q));
    const exact = all.find((f) => f.toLowerCase() === q);
    chips.replaceChildren(...list.slice(0, 12).map((f) => { const c = el(`<button type="button" class="chip ${exact === f ? 'on' : ''}">${esc(f)}</button>`); c.onclick = () => { inp.value = f; draw(); }; return c; }));
    note.textContent = !q ? 'Saved straight in the TrustLeaf folder.' : exact ? 'Existing folder - the file is added to it.' : `New folder "${cleanFolder(inp.value)}" will be created.`;
  };
  inp.oninput = draw;
  listFolders().then((l) => { all = l; draw(); }); draw();
  return { node: n, get: () => cleanFolder(inp.value), refresh: () => listFolders().then((l) => { all = l; draw(); }) };
}

/** A result block with preview, size and Save / Share actions. Pass `folder` (a function) to use your own picker. */
export function resultPanel(blob, filename, { preview = true, note = '', folder = null } = {}) {
  recordTool();
  const url = URL.createObjectURL(blob);
  const isImg = blob.type.startsWith('image/');
  const fp = folder ? null : folderPicker();
  const r = el(`<div class="result card-green">
      ${preview && isImg ? `<div class="checker"><img src="${url}" alt=""></div>` : ''}
      <div class="result-meta"><b>${esc(filename)}</b><span>${kb(blob.size)}${note ? ' · ' + esc(note) : ''}</span></div>
      <div class="row gap"><button class="btn gold" data-save>${ICONS.download} Save</button><button class="btn ghost-light" data-share>${ICONS.share} Share</button></div>
    </div>`);
  if (fp) r.insertBefore(fp.node, r.querySelector('.row'));
  r.querySelector('[data-save]').onclick = async () => {
    try { const s = await saveFile(blob, filename, folder ? folder() : fp.get()); toast(`Saved to ${s.where}`, 'ok'); if (fp) fp.refresh(); } catch (e) { toast(e.message, 'bad'); }
  };
  r.querySelector('[data-share]').onclick = () => shareFile(blob, filename).catch((e) => toast(e.message, 'bad'));
  return r;
}

/** Interactive crop preview: drag to pan, slider to zoom. Returns {node, state, render(w,h,bg)} */
export function cropper(img, aspect, onChange = () => {}) {
  const state = { zoom: 1, ox: 0, oy: 0 };
  const node = el(`<div class="cropper">
      <div class="crop-frame" style="aspect-ratio:${aspect}"><canvas></canvas><div class="crop-grid"></div></div>
      <label class="field"><span>Zoom</span><input type="range" min="1" max="3" step="0.01" value="1"></label>
      <p class="hint center">Drag the photo to position your face in the frame</p>
    </div>`);
  const frame = node.querySelector('.crop-frame');
  const canvas = node.querySelector('canvas');
  const draw = () => {
    const W = 480, H = Math.round(W / aspect);
    const c = renderCrop(img, W, H, state);
    canvas.width = W; canvas.height = H;
    canvas.getContext('2d').drawImage(c, 0, 0);
    onChange(state);
  };
  node.querySelector('input').oninput = (e) => { state.zoom = +e.target.value; draw(); };
  let drag = null;
  frame.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ox: state.ox, oy: state.oy }; frame.setPointerCapture(e.pointerId); });
  frame.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = frame.getBoundingClientRect();
    state.ox = Math.max(-1, Math.min(1, drag.ox + ((e.clientX - drag.x) / r.width) * 2 / Math.max(0.2, state.zoom - 0.6)));
    state.oy = Math.max(-1, Math.min(1, drag.oy + ((e.clientY - drag.y) / r.height) * 2 / Math.max(0.2, state.zoom - 0.6)));
    draw();
  });
  frame.addEventListener('pointerup', () => { drag = null; });
  frame.style.touchAction = 'none';
  draw();
  return { node, state, setAspect(a) { aspect = a; frame.style.aspectRatio = a; draw(); }, redraw: draw };
}

export function statusIcon(status) {
  return `<span class="st st-${status}">${status === 'pass' ? ICONS.check : status === 'fail' ? ICONS.x : status === 'warn' ? '!' : '?'}</span>`;
}

const S = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
export const ICONS = {
  upload: S('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'),
  download: S('<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>'),
  share: S('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>'),
  check: S('<path d="M5 12.5l4.2 4.2L19 7"/>', 'stroke-width="3"'),
  x: S('<path d="M6 6l12 12M18 6L6 18"/>', 'stroke-width="3"'),
  shield: S('<path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z"/><path d="M8.5 12l2.4 2.4 4.6-4.8"/>'),
  leaf: S('<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19c3-4 6-7 10-9"/>'),
  home: S('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>'),
  tools: S('<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.6-.6-.6-2.6z"/>'),
  book: S('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5M8 7h7M8 11h5"/>'),
  more: S('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
  compress: S('<path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5"/>'),
  pdf: S('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/><path d="M8.5 15.5h1.5a1.3 1.3 0 0 0 0-2.6H8.5V18M13 12.9V18h1a2.5 2.5 0 0 0 0-5.1zM18 13h-2v5M16 15.5h1.6"/>', 'stroke-width="1.3"'),
  image: S('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/>'),
  images: S('<rect x="6" y="3" width="15" height="13" rx="2"/><path d="M3 7v12a2 2 0 0 0 2 2h12"/><path d="M21 13l-4-4-6 7"/>'),
  user: S('<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M7 18c1-2.5 3-3.5 5-3.5s4 1 5 3.5"/>'),
  palette: S('<path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.6-1 1-2-.7-1.2 0-2.5 1.5-2.5H17a4 4 0 0 0 4-4C21 7 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7" r="1.2"/>'),
  pen: S('<path d="M3 20c3 0 4-3 6-3s2 2 4 2 3-4 5-4"/><path d="M14 4l4 4-7 7H7v-4z"/>'),
  resize: S('<rect x="3" y="11" width="10" height="10" rx="1"/><path d="M13 3h8v8M21 3l-8 8"/>'),
  swap: S('<path d="M4 8h13l-4-4M20 16H7l4 4"/>'),
  grid: S('<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="9" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  doc: S('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
  building: S('<path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6"/>'),
  key: S('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>'),
  info: S('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  sparkle: S('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'),
  back: S('<path d="M15 5l-7 7 7 7"/>'),
  up: S('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down: S('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  trash: S('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  zip: S('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M11 4v2h2v2h-2v2h2v2h-2v3"/>'),
  sliders: S('<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
  coffee: S('<path d="M4 10h13v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3c0 1.5 1.5 1.5 1.5 3M12 3c0 1.5 1.5 1.5 1.5 3"/>'),
};
