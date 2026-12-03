// PDF digital-signature validator: integrity, coverage, chain-of-trust, validity period, revocation.
import { parseDER, raw, val, oid, intHex, time, octets, bytesEqual, toHex, hexToBytes, HASH_OIDS } from './asn1.js';
import { parseCert, parseCRL, verifySignature, verifyCertSignedBy, sha, fingerprint } from './x509.js';
import { makeDecrypter, pdfStringBytes, isEncrypted } from './pdfcrypt.js';

const latin1 = new TextDecoder('latin1');

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const OID_SIGNING_TIME = '1.2.840.113549.1.9.5';
const OID_TIMESTAMP = '1.2.840.113549.1.9.16.2.14';
const OID_ADBE_REVOCATION = '1.2.840.113583.1.1.8';

export function decodePdfString(s) {
  if (!s) return '';
  s = s.trim();
  let bytes;
  if (s.startsWith('<')) {
    bytes = hexToBytes(s.slice(1, -1));
  } else {
    let inner = s.slice(1, -1);
    const out = [];
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch !== '\\') { out.push(inner.charCodeAt(i) & 0xff); continue; }
      const nx = inner[++i];
      const esc = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
      if (nx in esc) out.push(esc[nx]);
      else if (/[0-7]/.test(nx)) {
        let o = nx;
        while (o.length < 3 && /[0-7]/.test(inner[i + 1])) o += inner[++i];
        out.push(parseInt(o, 8) & 0xff);
      } else if (nx === '\r' || nx === '\n') { if (nx === '\r' && inner[i + 1] === '\n') i++; }
      else out.push(nx.charCodeAt(0) & 0xff);
    }
    bytes = Uint8Array.from(out);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let r = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) r += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return r;
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return latin1.decode(bytes); }
}

function pdfDate(s) {
  const m = s && s.trim().match(/^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Z+\-])?(\d{2})?'?(\d{2})?/);
  if (!m) return null;
  let ms = Date.UTC(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0, +m[6] || 0);
  if (m[7] === '+' || m[7] === '-') ms -= (m[7] === '+' ? 1 : -1) * ((+m[8] || 0) * 60 + (+m[9] || 0)) * 60000;
  return new Date(ms);
}

function grabRaw(dict, key) {
  const re = new RegExp(`/${key}(?![A-Za-z])\\s*(\\((?:\\\\[\\s\\S]|[^\\\\)])*\\)|<[0-9A-Fa-f\\s]*>|/[^\\s/<>\\[\\]()]+)`);
  const m = dict.match(re);
  return m ? m[1] : null;
}

function grabField(dict, key) {
  const v = grabRaw(dict, key);
  if (v == null) return null;
  if (v.startsWith('/')) return v.slice(1);
  return decodePdfString(v);
}

function bytesToText(bytes) {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let r = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) r += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return r;
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return latin1.decode(bytes); }
}

const STRING_FIELDS = ['Name', 'Reason', 'Location', 'ContactInfo', 'M'];

export function findSignatures(bytes, text = latin1.decode(bytes)) {
  const re = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  const seen = new Set();
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const br = m.slice(1, 5).map(Number);
    const key = br.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    const [a, b, c, d] = br;
    if (a + b > bytes.length || c + d > bytes.length || b === 0) continue;
    const contentsHex = text.slice(a + b, c).trim();
    if (!contentsHex.startsWith('<')) continue;
    const objStart = Math.max(text.lastIndexOf(' obj', a + b), 0);
    let objEnd = text.indexOf('endobj', c);
    if (objEnd < 0) objEnd = Math.min(text.length, c + 4000);
    const dict = text.slice(objStart, a + b) + text.slice(c, objEnd);
    const objHead = text.slice(Math.max(0, objStart - 24), objStart + 4).match(/(\d+)\s+(\d+)\s+obj$/);
    const raws = Object.fromEntries(STRING_FIELDS.map((k) => [k, grabRaw(dict, k)]));
    out.push({
      obj: objHead ? [+objHead[1], +objHead[2]] : null,
      raws,
      byteRange: br,
      contents: hexToBytes(contentsHex.slice(1, contentsHex.indexOf('>') > 0 ? contentsHex.indexOf('>') : undefined)),
      name: grabField(dict, 'Name'),
      reason: grabField(dict, 'Reason'),
      location: grabField(dict, 'Location'),
      contactInfo: grabField(dict, 'ContactInfo'),
      subFilter: grabField(dict, 'SubFilter'),
      mDate: pdfDate(grabField(dict, 'M') || ''),
      isTimestamp: /\/Type\s*\/DocTimeStamp/.test(dict) || /ETSI\.RFC3161/.test(dict),
    });
  }
  return out.sort((x, y) => x.byteRange[2] + x.byteRange[3] - (y.byteRange[2] + y.byteRange[3]));
}

