// Document tools — everything runs on the phone; files never leave the device.
import { el, esc, $, $$, dropzone, progress, resultPanel, folderPicker, cropper, confirmBox, toast, ICONS } from './lib/ui.js';
import { decodeImage, toCanvas, makeCanvas, encodeToTarget, canvasBlob, setJpegDpi, setPngDpi, removeBackground, flatten, cleanSignature, renderCrop, kb } from './lib/img.js';
import { openPdf, renderPage, closePdf, hasSignature, losslessCompress, compressToTarget, imagesToPdf, PAGE_SIZES } from './lib/pdf.js';
import { openViewerModal } from './lib/viewer.js';
import { pdfLib } from './lib/vendor.js';
import { rotateCanvas, enhanceDocument } from './lib/img.js';
import { jszip } from './lib/vendor.js';
import { saveFile } from './lib/platform.js';
import { EXAM_PRESETS, PHOTO_SIZES } from './data.js';
import { photoEditor } from './editor.js';

const base = (name) => (name || 'file').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_').slice(0, 60);

function chips(options, value, onChange) {
  const wrap = el(`<div class="chips">${options.map((o) => `<button type="button" class="chip ${o.value === value ? 'on' : ''}" data-v="${esc(o.value)}">${o.swatch ? `<i style="background:${o.swatch}"></i>` : ''}${esc(o.label)}</button>`).join('')}</div>`);
  wrap.onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    $$('.chip', wrap).forEach((x) => x.classList.toggle('on', x === b));
    const o = options.find((x) => String(x.value) === b.dataset.v);
    onChange(o.value);
  };
  return wrap;
}

function zipButton(getFiles, zipName) {
  const b = el(`<button class="btn gold wide">${ICONS.zip} Save all as ZIP</button>`);
  b.onclick = async () => {
    const JSZip = await jszip();
    const z = new JSZip();
    for (const f of getFiles()) z.file(f.name, f.blob);
    const blob = await z.generateAsync({ type: 'blob' });
    const s = await saveFile(blob, zipName);
    toast(`Saved to ${s.where}`, 'ok');
  };
  return b;
}

function section(title, body = '') { return el(`<section class="card-cream pad"><h3 class="serif">${esc(title)}</h3>${body}</section>`); }

/* ---------------- PDF: Compress ---------------- */
function compressPdf(root) {
  let file = null, target = 200, gray = false;
  const out = el('<div class="stack"></div>');
  const opts = section('Target size', '<p class="muted">Most portals ask for 100–500 KB.</p>');
  const custom = el('<label class="field inline"><span>Custom KB</span><input class="input" type="number" min="20" value="200"></label>');
  opts.append(chips([100, 200, 300, 500, 1000, 2000].map((v) => ({ value: v, label: v >= 1000 ? `${v / 1000} MB` : `${v} KB` })), 200, (v) => { target = v; custom.querySelector('input').value = v; }), custom,
    chips([{ value: false, label: 'Colour' }, { value: true, label: 'Black & white (smaller)' }], false, (v) => (gray = v)));
  custom.querySelector('input').oninput = (e) => (target = +e.target.value || 200);
  const run = el('<button class="btn gold wide" disabled>Compress PDF</button>');
  const dz = dropzone({ accept: 'application/pdf', multiple: false, title: 'Choose a PDF', hint: 'Up to 25 MB', icon: 'pdf' }, ([f]) => {
    file = f; run.disabled = false; dz.querySelector('.drop-hint').textContent = `${f.name} · ${kb(f.size)}`;
  });
  run.onclick = async () => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length <= target * 1024) { toast('Already under the target size'); out.replaceChildren(resultPanel(file, file.name, { note: 'unchanged' })); return; }
    if (hasSignature(bytes) && !(await confirmBox('This PDF is digitally signed', 'Compressing rewrites the file, so the <b>digital signature will be removed</b>. Keep the original as your signed record and only upload the compressed copy where a signature isn\'t required.', 'Compress anyway'))) return;
    const p = progress('Trying lossless compression…');
    out.replaceChildren(p);
    try {
      const lossless = await losslessCompress(bytes).catch(() => null);
      if (lossless && lossless.size <= target * 1024) { out.replaceChildren(resultPanel(lossless, `${base(file.name)}_compressed.pdf`, { note: 'lossless, text kept' })); return; }
      const r = await compressToTarget(bytes, target, { grayscale: gray, onProgress: (t) => p.set(t) });
      out.replaceChildren(resultPanel(r.blob, `${base(file.name)}_${target}kb.pdf`, { note: r.overTarget ? 'smallest possible — still above target' : `${r.dpi} dpi, quality ${r.quality}%` }));
    } catch (e) { out.replaceChildren(el(`<p class="error">${esc(e.message)}</p>`)); }
  };
  root.append(dz, opts, run, out);
}

/* ---------------- PDF → JPG ---------------- */
function pdfToJpg(root) {
  let file = null, dpi = 150;
  const outputs = [];
  const out = el('<div class="stack"></div>');
  const opts = section('Options');
  const pagesIn = el('<label class="field"><span>Pages (e.g. 1-3, 5) — blank for all</span><input class="input" placeholder="All pages"></label>');
  opts.append(chips([72, 100, 150, 200, 300].map((v) => ({ value: v, label: `${v} dpi` })), 150, (v) => (dpi = v)), pagesIn);
  const run = el('<button class="btn gold wide" disabled>Convert to JPG</button>');
  const dz = dropzone({ accept: 'application/pdf', multiple: false, title: 'Choose a PDF', icon: 'pdf' }, ([f]) => { file = f; run.disabled = false; dz.querySelector('.drop-hint').textContent = `${f.name} · ${kb(f.size)}`; });
  run.onclick = async () => {
    const p = progress('Opening…'); out.replaceChildren(p); outputs.length = 0;
    try {
      const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
      const pages = parseRange(pagesIn.querySelector('input').value, doc.numPages);
      const list = el('<div class="stack"></div>');
      for (const n of pages) {
        p.set(`Page ${n} of ${doc.numPages}`);
        const { canvas } = await renderPage(doc, n, dpi / 72, 6000);
        const blob = await setJpegDpi(await canvasBlob(canvas, 'image/jpeg', 0.9), dpi);
        const name = `${base(file.name)}_page${n}.jpg`;
        outputs.push({ name, blob });
        list.append(resultPanel(blob, name));
      }
      out.replaceChildren(...(outputs.length > 1 ? [zipButton(() => outputs, `${base(file.name)}_jpg.zip`)] : []), list);
    } catch (e) { out.replaceChildren(el(`<p class="error">${esc(e.message)}</p>`)); }
  };
  root.append(dz, opts, run, out);
}

