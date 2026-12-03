// PDF rendering/building helpers (pdf.js + pdf-lib).
import { pdfjs, pdfLib } from './vendor.js';
import { canvasBlob, makeCanvas } from './img.js';
import { askPassword } from './ui.js';
import { patchSignatureAppearance } from '../core/sigappearance.js';
import { buildVerifiedCopy } from '../core/pdfrewrite.js';

const passwords = new WeakMap(); // bytes -> password that unlocked them
export const passwordFor = (bytes) => passwords.get(bytes);
export const rememberPassword = (bytes, pw) => passwords.set(bytes, pw);

export async function openPdf(bytes) {
  const lib = await pdfjs();
  let tried = passwords.get(bytes);
  const task = lib.getDocument({
    data: bytes.slice(),
    password: tried,
    cMapUrl: 'vendor/pdfjs/cmaps/', cMapPacked: true,
    standardFontDataUrl: 'vendor/pdfjs/standard_fonts/',
    isEvalSupported: false,
  });
  task.onPassword = async (update, reason) => {
    const pw = await askPassword(reason === 2 ? 'Incorrect password — try again' : 'This PDF is password-protected');
    if (pw == null) { task.destroy(); return; }
    tried = pw;
    update(pw);
  };
  const doc = await task.promise;
  if (tried != null) passwords.set(bytes, tried);
  return doc;
}

export async function renderPage(doc, n, scale = 2, maxSide = 2400) {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const s = Math.min(scale, maxSide / Math.max(base.width, base.height));
  const vp = page.getViewport({ scale: s });
  const c = makeCanvas(vp.width, vp.height);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  page.cleanup();
  return { canvas: c, widthPt: base.width, heightPt: base.height };
}

