import JSZip from 'jszip';
import { DOMParser as XmldomParser, XMLSerializer as XmldomSerializer } from '@xmldom/xmldom';

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';

/**
 * XML parser/serializer that works everywhere the toolkit runs:
 * the main thread (native DOMParser), Web Workers (no DOMParser → @xmldom/xmldom), Node and jsdom.
 */
function makeParser(): { parseFromString(text: string, type: string): Document } {
  if (typeof DOMParser !== 'undefined') return new DOMParser();
  return new XmldomParser() as unknown as { parseFromString(text: string, type: string): Document };
}

function makeSerializer(): { serializeToString(node: Node): string } {
  if (typeof XMLSerializer !== 'undefined') return new XMLSerializer();
  return new XmldomSerializer() as unknown as { serializeToString(node: Node): string };
}

export function parseXml(xmlText: string): Document {
  let doc: Document;
  try {
    doc = makeParser().parseFromString(xmlText, 'application/xml');
  } catch (err) {
    throw new Error(`Invalid XML in .docx archive: ${(err as Error).message?.slice(0, 180) ?? 'parse error'}`);
  }
  const parserErr = doc.getElementsByTagName('parsererror')[0];
  if (parserErr) {
    throw new Error(`Invalid XML in .docx archive: ${parserErr.textContent?.slice(0, 180) ?? 'parse error'}`);
  }
  return doc;
}

export function serializeXml(doc: Document): string {
  let out = makeSerializer().serializeToString(doc);
  if (!out.startsWith('<?xml')) {
    out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + out;
  }
  return out;
}

/**
 * Query elements by local name regardless of namespace prefix implementation differences.
 */
export function getByLocalName(root: Document | Element, localName: string): Element[] {
  const nsList = root.getElementsByTagNameNS(W_NS, localName);
  if (nsList && nsList.length > 0) {
    return Array.from(nsList);
  }
  const prefixed = root.getElementsByTagName(`w:${localName}`);
  if (prefixed && prefixed.length > 0) {
    return Array.from(prefixed);
  }
  return Array.from(root.getElementsByTagName(localName));
}

export function getDirectChild(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const node = parent.childNodes[i];
    if (node.nodeType === 1) {
      const el = node as Element;
      const ln = el.localName || el.tagName.replace(/^.*:/, '');
      if (ln === localName) return el;
    }
  }
  return null;
}

export function getAttrW(el: Element | null, attrLocal: string): string | null {
  if (!el) return null;
  return (
    el.getAttribute(`w:${attrLocal}`) ??
    el.getAttributeNS(W_NS, attrLocal) ??
    el.getAttribute(attrLocal)
  );
}

export function setAttrW(el: Element, attrLocal: string, val: string): void {
  if (el.hasAttribute(attrLocal) && !el.hasAttribute(`w:${attrLocal}`)) {
    el.removeAttribute(attrLocal);
  }
  el.setAttribute(`w:${attrLocal}`, val);
}

/**
 * Insert a child element into <w:pPr> or <w:rPr> or <w:sectPr> respecting exact ECMA-376 sequence!
 */
const PPR_ORDER = [
  'pStyle',
  'keepNext',
  'keepLines',
  'pageBreakBefore',
  'framePr',
  'widowControl',
  'numPr',
  'suppressLineNumbers',
  'pBdr',
  'shd',
  'tabs',
  'suppressAutoHyphens',
  'kinsoku',
  'wordWrap',
  'overflowPunct',
  'topLinePunct',
  'autoSpaceDE',
  'autoSpaceDN',
  'bidi',
  'adjustRightInd',
  'snapToGrid',
  'spacing',
  'ind',
  'contextualSpacing',
  'mirrorIndents',
  'suppressOverlap',
  'jc',
  'textDirection',
  'textAlignment',
  'textboxTightWrap',
  'outlineLvl',
  'divId',
  'cnfStyle',
  'rPr',
  'sectPr',
  'pPrChange'
];

const RPR_ORDER = [
  'rStyle',
  'rFonts',
  'b',
  'bCs',
  'i',
  'iCs',
  'caps',
  'smallCaps',
  'strike',
  'dstrike',
  'outline',
  'shadow',
  'emboss',
  'imprint',
  'noProof',
  'snapToGrid',
  'vanish',
  'webHidden',
  'color',
  'spacing',
  'w',
  'kern',
  'position',
  'sz',
  'szCs',
  'highlight',
  'u',
  'effect',
  'bdr',
  'shd',
  'fitText',
  'vertAlign',
  'rtl',
  'cs',
  'em',
  'lang',
  'eastAsianLayout',
  'specVanish',
  'oMath',
  'rPrChange'
];

const SECTPR_ORDER = [
  'headerReference',
  'footerReference',
  'footnotePr',
  'endnotePr',
  'type',
  'pgSz',
  'pgMar',
  'paperSrc',
  'pgBorders',
  'lnNumType',
  'pgNumType',
  'cols',
  'formProt',
  'vAlign',
  'noEndnote',
  'titlePg',
  'textDirection',
  'bidi',
  'rtlGutter',
  'docGrid',
  'printerSettings',
  'sectPrChange'
];

