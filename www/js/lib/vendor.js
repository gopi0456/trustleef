// Lazy loaders for third-party libraries copied into www/vendor by `npm run vendor`.
const loaded = {};

export function loadScript(src) {
  if (!loaded[src]) {
    loaded[src] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res;
      s.onerror = () => rej(new Error(`Missing ${src}. Run "npm run vendor" before building.`));
      document.head.appendChild(s);
    });
  }
  return loaded[src];
}

let pdfjsPromise;
export function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../../vendor/pdfjs/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return lib;
    });
  }
  return pdfjsPromise;
}

export async function pdfLib() { await loadScript('vendor/pdf-lib.min.js'); return window.PDFLib; }
export async function jszip() { await loadScript('vendor/jszip.min.js'); return window.JSZip; }
