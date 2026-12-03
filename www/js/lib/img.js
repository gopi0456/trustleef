// Canvas/image helpers: decode (incl. HEIC), encode to a target size, DPI metadata, background & signature processing.
import { loadScript } from './vendor.js';

export const isHeic = (f) => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name || '');

export async function decodeImage(file) {
  let blob = file;
  if (isHeic(file)) {
    await loadScript('vendor/heic2any.min.js');
    const out = await window.heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
    blob = Array.isArray(out) ? out[0] : out;
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function toCanvas(img, w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, bg = null) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export const canvasBlob = (c, type = 'image/jpeg', q = 0.92) =>
  new Promise((res) => c.toBlob((b) => res(b), type, q));

/** Pad a JPEG with comment segments so it reaches minBytes (portals that reject tiny files). */
export async function padJpeg(blob, minBytes) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let need = minBytes - bytes.length;
  if (need <= 0) return blob;
  const segs = [];
  while (need > 0) {
    const len = Math.min(65533, Math.max(need, 4));
    const seg = new Uint8Array(len + 2);
    seg[0] = 0xff; seg[1] = 0xfe; seg[2] = (len >> 8) & 255; seg[3] = len & 255; // COM marker, length incl. itself
    segs.push(seg);
    need -= seg.length;
  }
  return new Blob([bytes.subarray(0, 2), ...segs, bytes.subarray(2)], { type: 'image/jpeg' });
}

/**
 * Encode a canvas as JPEG inside [minKB, maxKB]. Lowers quality first, then scales down
 * (unless lockSize), and pads if the result is still smaller than minKB.
 */
export async function encodeToTarget(canvas, { minKB = 0, maxKB = Infinity, lockSize = false, dpi = null } = {}) {
  const max = maxKB * 1024, min = minKB * 1024;
  let c = canvas;
  for (let round = 0; round < 12; round++) {
    let lo = 0.05, hi = 0.97, best = null;
    const top = await canvasBlob(c, 'image/jpeg', hi);
    if (top.size <= max) best = { blob: top, q: hi };
    else {
      for (let i = 0; i < 9; i++) {
        const q = (lo + hi) / 2;
        const b = await canvasBlob(c, 'image/jpeg', q);
        if (b.size <= max) { best = { blob: b, q }; lo = q; } else hi = q;
      }
    }
    if (best) {
      let blob = best.blob;
      if (dpi) blob = await setJpegDpi(blob, dpi);
      if (blob.size < min) blob = await padJpeg(blob, min);
      return { blob, width: c.width, height: c.height, quality: Math.round(best.q * 100) };
    }
    if (lockSize) {
      const b = await canvasBlob(c, 'image/jpeg', 0.05);
      return { blob: dpi ? await setJpegDpi(b, dpi) : b, width: c.width, height: c.height, quality: 5, overLimit: true };
    }
    const s = 0.85;
    const n = makeCanvas(c.width * s, c.height * s);
    n.getContext('2d').imageSmoothingQuality = 'high';
    n.getContext('2d').drawImage(c, 0, 0, n.width, n.height);
    c = n;
  }
  throw new Error('Could not reach the target size');
}

/** Write DPI into a JPEG (JFIF APP0) — inserts a JFIF header if missing. */
export async function setJpegDpi(blob, dpi) {
  const b = new Uint8Array(await blob.arrayBuffer());
  if (b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46) {
    b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255;
    return new Blob([b], { type: 'image/jpeg' });
  }
  const app0 = Uint8Array.from([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]);
  return new Blob([b.subarray(0, 2), app0, b.subarray(2)], { type: 'image/jpeg' });
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes) { let c = 0xffffffff; for (const x of bytes) c = CRC_TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** Write DPI into a PNG via a pHYs chunk. */
export async function setPngDpi(blob, dpi) {
  const b = new Uint8Array(await blob.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const ihdrEnd = 8 + 25;
  return new Blob([b.subarray(0, ihdrEnd), chunk, b.subarray(ihdrEnd)], { type: 'image/png' });
}

/** Remove a plain-ish background by flood-filling from the borders. Returns a canvas with alpha. */
export function removeBackground(src, tolerance = 40, feather = 2) {
  const c = toCanvas(src, src.width, src.height);
  const g = c.getContext('2d');
  const { width: w, height: h } = c;
  const im = g.getImageData(0, 0, w, h);
  const d = im.data;
  // average border colour
  let r = 0, gg = 0, b = 0, n = 0;
  const sample = (x, y) => { const i = (y * w + x) * 4; r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; };
  for (let x = 0; x < w; x += 2) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y += 2) { sample(0, y); sample(w - 1, y); }
  r /= n; gg /= n; b /= n;
  const tol2 = tolerance * tolerance * 3;
  const mask = new Uint8Array(w * h); // 1 = background
  const stack = [];
  const push = (x, y) => { const p = y * w + x; if (!mask[p]) { const i = p * 4; const dr = d[i] - r, dg = d[i + 1] - gg, db = d[i + 2] - b; if (dr * dr + dg * dg + db * db <= tol2) { mask[p] = 1; stack.push(p); } } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const p = stack.pop();
    const x = p % w, y = (p / w) | 0;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
  // alpha with a small box-blur feather along the edge
  const alpha = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) alpha[p] = mask[p] ? 0 : 1;
  const out = feather > 0 ? boxBlur(alpha, w, h, feather) : alpha;
  for (let p = 0; p < w * h; p++) d[p * 4 + 3] = Math.round(Math.min(1, out[p] * 1.15) * 255);
  g.putImageData(im, 0, 0);
  return c;
}

function boxBlur(a, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / (2 * r + 1);
      s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / (2 * r + 1);
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

export function flatten(canvas, color) {
  const c = makeCanvas(canvas.width, canvas.height);
  const g = c.getContext('2d');
  if (color) { g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(canvas, 0, 0);
  return c;
}

/** Turn a photo of a signature into clean ink. Returns trimmed canvas (transparent background). */
export function cleanSignature(src, { ink = '#0b1a3a', strength = 0, keepColor = false, margin = 12 } = {}) {
  const maxSide = 1600;
  const sc = Math.min(1, maxSide / Math.max(src.width, src.height));
  const c = toCanvas(src, src.width * sc, src.height * sc);
  const g = c.getContext('2d');
  const { width: w, height: h } = c;
  const im = g.getImageData(0, 0, w, h);
  const d = im.data;
  const lum = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) lum[p] = 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2];
  // flatten uneven lighting: divide by a heavily blurred background estimate
  const bg = boxBlur(boxBlur(lum, w, h, Math.max(8, (Math.min(w, h) / 20) | 0)), w, h, 6);
  const norm = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) norm[p] = Math.min(255, (lum[p] / Math.max(1, bg[p])) * 255);
  // Otsu threshold
  const hist = new Uint32Array(256);
  for (let p = 0; p < w * h; p++) hist[norm[p] | 0]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = w * h - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = t; }
  }
  thr = Math.min(250, Math.max(40, thr + strength));
  const [ir, ig, ib] = hexRgb(ink);
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let p = 0; p < w * h; p++) {
    const v = norm[p];
    const a = v < thr - 25 ? 1 : v > thr + 10 ? 0 : (thr + 10 - v) / 35;
    const i = p * 4;
    if (!keepColor) { d[i] = ir; d[i + 1] = ig; d[i + 2] = ib; }
    d[i + 3] = Math.round(a * 255);
    if (a > 0.5) { const x = p % w, y = (p / w) | 0; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  g.putImageData(im, 0, 0);
  if (maxX < 0) return c;
  minX = Math.max(0, minX - margin); minY = Math.max(0, minY - margin);
  maxX = Math.min(w - 1, maxX + margin); maxY = Math.min(h - 1, maxY + margin);
  const t = makeCanvas(maxX - minX + 1, maxY - minY + 1);
  t.getContext('2d').drawImage(c, minX, minY, t.width, t.height, 0, 0, t.width, t.height);
  return t;
}

export function hexRgb(hex) {
  const m = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(m.substr(i, 2), 16));
}

