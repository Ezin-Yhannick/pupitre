// Rendu des pages PDF avec PDF.js (version « legacy » pour les webviews plus anciennes).
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

/** Zones d'une page, en fractions de la largeur / hauteur. */
export const R = {
  full: { x0: 0, y0: 0, x1: 1, y1: 1 },
  left: { x0: 0, y0: 0, x1: 0.5, y1: 1 },
  right: { x0: 0.5, y0: 0, x1: 1, y1: 1 },
  top: { x0: 0, y0: 0, x1: 1, y1: 0.5 },
  bottom: { x0: 0, y0: 0.5, x1: 1, y1: 1 },
};

export async function openPdf(bytes) {
  // On passe une copie : PDF.js transfère (et vide) le tampon qu'on lui donne.
  return pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: true }).promise;
}

export class Renderer {
  constructor(doc) {
    this.doc = doc;
    this.cache = new Map();
    this.max = 80;
    this.sizes = [];
  }

  async init() {
    for (let i = 1; i <= this.doc.numPages; i++) {
      const v = (await this.doc.getPage(i)).getViewport({ scale: 1 });
      this.sizes.push({ w: v.width, h: v.height });
    }
    return this;
  }

  get numPages() { return this.doc.numPages; }

  regionSize(page, r) {
    const s = this.sizes[page - 1];
    return { w: s.w * (r.x1 - r.x0), h: s.h * (r.y1 - r.y0) };
  }

  fitSize(page, r, bw, bh) {
    const { w, h } = this.regionSize(page, r);
    const k = Math.min(bw / w, bh / h);
    return { cssW: Math.max(1, Math.floor(w * k)), cssH: Math.max(1, Math.floor(h * k)) };
  }

  /** Rend une zone de page à une largeur donnée (en pixels), avec cache. */
  getBitmap(page, r, pxW) {
    pxW = Math.max(16, Math.min(8192, Math.round(pxW)));
    const key = `${page}|${r.x0},${r.y0},${r.x1},${r.y1}|${pxW}`;
    if (this.cache.has(key)) {
      const v = this.cache.get(key);
      this.cache.delete(key);
      this.cache.set(key, v);
      return v;
    }
    const p = (async () => {
      const pg = await this.doc.getPage(page);
      const base = pg.getViewport({ scale: 1 });
      const rw = base.width * (r.x1 - r.x0);
      const rh = base.height * (r.y1 - r.y0);
      const scale = pxW / rw;
      const vp = pg.getViewport({ scale, offsetX: -r.x0 * base.width * scale, offsetY: -r.y0 * base.height * scale });
      const c = document.createElement('canvas');
      c.width = pxW;
      c.height = Math.max(1, Math.round(rh * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      return c;
    })();
    this.cache.set(key, p);
    while (this.cache.size > this.max) this.cache.delete(this.cache.keys().next().value);
    p.catch(() => this.cache.delete(key));
    return p;
  }

  /** Dessine une zone de page dans un canvas, ajustée à une boîte (bw × bh en px CSS). */
  async drawFit(canvas, bw, bh, page, r, dpr = window.devicePixelRatio || 1) {
    const tok = (canvas._tok = (canvas._tok || 0) + 1);
    if (bw < 4 || bh < 4) return;
    const { cssW, cssH } = this.fitSize(page, r, bw, bh);
    try {
      const bmp = await this.getBitmap(page, r, cssW * dpr);
      if (canvas._tok !== tok) return;
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      canvas.getContext('2d').drawImage(bmp, 0, 0);
    } catch (e) {
      if (canvas._tok === tok) console.warn(e);
    }
  }

  prefetch(page, r, bw, bh, dpr = window.devicePixelRatio || 1) {
    this.getBitmap(page, r, this.fitSize(page, r, bw, bh).cssW * dpr).catch(() => {});
  }

  /** Les pages de notes Beamer ont un grand fond gris clair (white!90!black ≈ rgb 230). */
  async isBeamerNotePage(n) {
    const page = await this.doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 64 / base.width });
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width);
    c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let grey = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - 230) <= 10 && Math.abs(d[i + 1] - 230) <= 10 && Math.abs(d[i + 2] - 230) <= 10) grey++;
    }
    return grey / (d.length / 4) > 0.4;
  }

  destroy() {
    this.cache.clear();
    this.doc.destroy();
  }
}
