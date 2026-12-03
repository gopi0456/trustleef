// PDF Standard Security Handler (RC4 / AES-128 / AES-256) — just enough to decrypt the strings in a
// signature dictionary (/M signing date, /Name, /Reason, /Location) of password-protected PDFs such as e-Aadhaar.
import { hexToBytes } from './asn1.js';

const subtle = globalThis.crypto.subtle;
const latin1 = new TextDecoder('latin1');
const PAD = Uint8Array.from([0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a]);

const concat = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};

/* ---------- MD5 (not provided by WebCrypto) ---------- */
const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
export function md5(msg) {
  const len = msg.length;
  const total = ((len + 8) >> 6) + 1 << 6;
  const buf = new Uint8Array(total);
  buf.set(msg); buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, (len * 8) >>> 0, true);
  dv.setUint32(total - 4, Math.floor(len / 0x20000000), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < total; off += 64) {
    const M = Array.from({ length: 16 }, (_, i) => dv.getUint32(off + i * 4, true));
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((v, i) => ov.setUint32(i * 4, v, true));
  return out;
}

function rc4(key, data) {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const out = new Uint8Array(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]];
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

async function aesKey(raw, usage) { return subtle.importKey('raw', raw, 'AES-CBC', false, [usage]); }

async function aesDecrypt(key, iv, data, padded = true) {
  const k = await aesKey(key, padded ? 'decrypt' : 'encrypt');
  if (padded) return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, await aesKey(key, 'decrypt'), data));
  // No-padding CBC: append a block that decrypts to valid PKCS#7 padding, then decrypt normally.
  const last = data.subarray(data.length - 16);
  const extra = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv: last }, k, new Uint8Array(16).fill(16))).subarray(0, 16);
  return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, await aesKey(key, 'decrypt'), concat(data, extra)));
}

async function aesEncryptNoPad(key, iv, data) {
  const out = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, await aesKey(key, 'encrypt'), data));
  return out.subarray(0, data.length);
}

const sha = async (alg, d) => new Uint8Array(await subtle.digest(alg, d));

/* ---------- PDF string helpers ---------- */
export function pdfStringBytes(s) {
  s = s.trim();
  if (s.startsWith('<')) return hexToBytes(s.slice(1, -1));
  const inner = s.slice(1, -1);
  const out = [];
  const esc = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch !== '\\') { out.push(inner.charCodeAt(i) & 0xff); continue; }
    const nx = inner[++i];
    if (nx in esc) out.push(esc[nx]);
    else if (/[0-7]/.test(nx)) {
      let o = nx;
      while (o.length < 3 && /[0-7]/.test(inner[i + 1])) o += inner[++i];
      out.push(parseInt(o, 8) & 0xff);
    } else if (nx === '\r' || nx === '\n') { if (nx === '\r' && inner[i + 1] === '\n') i++; }
    else if (nx !== undefined) out.push(nx.charCodeAt(0) & 0xff);
  }
  return Uint8Array.from(out);
}

function readString(dict, key) {
  const m = dict.match(new RegExp(`/${key}\\s*(\\((?:\\\\[\\s\\S]|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]*>)`));
  return m ? pdfStringBytes(m[1]) : null;
}
const readNum = (dict, key) => { const m = dict.match(new RegExp(`/${key}\\s+(-?\\d+)`)); return m ? +m[1] : null; };

function encryptDict(text) {
  const ref = [...text.matchAll(/\/Encrypt\s+(\d+)\s+(\d+)\s+R/g)].pop();
  if (ref) {
    const i = text.indexOf(`${ref[1]} ${ref[2]} obj`);
    if (i < 0) return null;
    return text.slice(i, text.indexOf('endobj', i));
  }
  const d = text.match(/\/Encrypt\s*<<([\s\S]*?)>>\s*\/(?!Encrypt)/);
  return d ? d[1] : null;
}

/**
 * Returns a decrypter { decrypt(objNum, gen, bytes) } or null when the PDF is not encrypted.
 * Throws 'PASSWORD' when the password does not open the file.
 */
