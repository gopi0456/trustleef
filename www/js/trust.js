// Trust store: root/CA certificates the validator accepts as anchors.
// Bundled: www/certs/*.cer listed in www/certs/index.json. User: imported in-app, kept in localStorage.
import { certsFromFile } from './core/pdfsig.js';
import { fingerprint } from './core/x509.js';
import { store } from './lib/platform.js';

let cache = null;

const toB64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function bundled() {
  try {
    const list = await (await fetch('certs/index.json')).json();
    const out = [];
    for (const file of list) {
      try {
        const bytes = new Uint8Array(await (await fetch(`certs/${file}`)).arrayBuffer());
        for (const c of certsFromFile(bytes)) out.push({ cert: c, fp: await fingerprint(c.der), source: 'bundled', file });
      } catch {}
    }
    return out;
  } catch { return []; }
}

export async function loadTrust(force = false) {
  if (cache && !force) return cache;
  const items = await bundled();
  for (const u of store.get('trust', [])) {
    try { const c = certsFromFile(fromB64(u.b64))[0]; items.push({ cert: c, fp: u.fp, source: u.src || 'imported' }); } catch {}
  }
  const seen = new Set();
  const list = items.filter((i) => (seen.has(i.fp) ? false : seen.add(i.fp)));
  cache = { list, set: new Set(list.map((i) => i.fp)), certs: list.map((i) => i.cert) };
  return cache;
}

export async function importCerts(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const certs = certsFromFile(bytes);
  if (!certs.length) throw new Error('No certificate found in that file');
  const saved = store.get('trust', []);
  const added = [];
  for (const c of certs) {
    const fp = await fingerprint(c.der);
    if (!saved.some((s) => s.fp === fp)) { saved.push({ fp, b64: toB64(c.der) }); added.push(c); }
  }
  store.set('trust', saved);
  await loadTrust(true);
  return added;
}

export async function removeCert(fp) {
  store.set('trust', store.get('trust', []).filter((s) => s.fp !== fp));
  await loadTrust(true);
}

// Official root certificates published by the Controller of Certifying Authorities.
export const OFFICIAL_ROOTS = [
  { name: 'CCA India 2022', url: 'https://cca.gov.in/cca/sites/default/files/files/CCAIndia2022.cer' },
  { name: 'CCA India 2014', url: 'https://cca.gov.in/cca/sites/default/files/files/CCAIndia2014.cer' },
  { name: 'CCA India 2015', url: 'https://cca.gov.in/cca/sites/default/files/files/CCAIndia2015.cer' },
];

/** Download the CCA roots straight from cca.gov.in into the trust store. Returns names added. */
export async function downloadOfficialRoots(fetcher) {
  const saved = store.get('trust', []);
  const added = [];
  const errors = [];
  for (const r of OFFICIAL_ROOTS) {
    try {
      const certs = certsFromFile(await fetcher(r.url));
      for (const c of certs) {
        if (!c.selfSigned || !/CCA India/i.test(c.subject.map.CN || '')) continue; // only accept genuine-looking CCA roots
        const fp = await fingerprint(c.der);
        if (!saved.some((s) => s.fp === fp)) { saved.push({ fp, b64: toB64(c.der), src: 'cca.gov.in' }); added.push(c.subject.map.CN); }
      }
    } catch (e) { errors.push(`${r.name}: ${e.message || e}`); }
  }
  store.set('trust', saved);
  store.set('rootsTried', Date.now());
  await loadTrust(true);
  return { added, errors };
}
