// Native bridges (Capacitor) with browser fallbacks.
const Cap = () => window.Capacitor;
export const isNative = () => !!(Cap() && Cap().isNativePlatform && Cap().isNativePlatform());
const plugin = (name) => (Cap() && Cap().Plugins ? Cap().Plugins[name] : null);

export function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Save a file. On Android: Documents/TrustLeaf/<name>, falling back to cache + share sheet. */
export const cleanFolder = (f) => String(f || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const FK = 'tl:folders';
export const rememberedFolders = () => { try { return JSON.parse(localStorage.getItem(FK) || '[]'); } catch { return []; } };
export const rememberFolder = (f) => {
  f = cleanFolder(f); if (!f) return;
  try { localStorage.setItem(FK, JSON.stringify([f, ...rememberedFolders().filter((x) => x.toLowerCase() !== f.toLowerCase())].slice(0, 40))); } catch {}
};
/** Folders already inside Documents/TrustLeaf (on the phone) plus the ones used before. */
export async function listFolders() {
  const found = [];
  if (isNative()) {
    try {
      const r = await plugin('Filesystem').readdir({ path: 'TrustLeaf', directory: 'DOCUMENTS' });
      for (const f of r.files || []) if (typeof f !== 'string' && f.type === 'directory') found.push(f.name);
    } catch {}
  }
  const seen = new Set(), out = [];
  for (const n of [...found, ...rememberedFolders()]) { const k = n.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(n); } }
  return out.sort((a, b) => a.localeCompare(b));
}

export async function saveFile(blob, filename, folder = '') {
  if (!isNative()) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    if (cleanFolder(folder)) rememberFolder(folder);
    return { where: 'Downloads' };
  }
  const fs = plugin('Filesystem');
  const data = await blobToBase64(blob);
  const sub = cleanFolder(folder);
  try {
    const r = await fs.writeFile({ path: `TrustLeaf/${sub ? sub + '/' : ''}${filename}`, data, directory: 'DOCUMENTS', recursive: true });
    if (sub) rememberFolder(sub);
    return { where: `Documents/TrustLeaf${sub ? '/' + sub : ''}`, uri: r.uri };
  } catch (e) {
    const r = await fs.writeFile({ path: filename, data, directory: 'CACHE', recursive: true });
    await shareUri(r.uri, filename);
    return { where: 'Share sheet', uri: r.uri };
  }
}

/**
 * Download a file like a browser would: Android → the public Download/TrustLeaf folder
 * (falls back to Documents/TrustLeaf, then the share sheet); web → normal browser download.
 */
export async function downloadFile(blob, filename) {
  if (!isNative()) return saveFile(blob, filename);
  const fs = plugin('Filesystem');
  const data = await blobToBase64(blob);
  try {
    const r = await fs.writeFile({ path: `Download/TrustLeaf/${filename}`, data, directory: 'EXTERNAL_STORAGE', recursive: true });
    return { where: 'Download/TrustLeaf', uri: r.uri };
  } catch (e) {
    return saveFile(blob, filename);
  }
}

export async function shareFile(blob, filename) {
  if (!isNative()) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: filename });
    return saveFile(blob, filename);
  }
  const fs = plugin('Filesystem');
  const r = await fs.writeFile({ path: filename, data: await blobToBase64(blob), directory: 'CACHE', recursive: true });
  return shareUri(r.uri, filename);
}

async function shareUri(uri, title) {
  const share = plugin('Share');
  if (share) return share.share({ title, files: [uri], dialogTitle: 'Save or share' });
}

/** Binary GET that works for http:// CRL endpoints and bypasses CORS on Android. */
export async function fetchBytes(url) {
  try { return await fetchOnce(url); }
  catch (e) {
    // Many Indian CA sites have TLS chain problems; the same files are usually also served over plain http.
    if (/^https:/i.test(url)) { try { return await fetchOnce(url.replace(/^https:/i, 'http:')); } catch {} }
    throw e;
  }
}

/** HTTPS-only download (used for trust anchors — never fall back to http). */
export async function fetchOnce(url) {
  const http = plugin('CapacitorHttp');
  if (isNative() && http) {
    const r = await http.request({
      url, method: 'GET', responseType: 'arraybuffer', connectTimeout: 20000, readTimeout: 90000,
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36', Accept: '*/*' },
    });
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    return typeof r.data === 'string' ? b64ToBytes(r.data) : new Uint8Array(r.data);
  }
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export const online = () => navigator.onLine !== false;

export const store = {
  get(key, dflt) { try { const v = localStorage.getItem('tl:' + key); return v == null ? dflt : JSON.parse(v); } catch { return dflt; } },
  set(key, v) { try { localStorage.setItem('tl:' + key, JSON.stringify(v)); } catch {} },
};

// Android WebView ignores window.open(); navigating away makes Capacitor hand the URL to the system browser.
export function openExternal(url) {
  if (isNative()) window.location.href = url;
  else window.open(url, '_blank', 'noopener');
}