function parseAttrs(node) {
  const map = {};
  for (const a of node.children || []) {
    map[oid(a.children[0])] = a.children[1].children; // values
  }
  return map;
}

function parseSignedData(der) {
  const ci = parseDER(der);
  if (oid(ci.children[0]) !== OID_SIGNED_DATA) throw new Error('Signature is not PKCS#7 SignedData');
  const sd = ci.children[1].children[0];
  const c = sd.children;
  const encap = c[2];
  const eContentType = oid(encap.children[0]);
  let eContent = null;
  if (encap.children[1]) eContent = octets(encap.children[1].children[0]);
  const certs = [];
  const crls = [];
  let signerInfos = null;
  for (let i = 3; i < c.length; i++) {
    const n = c[i];
    if (n.cls === 2 && n.tagNum === 0) {
      for (const x of n.children) if (x.tag === 0x30) { try { certs.push(parseCert(raw(x))); } catch {} }
    } else if (n.cls === 2 && n.tagNum === 1) {
      for (const x of n.children) if (x.tag === 0x30) { try { crls.push(parseCRL(raw(x))); } catch {} }
    } else if (n.tag === 0x31) signerInfos = n;
  }
  const si = signerInfos.children[0];
  const s = si.children;
  let k = 1;
  const sidNode = s[k++];
  const sid = sidNode.tag === 0x30
    ? { issuerRaw: raw(sidNode.children[0]), serial: intHex(sidNode.children[1]) }
    : { ski: toHex(val(sidNode)) };
  const digestOid = oid(s[k++].children[0]);
  let signedAttrsNode = null;
  if (s[k].cls === 2 && s[k].tagNum === 0) signedAttrsNode = s[k++];
  const sigAlgNode = s[k++];
  const sigAlg = { oid: oid(sigAlgNode.children[0]), params: sigAlgNode.children[1] || null };
  const signature = octets(s[k++]);
  let unsignedAttrsNode = null;
  if (s[k] && s[k].cls === 2 && s[k].tagNum === 1) unsignedAttrsNode = s[k];
  return {
    eContentType, eContent, certs, crls, sid,
    digestAlg: HASH_OIDS[digestOid] || null, digestOid,
    signedAttrsNode, signedAttrs: signedAttrsNode ? parseAttrs(signedAttrsNode) : {},
    unsignedAttrs: unsignedAttrsNode ? parseAttrs(unsignedAttrsNode) : {},
    sigAlg, signature,
  };
}

function signedAttrsForVerify(node) {
  const b = new Uint8Array(raw(node));
  b[0] = 0x31; // [0] IMPLICIT -> SET OF
  return b;
}

async function parseTimestamp(tokenNode, signatureValue) {
  try {
    const sd = parseSignedData(raw(tokenNode));
    const tst = parseDER(sd.eContent);
    const imprint = tst.children[2];
    const alg = HASH_OIDS[oid(imprint.children[0].children[0])];
    const hashed = val(imprint.children[1]);
    const genTime = time(tst.children[4]);
    const ok = alg ? bytesEqual(await sha(alg, signatureValue), hashed) : false;
    const tsa = sd.certs.find((c) => matchSid(c, sd.sid));
    return { genTime, imprintOk: ok, tsa: tsa ? tsa.subject.map.CN || tsa.subject.text : null };
  } catch { return null; }
}

