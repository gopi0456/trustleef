// Turn a signature box from "Signature Not Verified" + yellow "?" into "Signature valid" + green tick,
// the way Adobe Reader shows a validated signature — without touching anything else in the box.
//
// Signature appearances made by iText / Adobe (used by UIDAI, e-District, DigiLocker…) are layered:
//   FRM → n0 background · n1 validity graphic ("?") · n2 signer text · n3 blank · n4 status text ("Signature Not Verified")
// We replace only n1 (with a tick, drawn before n2 so it sits behind the text) and n4 (title text),
// by appending an incremental update to a *copy* of the PDF. The copy is only used for rendering.
import { makeDecrypter, isEncrypted } from './pdfcrypt.js';

const latin1 = new TextDecoder('latin1');
const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const concat = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};

async function inflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Locate the latest uncompressed definition of object `num gen` and return its dict text and raw stream bytes. */
function readStreamObject(bytes, text, num, gen) {
  const re = new RegExp(`(?:^|[\\s>])${num}\\s+${gen}\\s+obj\\b`, 'g');
  let m, last = null;
  while ((m = re.exec(text))) last = m;
  if (!last) return null; // object lives in an object stream — not handled
  const start = last.index + last[0].length;
  const sIdx = text.indexOf('stream', start);
  const endobj = text.indexOf('endobj', start);
  if (sIdx < 0 || (endobj >= 0 && endobj < sIdx)) return null;
  const dict = text.slice(start, sIdx).trim();
  let dataStart = sIdx + 6;
  if (text[dataStart] === '\r') dataStart++;
  if (text[dataStart] === '\n') dataStart++;
  let len = null;
  const lm = dict.match(/\/Length\s+(\d+)(\s+(\d+)\s+R)?/);
  if (lm && !lm[2]) len = +lm[1];
  else if (lm) {
    const ref = text.match(new RegExp(`(?:^|\\s)${lm[1]}\\s+${lm[3]}\\s+obj\\s*(\\d+)`));
    if (ref) len = +ref[1];
  }
  if (len == null || text.slice(dataStart + len, dataStart + len + 12).indexOf('endstream') < 0) {
    let e = text.indexOf('endstream', dataStart);
    if (text[e - 1] === '\n') e--;
    if (text[e - 1] === '\r') e--;
    len = e - dataStart;
  }
  return { dict, data: bytes.subarray(dataStart, dataStart + len) };
}

function cleanDict(dict, length) {
  let d = dict
    .replace(/\/Length\s+\d+(\s+\d+\s+R)?/, '')
    .replace(/\/Filter\s*(\/\w+|\[[^\]]*\])/, '')
    .replace(/\/DecodeParms\s*(<<(?:[^<>]|<<[^<>]*>>)*>>|\[[^\]]*\]|null)/, '');
  return d.replace(/^<</, `<< /Length ${length} `);
}

const lastRef = (text, key) => [...text.matchAll(new RegExp(`/${key}\\s+(\\d+)\\s+(\\d+)\\s+R`, 'g'))].map((m) => [+m[1], +m[2]]);

/** Green Adobe-style tick (with black shadow and outline) filling the n1 layer's box. */
function tickContent(bbox) {
  const [x0, y0, x1, y1] = bbox;
  const bw = x1 - x0, bh = y1 - y0;
  const H = Math.min(bh, bw / 0.95) * 0.92, W = H * 0.95;
  const left = x0 + (bw - W) / 2, top = y0 + (bh - H) / 2; // PDF y grows upwards
  const shape = [[0, 0.6], [0.14, 0.46], [0.36, 0.69], [0.85, 0], [1, 0.12], [0.37, 0.99]];
  const path = (dx, dy) => shape.map(([px, py], i) =>
    `${(left + px * W + dx).toFixed(2)} ${(top + (1 - py) * H + dy).toFixed(2)} ${i ? 'l' : 'm'}`).join('\n') + '\nh';
  const off = H * 0.045;
  return `q\n0 0 0 rg\n${path(off, -off)}\nf\nQ\nq\n0.133 0.639 0.227 rg\n0.04 0.165 0.04 RG\n${(H * 0.022).toFixed(2)} w\n0 j\n${path(0, 0)}\nB\nQ\n`;
}