export async function makeDecrypter(text, password = '') {
  const dict = encryptDict(text);
  if (!dict) return null;
  if (!/\/Filter\s*\/Standard/.test(dict)) throw new Error('Unsupported PDF encryption');
  const V = readNum(dict, 'V') || 0, R = readNum(dict, 'R') || 2;
  const O = readString(dict, 'O'), U = readString(dict, 'U');
  const P = readNum(dict, 'P') || 0;
  const pw = new TextEncoder().encode(password).subarray(0, 127);

  if (R >= 5) {
    const UE = readString(dict, 'UE');
    const hash = R === 6 ? (p, salt, u) => hash2B(p, salt, u) : async (p, salt) => sha('SHA-256', concat(p, salt));
    const check = await hash(pw, U.subarray(32, 40), new Uint8Array(0));
    if (!U.subarray(0, 32).every((b, i) => b === check[i])) throw new Error('PASSWORD');
    const ik = await hash(pw, U.subarray(40, 48), new Uint8Array(0));
    const fileKey = await aesDecrypt(ik.subarray(0, 32), new Uint8Array(16), UE, false);
    return {
      async decrypt(_n, _g, data) {
        if (data.length < 32) return data;
        return aesDecrypt(fileKey.subarray(0, 32), data.subarray(0, 16), data.subarray(16));
      },
      async encrypt(_n, _g, data) {
        const iv = crypto.getRandomValues(new Uint8Array(16));
        return concat(iv, new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, await aesKey(fileKey.subarray(0, 32), 'encrypt'), data)));
      },
    };
  }

  // R2–R4: Algorithm 2
  const idm = [...text.matchAll(/\/ID\s*\[\s*(<[0-9A-Fa-f\s]*>|\((?:\\[\s\S]|[^\\)])*\))/g)].pop();
  const id0 = idm ? pdfStringBytes(idm[1]) : new Uint8Array(0);
  // Key length: AESV2 is always 128-bit; otherwise the top-level /Length in bits (ignore the /CF /Length in bytes).
  const lengths = [...dict.matchAll(/\/Length\s+(\d+)/g)].map((m) => +m[1]).filter((v) => v >= 40);
  const n = R === 2 ? 5 : V === 4 && /AESV2/.test(dict) ? 16 : (lengths[0] || 40) / 8;
  const pwPad = concat(pw, PAD).subarray(0, 32);
  const pBytes = new Uint8Array(4);
  new DataView(pBytes.buffer).setInt32(0, P, true);
  const encMeta = !/\/EncryptMetadata\s+false/.test(dict);
  let key = md5(concat(pwPad, O, pBytes, id0, R >= 4 && !encMeta ? Uint8Array.from([255, 255, 255, 255]) : new Uint8Array(0)));
  if (R >= 3) for (let i = 0; i < 50; i++) key = md5(key.subarray(0, n));
  key = key.subarray(0, n);
  // verify user password
  let ok;
  if (R === 2) ok = rc4(key, PAD).every((b, i) => b === U[i]);
  else {
    let x = rc4(key, md5(concat(PAD, id0)));
    for (let i = 1; i <= 19; i++) x = rc4(key.map((b) => b ^ i), x);
    ok = x.every((b, i) => b === U[i]);
  }
  if (!ok) throw new Error('PASSWORD');
  const aes = V === 4 && /AESV2/.test(dict);
  const objKeyFor = (num, gen) => md5(concat(key, Uint8Array.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255]),
    aes ? Uint8Array.from([0x73, 0x41, 0x6c, 0x54]) : new Uint8Array(0))).subarray(0, Math.min(n + 5, 16));
  return {
    async decrypt(num, gen, data) {
      const objKey = objKeyFor(num, gen);
      if (!aes) return rc4(objKey, data);
      if (data.length < 32) return data;
      return aesDecrypt(objKey, data.subarray(0, 16), data.subarray(16));
    },
    async encrypt(num, gen, data) {
      const objKey = objKeyFor(num, gen);
      if (!aes) return rc4(objKey, data);
      const iv = crypto.getRandomValues(new Uint8Array(16));
      return concat(iv, new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, await aesKey(objKey, 'encrypt'), data)));
    },
  };
}

// ISO 32000-2 Algorithm 2.B (AES-256, revision 6)
async function hash2B(pw, salt, udata) {
  let k = await sha('SHA-256', concat(pw, salt, udata));
  for (let i = 0; ; i++) {
    const unit = concat(pw, k, udata);
    const k1 = new Uint8Array(unit.length * 64);
    for (let j = 0; j < 64; j++) k1.set(unit, j * unit.length);
    const e = await aesEncryptNoPad(k.subarray(0, 16), k.subarray(16, 32), k1);
    let sum = 0;
    for (let j = 0; j < 16; j++) sum += e[j];
    k = await sha(['SHA-256', 'SHA-384', 'SHA-512'][sum % 3], e);
    if (i >= 63 && e[e.length - 1] <= i - 31) break;
  }
  return k.subarray(0, 32);
}

export const isEncrypted = (text) => /\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</.test(text);
export { latin1 };
