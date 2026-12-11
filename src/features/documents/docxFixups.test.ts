import JSZip from 'jszip';
import { fixVmlShapes, prepareDocx } from './docxFixups';

const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:v="urn:schemas-microsoft-com:vml"',
].join(' ');

const anchor = (h: string, v: string) =>
  `<w:r><w:drawing><wp:anchor behindDoc="0"><wp:positionH relativeFrom="page">${h}</wp:positionH><wp:positionV relativeFrom="page">${v}</wp:positionV><wp:extent cx="914400" cy="457200"/><wp:wrapNone/></wp:anchor></w:drawing></w:r>`;

async function docx(body: string, footer?: string) {
  const zip = new JSZip();
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:left="720" w:top="1440"/></w:sectPr></w:body></w:document>`);
  if (footer) zip.file('word/footer1.xml', `<?xml version="1.0"?><w:ftr ${NS}>${footer}</w:ftr>`);
  return zip.generateAsync({ type: 'blob' });
}

async function read(blob: Blob, part: string) {
  return (await JSZip.loadAsync(await blob.arrayBuffer())).file(part)!.async('string');
}

describe('prepareDocx', () => {
  it('rebases page-anchored objects on the first paragraph to the page margins', async () => {
    const out = await prepareDocx(await docx(`<w:p>${anchor('<wp:posOffset>0</wp:posOffset>', '<wp:posOffset>100</wp:posOffset>')}</w:p>`), JSZip);
    const xml = await read(out, 'word/document.xml');
    expect(xml).toContain('<wp:positionH relativeFrom="margin"><wp:posOffset>-457200</wp:posOffset>'); // 720 twips × 635
    expect(xml).toContain('<wp:positionV relativeFrom="margin"><wp:posOffset>-914300</wp:posOffset>'); // 100 − 1440 × 635
  });

  it('turns horizontal alignment into an offset', async () => {
    const out = await prepareDocx(await docx(`<w:p>${anchor('<wp:align>right</wp:align>', '<wp:posOffset>0</wp:posOffset>')}</w:p>`), JSZip);
    // page width 11906 × 635 − extent 914400 − left margin 720 × 635
    expect(await read(out, 'word/document.xml')).toContain(`<wp:posOffset>${11906 * 635 - 914400 - 720 * 635}</wp:posOffset>`);
  });

  it('leaves the vertical position alone mid-page, where the paragraph top is unknown', async () => {
    const out = await prepareDocx(await docx(`<w:p/><w:p>${anchor('<wp:posOffset>0</wp:posOffset>', '<wp:posOffset>100</wp:posOffset>')}</w:p>`), JSZip);
    expect(await read(out, 'word/document.xml')).toContain('<wp:positionV relativeFrom="page"><wp:posOffset>100</wp:posOffset>');
  });

  it('drops the outline of VML shapes marked stroked="f"', async () => {
    const out = await prepareDocx(await docx('<w:p/>', '<w:p><w:r><w:pict><v:rect stroked="f"><v:stroke color="#3465a4"/></v:rect></w:pict></w:r></w:p>'), JSZip);
    expect(await read(out, 'word/footer1.xml')).not.toContain('v:stroke');
  });

  it('returns the original file when nothing needs changing, or the file is not a docx', async () => {
    const plain = await docx('<w:p><w:r><w:t>Hello</w:t></w:r></w:p>');
    expect(await prepareDocx(plain, JSZip)).toBe(plain);
    const junk = new Blob(['not a zip']);
    expect(await prepareDocx(junk, JSZip)).toBe(junk);
  });
});

describe('fixVmlShapes', () => {
  function page(inner: string) {
    const root = document.createElement('div');
    root.innerHTML = `<section class="docx" style="min-height: 841.9pt; padding-bottom: 38.85pt">${inner}</section>`;
    return root;
  }
  const vml = (style: string) =>
    `<svg style="position:absolute;${style}"><rect fill="#279793"><foreignObject><p>Footer text</p></foreignObject></rect></svg>`;

  it('rebuilds a page-anchored footer text box at the page bottom and keeps body text clear of it', () => {
    const root = page(`<footer><p>${vml('margin-left:0pt;margin-top:793.65pt;width:629.95pt;height:48.9pt;v-text-anchor:middle;mso-position-horizontal-relative:page;mso-position-vertical-relative:page')}</p></footer>`);
    fixVmlShapes(root);
    const section = root.querySelector('section')!;
    const box = section.querySelector<HTMLElement>(':scope > .docx-vml-box')!;
    expect(root.querySelector('svg')).toBeNull();
    expect(box.textContent).toBe('Footer text');
    expect(box.style.background).toContain('rgb(39, 151, 147)');
    expect(Number.parseFloat(box.style.bottom)).toBeCloseTo(841.9 - 793.65 - 48.9);
    expect(Number.parseFloat(section.style.paddingBottom)).toBeCloseTo(841.9 - 793.65);
    expect(box.style.justifyContent).toBe('center');
  });

  it('keeps no-wrap text boxes on one line', () => {
    const root = page(`<article><p>${vml('margin-left:36pt;margin-top:68.85pt;width:128.25pt;height:21.15pt;mso-wrap-style:none;mso-position-horizontal-relative:page;mso-position-vertical-relative:page')}</p></article>`);
    fixVmlShapes(root);
    const box = root.querySelector<HTMLElement>('.docx-vml-box')!;
    expect(box.style.top).toBe('68.85pt');
    expect(box.style.left).toBe('36pt');
    expect(box.style.whiteSpace).toBe('nowrap');
    expect(box.querySelector<HTMLElement>('p')!.style.whiteSpace).toBe('pre');
  });

  it('ignores SVG that did not come from VML', () => {
    const root = page('<article><svg style="width:10px"><rect/></svg></article>');
    fixVmlShapes(root);
    expect(root.querySelector('svg')).not.toBeNull();
  });
});