const STATUS = /\((?:Signature\s+Not\s+Verified|Signature\s+not\s+verified|Validity\s+Unknown|Signature\s+Validity\s+Unknown)\)/;

/**
 * Returns patched PDF bytes, or null when the signature box isn't a layered appearance we can edit
 * (the caller then falls back to painting over the box).
 */
export async function patchSignatureAppearance(bytes, password, { tick = false } = {}) {
  const text = latin1.decode(bytes);
  let dec = null;
  if (isEncrypted(text)) {
    try { dec = await makeDecrypter(text, password ?? ''); } catch { return null; }
  }
  const n1s = lastRef(text, 'n1'), n4s = lastRef(text, 'n4');
  if (!n1s.length || !n4s.length) return null;

  const updates = [];
  const load = async (num, gen) => {
    const o = readStreamObject(bytes, text, num, gen);
    if (!o) return null;
    let data = o.data;
    if (dec) data = await dec.decrypt(num, gen, data);
    if (/\/FlateDecode/.test(o.dict)) data = await inflate(data);
    return { dict: o.dict, content: latin1.decode(data) };
  };

  for (const [num, gen] of n4s) {
    const o = await load(num, gen);
    if (!o) return null;
    if (!STATUS.test(o.content)) continue;
    updates.push({ num, gen, dict: o.dict, content: o.content.replace(STATUS, '(Signature valid)') });
  }
  if (!updates.length) return null;
  for (const [num, gen] of n1s) {
    const o = await load(num, gen);
    if (!o) return null;
    const bb = o.dict.match(/\/BBox\s*\[\s*([-\d.\s]+)\]/);
    const bbox = bb ? bb[1].trim().split(/\s+/).map(Number) : [0, 0, 100, 100];
    // By default the "?" layer is emptied; the tick is then painted centred on the text by the renderer.
    updates.push({ num, gen, dict: o.dict, content: tick ? tickContent(bbox) : '% blank\n' });
  }

  // ---- incremental update ----
  const parts = [bytes, enc('\n')];
  let offset = bytes.length + 1;
  const xref = [];
  for (const u of updates) {
    let data = enc(u.content);
    if (dec) data = await dec.encrypt(u.num, u.gen, data);
    const head = enc(`${u.num} ${u.gen} obj\n${cleanDict(u.dict, data.length)}\nstream\n`);
    const tail = enc('\nendstream\nendobj\n');
    xref.push({ num: u.num, gen: u.gen, off: offset });
    parts.push(head, data, tail);
    offset += head.length + data.length + tail.length;
  }
  const size = Math.max(...[...text.matchAll(/\/Size\s+(\d+)/g)].map((m) => +m[1]), ...updates.map((u) => u.num + 1));
  const root = lastRef(text, 'Root').pop();
  const encrypt = lastRef(text, 'Encrypt').pop();
  const info = lastRef(text, 'Info').pop();
  const id = [...text.matchAll(/\/ID\s*\[[^\]]*\]/g)].pop();
  const prev = [...text.matchAll(/startxref\s+(\d+)/g)].pop();
  let xr = 'xref\n';
  for (const e of xref.sort((a, b) => a.num - b.num)) xr += `${e.num} 1\n${String(e.off).padStart(10, '0')} ${String(e.gen).padStart(5, '0')} n\r\n`;
  xr += `trailer\n<< /Size ${size} /Root ${root[0]} ${root[1]} R${prev ? ` /Prev ${prev[1]}` : ''}${encrypt ? ` /Encrypt ${encrypt[0]} ${encrypt[1]} R` : ''}${info ? ` /Info ${info[0]} ${info[1]} R` : ''}${id ? ' ' + id[0] : ''} >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(enc(xr));
  return concat(...parts);
}