function matchSid(cert, sid) {
  if (sid.ski) return cert.ski === sid.ski;
  return cert.serial === sid.serial && bytesEqual(cert.issuer.raw, sid.issuerRaw);
}

function readAdbeRevocation(values) {
  const crls = [];
  try {
    for (const n of values[0].children) {
      if (n.cls === 2 && n.tagNum === 0) for (const c of n.children) { try { crls.push(parseCRL(raw(c))); } catch {} }
    }
  } catch {}
  return crls;
}

function extractCertsFromBlob(bytes) {
  // DER certificate, PEM, or a PKCS#7 bundle (.p7c / .p7b)
  const txt = latin1.decode(bytes.subarray(0, 64));
  if (txt.includes('-----BEGIN')) {
    const all = latin1.decode(bytes);
    const blocks = all.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
    return blocks.map((b) => parseCert(Uint8Array.from(atob(b.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0))));
  }
  try { return [parseCert(bytes)]; } catch {}
  try {
    const ci = parseDER(bytes);
    const sd = ci.children[1].children[0];
    for (const n of sd.children) {
      if (n.cls === 2 && n.tagNum === 0) return n.children.filter((x) => x.tag === 0x30).map((x) => parseCert(raw(x)));
    }
  } catch {}
  return [];
}

export function certsFromFile(bytes) { return extractCertsFromBlob(bytes); }

async function buildChain(signer, pool, fetcher, notes) {
  const chain = [signer];
  let cur = signer;
  for (let depth = 0; depth < 8 && !cur.selfSigned; depth++) {
    let next = null;
    for (const cand of pool) {
      if (cand === cur || !bytesEqual(cand.subject.raw, cur.issuer.raw)) continue;
      if (await verifyCertSignedBy(cur, cand)) { next = cand; break; }
    }
    if (!next && fetcher && cur.caIssuers.length) {
      for (const url of cur.caIssuers) {
        try {
          const fetched = extractCertsFromBlob(await fetcher(url));
          for (const f of fetched) {
            pool.push(f);
            if (bytesEqual(f.subject.raw, cur.issuer.raw) && (await verifyCertSignedBy(cur, f))) { next = f; break; }
          }
          if (next) { notes.push(`Downloaded issuer certificate from ${url}`); break; }
        } catch {}
      }
    }
    if (!next) return { chain, complete: false };
    chain.push(next);
    cur = next;
  }
  if (cur.selfSigned && !(await verifyCertSignedBy(cur, cur))) return { chain, complete: false, badRoot: true };
  return { chain, complete: true };
}

const crlCache = new Map(); // url -> parsed CRL (kept until nextUpdate)

async function checkRevocation(cert, issuer, crls, fetcher, notes) {
  const relevant = crls.filter((c) => bytesEqual(c.issuer.raw, cert.issuer.raw));
  let source = relevant.length ? 'embedded CRL' : null;
  let list = relevant;
  if (!list.length && fetcher) {
    for (const url of cert.crlUrls.filter((u) => /^https?:/i.test(u))) {
      const cached = crlCache.get(url);
      if (cached && (!cached.nextUpdate || cached.nextUpdate > new Date())) { list = [cached]; source = url; break; }
      try {
        let bytes = await fetcher(url);
        const head = latin1.decode(bytes.subarray(0, 32));
        if (head.includes('-----BEGIN')) {
          const b64 = latin1.decode(bytes).replace(/-----[^-]+-----|\s/g, '');
          bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        }
        list = [parseCRL(bytes)];
        crlCache.set(url, list[0]);
        source = url;
        break;
      } catch (e) { notes.push(`Could not fetch CRL ${url} (${e.message || e})`); }
    }
  }
  if (!list.length) return { status: 'unknown', source: null };
  for (const crl of list) {
    if (issuer) {
      let ok = false;
      try { ok = await verifySignature(issuer.spki, crl.sigAlg, crl.signature, crl.tbs); } catch {}
      if (!ok) return { status: 'unknown', source, detail: 'CRL signature could not be verified' };
    }
    const when = crl.revoked.get(cert.serial);
    if (when) return { status: 'revoked', when, source };
  }
  return { status: 'good', source };
}

