/**
 * Corrections around docx-preview for layouts it gets wrong, applied before and after rendering.
 *
 * docx-preview places every floating object relative to its paragraph, and draws legacy VML shapes as SVG with the
 * text box nested inside the shape (where SVG never paints it). Letterhead-style templates rely on both: a cover
 * image pinned to the page corner, and a coloured footer band with text that is a VML text box pinned to the page
 * bottom. Without these fixes the band disappears off the page and the cover art shifts inside the margins.
 */

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const EMU_PER_TWIP = 635;

interface ZipLike {
  file(path: string): { async(type: 'string'): Promise<string> } | null;
  file(path: string, data: string): unknown;
  files: Record<string, unknown>;
  generateAsync(opts: { type: 'blob'; mimeType?: string }): Promise<Blob>;
}
type ZipCtor = { loadAsync(data: Blob | ArrayBuffer): Promise<ZipLike> };

interface PageGeometry {
  width: number; // twips
  height: number;
  left: number;
  top: number;
}

/** Rewrites the document parts so docx-preview positions page-anchored objects correctly. Returns the original on any problem. */
export async function prepareDocx(blob: Blob, JSZip: ZipCtor): Promise<Blob> {
  try {
    const zip = await JSZip.loadAsync(blob);
    let changed = false;
    const parts = Object.keys(zip.files).filter((p) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(p));
    for (const part of parts) {
      const xml = await zip.file(part)?.async('string');
      if (!xml) continue;
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) continue;
      let partChanged = removeHiddenStrokes(doc);
      if (part === 'word/document.xml') partChanged = fixPageAnchors(doc) || partChanged;
      if (partChanged) {
        zip.file(part, new XMLSerializer().serializeToString(doc));
        changed = true;
      }
    }
    return changed ? await zip.generateAsync({ type: 'blob', mimeType: blob.type }) : blob;
  } catch (e) {
    console.warn('docx pre-processing skipped:', e);
    return blob;
  }
}

/** VML shapes with stroked="f" have no outline, but docx-preview still applies their <v:stroke> settings. */
function removeHiddenStrokes(doc: Document): boolean {
  let changed = false;
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    if (el.prefix !== 'v' || el.getAttribute('stroked') !== 'f') continue;
    for (const child of Array.from(el.children)) {
      if (child.localName === 'stroke') {
        child.remove();
        changed = true;
      }
    }
  }
  return changed;
}

const twips = (el: Element | null | undefined, attr: string, fallback: number) => {
  const v = el?.getAttributeNS(W, attr) ?? el?.getAttribute(`w:${attr}`);
  const n = v ? Number.parseInt(v, 10) : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
};

function geometry(sectPr: Element | null): PageGeometry {
  const sz = sectPr?.getElementsByTagNameNS(W, 'pgSz')[0];
  const mar = sectPr?.getElementsByTagNameNS(W, 'pgMar')[0];
  return { width: twips(sz, 'w', 11906), height: twips(sz, 'h', 16838), left: twips(mar, 'left', 1440), top: twips(mar, 'top', 1440) };
}

/** Does this paragraph start a page: the first block of a section, after a page break, or with page-break-before. */
function startsPage(block: Element, prev: Element | null, sectionStart: boolean): boolean {
  if (sectionStart) return true;
  if (block.getElementsByTagNameNS(W, 'pageBreakBefore').length) return true;
  if (!prev) return false;
  return Array.from(prev.getElementsByTagNameNS(W, 'br')).some((br) => (br.getAttributeNS(W, 'type') ?? br.getAttribute('w:type')) === 'page');
}

/**
 * docx-preview offsets "wrap none" anchors from the paragraph's corner, which sits at the page margins. Anchors
 * measured from the page edge are converted to margin-relative offsets (negative where they reach into the margin).
 * Vertical offsets are converted only when the paragraph starts a page, where paragraph top = top margin.
 */