export const hasSignature = (bytes) => /\/ByteRange\s*\[/.test(new TextDecoder('latin1').decode(bytes));

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

function drawStamp(c, info) {
  const g = c.getContext('2d');
  const u = c.width / 600;
  const w = 250 * u, h = 92 * u, x = c.width - w - 18 * u, y = c.height - h - 34 * u;
  g.save();
  g.globalAlpha = 0.96;
  g.fillStyle = '#F8EBD6'; roundRect(g, x, y, w, h, 12 * u); g.fill();
  g.lineWidth = 2.2 * u; g.strokeStyle = '#C9A24A'; g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = '#1F8A4C'; g.beginPath(); g.arc(x + 34 * u, y + h / 2, 22 * u, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 5 * u; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(x + 23 * u, y + h / 2); g.lineTo(x + 31 * u, y + h / 2 + 9 * u); g.lineTo(x + 46 * u, y + h / 2 - 9 * u); g.stroke();
  g.fillStyle = '#0D3B2E';
  g.font = `700 ${14 * u}px Georgia, serif`; g.fillText('Signature valid', x + 66 * u, y + 24 * u);
  g.font = `600 ${9.5 * u}px sans-serif`;
  const name = info.signer.length > 38 ? info.signer.slice(0, 37) + '…' : info.signer;
  g.fillText(name, x + 66 * u, y + 42 * u);
  g.font = `${8.5 * u}px sans-serif`; g.fillStyle = '#5A3A22';
  g.fillText(`Signed: ${info.signed}`, x + 66 * u, y + 58 * u);
  g.fillText(`Verified: ${info.verified}`, x + 66 * u, y + 72 * u);
  g.fillText('TrustLeaf · CCA India chain', x + 66 * u, y + 85 * u);
  g.restore();
}

function drawFooter(c, text) {
  const g = c.getContext('2d');
  const u = c.width / 600;
  g.save();
  g.fillStyle = 'rgba(13,59,46,0.92)'; g.fillRect(0, c.height - 20 * u, c.width, 20 * u);
  g.fillStyle = '#F8EBD6'; g.font = `${7.5 * u}px sans-serif`; g.textBaseline = 'middle';
  g.fillText(text, 10 * u, c.height - 10 * u);
  g.restore();
}

const fmt = (d) => d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'unknown';

/** Flattened, unsigned display copy with a green tick, signer and date. */
/** "2026.11.27 18:33:10 IST" — the format Adobe/UIDAI use inside the signature box. */
export function istStamp(d) {
  if (!d) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}.${p.month}.${p.day} ${p.hour}:${p.minute}:${p.second} IST`;
}

function wrap(g, text, maxW) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width <= maxW || !line) line = t; else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Paint an Adobe-style green tick centred on the text inside a signature box, *behind* the text:
 * tick pixels are only applied where the page is light (background), so letters stay on top.
 */
export function drawTickBehindText(c, [x, y, w, h]) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.min(c.width - x, Math.ceil(w)); h = Math.min(c.height - y, Math.ceil(h));
  if (w < 4 || h < 4) return false;
  const g = c.getContext('2d');
  const img = g.getImageData(x, y, w, h);
  const d = img.data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 4;
    if (d[k] * 0.299 + d[k + 1] * 0.587 + d[k + 2] * 0.114 < 110) {
      if (i < minX) minX = i; if (i > maxX) maxX = i; if (j < minY) minY = j; if (j > maxY) maxY = j;
    }
  }
  if (maxX < 0) return false;
  const tw = maxX - minX, th = maxY - minY;
  const H = Math.min(th * 0.88, tw * 0.9), W = H * 0.95;
  const left = minX + tw / 2 - W / 2, top = minY + th * 0.56 - H / 2;
  // draw the tick on its own layer
  const t = document.createElement('canvas'); t.width = w; t.height = h;
  const tg = t.getContext('2d');
  const shape = [[0, 0.6], [0.14, 0.46], [0.36, 0.69], [0.85, 0], [1, 0.12], [0.37, 0.99]];
  const path = (dx, dy) => { tg.beginPath(); shape.forEach(([px, py], i) => { const X = left + px * W + dx, Y = top + py * H + dy; i ? tg.lineTo(X, Y) : tg.moveTo(X, Y); }); tg.closePath(); };
  const off = Math.max(1.5, H * 0.045);
  path(off, off); tg.fillStyle = '#000'; tg.fill();
  path(0, 0); tg.fillStyle = '#22A33A'; tg.fill();
  tg.lineWidth = Math.max(1, H * 0.022); tg.strokeStyle = '#0A2A0A'; tg.lineJoin = 'miter'; tg.stroke();
  const td = tg.getImageData(0, 0, w, h).data;
  // composite behind: blend tick over light pixels only, weighted by how light the page pixel is
  for (let k = 0; k < d.length; k += 4) {
    const a = td[k + 3] / 255;
    if (!a) continue;
    const lum = (d[k] * 0.299 + d[k + 1] * 0.587 + d[k + 2] * 0.114) / 255;
    const wgt = a * Math.max(0, Math.min(1, (lum - 0.45) / 0.4));
    d[k] = d[k] * (1 - wgt) + td[k] * wgt;
    d[k + 1] = d[k + 1] * (1 - wgt) + td[k + 1] * wgt;
    d[k + 2] = d[k + 2] * (1 - wgt) + td[k + 2] * wgt;
  }
  g.putImageData(img, x, y);
  return true;
}

/** Repaint a signature widget as a validated signature: "Signature valid", green tick, signer and date. */
export function drawValidAppearance(c, [x, y, w, h], info) {
  const g = c.getContext('2d');
  g.save();
  g.fillStyle = '#ffffff';
  g.fillRect(x - 1, y - 1, w + 2, h + 2);
  g.fillStyle = '#000000';
  g.textBaseline = 'alphabetic';
  const pad = Math.max(2, w * 0.03);
  const maxW = w - pad * 2;
  const font = 'Helvetica, Arial, sans-serif';
  // Adobe layout: title ≈ 1.6 × body text; body wraps inside the box; shrink until everything fits.
  const body = [`Digitally signed by ${info.signer}`, ...(info.date ? [`Date: ${info.date}`] : [])];
  const wrapW = maxW * 0.86;
  let fs2 = h / 7.5, fs1, lines;
  for (;;) {
    fs1 = fs2 * 1.6;
    g.font = `${fs1}px ${font}`;
    const titleW = g.measureText('Signature valid').width;
    g.font = `${fs2}px ${font}`;
    lines = body.flatMap((t) => wrap(g, t, wrapW));
    const total = fs1 * 1.35 + lines.length * fs2 * 1.18;
    if ((total <= h * 0.94 && titleW <= maxW * 0.95) || fs2 < 4) break;
    fs2 *= 0.95;
  }
  const total = fs1 * 1.35 + lines.length * fs2 * 1.18;
  let ty = y + (h - total) / 2 + fs1;
  g.font = `${fs1}px ${font}`;
  g.fillText('Signature valid', x + pad, ty);
  ty += fs1 * 0.35;
  g.font = `${fs2}px ${font}`;
  const textTop = ty;
  for (const l of lines) { ty += fs2 * 1.18; g.fillText(l, x + pad, ty); }
  // Adobe-style validated tick: solid green check with a black outline and a dark drop shadow,
  // centred over the text block and spanning from the title down to the last line.
  const top = textTop - fs1 * 0.55;
  const tH = Math.min(h * 0.82, ty - top + fs2 * 0.4);
  const tW = tH * 0.95;
  g.font = `${fs2}px ${font}`;
  let blockW = Math.max(...lines.map((l) => g.measureText(l).width));
  g.font = `${fs1}px ${font}`;
  blockW = Math.max(blockW, g.measureText('Signature valid').width);
  const left = x + pad + blockW * 0.5 - tW / 2;
  const shape = [[0, 0.6], [0.14, 0.46], [0.36, 0.69], [0.85, 0], [1, 0.12], [0.37, 0.99]];
  const path = (dx, dy) => {
    g.beginPath();
    shape.forEach(([px, py], i) => { const X = left + px * tW + dx, Y = top + py * tH + dy; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.closePath();
  };
  const off = Math.max(1.5, tH * 0.045);
  g.lineJoin = 'miter';
  path(off, off); g.fillStyle = '#000000'; g.fill();               // shadow
  path(0, 0); g.fillStyle = '#22A33A'; g.fill();                    // green body
  g.lineWidth = Math.max(1, tH * 0.022); g.strokeStyle = '#0A2A0A'; g.stroke(); // outline
  g.restore();
}

async function signatureWidgets(page, viewport) {
  try {
    const annots = await page.getAnnotations({ intent: 'display' });
    return annots
      .filter((a) => a.fieldType === 'Sig' && a.rect)
      .map((a) => {
        const [ta, tb, tc, td, te, tf] = viewport.transform; // PDF user space -> canvas pixels
        const pt = (x, y) => [ta * x + tc * y + te, tb * x + td * y + tf];
        const [x1, y1] = pt(a.rect[0], a.rect[1]);
        const [x2, y2] = pt(a.rect[2], a.rect[3]);
        return [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];
      })
      .filter(([, , w, h]) => w > 8 && h > 8);
  } catch { return []; }
}

/**
 * Flattened, unsigned display copy. Every visible signature box is repainted as "Signature valid" with a
 * green tick (what Adobe shows for a validated signature). If the signature is invisible, a small seal is
 * added at the bottom of page 1 instead.
 */
export async function makeVerifiedCopy(bytes, report, fileName, onProgress = () => {}) {
  const sig = report.primary;
  const now = new Date();
  const meta = {
    title: `Verified copy of ${fileName}`,
    subject: `Verified display copy - not the signed original. Verified at ${now.toISOString()}. Original SHA-256 ${report.fileHash}`,
    keywords: `verified:${now.toISOString()}, sha256:${report.fileHash}, signer:${sig.signer.name}`,
  };
  // Preferred: rebuild the original PDF (vector, full quality, no password) and edit only the signature box.
  try {
    onProgress(1, 1);
    const { bytes: out } = await buildVerifiedCopy(bytes, {
      password: passwords.get(bytes), meta,
      info: { signer: sig.signer.name, date: istStamp(sig.signingTime) },
    });
    const check = await openPdf(out); // make sure the result opens and renders before handing it over
    await renderPage(check, 1, 0.3, 300);
    await closePdf(check);
    return new Blob([out], { type: 'application/pdf' });
  } catch (e) {
    console.warn('Vector copy failed, using image copy', e);
  }
  return rasterVerifiedCopy(bytes, report, fileName, onProgress, now);
}

/** Fallback: page images with the signature box repainted. */
async function rasterVerifiedCopy(bytes, report, fileName, onProgress, now) {
  const sig = report.primary;
  // Preferred: edit only the "?" and "Signature Not Verified" layers of the PDF's own signature box (like Adobe/SignValid).
  const pw = passwords.get(bytes);
  const patched = await patchSignatureAppearance(bytes, pw).catch(() => null);
  if (patched && pw != null) passwords.set(patched, pw);
  const doc = await openPdf(patched || bytes);
  if (doc.numPages > 50) throw new Error('Display copies are limited to 50 pages.');
  const { PDFDocument } = await pdfLib();
  const out = await PDFDocument.create();
  
  const info = { signer: sig.signer.name, date: istStamp(sig.signingTime), signed: fmt(sig.signingTime), verified: fmt(now) };
  let painted = 0;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    onProgress(i, doc.numPages);
    const r = await renderPage(doc, i, 2.2);
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: r.canvas.width / page.getViewport({ scale: 1 }).width });
    for (const rect of await signatureWidgets(page, vp)) {
      if (patched) drawTickBehindText(r.canvas, rect); else drawValidAppearance(r.canvas, rect, info);
      painted++;
    }
    pages.push(r);
  }
  if (!painted && pages[0]) drawStamp(pages[0].canvas, info);
  for (const r of pages) {
    const img = await out.embedJpg(await (await canvasBlob(r.canvas, 'image/jpeg', 0.9)).arrayBuffer());
    const p = out.addPage([r.widthPt, r.heightPt]);
    p.drawImage(img, { x: 0, y: 0, width: r.widthPt, height: r.heightPt });
  }
  await closePdf(doc);
  out.setTitle(`Verified copy of ${fileName}`);
  out.setSubject(`Verified display copy — not the signed original. Verified at ${now.toISOString()}. Original SHA-256 ${report.fileHash}`);
  out.setKeywords([`verified:${now.toISOString()}`, `sha256:${report.fileHash}`, `signer:${sig.signer.name}`]);
  out.setProducer('TrustLeaf');
  out.setCreator('TrustLeaf verifier');
  return new Blob([await out.save()], { type: 'application/pdf' });
}

/** Re-save without loss (object streams). */
export async function losslessCompress(bytes) {
  const { PDFDocument } = await pdfLib();
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  return new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' });
}

/** Rasterise pages and search scale/quality so the PDF fits under targetKB. */
export async function compressToTarget(bytes, targetKB, { grayscale = false, onProgress = () => {} } = {}) {
  const target = targetKB * 1024;
  const doc = await openPdf(bytes);
  const { PDFDocument } = await pdfLib();
  const scales = [2, 1.6, 1.3, 1.1, 0.9, 0.75, 0.6, 0.48, 0.38];
  const overhead = 900 + doc.numPages * 250;
  let fallback = null;
  for (const scale of scales) {
    onProgress(`Rendering at ${Math.round(scale * 72)} dpi…`);
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const r = await renderPage(doc, i, scale, 3000);
      if (grayscale) toGray(r.canvas);
      pages.push(r);
    }
    const encodeAll = async (q) => Promise.all(pages.map((p) => canvasBlob(p.canvas, 'image/jpeg', q)));
    let lo = 0.12, hi = 0.9, best = null;
    const low = await encodeAll(lo);
    if (low.reduce((s, b) => s + b.size, 0) + overhead > target) { fallback = { pages, blobs: low }; continue; }
    best = low;
    for (let k = 0; k < 6; k++) {
      const q = (lo + hi) / 2;
      const blobs = await encodeAll(q);
      if (blobs.reduce((s, b) => s + b.size, 0) + overhead <= target) { best = blobs; lo = q; } else hi = q;
    }
    await closePdf(doc);
    return { blob: await assemble(PDFDocument, pages, best), dpi: Math.round(scale * 72), quality: Math.round(lo * 100) };
  }
  await closePdf(doc);
  return { blob: await assemble(PDFDocument, fallback.pages, fallback.blobs), dpi: Math.round(scales.at(-1) * 72), quality: 12, overTarget: true };
}

async function assemble(PDFDocument, pages, blobs) {
  const out = await PDFDocument.create();
  for (let i = 0; i < pages.length; i++) {
    const img = await out.embedJpg(await blobs[i].arrayBuffer());
    const p = out.addPage([pages[i].widthPt, pages[i].heightPt]);
    p.drawImage(img, { x: 0, y: 0, width: pages[i].widthPt, height: pages[i].heightPt });
  }
  return new Blob([await out.save({ useObjectStreams: true })], { type: 'application/pdf' });
}

function toGray(c) {
  const g = c.getContext('2d');
  const im = g.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) { const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = v; }
  g.putImageData(im, 0, 0);
}

export const PAGE_SIZES = { A4: [595.28, 841.89], Letter: [612, 792], Legal: [612, 1008] };

/** Images (canvases or blobs) to a single PDF. */
export async function imagesToPdf(items, { size = 'fit', margin = 0, quality = 0.9, dpi = 96 } = {}) {
  const { PDFDocument } = await pdfLib();
  const out = await PDFDocument.create();
  for (const canvas of items) {
    const jpg = await (await canvasBlob(canvas, 'image/jpeg', quality)).arrayBuffer();
    const img = await out.embedJpg(jpg);
    let pw, ph;
    if (size === 'fit') { pw = canvas.width * 72 / dpi + margin * 2; ph = canvas.height * 72 / dpi + margin * 2; }
    else {
      [pw, ph] = PAGE_SIZES[size];
      if (canvas.width > canvas.height) [pw, ph] = [ph, pw];
    }
    const page = out.addPage([pw, ph]);
    const s = Math.min((pw - margin * 2) / canvas.width, (ph - margin * 2) / canvas.height);
    const w = canvas.width * s, h = canvas.height * s;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}

export async function closePdf(doc) {
  try { if (doc.loadingTask) await doc.loadingTask.destroy(); else if (doc.destroy) await doc.destroy(); } catch {}
}