const CHECK = (status, label, detail) => ({ status, label, detail });

/**
 * Validate every signature in a PDF.
 * opts.trust: Set of SHA-256 fingerprints (hex, upper-case) of trusted anchors
 * opts.trustCerts: array of parsed certs from the trust store (used for chain building)
 * opts.fetcher: async (url) => Uint8Array, or null for offline
 */
export async function validatePdf(bytes, opts = {}) {
  const trust = opts.trust || new Set();
  await opts.onStep?.('read');
  const text = latin1.decode(bytes);
  const fileHash = toHex(await sha('SHA-256', bytes));
  const encrypted = isEncrypted(text);
  let needsPassword = false;
  const pageCount = (text.match(/\/Type\s*\/Page[^s]/g) || []).length || null;
  const sigs = findSignatures(bytes, text);
  if (encrypted) {
    // Strings in the signature dictionary are encrypted (only /Contents is exempt) — decrypt them with the password.
    let dec = null;
    for (const pw of [...new Set([opts.password ?? '', ''])]) {
      try { dec = await makeDecrypter(text, pw); needsPassword = false; break; } catch (e) { needsPassword = e.message === 'PASSWORD'; }
    }
    for (const s of sigs) {
      const vals = {};
      for (const k of STRING_FIELDS) {
        const raw = s.raws[k];
        if (!raw || raw.startsWith('/')) continue;
        if (!dec || !s.obj) { vals[k] = null; continue; }
        try { vals[k] = bytesToText(await dec.decrypt(s.obj[0], s.obj[1], pdfStringBytes(raw))); } catch { vals[k] = null; }
      }
      s.name = vals.Name ?? null; s.reason = vals.Reason ?? null; s.location = vals.Location ?? null;
      s.contactInfo = vals.ContactInfo ?? null; s.mDate = pdfDate(vals.M || '');
    }
  }
  const results = [];

  for (const [index, s] of sigs.entries()) {
    const notes = [];
    const r = { index: index + 1, name: s.name, reason: s.reason, location: s.location, subFilter: s.subFilter, byteRange: s.byteRange, isTimestamp: s.isTimestamp, notes };
    try {
      const [a, b, c, d] = s.byteRange;
      const data = new Uint8Array(b + d);
      data.set(bytes.subarray(a, a + b), 0);
      data.set(bytes.subarray(c, c + d), b);
      const covers = a === 0 && c + d === bytes.length;
      const tail = bytes.length - (c + d);
      r.coverage = covers
        ? CHECK('pass', 'Signature covers the whole document', 'Every byte of the file is protected by this signature.')
        : CHECK(index === sigs.length - 1 ? 'fail' : 'warn', 'Signature covers the whole document',
          `${tail.toLocaleString()} bytes were added after this signature (a later edit, annotation or another signature).`);

      if (s.isTimestamp && s.subFilter === 'ETSI.RFC3161') {
        r.kind = 'Document timestamp';
      }
      const sd = parseSignedData(s.contents);
      const pool = [...sd.certs, ...(opts.trustCerts || [])];
      const signer = sd.certs.find((x) => matchSid(x, sd.sid));
      if (!signer) throw new Error('Signer certificate is not embedded in the signature');
      r.signer = {
        name: signer.subject.map.CN || s.name || 'Unknown',
        org: signer.subject.map.O || '', subject: signer.subject.text, issuer: signer.issuer.text,
        serial: signer.serial, notBefore: signer.notBefore, notAfter: signer.notAfter,
        state: signer.subject.map.ST || '', country: signer.subject.map.C || '',
      };
      r.digestAlg = sd.digestAlg;

      await opts.onStep?.('integrity');
      // ---- 1. Integrity ----
      const digestAlg = sd.digestAlg || 'SHA-256';
      let integrity = false, detail = '';
      if (sd.eContentType === '1.2.840.113549.1.9.16.1.4' && s.isTimestamp) {
        // RFC 3161 document timestamp: messageImprint inside TSTInfo
        const tst = parseDER(sd.eContent);
        const imp = tst.children[2];
        const alg = HASH_OIDS[oid(imp.children[0].children[0])];
        integrity = bytesEqual(await sha(alg, data), val(imp.children[1]));
        r.timestamp = { genTime: time(tst.children[4]) };
      } else {
        let signedContent = data;
        if (sd.eContent && s.subFilter === 'adbe.pkcs7.sha1') {
          const h = await sha('SHA-1', data);
          if (!bytesEqual(h, sd.eContent)) detail = 'Embedded SHA-1 digest does not match the file.';
          signedContent = sd.eContent;
        }
        if (sd.signedAttrsNode) {
          const md = sd.signedAttrs[OID_MESSAGE_DIGEST];
          const digest = await sha(digestAlg, signedContent);
          const mdOk = md && bytesEqual(val(md[0]), digest);
          if (!mdOk) detail = detail || 'Document hash does not match the hash that was signed — the file was changed after signing.';
          const sigOk = await verifySignature(signer.spki, sd.sigAlg, sd.signature, signedAttrsForVerify(sd.signedAttrsNode), digestAlg).catch((e) => { detail = detail || e.message; return false; });
          if (mdOk && !sigOk) detail = detail || 'Cryptographic signature does not verify with the signer\'s key.';
          integrity = !detail && mdOk && sigOk;
          if (sd.signedAttrs[OID_SIGNING_TIME]) r.claimedTime = time(sd.signedAttrs[OID_SIGNING_TIME][0]);
        } else {
          integrity = !detail && (await verifySignature(signer.spki, sd.sigAlg, sd.signature, signedContent, digestAlg).catch(() => false));
          if (!integrity) detail = detail || 'The signature does not match the document bytes.';
        }
        const tsNode = sd.unsignedAttrs[OID_TIMESTAMP];
        if (tsNode) r.timestamp = await parseTimestamp(tsNode[0], sd.signature);
      }
      r.integrity = integrity
        ? CHECK('pass', 'File unchanged since signing', `${digestAlg} hash of the signed bytes matches the signature.`)
        : CHECK('fail', 'File unchanged since signing', detail || 'Integrity check failed.');

      await opts.onStep?.('chain');
      // ---- 2. Chain of trust ----
      const { chain, complete, badRoot } = await buildChain(signer, pool, opts.fetcher, notes);
      const fps = await Promise.all(chain.map((c) => fingerprint(c.der)));
      const anchorIdx = fps.findIndex((f) => trust.has(f));
      r.chain = chain.map((c, i) => ({
        role: i === 0 ? 'Signer' : c.selfSigned ? 'Root' : 'Certifying authority',
        name: c.subject.map.CN || c.subject.text, org: c.subject.map.O || '',
        subject: c.subject.text, issuer: c.issuer.text, serial: c.serial,
        notBefore: c.notBefore, notAfter: c.notAfter, fingerprint: fps[i], trusted: i === anchorIdx,
      }));
      const top = chain[chain.length - 1];
      if (anchorIdx >= 0) {
        r.chainCheck = CHECK('pass', 'Chain reaches a trusted root', `Anchored at “${r.chain[anchorIdx].name}”.`);
      } else if (!complete) {
        r.chainCheck = CHECK('fail', 'Chain reaches a trusted root', badRoot ? 'Root certificate signature is invalid.'
          : `Issuer “${top.issuer.map.CN || top.issuer.text}” was not found. Go online or import that CA certificate in Trust store.`);
      } else {
        const cn = top.subject.map.CN || '';
        r.chainCheck = CHECK('fail', 'Chain reaches a trusted root', /CCA India/i.test(cn)
          ? `Root “${cn}” is not in your trust store yet. Open More → Trust store and tap “Download from cca.gov.in”.`
          : `Root “${cn || top.subject.text}” is not a trusted Indian root.`);
      }

      // ---- 3. Validity at signing time ----
      const tsTrusted = r.timestamp && r.timestamp.genTime && r.timestamp.imprintOk !== false;
      const signTime = (tsTrusted && r.timestamp.genTime) || r.claimedTime || s.mDate || null;
      r.signingTime = signTime;
      r.signingTimeSource = tsTrusted ? 'Trusted timestamp' : r.claimedTime ? 'Signer\'s clock (signed attribute)' : s.mDate ? 'PDF /M date' : 'Unknown';
      const t = signTime || new Date();
      const expired = chain.filter((c) => t < c.notBefore || t > c.notAfter);
      const noTime = !signTime;
      r.validity = expired.length
        ? CHECK('fail', 'Signed while the certificate was valid', `${expired[0].subject.map.CN || 'A certificate'} was valid ${expired[0].notBefore.toISOString().slice(0, 10)} → ${expired[0].notAfter.toISOString().slice(0, 10)}, but the signature time is ${t.toISOString().slice(0, 16).replace('T', ' ')} UTC.`)
        : CHECK('pass', 'Signed while the certificate was valid', noTime
          ? 'The signature carries no signing time, so every certificate was checked as valid right now.'
          : `Signed ${t.toISOString().slice(0, 16).replace('T', ' ')} UTC (${r.signingTimeSource}).`);

      await opts.onStep?.('revocation');
      // ---- 4. Revocation ----
      const embeddedCrls = [...sd.crls];
      if (sd.signedAttrs[OID_ADBE_REVOCATION]) embeddedCrls.push(...readAdbeRevocation(sd.signedAttrs[OID_ADBE_REVOCATION]));
      const revs = [];
      for (let i = 0; i < chain.length - 1; i++) {
        revs.push({ cert: chain[i], res: await checkRevocation(chain[i], chain[i + 1], embeddedCrls, opts.fetcher, notes) });
      }
      const revoked = revs.find((x) => x.res.status === 'revoked');
      const signerRev = revs[0] && revs[0].res;
      const caUnknown = revs.slice(1).filter((x) => x.res.status === 'unknown');
      const host = (src) => (src === 'embedded CRL' ? 'embedded CRL' : new URL(src).host);
      const sources = [...new Set(revs.filter((x) => x.res.source).map((x) => host(x.res.source)))].join(', ');
      if (revoked) {
        const before = !revoked.res.when || !signTime || revoked.res.when <= signTime;
        r.revocation = CHECK(before || !tsTrusted ? 'fail' : 'warn', 'Certificate not revoked',
          `${revoked.cert.subject.map.CN} was revoked on ${revoked.res.when ? revoked.res.when.toISOString().slice(0, 10) : 'an unknown date'}.`);
      } else if (!signerRev || signerRev.status !== 'good') {
        r.revocation = CHECK('unknown', 'Certificate not revoked', opts.fetcher
          ? 'The signer\'s revocation list could not be reached. Try again on a better connection.'
          : 'Offline — connect to the internet to check revocation lists.');
      } else if (caUnknown.length) {
        // Signer certificate checked; a CA-level list was unreachable (CA certificates are almost never revoked).
        r.revocation = CHECK('pass', 'Certificate not revoked',
          `Signer certificate checked against ${host(signerRev.source)}. The list for ${caUnknown.map((x) => x.cert.subject.map.CN).join(', ')} could not be reached, so that CA was not re-checked.`);
      } else {
        r.revocation = CHECK('pass', 'Certificate not revoked', `Checked against ${sources}.`);
      }
    } catch (e) {
      r.error = e.message || String(e);
    }
    r.checks = [r.integrity, r.coverage, r.chainCheck, r.validity, r.revocation].filter(Boolean);
    r.valid = !r.error && r.checks.length === 5 && r.checks.every((c) => c.status === 'pass');
    results.push(r);
  }

  const last = results[results.length - 1];
  return {
    fileHash, size: bytes.length, encrypted, needsPassword, pageCount,
    signatures: results,
    signed: results.length > 0,
    // Earlier signatures are allowed to be followed by later revisions (coverage = warn); the last must pass everything.
    valid: results.length > 0 && results.every((r) => r.valid || (r !== last && !r.error && r.checks.length === 5 &&
      r.checks.every((c) => c.status === 'pass' || (c === r.coverage && c.status === 'warn')))),
    primary: results.filter((r) => !r.isTimestamp).pop() || last || null,
  };
}
