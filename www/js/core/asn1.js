// Minimal DER (ASN.1) parser — enough for X.509, CMS/PKCS#7, CRLs and RFC 3161 timestamps.

export function parseDER(bytes, offset = 0, end = bytes.length) {
  const start = offset;
  let tag = bytes[offset++];
  const cls = tag >> 6;
  const constructed = (tag & 0x20) !== 0;
  let tagNum = tag & 0x1f;
  if (tagNum === 0x1f) { // high tag number form
    tagNum = 0;
    let b;
    do { b = bytes[offset++]; tagNum = (tagNum << 7) | (b & 0x7f); } while (b & 0x80);
  }
  let len = bytes[offset++];
  let indefinite = false;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0) { indefinite = true; len = -1; }
    else {
      len = 0;
      for (let i = 0; i < n; i++) len = len * 256 + bytes[offset++];
    }
  }
  const headerLen = offset - start;
  const node = { tag, cls, constructed, tagNum, start, headerLen, bytes };
  if (indefinite) {
    // BER indefinite length (some signers emit this) — parse children until 00 00
    node.children = [];
    let p = offset;
    while (p < end && !(bytes[p] === 0 && bytes[p + 1] === 0)) {
      const c = parseDER(bytes, p, end);
      node.children.push(c);
      p = c.end;
    }
    node.valueStart = offset;
    node.valueEnd = p;
    node.end = p + 2;
    return node;
  }
  node.valueStart = offset;
  node.valueEnd = offset + len;
  node.end = offset + len;
  if (node.end > end + 0) throw new Error('ASN.1 length overflow');
  if (constructed) {
    node.children = [];
    let p = node.valueStart;
    while (p < node.valueEnd) {
      const c = parseDER(bytes, p, node.valueEnd);
      node.children.push(c);
      p = c.end;
    }
  }
  return node;
}

export const raw = (n) => n.bytes.subarray(n.start, n.end);
export const val = (n) => n.bytes.subarray(n.valueStart, n.valueEnd);

// Concatenated content of an OCTET STRING (handles BER constructed form)
export function octets(n) {
  if (!n.constructed) return val(n);
  const parts = n.children.map(octets);
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function oid(n) {
  const b = val(n);
  const parts = [];
  let v = 0;
  for (let i = 0; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) {
      if (parts.length === 0) {
        const first = v < 80 ? Math.floor(v / 40) : 2;
        parts.push(first, v - first * 40);
      } else parts.push(v);
      v = 0;
    }
  }
  return parts.join('.');
}

export function intHex(n) {
  let b = val(n);
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  return Array.from(b.subarray(i), (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function intNum(n) {
  const b = val(n);
  let v = 0;
  for (const x of b) v = v * 256 + x;
  return v;
}

export function time(n) {
  const s = new TextDecoder().decode(val(n));
  // UTCTime (tag 23) YYMMDDHHMMSSZ  / GeneralizedTime (tag 24) YYYYMMDDHHMMSS[.fff]Z
  let y, rest;
  if (n.tagNum === 23) {
    const yy = parseInt(s.slice(0, 2), 10);
    y = yy >= 50 ? 1900 + yy : 2000 + yy;
    rest = s.slice(2);
  } else {
    y = parseInt(s.slice(0, 4), 10);
    rest = s.slice(4);
  }
  const mo = +rest.slice(0, 2) - 1, d = +rest.slice(2, 4), h = +rest.slice(4, 6), mi = +rest.slice(6, 8);
  const sec = rest.length > 8 && /\d/.test(rest[8]) ? +rest.slice(8, 10) : 0;
  let ms = Date.UTC(y, mo, d, h, mi, sec);
  const off = rest.match(/([+-])(\d{2})(\d{2})$/);
  if (off) ms -= (off[1] === '+' ? 1 : -1) * (+off[2] * 60 + +off[3]) * 60000;
  return new Date(ms);
}

export function str(n) {
  const b = val(n);
  if (n.tagNum === 30) { // BMPString
    let s = '';
    for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
    return s;
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('latin1').decode(b); }
}

export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function toHex(b) {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function hexToBytes(h) {
  h = h.replace(/[^0-9a-fA-F]/g, '');
  if (h.length % 2) h += '0';
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

export function pemToDer(text) {
  const m = text.match(/-----BEGIN [^-]+-----([\s\S]*?)-----END [^-]+-----/);
  if (!m) return null;
  const b64 = m[1].replace(/\s+/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const OIDS = {
  '2.5.4.3': 'CN', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.8': 'ST', '2.5.4.10': 'O', '2.5.4.11': 'OU',
  '2.5.4.5': 'serialNumber', '2.5.4.17': 'postalCode', '2.5.4.65': 'pseudonym', '2.5.4.20': 'telephoneNumber',
  '2.5.4.45': 'uniqueIdentifier', '2.5.4.12': 'title', '1.2.840.113549.1.9.1': 'email', '2.5.4.9': 'street',
  '2.5.4.46': 'dnQualifier', '2.5.4.42': 'givenName', '2.5.4.4': 'surname',
};

export const HASH_OIDS = {
  '1.3.14.3.2.26': 'SHA-1',
  '2.16.840.1.101.3.4.2.1': 'SHA-256',
  '2.16.840.1.101.3.4.2.2': 'SHA-384',
  '2.16.840.1.101.3.4.2.3': 'SHA-512',
};

// signatureAlgorithm OID -> { kind, hash }
export const SIG_OIDS = {
  '1.2.840.113549.1.1.5': { kind: 'RSA', hash: 'SHA-1' },
  '1.2.840.113549.1.1.11': { kind: 'RSA', hash: 'SHA-256' },
  '1.2.840.113549.1.1.12': { kind: 'RSA', hash: 'SHA-384' },
  '1.2.840.113549.1.1.13': { kind: 'RSA', hash: 'SHA-512' },
  '1.2.840.113549.1.1.1': { kind: 'RSA', hash: null }, // rsaEncryption — hash from digestAlgorithm
  '1.2.840.113549.1.1.10': { kind: 'PSS', hash: null },
  '1.2.840.10045.4.1': { kind: 'EC', hash: 'SHA-1' },
  '1.2.840.10045.4.3.2': { kind: 'EC', hash: 'SHA-256' },
  '1.2.840.10045.4.3.3': { kind: 'EC', hash: 'SHA-384' },
  '1.2.840.10045.4.3.4': { kind: 'EC', hash: 'SHA-512' },
};