function parseRange(s, max) {
  s = (s || '').trim();
  if (!s) return Array.from({ length: max }, (_, i) => i + 1);
  const set = new Set();
  for (const part of s.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = +(m[2] || m[1]);
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= max) set.add(i);
  }
  return [...set].sort((x, y) => x - y);
}

/* ---------------- JPG → PDF ---------------- */
function jpgToPdf(root) {
  const items = [];
  let size = 'A4', margin = 18;
  const list = el('<div class="thumbs"></div>');
  const out = el('<div class="stack"></div>');
  const draw = () => {
    list.replaceChildren(...items.map((it, i) => {
      const n = el(`<div class="thumb card-cream"><img src="${it.url}"><span class="num">${i + 1}</span>
        <div class="thumb-actions"><button data-a="up" aria-label="Move up">${ICONS.up}</button><button data-a="down" aria-label="Move down">${ICONS.down}</button><button data-a="del" aria-label="Remove">${ICONS.trash}</button></div></div>`);
      n.onclick = (e) => {
        const a = e.target.closest('button')?.dataset.a; if (!a) return;
        if (a === 'up' && i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]];
        if (a === 'down' && i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]];
        if (a === 'del') items.splice(i, 1);
        draw();
      };
      return n;
    }));
    run.disabled = !items.length;
  };
  const run = el('<button class="btn gold wide" disabled>Create PDF</button>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', title: 'Add images', hint: 'JPG, PNG, WebP, HEIC — reorder below', icon: 'images' }, async (files) => {
    for (const f of files) { try { const img = await decodeImage(f); items.push({ img, url: toCanvas(img, Math.min(300, img.naturalWidth), Math.min(300, img.naturalWidth) * img.naturalHeight / img.naturalWidth).toDataURL('image/jpeg', 0.7), name: f.name }); } catch { toast(`Couldn't read ${f.name}`, 'bad'); } }
    draw();
  });
  const opts = section('Page');
  opts.append(chips([{ value: 'A4', label: 'A4' }, { value: 'Letter', label: 'Letter' }, { value: 'fit', label: 'Fit to image' }], 'A4', (v) => (size = v)),
    chips([{ value: 0, label: 'No margin' }, { value: 18, label: 'Small margin' }, { value: 36, label: 'Large margin' }], 18, (v) => (margin = v)));
  run.onclick = async () => {
    const p = progress('Building PDF…'); out.replaceChildren(p);
    try {
      const canvases = items.map((it) => { const s = Math.min(1, 2480 / Math.max(it.img.naturalWidth, it.img.naturalHeight)); return toCanvas(it.img, it.img.naturalWidth * s, it.img.naturalHeight * s, '#fff'); });
      const blob = await imagesToPdf(canvases, { size, margin });
      out.replaceChildren(resultPanel(blob, `${base(items[0].name)}_combined.pdf`, { note: `${items.length} pages` }));
    } catch (e) { out.replaceChildren(el(`<p class="error">${esc(e.message)}</p>`)); }
  };
  root.append(dz, list, opts, run, out);
}

