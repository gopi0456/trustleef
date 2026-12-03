// Builds a sharp (vector) "verified display copy" of a signed PDF — the original pages, unchanged and at
// full quality, with:
//   • encryption removed (the copy opens without the password),
//   • the signature turned into a static stamp (so no viewer re-evaluates it),
//   • inside the signature box: "Signature Not Verified" → "Signature valid" (serif), the yellow "?" removed,
//     and an Adobe-style green tick drawn on top of the signer text.
// Everything else in the box (signer name, date, fonts, positions) is left exactly as it was.
import { makeDecrypter, isEncrypted } from './pdfcrypt.js';

const latin1 = new TextDecoder('latin1');
const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const concat = (arrs) => {
  const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};
const hex = (b) => '<' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') + '>';

async function inflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ------------------------------------------------------------------ parsing */

/** Sequentially scan the file for `N G obj … endobj`, skipping stream data. Later definitions win. */
function scanObjects(bytes, text) {
  const objs = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(text))) {
    const num = +m[1], gen = +m[2];
    const start = m.index + m[0].length;
    const endobj = text.indexOf('endobj', start);
    let sIdx = text.indexOf('stream', start);
    // the "stream" keyword must follow the dictionary's closing >>
    if (sIdx >= 0 && (endobj < 0 || sIdx < endobj) && /^>>\s*$/.test(text.slice(Math.max(start, sIdx - 40), sIdx).replace(/^[\s\S]*>>/, '>>'))) {
      const dict = text.slice(start, sIdx).trim();
      let ds = sIdx + 6;
      if (text[ds] === '\r') ds++;
      if (text[ds] === '\n') ds++;
      const lm = dict.match(/\/Length\s+(\d+)(\s+(\d+)\s+R)?/);
      let len = lm && !lm[2] ? +lm[1] : null;
      if (len == null || text.slice(ds + len, ds + len + 16).indexOf('endstream') < 0) {
        let e = text.indexOf('endstream', ds);
        let t = e;
        if (text[t - 1] === '\n') t--;
        if (text[t - 1] === '\r') t--;
        len = t - ds;
      }
      const after = text.indexOf('endobj', ds + len);
      objs.set(num, { num, gen, dict, data: bytes.subarray(ds, ds + len), top: true });
      re.lastIndex = after > 0 ? after + 6 : ds + len;
    } else {
      const end = endobj < 0 ? text.length : endobj;
      objs.set(num, { num, gen, body: text.slice(start, end).trim(), top: true });
      re.lastIndex = end + 6;
    }
  }
  return objs;
}

/** Call `fn(bytes)` for every string token (literal or hex) in a dict/array body; returns new body text. */
async function mapStrings(body, fn) {
  let out = '';
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '%') { const e = body.indexOf('\n', i); out += body.slice(i, e < 0 ? body.length : e); i = e < 0 ? body.length : e; continue; }
    if (ch === '(') {
      let depth = 0, j = i;
      const raw = [];
      for (; j < body.length; j++) {
        const c = body[j];
        if (c === '\\') {
          const n = body[++j];
          const esc = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
          if (n in esc) raw.push(esc[n]);
          else if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(body[j + 1])) o += body[++j]; raw.push(parseInt(o, 8) & 255); }
          else if (n === '\r') { if (body[j + 1] === '\n') j++; }
          else if (n !== '\n') raw.push(n.charCodeAt(0) & 255);
          continue;
        }
        if (c === '(') { if (depth++ > 0) raw.push(40); continue; }
        if (c === ')') { if (--depth === 0) break; raw.push(41); continue; }
        raw.push(c.charCodeAt(0) & 255);
      }
      out += hex(await fn(Uint8Array.from(raw)));
      i = j + 1;
      continue;
    }
    if (ch === '<' && body[i + 1] !== '<') {
      const j = body.indexOf('>', i);
      const h = body.slice(i + 1, j).replace(/\s+/g, '');
      const b = new Uint8Array(Math.ceil(h.length / 2));
      for (let k = 0; k < b.length; k++) b[k] = parseInt((h.substr(k * 2, 2) + '0').slice(0, 2), 16);
      out += hex(await fn(b));
      i = j + 1;
      continue;
    }
    if (ch === '<' && body[i + 1] === '<') { out += '<<'; i += 2; continue; }
    out += ch; i++;
  }
  return out;
}

