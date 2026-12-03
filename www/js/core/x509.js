// X.509 certificates, CRLs and signature verification using WebCrypto.
import { parseDER, raw, val, oid, intHex, time, str, bytesEqual, toHex, OIDS, SIG_OIDS, HASH_OIDS, octets } from './asn1.js';

const subtle = globalThis.crypto.subtle;

export async function sha(alg, data) {
  return new Uint8Array(await subtle.digest(alg, data));
}

export function parseName(n) {
  const parts = [];
  const map = {};
  for (const rdn of n.children || []) {
    for (const atv of rdn.children || []) {
      const key = OIDS[oid(atv.children[0])] || oid(atv.children[0]);
      const v = str(atv.children[1]);
      parts.push(`${key}=${v}`);
      if (!map[key]) map[key] = v;
    }
  }
  return { text: parts.join(', '), map, raw: raw(n) };
}

function parseAlg(n) {
  const id = oid(n.children[0]);
  return { oid: id, params: n.children[1] || null };
}

function bitStringBytes(n) {
  return val(n).subarray(1); // skip "unused bits" byte
}

export function parseCert(der) {
  const root = parseDER(der);
  const [tbs, sigAlg, sig] = root.children;
  let i = 0;
  const t = tbs.children;
  let version = 1;
  if (t[0].cls === 2 && t[0].tagNum === 0) { version = val(t[0].children[0])[0] + 1; i++; }
  const serial = intHex(t[i++]);
  i++; // inner signature alg
  const issuer = parseName(t[i++]);
  const validity = t[i++];
  const notBefore = time(validity.children[0]);
  const notAfter = time(validity.children[1]);
  const subject = parseName(t[i++]);
  const spkiNode = t[i++];
  const spki = raw(spkiNode);
  const keyAlg = parseAlg(spkiNode.children[0]);
  const ext = {};
  for (; i < t.length; i++) {
    if (t[i].cls === 2 && t[i].tagNum === 3) {
      for (const e of t[i].children[0].children) {
        const id = oid(e.children[0]);
        const critical = e.children.length === 3;
        const valueNode = e.children[e.children.length - 1];
        ext[id] = { critical, value: val(valueNode) };
      }
    }
  }
  const cert = {
    der: raw(root), version, serial, issuer, subject, notBefore, notAfter,
    spki, keyAlg, ext,
    tbs: raw(tbs),
    sigAlg: parseAlg(sigAlg),
    signature: bitStringBytes(sig),
  };
  cert.isCA = false;
  if (ext['2.5.29.19']) {
    const bc = parseDER(ext['2.5.29.19'].value);
    if (bc.children && bc.children[0] && bc.children[0].tagNum === 1) cert.isCA = val(bc.children[0])[0] !== 0;
  }
  cert.crlUrls = [];
  if (ext['2.5.29.31']) {
    try {
      const dps = parseDER(ext['2.5.29.31'].value);
      walk(dps, (n) => { if (n.cls === 2 && n.tagNum === 6 && !n.constructed) cert.crlUrls.push(new TextDecoder().decode(val(n))); });
    } catch {}
  }
  cert.caIssuers = [];
  cert.ocsp = [];
  if (ext['1.3.6.1.5.5.7.1.1']) {
    try {
      const aia = parseDER(ext['1.3.6.1.5.5.7.1.1'].value);
      for (const ad of aia.children) {
        const method = oid(ad.children[0]);
        const loc = ad.children[1];
        if (loc.tagNum === 6) {
          const url = new TextDecoder().decode(val(loc));
          if (method === '1.3.6.1.5.5.7.48.2') cert.caIssuers.push(url);
          if (method === '1.3.6.1.5.5.7.48.1') cert.ocsp.push(url);
        }
      }
    } catch {}
  }
  if (ext['2.5.29.14']) {
    try { cert.ski = toHex(val(parseDER(ext['2.5.29.14'].value))); } catch {}
  }
  cert.selfSigned = bytesEqual(cert.issuer.raw, cert.subject.raw);
  return cert;
}

function walk(n, fn) {
  fn(n);
  if (n.children) n.children.forEach((c) => walk(c, fn));
}

export async function fingerprint(der) {
  return toHex(await sha('SHA-256', der));
}

const CURVES = { '1.2.840.10045.3.1.7': 'P-256', '1.3.132.0.34': 'P-384', '1.3.132.0.35': 'P-521' };
const CURVE_BYTES = { 'P-256': 32, 'P-384': 48, 'P-521': 66 };