/* ---------------- Exam photo & signature ---------------- */
function examPhoto(root) {
  let preset = EXAM_PRESETS[1];
  let mode = 'photo';
  let img = null, crop = null;
  const out = el('<div class="stack"></div>');
  const specs = el('<div class="spec-grid"></div>');
  const fields = el(`<div class="stack">
      <div class="row gap"><label class="field"><span>Width px</span><input class="input" data-k="w" type="number"></label><label class="field"><span>Height px</span><input class="input" data-k="h" type="number"></label></div>
      <div class="row gap"><label class="field"><span>Min KB</span><input class="input" data-k="min" type="number"></label><label class="field"><span>Max KB</span><input class="input" data-k="max" type="number"></label></div>
      <div class="row gap name-date"><label class="field"><span>Name on photo</span><input class="input" data-n placeholder="Optional"></label><label class="field"><span>Date</span><input class="input" data-d type="date"></label></div>
    </div>`);
  $('[data-d]', fields).valueAsDate = new Date();
  const spec = () => (mode === 'photo' ? preset.photo : preset.sign);
  const fill = () => {
    const s = spec();
    $$('[data-k]', fields).forEach((i) => (i.value = s[i.dataset.k]));
    specs.innerHTML = `<div><b>${s.w}×${s.h}</b><span>pixels</span></div><div><b>${s.min}–${s.max}</b><span>KB</span></div><div><b>JPG</b><span>format</span></div>`;
    $('.name-date', fields).style.display = mode === 'photo' ? '' : 'none';
    if (crop) crop.setAspect(s.w / s.h);
  };
  $$('[data-k]', fields).forEach((i) => (i.oninput = () => { spec()[i.dataset.k] = +i.value; fill(); }));
  const presetSel = el(`<select class="input">${EXAM_PRESETS.map((p) => `<option value="${p.id}" ${p === preset ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`);
  presetSel.onchange = () => { preset = structuredClone(EXAM_PRESETS.find((p) => p.id === presetSel.value)); fill(); };
  preset = structuredClone(preset);
  const cropHost = el('<div></div>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', multiple: false, title: 'Choose photo', hint: 'Use the camera or gallery', icon: 'user' }, async ([f]) => {
    img = await decodeImage(f);
    if (mode === 'photo') { crop = cropper(img, spec().w / spec().h); cropHost.replaceChildren(crop.node); }
    else cropHost.replaceChildren(el(`<p class="muted center">${esc(f.name)} loaded — it will be cleaned and fitted.</p>`));
    run.disabled = false;
  });
  const tabs = chips([{ value: 'photo', label: 'Photo' }, { value: 'sign', label: 'Signature' }], 'photo', (v) => {
    mode = v; img = null; crop = null; cropHost.replaceChildren(); run.disabled = true; out.replaceChildren();
    $('.drop-title', dz).textContent = v === 'photo' ? 'Choose photo' : 'Choose signature photo';
    fill();
  });
  const run = el('<button class="btn gold wide" disabled>Create image</button>');
  run.onclick = async () => {
    const s = spec();
    let c;
    if (mode === 'photo') {
      c = renderCrop(img, s.w, s.h, crop.state);
      const name = $('[data-n]', fields).value.trim();
      const date = $('[data-d]', fields).value;
      if (name || preset.dateStrip) {
        const stripH = Math.round(s.h * 0.16);
        const photoPart = renderCrop(img, s.w, s.h - stripH, crop.state);
        c = makeCanvas(s.w, s.h);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, s.w, s.h);
        g.drawImage(photoPart, 0, 0);
        g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
        const fs = Math.max(9, Math.round(stripH * (name ? 0.36 : 0.5)));
        g.font = `600 ${fs}px sans-serif`;
        const d = date ? new Date(date).toLocaleDateString('en-GB').replace(/\//g, '-') : '';
        if (name) { g.fillText(name.toUpperCase(), s.w / 2, s.h - stripH * 0.7); g.fillText(d, s.w / 2, s.h - stripH * 0.27); }
        else g.fillText(d, s.w / 2, s.h - stripH / 2);
      }
    } else {
      const ink = cleanSignature(img);
      c = makeCanvas(s.w, s.h);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, s.w, s.h);
      const k = Math.min((s.w * 0.92) / ink.width, (s.h * 0.86) / ink.height);
      g.drawImage(ink, (s.w - ink.width * k) / 2, (s.h - ink.height * k) / 2, ink.width * k, ink.height * k);
    }
    const r = await encodeToTarget(c, { minKB: s.min, maxKB: s.max, lockSize: true, dpi: 200 });
    out.replaceChildren(resultPanel(r.blob, `${mode === 'photo' ? 'photo' : 'signature'}_${s.w}x${s.h}.jpg`, { note: r.overLimit ? 'could not get below max size' : `${s.w}×${s.h}px` }));
  };
  const top = section('Exam', '<p class="muted">Sizes change between notifications — always match the current official notice.</p>');
  top.append(presetSel, tabs, specs, fields);
  root.append(top, dz, cropHost, run, out);
  fill();
}

/* ---------------- Photo background ---------------- */
function photoBg(root) {
  let img = null, color = '#ffffff', tol = 38, cut = null, timer;
  const preview = el('<div class="checker big"><canvas></canvas></div>');
  const out = el('<div class="stack"></div>');
  const opts = section('Background');
  const tolIn = el('<label class="field"><span>Sensitivity</span><input type="range" min="8" max="110" value="38"></label>');
  opts.append(chips([
    { value: '#ffffff', label: 'White', swatch: '#fff' }, { value: '#d9e9fb', label: 'Light blue', swatch: '#d9e9fb' },
    { value: '#e6e6e6', label: 'Light grey', swatch: '#e6e6e6' }, { value: '', label: 'None (PNG)', swatch: 'conic-gradient(#ccc 25%,#fff 0 50%,#ccc 0 75%,#fff 0) 0 0/8px 8px' }],
  color, (v) => { color = v; paint(); }), tolIn, el('<p class="hint">Works best on a plain wall background. Raise sensitivity if bits of the wall remain; lower it if your hair or clothes get cut.</p>'));
  tolIn.querySelector('input').oninput = (e) => { tol = +e.target.value; clearTimeout(timer); timer = setTimeout(compute, 120); };
  const compute = () => {
    if (!img) return;
    const s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    cut = removeBackground(toCanvas(img, img.naturalWidth * s, img.naturalHeight * s), tol, 2);
    paint();
  };
  const paint = () => {
    if (!cut) return;
    const c = preview.querySelector('canvas');
    c.width = cut.width; c.height = cut.height;
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
    g.drawImage(flatten(cut, color || null), 0, 0);
  };
  const run = el('<button class="btn gold wide" disabled>Save photo</button>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', multiple: false, title: 'Choose a photo', icon: 'palette' }, async ([f]) => { img = await decodeImage(f); img._name = f.name; compute(); run.disabled = false; });
  run.onclick = async () => {
    const final = flatten(cut, color || null);
    const blob = color ? await canvasBlob(final, 'image/jpeg', 0.95) : await canvasBlob(final, 'image/png');
    out.replaceChildren(resultPanel(blob, `${base(img._name)}_bg.${color ? 'jpg' : 'png'}`));
  };
  root.append(dz, preview, opts, run, out);
}

/* ---------------- Signature cleanup ---------------- */
function signatureClean(root) {
  let img = null, ink = '#0b1a3a', bg = '#ffffff', strength = 0, result = null;
  const preview = el('<div class="checker big"><canvas></canvas></div>');
  const out = el('<div class="stack"></div>');
  const opts = section('Ink & background');
  const st = el('<label class="field"><span>Line thickness</span><input type="range" min="-40" max="40" value="0"></label>');
  opts.append(
    chips([{ value: '#0b1a3a', label: 'Black', swatch: '#0b1a3a' }, { value: '#1d3fa6', label: 'Blue', swatch: '#1d3fa6' }, { value: 'keep', label: 'Original' }], ink, (v) => { ink = v; compute(); }),
    chips([{ value: '#ffffff', label: 'White', swatch: '#fff' }, { value: '', label: 'Transparent PNG' }], bg, (v) => { bg = v; paint(); }), st);
  st.querySelector('input').onchange = (e) => { strength = +e.target.value; compute(); };
  const compute = () => { if (!img) return; result = cleanSignature(img, { ink: ink === 'keep' ? '#000000' : ink, keepColor: ink === 'keep', strength }); paint(); };
  const paint = () => {
    if (!result) return;
    const c = preview.querySelector('canvas');
    c.width = result.width; c.height = result.height;
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
    g.drawImage(flatten(result, bg || null), 0, 0);
  };
  const run = el('<button class="btn gold wide" disabled>Save signature</button>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', multiple: false, title: 'Photo of your signature', hint: 'Sign on plain white paper, shoot in good light', icon: 'pen' }, async ([f]) => { img = await decodeImage(f); compute(); run.disabled = false; });
  run.onclick = async () => {
    const final = flatten(result, bg || null);
    const blob = bg ? await canvasBlob(final, 'image/jpeg', 0.95) : await canvasBlob(final, 'image/png');
    out.replaceChildren(resultPanel(blob, `signature_clean.${bg ? 'jpg' : 'png'}`, { note: `${final.width}×${final.height}px` }));
  };
  root.append(dz, preview, opts, run, out);
}

/* ---------------- Compress image ---------------- */
function compressImage(root) {
  let files = [], min = 0, max = 100;
  const outputs = [];
  const out = el('<div class="stack"></div>');
  const opts = section('Target size');
  const range = el(`<div class="row gap"><label class="field"><span>Min KB</span><input class="input" type="number" value="0" data-min></label><label class="field"><span>Max KB</span><input class="input" type="number" value="100" data-max></label></div>`);
  opts.append(chips([20, 50, 100, 200, 500].map((v) => ({ value: v, label: `≤ ${v} KB` })), 100, (v) => { max = v; $('[data-max]', range).value = v; }), range);
  $('[data-min]', range).oninput = (e) => (min = +e.target.value || 0);
  $('[data-max]', range).oninput = (e) => (max = +e.target.value || 100);
  const run = el('<button class="btn gold wide" disabled>Compress</button>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', title: 'Choose images', hint: 'Several at once is fine', icon: 'compress' }, (f) => { files = f; run.disabled = false; dz.querySelector('.drop-hint').textContent = `${f.length} file(s) selected`; });
  run.onclick = async () => {
    outputs.length = 0;
    const list = el('<div class="stack"></div>');
    const p = progress(); out.replaceChildren(p, list);
    for (const f of files) {
      p.set(`Compressing ${f.name}…`);
      try {
        const img = await decodeImage(f);
        const r = await encodeToTarget(toCanvas(img, img.naturalWidth, img.naturalHeight, '#fff'), { minKB: min, maxKB: max });
        const name = `${base(f.name)}_${max}kb.jpg`;
        outputs.push({ name, blob: r.blob });
        list.append(resultPanel(r.blob, name, { note: `${r.width}×${r.height} · was ${kb(f.size)}` }));
      } catch (e) { list.append(el(`<p class="error">${esc(f.name)}: ${esc(e.message)}</p>`)); }
    }
    p.remove();
    if (outputs.length > 1) out.prepend(zipButton(() => outputs, 'compressed_images.zip'));
  };
  root.append(dz, opts, run, out);
}

/* ---------------- Resize image ---------------- */
function resizeImage(root) {
  let img = null, unit = 'px', lock = true, fmt = 'jpg';
  const out = el('<div class="stack"></div>');
  const opts = section('New size');
  const form = el(`<div class="stack">
    <div class="row gap"><label class="field"><span>Width</span><input class="input" type="number" step="any" data-w></label><label class="field"><span>Height</span><input class="input" type="number" step="any" data-h></label></div>
    <div class="row gap"><label class="field"><span>DPI</span><input class="input" type="number" value="300" data-dpi></label><label class="check"><input type="checkbox" checked data-lock> Keep proportions</label></div>
    <p class="hint" data-info></p></div>`);
  const W = $('[data-w]', form), H = $('[data-h]', form), D = $('[data-dpi]', form);
  const per = { px: 1, in: () => +D.value, cm: () => +D.value / 2.54, mm: () => +D.value / 25.4, '%': null };
  const toPx = (v, axis) => unit === '%' ? (v / 100) * (axis === 'w' ? img.naturalWidth : img.naturalHeight) : unit === 'px' ? v : v * per[unit]();
  const fromPx = (px, axis) => unit === '%' ? (px / (axis === 'w' ? img.naturalWidth : img.naturalHeight)) * 100 : unit === 'px' ? px : px / per[unit]();
  const round = (v) => Math.round(v * 100) / 100;
  const info = () => { if (img) $('[data-info]', form).textContent = `Output: ${Math.round(toPx(+W.value, 'w'))} × ${Math.round(toPx(+H.value, 'h'))} px · original ${img.naturalWidth} × ${img.naturalHeight}`; };
  W.oninput = () => { if (lock && img) H.value = round(fromPx(toPx(+W.value, 'w') * img.naturalHeight / img.naturalWidth, 'h')); info(); };
  H.oninput = () => { if (lock && img) W.value = round(fromPx(toPx(+H.value, 'h') * img.naturalWidth / img.naturalHeight, 'w')); info(); };
  D.oninput = info;
  $('[data-lock]', form).onchange = (e) => (lock = e.target.checked);
  const setUnit = (u) => {
    if (img) { const pw = toPx(+W.value, 'w'), ph = toPx(+H.value, 'h'); unit = u; W.value = round(fromPx(pw, 'w')); H.value = round(fromPx(ph, 'h')); } else unit = u;
    info();
  };
  opts.append(chips(['px', 'cm', 'mm', 'in', '%'].map((u) => ({ value: u, label: u === 'in' ? 'inch' : u })), 'px', setUnit), form,
    chips([{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }], 'jpg', (v) => (fmt = v)));
  const run = el('<button class="btn gold wide" disabled>Resize</button>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', multiple: false, title: 'Choose an image', icon: 'resize' }, async ([f]) => {
    img = await decodeImage(f); img._name = f.name;
    W.value = round(fromPx(img.naturalWidth, 'w')); H.value = round(fromPx(img.naturalHeight, 'h')); info(); run.disabled = false;
  });
  run.onclick = async () => {
    const w = Math.round(toPx(+W.value, 'w')), h = Math.round(toPx(+H.value, 'h'));
    if (!(w > 0 && h > 0) || w * h > 60e6) { toast('Please enter a sensible size', 'bad'); return; }
    const c = toCanvas(img, w, h, fmt === 'jpg' ? '#fff' : null);
    const dpi = +D.value || 72;
    const blob = fmt === 'jpg' ? await setJpegDpi(await canvasBlob(c, 'image/jpeg', 0.93), dpi) : await setPngDpi(await canvasBlob(c, 'image/png'), dpi);
    out.replaceChildren(resultPanel(blob, `${base(img._name)}_${w}x${h}.${fmt}`, { note: `${w}×${h}px · ${dpi} dpi` }));
  };
  root.append(dz, opts, run, out);
}

/* ---------------- Convert to JPG ---------------- */
function convertJpg(root) {
  let files = [], q = 0.92;
  const outputs = [];
  const out = el('<div class="stack"></div>');
  const opts = section('Quality');
  opts.append(chips([{ value: 0.98, label: 'Maximum' }, { value: 0.92, label: 'High' }, { value: 0.8, label: 'Medium' }, { value: 0.65, label: 'Small file' }], q, (v) => (q = v)));
  const run = el('<button class="btn gold wide" disabled>Convert</button>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', title: 'Choose images', hint: 'HEIC, PNG, WebP, GIF, BMP…', icon: 'swap' }, (f) => { files = f; run.disabled = false; dz.querySelector('.drop-hint').textContent = `${f.length} file(s) selected`; });
  run.onclick = async () => {
    outputs.length = 0;
    const list = el('<div class="stack"></div>');
    const p = progress(); out.replaceChildren(p, list);
    for (const f of files) {
      p.set(`Converting ${f.name}…`);
      try {
        const img = await decodeImage(f);
        const blob = await canvasBlob(toCanvas(img, img.naturalWidth, img.naturalHeight, '#fff'), 'image/jpeg', q);
        const name = `${base(f.name)}.jpg`;
        outputs.push({ name, blob }); list.append(resultPanel(blob, name));
      } catch (e) { list.append(el(`<p class="error">${esc(f.name)}: ${esc(e.message)}</p>`)); }
    }
    p.remove();
    if (outputs.length > 1) out.prepend(zipButton(() => outputs, 'converted_jpg.zip'));
  };
  root.append(dz, opts, run, out);
}

/* ---------------- Passport sheet ---------------- */
function passportSheet(root) {
  let img = null, crop = null, size = PHOTO_SIZES[0], sheet = '4x6', border = true;
  const out = el('<div class="stack"></div>');
  const DPI = 300;
  const mmPx = (mm) => Math.round((mm / 25.4) * DPI);
  const dim = (s) => (s.unit === 'mm' ? [mmPx(s.w), mmPx(s.h)] : [s.w * DPI, s.h * DPI]);
  const opts = section('Layout');
  const sizeSel = el(`<select class="input">${PHOTO_SIZES.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>`);
  sizeSel.onchange = () => { size = PHOTO_SIZES.find((s) => s.id === sizeSel.value); if (crop) crop.setAspect(size.w / size.h); info(); };
  const infoEl = el('<p class="hint"></p>');
  const sheetDims = () => (sheet === 'A4' ? [mmPx(210), mmPx(297)] : [4 * DPI, 6 * DPI]);
  const layout = () => {
    const [sw, sh] = sheetDims(), [pw, ph] = dim(size), gap = mmPx(3), m = mmPx(4);
    const cols = Math.max(1, Math.floor((sw - 2 * m + gap) / (pw + gap)));
    const rows = Math.max(1, Math.floor((sh - 2 * m + gap) / (ph + gap)));
    return { sw, sh, pw, ph, gap, cols, rows, m };
  };
  const info = () => { const l = layout(); infoEl.textContent = `${l.cols * l.rows} photos per sheet (${l.cols} × ${l.rows}), printed at ${DPI} dpi.`; };
  opts.append(sizeSel,
    chips([{ value: '4x6', label: '4×6 in photo paper' }, { value: 'A4', label: 'A4 sheet' }], sheet, (v) => { sheet = v; info(); }),
    chips([{ value: true, label: 'Cutting guides' }, { value: false, label: 'No guides' }], true, (v) => (border = v)), infoEl);
  const cropHost = el('<div></div>');
  const run = el('<button class="btn gold wide" disabled>Create sheet</button>');
  const dz = dropzone({ accept: 'image/*,.heic,.heif', multiple: false, title: 'Choose a photo', hint: 'Tip: use Photo background first for a white background', icon: 'grid' }, async ([f]) => {
    img = await decodeImage(f); crop = cropper(img, size.w / size.h); cropHost.replaceChildren(crop.node); run.disabled = false;
  });
  run.onclick = async () => {
    const l = layout();
    const photo = renderCrop(img, l.pw, l.ph, crop.state);
    const c = makeCanvas(l.sw, l.sh);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, l.sw, l.sh);
    const totalW = l.cols * l.pw + (l.cols - 1) * l.gap, totalH = l.rows * l.ph + (l.rows - 1) * l.gap;
    const x0 = (l.sw - totalW) / 2, y0 = (l.sh - totalH) / 2;
    for (let r = 0; r < l.rows; r++) for (let k = 0; k < l.cols; k++) {
      const x = x0 + k * (l.pw + l.gap), y = y0 + r * (l.ph + l.gap);
      g.drawImage(photo, x, y);
      if (border) { g.strokeStyle = '#9a9a9a'; g.lineWidth = 2; g.setLineDash([10, 8]); g.strokeRect(x - 3, y - 3, l.pw + 6, l.ph + 6); }
    }
    const jpg = await setJpegDpi(await canvasBlob(c, 'image/jpeg', 0.95), DPI);
    const pdf = await imagesToPdf([c], { size: 'fit', margin: 0, quality: 0.95, dpi: DPI });
    out.replaceChildren(resultPanel(jpg, `passport_sheet_${sheet}.jpg`, { note: `${l.cols * l.rows} photos` }), resultPanel(pdf, `passport_sheet_${sheet}.pdf`, { preview: false, note: 'print at 100% / actual size' }));
  };
  info();
  root.append(dz, cropHost, opts, run, out);
}

/* ---------------- Scan documents (multi-page scan + merge PDFs + reorder + compress) ---------------- */
function scanDocs(root) {
  // every page is its own item: {kind:'img', img, rot, name} | {kind:'pg', src, idx, rot, name, thumb}
  // `src` is the PDF a page came from: {bytes, name, pages, signed}
  const items = [];
  let enhance = 'document', size = 'A4', target = 0;
  let insertAt = null;   // where new pages go (null = at the end)
  let moving = null;     // index of the page being moved
  const out = el('<div class="stack"></div>');

  const picker = (accept, multiple, capture) => {
    const i = el(`<input type="file" hidden accept="${accept}" ${multiple ? 'multiple' : ''} ${capture ? 'capture="environment"' : ''}>`);
    document.body.append(i);
    return new Promise((res) => { i.onchange = () => { res([...i.files]); i.remove(); }; i.click(); });
  };
  const add = el(`<div class="scan-add">
      <button class="scan-btn cam"><span>${ICONS.image}</span><b>Scan page</b><small>Use the camera</small></button>
      <button class="scan-btn" data-photos><span>${ICONS.images}</span><b>Add photos</b><small>From gallery</small></button>
      <button class="scan-btn" data-pdf><span>${ICONS.pdf}</span><b>Add PDF</b><small>Pages split</small></button>
    </div>`);
  add.querySelector('.cam').onclick = async () => addFiles(await picker('image/*', false, true));
  add.querySelector('[data-photos]').onclick = async () => addFiles(await picker('image/*,.heic,.heif', true));
  add.querySelector('[data-pdf]').onclick = async () => addFiles(await picker('application/pdf,.pdf', true));

  const banner = el('<div class="scan-banner" hidden></div>');
  const list = el('<div class="scan-list"></div>');
  const empty = el('<p class="muted center scan-empty">Scan pages or add photos and PDFs — they are combined in this order. Every PDF page can be moved, removed or given a new place.</p>');
  const count = el('<p class="scan-count"></p>');

  const put = (arr) => { // insert at the chosen place (or the end) and move the place along
    const at = insertAt == null ? items.length : Math.min(insertAt, items.length);
    items.splice(at, 0, ...arr);
    if (insertAt != null) insertAt = at + arr.length;
    return at;
  };

  async function addFiles(fl) {
    const startAt = insertAt;
    for (const f of fl) {
      try {
        if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const d = await openPdf(bytes);
          const src = { bytes, name: f.name, pages: d.numPages, signed: hasSignature(bytes) };
          const pgs = Array.from({ length: d.numPages }, (_, i) => ({ kind: 'pg', src, idx: i, rot: 0, name: f.name, thumb: '' }));
          put(pgs); draw();
          (async () => { // thumbnails come in one by one
            try {
              for (let i = 0; i < pgs.length; i++) {
                if (!items.includes(pgs[i])) continue;
                const { canvas } = await renderPage(d, i + 1, 0.5, 260);
                pgs[i].thumb = canvas.toDataURL('image/jpeg', 0.7);
                if (i % 3 === 2 || i === pgs.length - 1) draw();
              }
            } catch {}
            await closePdf(d); draw();
          })();
        } else {
          const img = await decodeImage(f);
          put([{ kind: 'img', img, rot: 0, name: f.name }]);
        }
      } catch { toast(`Couldn't read ${f.name}`, 'bad'); }
      draw();
    }
    if (startAt != null) { insertAt = null; draw(); }
  }

  const imgThumb = (it) => {
    const key = `${it.rot}|${enhance}`;
    if (it.tk === key) return it.t;
    const s = 260 / Math.max(it.img.naturalWidth, it.img.naturalHeight);
    const c = rotateCanvas(toCanvas(it.img, it.img.naturalWidth * s, it.img.naturalHeight * s, '#fff'), it.rot);
    it.t = enhanceDocument(c, enhance).toDataURL('image/jpeg', 0.7); it.tk = key;
    return it.t;
  };
  const I = {
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9l-3 3 3 3M19 9l3 3-3 3M9 5l3-3 3 3M9 19l3 3 3-3M2 12h20M12 2v20"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  };
  const runs = () => { // consecutive pages of the same PDF (a photo is its own run)
    const r = [];
    items.forEach((it, i) => { const k = it.src || it, last = r[r.length - 1]; if (last && last.k === k) last.to = i; else r.push({ k, from: i, to: i }); });
    return r;
  };
  const moveItem = (from, to) => { const [x] = items.splice(from, 1); items.splice(to > from ? to - 1 : to, 0, x); };

  const makeCard = (it, i) => {
    const src = it.kind === 'img' ? imgThumb(it) : it.thumb;
    const rotCss = it.kind === 'pg' && it.rot ? ` style="transform:rotate(${it.rot * 90}deg)"` : '';
    const n = el(`<div class="scan-item card-cream ${moving === i ? 'moving' : ''} ${insertAt === i + 1 ? 'ins' : ''}">
      <span class="num">${i + 1}</span>
      <div class="scan-thumb">${src ? `<img src="${src}" alt=""${rotCss}>` : '<div class="spinner"></div>'}</div>
      <small class="scan-name">${it.kind === 'pg' ? `Page ${it.idx + 1}` : 'Photo'}</small>
      <div class="scan-acts">
        <button data-a="up" aria-label="Move earlier">${ICONS.up}</button>
        <button data-a="down" aria-label="Move later">${ICONS.down}</button>
        <button data-a="rot" aria-label="Rotate">${ICONS.swap}</button>
        <button data-a="move" aria-label="Move to another place">${I.move}</button>
        <button data-a="ins" aria-label="Add pages after this one">${I.plus}</button>
        <button data-a="del" aria-label="Remove">${ICONS.trash}</button>
      </div></div>`);
    n.onclick = (e) => {
      if (moving != null) { // placing the page being moved
        if (i !== moving) moveItem(moving, i);
        moving = null; draw(); return;
      }
      const a = e.target.closest('button')?.dataset.a; if (!a) return;
      if (a === 'up' && i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]];
      if (a === 'down' && i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]];
      if (a === 'rot') { it.rot = (it.rot + 1) % 4; delete it.tk; }
      if (a === 'del') { items.splice(i, 1); if (insertAt != null && insertAt > i) insertAt--; }
      if (a === 'move') { moving = i; insertAt = null; }
      if (a === 'ins') { insertAt = insertAt === i + 1 ? null : i + 1; if (insertAt != null) add.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      draw();
    };
    return n;
  };

  function draw() {
    const keepX = new Map([...list.querySelectorAll('.scan-strip')].map((x) => [x.dataset.k, x.scrollLeft]));
    empty.hidden = !!items.length;
    const nf = new Set(items.map((i) => i.src || 'photo')).size;
    count.textContent = items.length ? `${items.length} page${items.length > 1 ? 's' : ''} in the final PDF · ${nf} file${nf > 1 ? 's' : ''}` : '';
    if (moving != null && moving >= items.length) moving = null;
    if (insertAt != null && insertAt > items.length) insertAt = null;
    banner.hidden = moving == null && insertAt == null;
    if (moving != null) {
      banner.className = 'scan-banner mv';
      banner.innerHTML = `<span>Moving page <b>${moving + 1}</b>. Tap the page it should come <b>before</b> (swipe the rows sideways to find it).</span><span class="row gap"><button class="btn gold small" data-end>To the end</button><button class="btn ghost-light small" data-cancel>Cancel</button></span>`;
      banner.querySelector('[data-end]').onclick = () => { moveItem(moving, items.length); moving = null; draw(); };
      banner.querySelector('[data-cancel]').onclick = () => { moving = null; draw(); };
    } else if (insertAt != null) {
      banner.className = 'scan-banner';
      banner.innerHTML = `<span>New pages will be added ${insertAt === 0 ? 'at the <b>start</b>' : `after page <b>${insertAt}</b>`}. Use the buttons above.</span><button class="btn ghost-light small" data-cancel>Add at the end instead</button>`;
      banner.querySelector('[data-cancel]').onclick = () => { insertAt = null; draw(); };
    }
    // one row per file (or run of photos); its pages scroll sideways
    const groups = [];
    items.forEach((it, i) => {
      const k = it.src || 'photo', last = groups[groups.length - 1];
      if (last && last.k === k) last.to = i; else groups.push({ k, from: i, to: i, src: it.src });
    });
    list.replaceChildren(...groups.map((g, gi) => {
      const n = g.to - g.from + 1, key = `${gi}:${g.src ? g.src.name : 'photo'}`;
      const sec = el(`<section class="scan-group">
        <div class="scan-gh"><span class="gn">${g.src ? esc(g.src.name) : 'Photos'}<small>${n} page${n > 1 ? 's' : ''}${g.src && n !== g.src.pages ? ` of ${g.src.pages}` : ''} · pages ${g.from + 1}–${g.to + 1}</small></span>
          <button data-g="up" aria-label="Move this row up">${ICONS.up}</button><button data-g="down" aria-label="Move this row down">${ICONS.down}</button><button data-g="del" aria-label="Remove this row">${ICONS.trash}</button></div>
        <div class="scan-strip" data-k="${esc(key)}"></div></section>`);
      const strip = sec.querySelector('.scan-strip');
      for (let i = g.from; i <= g.to; i++) strip.append(makeCard(items[i], i));
      sec.querySelector('.scan-gh').onclick = (e) => {
        const a = e.target.closest('button')?.dataset.g; if (!a) return;
        if (a === 'del') { items.splice(g.from, n); }
        else {
          const o = groups[gi + (a === 'up' ? -1 : 1)]; if (!o) return;
          const blk = items.splice(g.from, n);
          items.splice(a === 'up' ? o.from : o.to + 1 - n, 0, ...blk);
        }
        moving = null; insertAt = null; draw();
      };
      requestAnimationFrame(() => { strip.scrollLeft = keepX.get(key) || 0; });
      return sec;
    }));
    run.disabled = !items.length;
  }

  const opts = section('Options');
  // default name: doc_ + a random number; a new number is drawn after each PDF is made (not on every scan or open)
  const newName = () => `doc_${Math.floor(1000 + Math.random() * 9000)}`;
  const nameIn = el(`<label class="field"><span>File name</span><input class="input" value="${newName()}"></label>`);
  let nameTouched = false;
  nameIn.querySelector('input').addEventListener('input', () => { nameTouched = true; });
  const fp = folderPicker();
  const custom = el('<label class="field inline"><span>Custom size (KB)</span><input class="input" type="number" min="50" placeholder="e.g. 300"></label>');
  opts.append(
    el('<p class="muted">Photo clean-up</p>'),
    chips([{ value: 'document', label: 'Document (clean white)' }, { value: 'bw', label: 'Black & white' }, { value: 'original', label: 'Original colour' }], enhance, (v) => { enhance = v; draw(); }),
    el('<p class="muted">Page size for photos</p>'),
    chips([{ value: 'A4', label: 'A4' }, { value: 'Letter', label: 'Letter' }, { value: 'fit', label: 'Same as photo' }], size, (v) => (size = v)),
    el('<p class="muted">Compress the final PDF</p>'),
    chips([{ value: 0, label: 'No' }, { value: 200, label: '≤ 200 KB' }, { value: 500, label: '≤ 500 KB' }, { value: 1000, label: '≤ 1 MB' }, { value: 2000, label: '≤ 2 MB' }], 0, (v) => { target = v; custom.querySelector('input').value = ''; }),
    custom, nameIn, fp.node);
  custom.querySelector('input').oninput = (e) => (target = +e.target.value || 0);

  const run = el(`<button class="btn gold wide big" disabled>${ICONS.pdf} Create PDF</button>`);
  run.onclick = async () => {
    if (items.some((it) => it.src?.signed) && !(await confirmBox('A digitally signed PDF is included', 'Combining rewrites the files, so their <b>digital signatures will not carry over</b>. Keep the originals as the signed records.', 'Combine anyway'))) return;
    const p = progress('Building your PDF…'); out.replaceChildren(p);
    try {
      const { PDFDocument, degrees } = await pdfLib();
      const doc = await PDFDocument.create();
      const loaded = new Map(), viewers = new Map();
      const rotateBy = (pg, r) => { if (r) pg.setRotation(degrees((pg.getRotation().angle + r * 90) % 360)); };
      let k = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        p.set(`Adding page ${++k} of ${items.length}…`);
        if (it.kind === 'img') {
          const s = Math.min(1, 2200 / Math.max(it.img.naturalWidth, it.img.naturalHeight));
          const c = enhanceDocument(rotateCanvas(toCanvas(it.img, it.img.naturalWidth * s, it.img.naturalHeight * s, '#fff'), it.rot), enhance);
          const jpg = await doc.embedJpg(await (await canvasBlob(c, 'image/jpeg', 0.86)).arrayBuffer());
          let pw, ph;
          if (size === 'fit') { pw = c.width * 0.36; ph = c.height * 0.36; } else { [pw, ph] = PAGE_SIZES[size]; if (c.width > c.height) [pw, ph] = [ph, pw]; }
          const m = size === 'fit' ? 0 : 18;
          const sc = Math.min((pw - m * 2) / c.width, (ph - m * 2) / c.height);
          const page = doc.addPage([pw, ph]);
          page.drawImage(jpg, { x: (pw - c.width * sc) / 2, y: (ph - c.height * sc) / 2, width: c.width * sc, height: c.height * sc });
        } else {
          // pages that follow each other from the same PDF are copied together (keeps the file small)
          let j = i; while (j + 1 < items.length && items[j + 1].src === it.src) j++;
          const batch = items.slice(i, j + 1);
          if (!loaded.has(it.src)) { try { loaded.set(it.src, await PDFDocument.load(it.src.bytes, { updateMetadata: false })); } catch { loaded.set(it.src, null); } }
          const lp = loaded.get(it.src);
          if (lp) {
            const pgs = await doc.copyPages(lp, batch.map((b) => b.idx));
            pgs.forEach((pg, n) => { rotateBy(pg, batch[n].rot); doc.addPage(pg); });
          } else { // password-protected or unusual PDF: add its pages as images
            if (!viewers.has(it.src)) viewers.set(it.src, await openPdf(it.src.bytes));
            const d = viewers.get(it.src);
            for (const b of batch) {
              const r = await renderPage(d, b.idx + 1, 2, 2400);
              const jpg = await doc.embedJpg(await (await canvasBlob(r.canvas, 'image/jpeg', 0.88)).arrayBuffer());
              const pg = doc.addPage([r.widthPt, r.heightPt]); pg.drawImage(jpg, { x: 0, y: 0, width: r.widthPt, height: r.heightPt }); rotateBy(pg, b.rot);
            }
          }
          k += j - i; i = j;
        }
      }
      for (const d of viewers.values()) await closePdf(d);
      doc.setProducer('TrustLeaf'); doc.setTitle(nameIn.querySelector('input').value || 'Scanned document');
      let bytes = await doc.save({ useObjectStreams: true });
      let note = `${doc.getPageCount()} pages`;
      if (target && bytes.length > target * 1024) {
        p.set('Compressing…');
        const r = await compressToTarget(bytes, target, { onProgress: (t) => p.set(t) });
        bytes = new Uint8Array(await r.blob.arrayBuffer());
        note += r.overTarget ? ' · smallest possible' : ` · compressed to fit ${target >= 1000 ? target / 1000 + ' MB' : target + ' KB'}`;
      }
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const fname = `${base(nameIn.querySelector('input').value || newName())}.pdf`;
      if (!nameTouched) nameIn.querySelector('input').value = newName();
      const viewBtn = el(`<button class="btn ghost-light wide">${ICONS.book} View & zoom</button>`);
      viewBtn.onclick = () => openViewerModal(new Uint8Array(bytes), { title: fname });
      out.replaceChildren(resultPanel(blob, fname, { note, folder: () => { const f = fp.get(); setTimeout(() => fp.refresh(), 800); return f; } }), viewBtn);
    } catch (e) { out.replaceChildren(el(`<p class="error">${esc(e.message)}</p>`)); }
  };
  root.append(count, add, banner, empty, list, opts, run, out);
  draw();
}