const refIn = (s, key) => { const m = s && s.match(new RegExp(`/${key}\\s+(\\d+)\\s+(\\d+)\\s+R`)); return m ? +m[1] : null; };
const dictOf = (o) => (o ? (o.dict ?? o.body ?? '') : '');

async function streamContent(o) {
  if (!o || !o.data) return null;
  let d = o.data;
  if (/\/FlateDecode/.test(o.dict)) d = await inflate(d);
  else if (/\/Filter/.test(o.dict)) return null; // other filters: leave alone
  return latin1.decode(d);
}

function setStream(o, content) {
  o.data = enc(content);
  o.dict = o.dict
    .replace(/\/Filter\s*(\/\w+|\[[^\]]*\])/, '')
    .replace(/\/DecodeParms\s*(<<(?:[^<>]|<<[^<>]*>>)*>>|\[[^\]]*\]|null)/, '');
}

/* ------------------------------------------------------------------ content-stream geometry */

// Helvetica advance widths (1/1000 em) for ASCII 32–126 — good enough to find where text sits.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
  667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556,
  333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const strWidth = (bytes) => bytes.reduce((s, c) => s + (c >= 32 && c <= 126 ? HELV[c - 32] : 556), 0);

function tokenize(src) {
  const toks = [];
  const re = /\s*(%[^\n]*|\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<<|>>|<[0-9A-Fa-f\s]*>|\[|\]|\/[^\s/<>\[\]()%{}]*|[-+]?(?:\d+\.?\d*|\.\d+)|[A-Za-z'"*]+[A-Za-z0-9*]*)/gy;
  let m;
  while ((m = re.exec(src)) && m[0].length) { if (!m[1].startsWith('%')) toks.push(m[1]); }
  return toks;
}
const strBytes = (t) => (t.startsWith('(') ? enc(t.slice(1, -1).replace(/\\([()\\])/g, '$1')) : enc(t.slice(1, -1).replace(/\s/g, '').replace(/../g, (h) => String.fromCharCode(parseInt(h, 16)))));

/** Bounding box [x0,y0,x1,y1] of the text drawn by a content stream (in its own coordinate space). */
function textBox(content) { return textLayout(content).box; }

/** Text runs (baseline position, size, string) and overall box drawn by a content stream. */
function textLayout(content) {
  const runs = [];
  const t = tokenize(content);
  const st = [];
  let ctm = [1, 0, 0, 1, 0, 0], fs = 12, tl = 0, lx = 0, ly = 0, x = 0, y = 0;
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  const pt = (px, py) => [ctm[0] * px + ctm[2] * py + ctm[4], ctm[1] * px + ctm[3] * py + ctm[5]];
  const add = (w, bytes) => {
    const [bx, by] = pt(x, y);
    runs.push({ x: bx, y: by, fs: fs * Math.hypot(ctm[2], ctm[3]), str: bytes ? latin1.decode(bytes) : '' });
    for (const [px, py] of [[x, y - fs * 0.21], [x + w, y + fs * 0.72]]) {
      const [X, Y] = pt(px, py);
      box[0] = Math.min(box[0], X); box[1] = Math.min(box[1], Y); box[2] = Math.max(box[2], X); box[3] = Math.max(box[3], Y);
    }
    x += w;
  };
  const ops = [];
  for (const tok of t) {
    if (/^[A-Za-z'"*]/.test(tok)) {
      const a = ops.splice(0);
      const n = (i) => +a[i];
      switch (tok) {
        case 'q': st.push(ctm.slice()); break;
        case 'Q': ctm = st.pop() || [1, 0, 0, 1, 0, 0]; break;
        case 'cm': ctm = mul(a.slice(0, 6).map(Number), ctm); break;
        case 'BT': lx = ly = x = y = 0; break;
        case 'Tf': fs = Math.abs(n(1)) || fs; break;
        case 'TL': tl = n(0); break;
        case 'Td': lx += n(0); ly += n(1); x = lx; y = ly; break;
        case 'TD': tl = -n(1); lx += n(0); ly += n(1); x = lx; y = ly; break;
        case 'Tm': lx = x = n(4); ly = y = n(5); break;
        case 'T*': ly -= tl; x = lx; y = ly; break;
        case 'Tj': { const b = strBytes(a[0]); add(strWidth(b) * fs / 1000, b); break; }
        case "'": { ly -= tl; x = lx; y = ly; const b = strBytes(a[0]); add(strWidth(b) * fs / 1000, b); break; }
        case '"': { ly -= tl; x = lx; y = ly; const b = strBytes(a[2]); add(strWidth(b) * fs / 1000, b); break; }
        case 'TJ': {
          let w = 0, txt = [];
          for (const e of a) {
            if (e === '[' || e === ']') continue;
            if (/^[(<]/.test(e)) { const b = strBytes(e); txt.push(...b); w += strWidth(b) * fs / 1000; } else w -= (+e) * fs / 1000;
          }
          add(w, Uint8Array.from(txt));
          break;
        }
        default: break;
      }
    } else ops.push(tok);
  }
  return { runs, box: box[0] === Infinity ? null : box };
}

/* ------------------------------------------------------------------ matrices */
// PDF matrices [a b c d e f]; mul6(A, B) = A then B.
function mul6(A, B) {
  return [A[0] * B[0] + A[1] * B[2], A[0] * B[1] + A[1] * B[3], A[2] * B[0] + A[3] * B[2], A[2] * B[1] + A[3] * B[3], A[4] * B[0] + A[5] * B[2] + B[4], A[4] * B[1] + A[5] * B[3] + B[5]];
}
function inv6([a, b, c, d, e, f]) {
  const det = a * d - b * c;
  if (!det) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/* ------------------------------------------------------------------ drawing */

// Adobe "signature valid" check mark, traced from a validated e-Aadhaar (y down, unit box).
const TICK = [[0.104, 0.495], [0.371, 0.805], [0.865, 0], [1, 0.105], [0.375, 1], [0, 0.637]];

/** PDF operators drawing the tick (shadow, green body, thin outline) with its top-left at (left, top), y up. */
export function tickOps(left, top, W, H) {
  const path = (dx, dy) => TICK.map(([px, py], i) => `${(left + px * W + dx).toFixed(2)} ${(top - py * H - dy).toFixed(2)} ${i ? 'l' : 'm'}`).join(' ') + ' h';
  return `q 0 0 0 rg ${path(W * 0.042, H * 0.063)} f Q q 0.071 0.702 0.263 rg 0 0 0 RG ${(H * 0.008).toFixed(3)} w 0 j ${path(0, 0)} B Q`;
}

/** Where SignValid/Adobe put the tick, relative to the signer-text block (n2). */
function tickForBlock([x0, y0, x1, y1]) {
  const hb = y1 - y0, wb = x1 - x0;
  const H = Math.min(hb * 1.27, wb * 0.47), W = H * 0.98;
  return { left: x0 + wb * 0.525 - W / 2, top: y1 + H * 0.31, W, H };
}

const STATUS = /\((?:Signature\s+Not\s+Verified|Signature\s+not\s+verified|Validity\s+Unknown|Signature\s+Validity\s+Unknown)\)/;
const SERIF = '/TLSerif << /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>';

function addFont(objs, o) {
  const d = dictOf(o);
  const res = refIn(d, 'Resources');
  if (res != null) return addFont(objs, objs.get(res));
  if (/\/Font\s*<</.test(d)) { const k = o.dict != null ? 'dict' : 'body'; o[k] = d.replace(/\/Font\s*<</, `/Font << ${SERIF} `); return true; }
  const fref = refIn(d, 'Font');
  if (fref != null) { const f = objs.get(fref); if (f) { const k = f.dict != null ? 'dict' : 'body'; f[k] = dictOf(f).replace(/^<</, `<< ${SERIF} `); return true; } }
  if (/\/Resources\s*<</.test(d)) { const k = o.dict != null ? 'dict' : 'body'; o[k] = d.replace(/\/Resources\s*<</, `/Resources << /Font << ${SERIF} >> `); return true; }
  return false;
}

/** Edit a layered (iText/Adobe) appearance: FRM → n1 "?", n2 text, n4 status. Returns true when done. */
async function editLayered(objs, apNum) {
  const ap = objs.get(apNum);
  const frmNum = refIn(dictOf(ap), 'FRM');
  const frm = objs.get(frmNum);
  if (!frm || !frm.data) return false;
  const fd = dictOf(frm);
  const n1 = objs.get(refIn(fd, 'n1')), n2 = objs.get(refIn(fd, 'n2')), n4 = objs.get(refIn(fd, 'n4'));
  if (!n1 || !n4) return false;
  const c4 = await streamContent(n4);
  if (c4 == null || !STATUS.test(c4)) return false;
  // title: serif "Signature valid", sized to ~89% of the original status line's width (as SignValid/Adobe show it)
  const orig = c4.match(STATUS)[0];
  let t4 = c4.replace(STATUS, '(Signature valid)');
  if (addFont(objs, n4)) {
    const TIMES_SIG_VALID = 6083; // Times-Roman width of "Signature valid" (1/1000 em)
    const factor = (0.89 * strWidth(enc(orig.slice(1, -1)))) / TIMES_SIG_VALID;
    t4 = t4.replace(/\/[^\s/]+\s+([\d.]+)\s+Tf(?=[\s\S]*?\(Signature valid\))/, (_, size) => `/TLSerif ${(+size * factor).toFixed(2)} Tf`);
  }
  setStream(n4, t4);
  // remove the "?"
  setStream(n1, '% validity graphic removed\n');
  // Tick behind the text (inserted before the n2 text layer), placed like SignValid/Adobe:
  // its right arm starts where "Signature" ends and "valid" begins; it runs down to the Date line.
  const frmContent = (await streamContent(frm)) || '';
  const mat = (name) => {
    const m = frmContent.match(new RegExp(`((?:[-\\d.]+\\s+){6})cm\\s*/${name}\\s+Do`));
    return m ? m[1].trim().split(/\s+/).map(Number) : [1, 0, 0, 1, 0, 0];
  };
  const apply = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f];
  const scaleOf = (m) => Math.hypot(m[2], m[3]) || 1;
  const L4 = textLayout(t4), m4 = mat('n4');
  const title = L4.runs.find((r) => r.str.includes('Signature valid'));
  const c2 = n2 ? await streamContent(n2) : null;
  const L2 = c2 ? textLayout(c2) : { runs: [], box: null };
  const m2 = mat('n2');
  let tickPdf;
  if (title && L2.runs.length) {
    const fs1 = title.fs * scaleOf(m4);
    const [tx, ty] = apply(m4, title.x + (4083 * title.fs) / 1000, title.y); // x where "valid" starts (Times widths)
    const dateRun = [...L2.runs].reverse().find((r) => /Date/i.test(r.str)) || L2.runs[Math.max(0, L2.runs.length - 2)];
    const fs2 = dateRun.fs * scaleOf(m2);
    const [, dy] = apply(m2, dateRun.x, dateRun.y);
    const top = ty + fs1 * 0.3, bottom = dy - fs2 * 0.15;
    const H = Math.max(fs1, top - bottom), W = H * 0.98;
    tickPdf = tickOps(tx + fs1 * 0.12 - 0.93 * W, top, W, H);
  } else {
    let box = L2.box;
    if (box) { const [X0, Y0] = apply(m2, box[0], box[1]); const [X1, Y1] = apply(m2, box[2], box[3]); box = [Math.min(X0, X1), Math.min(Y0, Y1), Math.max(X0, X1), Math.max(Y0, Y1)]; }
    if (!box) {
      const bb = fd.match(/\/BBox\s*\[\s*([-\d.\s]+)\]/);
      const [bx0, by0, bx1, by1] = bb ? bb[1].trim().split(/\s+/).map(Number) : [0, 0, 100, 50];
      box = [bx0, by0, bx1, by0 + (by1 - by0) * 0.75];
    }
    const tk = tickForBlock(box);
    tickPdf = tickOps(tk.left, tk.top, tk.W, tk.H);
  }
  // Draw the tick INSIDE the "?" layer (n1). The original "?" sits underneath the text in every
  // layered appearance, so the tick inherits exactly the same stacking: all text stays on top.
  const n1Num = refIn(fd, 'n1');
  const cm1 = mat('n1');
  const mx = (dictOf(n1).match(/\/Matrix\s*\[\s*([-\d.\s]+)\]/) || [])[1];
  const M1 = mx ? mul6(mx.trim().split(/\s+/).map(Number), cm1) : cm1; // n1 space -> FRM space
  const inv = inv6(M1);
  if (inv && n1Num != null) {
    n1.dict = n1.dict.replace(/\/BBox\s*\[[^\]]*\]/, '/BBox [-100000 -100000 100000 100000]');
    setStream(n1, `q ${inv.map((v) => +v.toFixed(6)).join(' ')} cm ${tickPdf} Q\n`);
  } else {
    // fallback: insert just before the signer text in FRM
    const n2Draw = frmContent.search(/q\s+(?:[-\d.]+\s+){6}cm\s*\/n2\s+Do/);
    const insertAt = n2Draw >= 0 ? n2Draw : frmContent.search(/\/n2\s+Do/);
    setStream(frm, insertAt >= 0 ? `${frmContent.slice(0, insertAt)}q ${tickPdf} Q\n${frmContent.slice(insertAt)}` : `${frmContent}\nq ${tickPdf} Q\n`);
  }
  return true;
}

/** Replace a flat appearance with our own: white box, serif title, signer text, tick on top. */
function flatAppearance(objs, widget, info, nextNum) {
  const r = dictOf(widget).match(/\/Rect\s*\[\s*([-\d.\s]+)\]/);
  if (!r) return null;
  const [x0, y0, x1, y1] = r[1].trim().split(/\s+/).map(Number);
  const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
  if (w < 8 || h < 8) return null;
  const esc = (s) => s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?');
  const lines = [`Digitally signed by ${info.signer}`, ...(info.date ? [`Date: ${info.date}`] : [])];
  // fit text
  let fs2 = h / 7;
  const wrap = (s, max) => { const out = []; let cur = ''; for (const word of s.split(' ')) { const t = cur ? cur + ' ' + word : word; if (strWidth(enc(t)) * fs2 / 1000 > max && cur) { out.push(cur); cur = word; } else cur = t; } if (cur) out.push(cur); return out; };
  let wrapped;
  for (;;) { wrapped = lines.flatMap((l) => wrap(l, w * 0.9)); if (fs2 * 1.6 * 1.3 + wrapped.length * fs2 * 1.2 <= h * 0.92 || fs2 < 4) break; fs2 *= 0.93; }
  const fs1 = fs2 * 1.6;
  let y = h - (h - (fs1 * 1.3 + wrapped.length * fs2 * 1.2)) / 2 - fs1;
  const x0t = w * 0.04, titleY = y;
  let text = `BT 0 g /TLSerif ${fs1.toFixed(2)} Tf ${x0t.toFixed(2)} ${y.toFixed(2)} Td (Signature valid) Tj ET`;
  y -= fs1 * 0.3;
  const ys = [];
  for (const l of wrapped) { y -= fs2 * 1.2; ys.push(y); text += ` BT 0 g /TLHelv ${fs2.toFixed(2)} Tf ${x0t.toFixed(2)} ${y.toFixed(2)} Td (${esc(l)}) Tj ET`; }
  const dateY = wrapped.findIndex((l) => l.startsWith('Date')) >= 0 ? ys[wrapped.findIndex((l) => l.startsWith('Date'))] : ys[ys.length - 1];
  const top = titleY + fs1 * 0.3, H = Math.max(fs1, top - (dateY - fs2 * 0.15)), W = H * 0.98;
  const tx = x0t + (4083 * fs1) / 1000;
  // white box, then the tick, then the text on top
  const ops = `q 1 g 0 0 ${w} ${h} re f Q q ${tickOps(tx + fs1 * 0.12 - 0.93 * W, top, W, H)} Q ${text}`;
  objs.set(nextNum, {
    num: nextNum, gen: 0, top: true, data: enc(ops),
    dict: `<< /Type /XObject /Subtype /Form /BBox [0 0 ${w} ${h}] /Resources << /Font << ${SERIF} /TLHelv << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> >> >> >>`,
  });
  return nextNum;
}

/* ------------------------------------------------------------------ main */

/**
 * @returns {Promise<{bytes: Uint8Array, painted: number}>}
 */
export async function buildVerifiedCopy(bytes, { password, info, meta }) {
  const text = latin1.decode(bytes);
  let dec = null;
  if (isEncrypted(text)) dec = await makeDecrypter(text, password ?? '');
  const encNum = refIn([...text.matchAll(/\/Encrypt\s+\d+\s+\d+\s+R/g)].map((m) => m[0]).pop() || '', 'Encrypt');
  const objs = scanObjects(bytes, text);

  // 1. decrypt top-level objects (strings + stream data)
  for (const o of objs.values()) {
    if (o.num === encNum) continue;
    const d = dictOf(o);
    if (/\/Type\s*\/XRef/.test(d)) continue;
    if (dec) {
      const isSig = /\/ByteRange/.test(d);
      const fn = (b) => dec.decrypt(o.num, o.gen, b);
      if (!isSig) {
        if (o.body != null) o.body = await mapStrings(o.body, fn);
        else o.dict = await mapStrings(o.dict, fn);
      }
      const plainMeta = /\/Type\s*\/Metadata/.test(d) && /\/EncryptMetadata\s+false/.test(text);
      if (o.data && !/\/Crypt\b/.test(d) && !plainMeta) o.data = await dec.decrypt(o.num, o.gen, o.data);
    }
  }
  // 2. unpack object streams (their objects are not individually encrypted)
  for (const o of [...objs.values()]) {
    if (!/\/Type\s*\/ObjStm/.test(dictOf(o)) || !o.data) continue;
    const content = await streamContent(o);
    if (content == null) continue;
    const n = +(o.dict.match(/\/N\s+(\d+)/) || [])[1];
    const first = +(o.dict.match(/\/First\s+(\d+)/) || [])[1];
    const head = content.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) {
      const num = head[i * 2], off = first + head[i * 2 + 1];
      const end = i + 1 < n ? first + head[i * 2 + 3] : content.length;
      if (!objs.has(num) || !objs.get(num).top || objs.get(num).fromStm) objs.set(num, { num, gen: 0, body: content.slice(off, end).trim(), top: true, fromStm: true });
    }
  }
  for (const [k, o] of [...objs]) {
    const d = dictOf(o);
    if (k === encNum || /\/Type\s*\/(XRef|ObjStm)/.test(d)) objs.delete(k);
  }

  // 3. signature fields → static stamps; edit their appearance
  let next = Math.max(...objs.keys()) + 1;
  let painted = 0;
  for (const o of [...objs.values()]) {
    const d = dictOf(o);
    if (!/\/Subtype\s*\/Widget/.test(d)) continue;
    const parent = objs.get(refIn(d, 'Parent'));
    const isSig = /\/FT\s*\/Sig/.test(d) || (parent && /\/FT\s*\/Sig/.test(dictOf(parent)));
    if (!isSig) continue;
    const sigRef = refIn(d, 'V') ?? refIn(dictOf(parent), 'V');
    const signed = sigRef != null;
    let nd = d.replace(/\/Subtype\s*\/Widget/, '/Subtype /Stamp')
      .replace(/\/FT\s*\/Sig/, '').replace(/\/V\s+\d+\s+\d+\s+R/, '').replace(/\/Parent\s+\d+\s+\d+\s+R/, '')
      .replace(/\/Lock\s+\d+\s+\d+\s+R/, '').replace(/\/SV\s+\d+\s+\d+\s+R/, '');
    if (signed) {
      const apN = (nd.match(/\/AP\s*<<[^>]*?\/N\s+(\d+)\s+\d+\s+R/) || [])[1];
      let done = false;
      if (apN) { try { done = await editLayered(objs, +apN); } catch { done = false; } }
      if (!done && info) {
        const num = flatAppearance(objs, { dict: nd }, info, next);
        if (num) { next++; nd = nd.replace(/\/AP\s*<<(?:[^<>]|<<[^<>]*>>)*>>/, '').replace(/^<</, `<< /AP << /N ${num} 0 R >> `); done = true; }
      }
      if (done) painted++;
    }
    if (o.body != null) o.body = nd; else o.dict = nd;
  }
  // drop the signature form / permissions from the catalog
  const rootNum = refIn([...text.matchAll(/\/Root\s+\d+\s+\d+\s+R/g)].map((m) => m[0]).pop() || '', 'Root');
  const root = objs.get(rootNum);
  if (root) {
    const k = root.body != null ? 'body' : 'dict';
    root[k] = root[k].replace(/\/AcroForm\s+\d+\s+\d+\s+R/, '').replace(/\/AcroForm\s*<<(?:[^<>]|<<(?:[^<>]|<<[^<>]*>>)*>>)*>>/, '')
      .replace(/\/Perms\s*(<<[^>]*>>|\d+\s+\d+\s+R)/, '');
  }

  // 4. document info
  const infoNum = next++;
  const ps = (s) => '(' + String(s).replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?') + ')';
  objs.set(infoNum, { num: infoNum, gen: 0, top: true, body: `<< /Title ${ps(meta.title)} /Subject ${ps(meta.subject)} /Keywords ${ps(meta.keywords)} /Producer (TrustLeaf) /Creator (TrustLeaf verifier) >>` });

  // 5. write a fresh, unencrypted PDF
  const parts = [enc('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
  let off = parts[0].length;
  const offsets = new Map();
  for (const num of [...objs.keys()].sort((a, b) => a - b)) {
    const o = objs.get(num);
    offsets.set(num, off);
    let chunk;
    if (o.data) {
      const dict = o.dict.replace(/\/Length\s+\d+(\s+\d+\s+R)?/, '').replace(/^<</, `<< /Length ${o.data.length} `);
      chunk = [enc(`${num} ${o.gen} obj\n${dict}\nstream\n`), o.data, enc('\nendstream\nendobj\n')];
    } else chunk = [enc(`${num} ${o.gen} obj\n${o.body}\nendobj\n`)];
    for (const c of chunk) { parts.push(c); off += c.length; }
  }
  const size = Math.max(...objs.keys()) + 1;
  let xref = `xref\n0 ${size}\n0000000000 65535 f\r\n`;
  for (let i = 1; i < size; i++) xref += offsets.has(i) ? `${String(offsets.get(i)).padStart(10, '0')} ${String(objs.get(i).gen).padStart(5, '0')} n\r\n` : '0000000000 00000 f\r\n';
  const id = [...text.matchAll(/\/ID\s*\[[^\]]*\]/g)].pop();
  xref += `trailer\n<< /Size ${size} /Root ${rootNum} ${root ? root.gen : 0} R /Info ${infoNum} 0 R${id ? ' ' + id[0] : ''} >>\nstartxref\n${off}\n%%EOF\n`;
  parts.push(enc(xref));
  return { bytes: concat(parts), painted };
}