function ecDerToRaw(sig, size) {
  const n = parseDER(sig);
  const out = new Uint8Array(size * 2);
  [0, 1].forEach((k) => {
    let b = val(n.children[k]);
    while (b.length > size && b[0] === 0) b = b.subarray(1);
    out.set(b, size * (k + 1) - b.length);
  });
  return out;
}

function pssParams(params) {
  let hash = 'SHA-1', salt = 20;
  if (params && params.children) {
    for (const c of params.children) {
      if (c.tagNum === 0) hash = HASH_OIDS[oid(c.children[0].children[0])] || hash;
      if (c.tagNum === 2) salt = val(c.children[0]).reduce((a, x) => a * 256 + x, 0);
    }
  }
  return { hash, salt };
}

/**
 * Verify `signature` over `data` with the public key in `spki` (DER SubjectPublicKeyInfo).
 * sigAlg: { oid, params } ; fallbackHash: used when sigAlg is plain rsaEncryption.
 */
export async function verifySignature(spki, sigAlg, signature, data, fallbackHash = 'SHA-256') {
  const info = SIG_OIDS[sigAlg.oid];
  if (!info) throw new Error(`Unsupported signature algorithm ${sigAlg.oid}`);
  const spkiNode = parseDER(spki);
  const keyOid = oid(spkiNode.children[0].children[0]);
  if (info.kind === 'EC' || keyOid === '1.2.840.10045.2.1') {
    const curveOid = oid(spkiNode.children[0].children[1]);
    const namedCurve = CURVES[curveOid];
    if (!namedCurve) throw new Error('Unsupported EC curve');
    const key = await subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve }, false, ['verify']);
    return subtle.verify({ name: 'ECDSA', hash: info.hash || fallbackHash }, key, ecDerToRaw(signature, CURVE_BYTES[namedCurve]), data);
  }
  if (info.kind === 'PSS') {
    const { hash, salt } = pssParams(sigAlg.params);
    const key = await subtle.importKey('spki', rsaSpki(spki), { name: 'RSA-PSS', hash }, false, ['verify']);
    return subtle.verify({ name: 'RSA-PSS', saltLength: salt }, key, signature, data);
  }
  const hash = info.hash || fallbackHash;
  const key = await subtle.importKey('spki', rsaSpki(spki), { name: 'RSASSA-PKCS1-v1_5', hash }, false, ['verify']);
  return subtle.verify('RSASSA-PKCS1-v1_5', key, signature, data);
}

// Some WebCrypto builds reject RSA-PSS-tagged SPKIs; rewrite the algorithm to rsaEncryption.
function rsaSpki(spki) {
  const n = parseDER(spki);
  const keyOid = oid(n.children[0].children[0]);
  if (keyOid === '1.2.840.113549.1.1.1') return spki;
  const bits = raw(n.children[1]);
  const alg = Uint8Array.from([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
  const body = new Uint8Array(alg.length + bits.length);
  body.set(alg); body.set(bits, alg.length);
  return wrapSeq(body);
}

function wrapSeq(body) {
  const len = body.length;
  let hdr;
  if (len < 128) hdr = [0x30, len];
  else if (len < 256) hdr = [0x30, 0x81, len];
  else if (len < 65536) hdr = [0x30, 0x82, len >> 8, len & 255];
  else hdr = [0x30, 0x83, len >> 16, (len >> 8) & 255, len & 255];
  const out = new Uint8Array(hdr.length + len);
  out.set(hdr); out.set(body, hdr.length);
  return out;
}

export async function verifyCertSignedBy(cert, issuer) {
  try {
    return await verifySignature(issuer.spki, cert.sigAlg, cert.signature, cert.tbs);
  } catch {
    return false;
  }
}

// ---------- CRL ----------
export function parseCRL(der) {
  const root = parseDER(der);
  const [tbs, sigAlg, sig] = root.children;
  const t = tbs.children;
  let i = 0;
  if (t[0].tagNum === 2 && t[0].cls === 0) i++; // version
  i++; // signature alg
  const issuer = parseName(t[i++]);
  const thisUpdate = time(t[i++]);
  let nextUpdate = null;
  if (t[i] && (t[i].tagNum === 23 || t[i].tagNum === 24)) nextUpdate = time(t[i++]);
  const revoked = new Map();
  if (t[i] && t[i].tagNum === 16 && t[i].cls === 0) {
    for (const r of t[i].children) revoked.set(intHex(r.children[0]), time(r.children[1]));
    i++;
  }
  return { issuer, thisUpdate, nextUpdate, revoked, tbs: raw(tbs), sigAlg: parseAlg(sigAlg), signature: bitStringBytes(sig) };
}

export { octets };