export const TOOLS = [
  { id: 'editor', name: 'Photo editor', desc: 'Crop, adjust, filters, draw, text — like a mini Photoshop', icon: 'sliders', group: 'Photo', render: photoEditor },
  { id: 'scan', name: 'Scan documents', desc: 'Scan many pages, add PDFs, reorder, compress — one PDF', icon: 'image', group: 'PDF', render: scanDocs },
  { id: 'compress-pdf', name: 'Compress PDF', desc: 'Shrink a PDF to 100 KB, 200 KB or any target', icon: 'compress', group: 'PDF', render: compressPdf },
  { id: 'pdf-to-jpg', name: 'PDF to JPG', desc: 'Turn pages into images for image-only portals', icon: 'pdf', group: 'PDF', render: pdfToJpg },
  { id: 'jpg-to-pdf', name: 'JPG to PDF', desc: 'Combine images into one PDF, in your order', icon: 'images', group: 'PDF', render: jpgToPdf },
  { id: 'exam-photo', name: 'Exam photo & signature', desc: 'Exact pixels and KB for IBPS, SSC, UPSC, NEET, TNPSC', icon: 'user', group: 'Photo', render: examPhoto },
  { id: 'photo-bg', name: 'Photo background', desc: 'White, light blue, grey or transparent', icon: 'palette', group: 'Photo', render: photoBg },
  { id: 'signature', name: 'Clean up a signature', desc: 'Phone photo → crisp ink, trimmed', icon: 'pen', group: 'Photo', render: signatureClean },
  { id: 'passport-sheet', name: 'Passport photo sheet', desc: '4×6 in or A4 with cutting guides', icon: 'grid', group: 'Photo', render: passportSheet },
  { id: 'compress-image', name: 'Compress image', desc: 'Hit a KB range, even a minimum', icon: 'compress', group: 'Image', render: compressImage },
  { id: 'resize-image', name: 'Resize image', desc: 'Pixels, cm, mm, inches or %, with DPI', icon: 'resize', group: 'Image', render: resizeImage },
  { id: 'convert-jpg', name: 'Convert to JPG', desc: 'HEIC, PNG, WebP and more', icon: 'swap', group: 'Image', render: convertJpg },
];