/** Fit/crop an image into w×h using a crop state {zoom, ox, oy} (offsets in -1..1). */
export function renderCrop(img, w, h, { zoom = 1, ox = 0, oy = 0 } = {}, bg = '#ffffff') {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const cover = Math.max(w / iw, h / ih) * zoom;
  const dw = iw * cover, dh = ih * cover;
  const x = (w - dw) / 2 + ox * Math.max(0, (dw - w) / 2);
  const y = (h - dh) / 2 + oy * Math.max(0, (dh - h) / 2);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, x, y, dw, dh);
  return c;
}

export const kb = (bytes) => (bytes / 1024 < 1000 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(2)} MB`);

/** Rotate a canvas/image by 90° steps. */
export function rotateCanvas(src, quarter) {
  const q = ((quarter % 4) + 4) % 4;
  const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
  if (!q) return toCanvas(src, w, h);
  const c = makeCanvas(q % 2 ? h : w, q % 2 ? w : h);
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((q * Math.PI) / 2);
  g.drawImage(src, -w / 2, -h / 2, w, h);
  return c;
}

/**
 * Clean up a camera shot of a paper document.
 *  'document' — evens out lighting and whitens the paper, keeps colour (stamps, photos stay visible)
 *  'bw'       — crisp black text on white
 */
export function enhanceDocument(src, mode = 'document') {
  const c = toCanvas(src, src.width, src.height);
  if (mode === 'original') return c;
  const g = c.getContext('2d');
  const { width: w, height: h } = c;
  const im = g.getImageData(0, 0, w, h);
  const d = im.data;
  const lum = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) lum[p] = 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2];
  // estimate the paper brightness everywhere (large blur) and divide it out → flat, white background
  const r = Math.max(10, (Math.min(w, h) / 18) | 0);
  const bg = boxBlur(boxBlur(lum, w, h, r), w, h, r);
  // paper level = 90th percentile brightness; never treat areas much darker than the paper as "shadow",
  // so large dark regions (photos, shirts, stamps) stay dark instead of being washed out
  const hist = new Uint32Array(256);
  for (let p = 0; p < w * h; p++) hist[Math.min(255, lum[p] | 0)]++;
  let acc = 0, paper = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= w * h * 0.9) { paper = v; break; } }
  const floor = Math.max(60, paper * 0.72);
  for (let p = 0; p < w * h; p++) if (bg[p] < floor) bg[p] = floor;
  for (let p = 0; p < w * h; p++) {
    const k = 255 / Math.max(40, bg[p]);
    const i = p * 4;
    if (mode === 'bw') {
      const v = lum[p] * k;
      const o = v > 205 ? 255 : v < 120 ? 0 : (v - 120) * 3;
      d[i] = d[i + 1] = d[i + 2] = o;
    } else {
      for (let ch = 0; ch < 3; ch++) {
        let v = d[i + ch] * k;
        v = (v - 30) * 1.18;                 // a little more contrast
        if (v > 232) v = 255;                // clean white paper
        d[i + ch] = Math.max(0, Math.min(255, v));
      }
    }
  }
  g.putImageData(im, 0, 0);
  return c;
}