function fixPageAnchors(doc: Document): boolean {
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  if (!body) return false;
  let changed = false;

  // Walk top-level blocks, splitting them into sections (a section ends at a paragraph carrying a sectPr).
  const blocks = Array.from(body.children).filter((c) => c.namespaceURI === W && (c.localName === 'p' || c.localName === 'tbl'));
  let section: Element[] = [];
  const flush = (sectPr: Element | null) => {
    const page = geometry(sectPr);
    section.forEach((block, i) => {
      for (const anchor of Array.from(block.getElementsByTagNameNS(WP, 'anchor'))) {
        if (!anchor.getElementsByTagNameNS(WP, 'wrapNone').length) continue; // other wraps aren't offset by docx-preview
        if (hasAncestor(anchor, 'tc')) continue; // table cells have their own origin
        const extent = anchor.getElementsByTagNameNS(WP, 'extent')[0];
        const cx = Number(extent?.getAttribute('cx') ?? 0);
        const cy = Number(extent?.getAttribute('cy') ?? 0);
        const h = child(anchor, 'positionH');
        const v = child(anchor, 'positionV');
        if (h && h.getAttribute('relativeFrom') === 'page') {
          changed = rebase(doc, h, pageOffset(h, page.width * EMU_PER_TWIP, cx) - page.left * EMU_PER_TWIP) || changed;
        }
        if (v && v.getAttribute('relativeFrom') === 'page' && startsPage(block, section[i - 1] ?? null, i === 0)) {
          changed = rebase(doc, v, pageOffset(v, page.height * EMU_PER_TWIP, cy) - page.top * EMU_PER_TWIP) || changed;
        }
      }
    });
    section = [];
  };
  for (const block of blocks) {
    section.push(block);
    const pPr = block.localName === 'p' ? child(block, 'pPr') : null;
    const sectPr = pPr ? child(pPr, 'sectPr') : null;
    if (sectPr) flush(sectPr);
  }
  flush(child(body, 'sectPr'));
  return changed;
}

function hasAncestor(el: Element, localName: string) {
  for (let p = el.parentElement; p; p = p.parentElement) if (p.localName === localName && p.namespaceURI === W) return true;
  return false;
}

const child = (el: Element, localName: string) => Array.from(el.children).find((c) => c.localName === localName) ?? null;

/** Offset from the page edge in EMU, from either posOffset or align. */
function pageOffset(pos: Element, pageSize: number, size: number): number {
  const offset = child(pos, 'posOffset');
  if (offset) return Number.parseInt(offset.textContent ?? '0', 10) || 0;
  switch (child(pos, 'align')?.textContent) {
    case 'right':
    case 'bottom':
      return pageSize - size;
    case 'center':
      return (pageSize - size) / 2;
    default:
      return 0;
  }
}

function rebase(doc: Document, pos: Element, emu: number): boolean {
  const node = doc.createElementNS(WP, 'wp:posOffset');
  node.textContent = String(Math.round(emu));
  while (pos.firstChild) pos.removeChild(pos.firstChild);
  pos.appendChild(node);
  pos.setAttribute('relativeFrom', 'margin');
  return true;
}

/** A CSS length in pt from an inline style value ("841.9pt", "36px"), or null. */
function cssPt(value: string | null | undefined): number | null {
  const m = /^(-?[\d.]+)(pt|px)?$/.exec(value?.trim() ?? '');
  if (!m) return null;
  const n = Number.parseFloat(m[1]);
  return m[2] === 'px' ? n * 0.75 : n;
}

/** Grows a page's top or bottom padding to at least `pt`, so body text clears a header or footer shape. */
function reserve(page: HTMLElement, side: 'paddingTop' | 'paddingBottom', pt: number) {
  const current = cssPt(page.style[side]) ?? 0;
  if (pt > current) page.style[side] = `${pt}pt`;
}

