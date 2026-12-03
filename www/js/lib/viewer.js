// Zoomable PDF viewer: two-finger pinch, double-tap, − / + buttons, fit, full screen. Re-renders sharply after zooming.
import { el, ICONS } from './ui.js';
import { openPdf, closePdf } from './pdf.js';

const MIN = 1, MAX = 6;
const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  minus: SVG('<path d="M5 12h14"/>'),
  plus: SVG('<path d="M12 5v14M5 12h14"/>'),
  fit: SVG('<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>'),
  full: SVG('<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>'),
  close: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
};

/**
 * @param {Uint8Array} bytes PDF bytes (password, if any, must already be remembered by openPdf)
 * @param {{caption?: string}} opts
 */
export function docViewer(bytes, { caption = '', modal = false } = {}) {
  const v = el(`<div class="viewer">
    <div class="vw-bar">
      <button class="vw-btn" data-a="out" aria-label="Zoom out">${I.minus}</button>
      <span class="vw-zoom">100%</span>
      <button class="vw-btn" data-a="in" aria-label="Zoom in">${I.plus}</button>
      <button class="vw-btn" data-a="fit" aria-label="Fit to width">${I.fit}</button>
      <span class="vw-sp"></span>
      ${modal ? '' : `<button class="vw-btn" data-a="full" aria-label="Full screen">${I.full}</button>`}
    </div>
    <div class="vw-stage"><div class="vw-pages"><div class="vw-loading"><div class="spinner"></div></div></div></div>
    ${caption ? `<p class="vw-cap">${caption} · pinch or use − / + to zoom</p>` : ''}
  </div>`);
  const stage = v.querySelector('.vw-stage');
  const pages = v.querySelector('.vw-pages');
  const zl = v.querySelector('.vw-zoom');
  let zoom = 1, doc = null, canvases = [], renderTimer = null, renderedAt = 0, baseW = 0;

  const layout = () => {
    baseW = stage.clientWidth;
    pages.style.width = `${baseW * zoom}px`;
    zl.textContent = `${Math.round(zoom * 100)}%`;
  };

  // keep the point under (cx, cy) fixed while zooming
  const setZoom = (z, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) => {
    z = Math.min(MAX, Math.max(MIN, z));
    const px = (stage.scrollLeft + cx) / (pages.offsetWidth || 1);
    const py = (stage.scrollTop + cy) / (pages.offsetHeight || 1);
    zoom = z;
    layout();
    stage.scrollLeft = px * pages.offsetWidth - cx;
    stage.scrollTop = py * pages.offsetHeight - cy;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderAll, 220);
  };

  async function renderAll() {
    if (!doc) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const target = Math.min(4096, Math.round(baseW * zoom * dpr));
    if (Math.abs(target - renderedAt) < 40) return;
    renderedAt = target;
    for (let i = 0; i < doc.numPages; i++) {
      const page = await doc.getPage(i + 1);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: target / vp1.width });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport: vp }).promise;
      c.className = 'vw-page';
      c.style.aspectRatio = `${vp1.width} / ${vp1.height}`;
      if (canvases[i]) canvases[i].replaceWith(c); else pages.append(c);
      canvases[i] = c;
    }
  }

  (async () => {
    try {
      doc = await openPdf(bytes);
      pages.querySelector('.vw-loading')?.remove();
      requestAnimationFrame(() => { layout(); renderAll(); });
    } catch (e) {
      pages.innerHTML = `<p class="vw-err">Preview unavailable — ${e.message || e}</p>`;
    }
  })();

  // buttons
  v.querySelector('.vw-bar').onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'in') setZoom(zoom * 1.35);
    if (a === 'out') setZoom(zoom / 1.35);
    if (a === 'fit') setZoom(1);
    if (a === 'full') toggleFull();
  };
  const fullBtn = v.querySelector('[data-a="full"]');
  function toggleFull(force) {
    const on = force ?? !v.classList.contains('vw-full');
    v.classList.toggle('vw-full', on);
    document.body.classList.toggle('no-scroll', on);
    if (fullBtn) fullBtn.innerHTML = on ? I.close : I.full;
    requestAnimationFrame(() => { renderedAt = 0; layout(); renderAll(); });
  }
  v.exitFull = () => toggleFull(false);

  // pinch (two fingers) — one finger keeps normal scrolling/panning
  let pinch = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  stage.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      const r = stage.getBoundingClientRect();
      pinch = { d: dist(e.touches), z: zoom, cx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, cy: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top };
    }
  }, { passive: true });
  stage.addEventListener('touchmove', (e) => {
    if (pinch && e.touches.length === 2) { e.preventDefault(); setZoom(pinch.z * (dist(e.touches) / pinch.d), pinch.cx, pinch.cy); }
  }, { passive: false });
  stage.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; });
  // ctrl/trackpad wheel zoom on desktop
  stage.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); const r = stage.getBoundingClientRect(); setZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX - r.left, e.clientY - r.top); } }, { passive: false });
  // double tap
  let lastTap = 0;
  stage.addEventListener('click', (e) => {
    const now = Date.now();
    if (now - lastTap < 300) { const r = stage.getBoundingClientRect(); setZoom(zoom > 1.2 ? 1 : 2.5, e.clientX - r.left, e.clientY - r.top); lastTap = 0; } else lastTap = now;
  });
  window.addEventListener('resize', () => { if (document.body.contains(v)) { layout(); clearTimeout(renderTimer); renderTimer = setTimeout(renderAll, 250); } });
  v.destroy = () => doc && closePdf(doc);
  return v;
}

/** Pop-up window with the zoomable viewer and a close button. Returns a function that closes it. */
export function openViewerModal(bytes, { title = 'Document' } = {}) {
  const m = el(`<div class="vw-modal" role="dialog" aria-modal="true">
    <div class="vw-sheet">
      <div class="vw-head"><b>${title.replace(/[<>&]/g, '')}</b><button class="vw-close" aria-label="Close">${I.close}</button></div>
    </div></div>`);
  const viewer = docViewer(bytes, { caption: 'Double-tap to zoom in or out', modal: true });
  m.querySelector('.vw-sheet').append(viewer);
  const close = () => {
    m.classList.add('closing');
    document.body.classList.remove('no-scroll');
    setTimeout(() => { viewer.destroy?.(); m.remove(); }, 180);
  };
  m.querySelector('.vw-close').onclick = close;
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  m.close = close;
  document.body.append(m);
  document.body.classList.add('no-scroll');
  return close;
}

export { ICONS };