function insertOrdered(parent: Element, childLocalName: string, orderList: string[]): Element {
  const existing = getDirectChild(parent, childLocalName);
  if (existing) return existing;

  const doc = parent.ownerDocument;
  const newEl = doc.createElementNS(W_NS, `w:${childLocalName}`);
  const targetIdx = orderList.indexOf(childLocalName);

  if (targetIdx !== -1) {
    for (let i = 0; i < parent.childNodes.length; i += 1) {
      const node = parent.childNodes[i];
      if (node.nodeType === 1) {
        const el = node as Element;
        const ln = el.localName || el.tagName.replace(/^.*:/, '');
        const idx = orderList.indexOf(ln);
        if (idx > targetIdx) {
          parent.insertBefore(newEl, el);
          return newEl;
        }
      }
    }
  }
  parent.appendChild(newEl);
  return newEl;
}

export function ensurePPrChild(pPr: Element, childLocalName: string): Element {
  return insertOrdered(pPr, childLocalName, PPR_ORDER);
}

export function ensureRPrChild(rPr: Element, childLocalName: string): Element {
  return insertOrdered(rPr, childLocalName, RPR_ORDER);
}

export function ensureSectPrChild(sectPr: Element, childLocalName: string): Element {
  return insertOrdered(sectPr, childLocalName, SECTPR_ORDER);
}

export function ensureFirstChild(parent: Element, childLocalName: string): Element {
  const existing = getDirectChild(parent, childLocalName);
  if (existing) return existing;
  const newEl = parent.ownerDocument.createElementNS(W_NS, `w:${childLocalName}`);
  parent.insertBefore(newEl, parent.firstChild);
  return newEl;
}

export function isInsideMathOrSymbol(el: Element): boolean {
  let cur: Node | null = el;
  while (cur && cur.nodeType === 1) {
    const e = cur as Element;
    const ln = e.localName || e.tagName.replace(/^.*:/, '');
    if (ln === 'oMath' || ln === 'oMathPara' || e.namespaceURI === M_NS) {
      return true;
    }
    cur = cur.parentNode;
  }
  const rPr = getDirectChild(el, 'rPr');
  const rFonts = rPr ? getDirectChild(rPr, 'rFonts') : null;
  if (rFonts) {
    const ascii = (getAttrW(rFonts, 'ascii') || '').toLowerCase();
    if (ascii.includes('symbol') || ascii.includes('wingdings') || ascii.includes('cambria math')) {
      return true;
    }
  }
  return false;
}

export function paragraphText(p: Element): string {
  const tNodes = getByLocalName(p, 't');
  return tNodes.map((t) => t.textContent ?? '').join('');
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

export function containsLatin(text: string): boolean {
  return /[A-Za-z]/.test(text);
}

export function twipsToCm(twips: number): number {
  return Math.round((twips / 566.929) * 100) / 100;
}

export function cmToTwips(cm: number): number {
  return Math.round(cm * 566.929);
}

/**
 * Extracts exact ordered text content across every Word story in a .docx zip
 * and computes its SHA-256 hex digest to prove 100% text immutability during Safe Auto-Fix.
 */
export async function computeDocxTextFingerprint(zip: JSZip): Promise<{
  sha256: string;
  totalChars: number;
  storyCount: number;
}> {
  const storyPaths = Object.keys(zip.files)
    .filter((p) => /^word\/(document|footnotes|endnotes|header\d+|footer\d+)\.xml$/i.test(p))
    .sort();

  const segments: string[] = [];
  for (const path of storyPaths) {
    const xmlStr = await zip.file(path)!.async('string');
    const doc = parseXml(xmlStr);
    const paragraphs = getByLocalName(doc, 'p');
    const storyText = paragraphs.map((p) => paragraphText(p)).join('\n');
    segments.push(`===STORY:${path}===\n${storyText}`);
  }

  const combined = segments.join('\n');
  const bytes = new TextEncoder().encode(combined);
  const digestBuf = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digestBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    sha256,
    totalChars: combined.length,
    storyCount: storyPaths.length
  };
}

/**
 * Validate that an uploaded ArrayBuffer is a real .docx zip (and not a legacy .doc or password-encrypted OLE container).
 */
export async function loadAndValidateDocx(buffer: ArrayBuffer, fileName = 'thesis.docx'): Promise<JSZip> {
  if (!buffer || buffer.byteLength < 64) {
    throw new Error('EMPTY_OR_TINY_FILE');
  }
  const head = new Uint8Array(buffer.slice(0, 8));
  // OLE2 Compound Document signature D0 CF 11 E0 -> either legacy .doc or password-encrypted .docx!
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
    if (fileName.toLowerCase().endsWith('.doc')) {
      throw new Error('LEGACY_DOC_FORMAT');
    }
    throw new Error('ENCRYPTED_OR_OLE_DOCX');
  }
  // PK\x03\x04 zip signature
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    throw new Error('NOT_A_VALID_DOCX_ZIP');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('CORRUPTED_ZIP_ARCHIVE');
  }

  if (!zip.file('word/document.xml')) {
    throw new Error('MISSING_WORD_DOCUMENT_XML');
  }

  return zip;
}