/** Reads a CSS length (pt, px, in, cm, mm) from a VML style string, in pt. */
function styleLength(style: string, prop: string): number | null {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*(-?[\\d.]+)(pt|px|in|cm|mm)?`, 'i').exec(style);
  if (!m) return null;
  const n = Number.parseFloat(m[1]);
  const unit = (m[2] ?? 'px').toLowerCase();
  return unit === 'pt' ? n : unit === 'px' ? n * 0.75 : unit === 'in' ? n * 72 : unit === 'cm' ? (n * 72) / 2.54 : (n * 72) / 25.4;
}
const styleValue = (style: string, prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(style)?.[1].trim() ?? null;

/**
 * After rendering: rebuild VML shapes (rendered as SVG) as HTML boxes so their text box content shows, and pin
 * shapes anchored to the page to their page instead of the paragraph (or footer) they sit in.
 */
export function fixVmlShapes(root: HTMLElement): void {
  for (const svg of Array.from(root.querySelectorAll<SVGSVGElement>('svg'))) {
    const style = svg.getAttribute('style') ?? '';
    if (!/mso-|v-text-anchor/.test(style)) continue; // not from VML
    const shape = svg.firstElementChild;
    const textbox = svg.querySelector('foreignObject');
    const pageX = /mso-position-horizontal-relative\s*:\s*page/i.test(style);
    const pageY = /mso-position-vertical-relative\s*:\s*page/i.test(style);
    if (!textbox && !(pageX && pageY)) continue;

    const width = styleLength(style, 'width');
    const height = styleLength(style, 'height');
    const left = styleLength(style, 'margin-left') ?? styleLength(style, 'left') ?? 0;
    const top = styleLength(style, 'margin-top') ?? styleLength(style, 'top') ?? 0;

    let box: HTMLElement | SVGSVGElement = svg;
    if (textbox && shape && shape.localName !== 'image') {
      const div = document.createElement('div');
      div.className = 'docx-vml-box';
      const fill = shape.getAttribute('fill');
      if (fill && fill !== 'none') div.style.background = fill;
      const stroke = shape.getAttribute('stroke');
      if (stroke && stroke !== 'none') div.style.border = `${shape.getAttribute('stroke-width') ?? '0.75pt'} solid ${stroke}`;
      if (shape.localName === 'ellipse') div.style.borderRadius = '50%';
      // Word's default text box inset: 0.1in left/right, 0.05in top/bottom.
      div.style.padding = '3.6pt 7.2pt';
      div.style.boxSizing = 'border-box';
      div.style.overflow = 'hidden';
      div.style.display = 'flex';
      div.style.flexDirection = 'column';
      const anchor = styleValue(style, 'v-text-anchor');
      div.style.justifyContent = anchor?.startsWith('middle') ? 'center' : anchor?.startsWith('bottom') ? 'flex-end' : 'flex-start';
      // mso-wrap-style:none: Word never wraps the text, the box grows to fit it.
      if (/mso-wrap-style\s*:\s*none/i.test(style)) {
        div.style.whiteSpace = 'nowrap';
        div.style.overflow = 'visible';
      }
      while (textbox.firstChild) div.appendChild(textbox.firstChild);
      // docx-preview sets white-space on each run, so no-wrap has to reach the text itself ('pre' keeps its spacing).
      if (div.style.whiteSpace === 'nowrap') div.querySelectorAll<HTMLElement>('*').forEach((el) => (el.style.whiteSpace = 'pre'));
      box = div;
    }
    box.style.position = 'absolute';
    if (width != null) box.style.width = `${width}pt`;
    if (height != null) box.style.height = `${height}pt`;
    box.style.margin = '0';

    // Only shapes pinned to the page on both axes move; one page-relative axis alone has no reliable origin here.
    const page = pageX && pageY ? svg.closest<HTMLElement>('section') : null;
    if (page) {
      const inFooter = !!svg.closest('footer');
      const inHeader = !!svg.closest('header');
      const pageHeight = cssPt(page.style.minHeight);
      page.style.position = 'relative';
      box.style.left = `${left}pt`;
      if (inFooter && pageHeight && height != null) {
        // docx-preview doesn't split pages by height, so a page can run longer than the paper size. Footer shapes keep
        // their distance from the page bottom, and the page reserves that band so body text never runs underneath.
        const fromBottom = pageHeight - top - height;
        box.style.bottom = `${fromBottom}pt`;
        reserve(page, 'paddingBottom', pageHeight - top);
      } else {
        box.style.top = `${top}pt`;
        if (inHeader && height != null) reserve(page, 'paddingTop', top + height);
      }
      if (box !== svg) svg.replaceWith(document.createComment('vml'));
      page.appendChild(box);
    } else {
      box.style.marginLeft = `${left}pt`;
      box.style.marginTop = `${top}pt`;
      if (box !== svg) svg.replaceWith(box);
    }
  }
}
