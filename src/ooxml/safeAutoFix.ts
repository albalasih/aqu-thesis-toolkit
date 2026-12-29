import { RulesConfig } from '../schemas/configSchema';
import {
  cmToTwips,
  computeDocxTextFingerprint,
  containsArabic,
  ensureFirstChild,
  ensurePPrChild,
  ensureRPrChild,
  ensureSectPrChild,
  getAttrW,
  getByLocalName,
  getDirectChild,
  isInsideMathOrSymbol,
  loadAndValidateDocx,
  paragraphText,
  parseXml,
  serializeXml,
  setAttrW,
  W_NS
} from './xmlUtils';
import { StyleResolver } from './styleResolver';

export interface SafeAutoFixOptions {
  thesisLanguage: 'ar' | 'en';
  paperMargins: boolean;
  fontsSizes: boolean;
  spacingIndent: boolean;
  blackText: boolean;
  centerMedia: boolean;
  chapterBreaks: boolean;
}

export interface SafeAutoFixResult {
  outputBytes: ArrayBuffer;
  suggestedFileName: string;
  integrityVerified: boolean;
  sha256Before: string;
  sha256After: string;
  totalCharsVerified: number;
  changesAr: string[];
  changesEn: string[];
}

function isTableDescendant(el: Element): boolean {
  let cur: Node | null = el.parentNode;
  while (cur && cur.nodeType === 1) {
    const ln = (cur as Element).localName || (cur as Element).tagName.replace(/^.*:/, '');
    if (ln === 'tbl' || ln === 'tc') return true;
    cur = cur.parentNode;
  }
  return false;
}

const PROTECTED_FONT_RE = /symbol|wingdings|webdings|math|courier|consolas|mono|menlo|lucida console/i;
const THEME_FONT_ATTRS = ['asciiTheme', 'hAnsiTheme', 'cstheme', 'eastAsiaTheme'];
const THEME_COLOR_ATTRS = ['themeColor', 'themeShade', 'themeTint'];

function removeAttrW(el: Element, local: string): void {
  if (el.hasAttribute(`w:${local}`)) el.removeAttribute(`w:${local}`);
  else el.removeAttributeNS(W_NS, local);
}

/** True when an rFonts element names a font that must never be replaced (math, symbols, code). */
function isProtectedFonts(rf: Element): boolean {
  const names = ['ascii', 'hAnsi', 'cs'].map((a) => getAttrW(rf, a) || '').join(' ');
  return PROTECTED_FONT_RE.test(names);
}

/**
 * Sets the official fonts and removes theme font attributes, which Word otherwise
 * prefers over the explicit names (so the change would silently have no effect).
 */
function setOfficialFonts(rf: Element): void {
  for (const a of THEME_FONT_ATTRS) removeAttrW(rf, a);
  setAttrW(rf, 'ascii', 'Times New Roman');
  setAttrW(rf, 'hAnsi', 'Times New Roman');
  setAttrW(rf, 'cs', 'Simplified Arabic');
}

function setBlack(colorEl: Element): boolean {
  const val = (getAttrW(colorEl, 'val') || 'auto').toLowerCase();
  const hasTheme = THEME_COLOR_ATTRS.some((a) => getAttrW(colorEl, a) !== null);
  if (!hasTheme && (val === 'auto' || val === '000000')) return false;
  for (const a of THEME_COLOR_ATTRS) removeAttrW(colorEl, a);
  setAttrW(colorEl, 'val', '000000');
  return true;
}

/** Ensures a style has a pPr/rPr child in schema order (pPr before rPr, both before table props). */
function ensureStyleChild(styleEl: Element, local: 'pPr' | 'rPr'): Element {
  const existing = getDirectChild(styleEl, local);
  if (existing) return existing;
  const el = styleEl.ownerDocument!.createElementNS(W_NS, `w:${local}`);
  const before =
    (local === 'pPr' ? getDirectChild(styleEl, 'rPr') : null) ||
    getDirectChild(styleEl, 'tblPr') ||
    getDirectChild(styleEl, 'trPr') ||
    getDirectChild(styleEl, 'tcPr') ||
    getDirectChild(styleEl, 'tblStylePr');
  if (before) styleEl.insertBefore(el, before);
  else styleEl.appendChild(el);
  return el;
}

function paragraphIsArabic(text: string): boolean {
  const ar = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const la = (text.match(/[A-Za-z]/g) || []).length;
  return ar >= la;
}

/**
 * Safe Auto-Fix Engine:
 * Modifies ONLY formatting attributes (margins, paper size, fonts incl. Complex Script,
 * font sizes, line spacing, indent, text color, centering, Heading 1 breaks) on a cloned archive,
 * and enforces a cryptographic SHA-256 plain-text equality check across all Word stories
 * before returning the new file.
 */
export async function applySafeAutoFix(
  buffer: ArrayBuffer,
  originalFileName: string,
  rules: RulesConfig,
  opts: SafeAutoFixOptions
): Promise<SafeAutoFixResult> {
  const zip = await loadAndValidateDocx(buffer, originalFileName);
  const beforeFp = await computeDocxTextFingerprint(zip);
  // Resolve styles from the ORIGINAL file (localized style ids, heading levels, Normal style)
  const resolver = await StyleResolver.fromZip(zip);

  const isAr = opts.thesisLanguage === 'ar';
  const langRules = isAr ? rules.arabic : rules.english;
  const changesAr: string[] = [];
  const changesEn: string[] = [];

  const docXmlStr = await zip.file('word/document.xml')!.async('string');
  const doc = parseXml(docXmlStr);

  // 1. Paper size A4 & Margins across all sections (preserving landscape orientation!)
  if (opts.paperMargins) {
    const sectPrs = getByLocalName(doc, 'sectPr');
    let fixedSections = 0;
    const topTw = cmToTwips(langRules.marginsCm.top);
    const bottomTw = cmToTwips(langRules.marginsCm.bottom);
    const rightTw = cmToTwips(langRules.marginsCm.right);
    const leftTw = cmToTwips(langRules.marginsCm.left);

    for (const sp of sectPrs) {
      const pgSz = ensureSectPrChild(sp, 'pgSz');
      const isLandscape = getAttrW(pgSz, 'orient') === 'landscape';
      setAttrW(pgSz, 'w', String(isLandscape ? rules.paper.heightTwips : rules.paper.widthTwips));
      setAttrW(pgSz, 'h', String(isLandscape ? rules.paper.widthTwips : rules.paper.heightTwips));

      const pgMar = ensureSectPrChild(sp, 'pgMar');
      setAttrW(pgMar, 'top', String(topTw));
      setAttrW(pgMar, 'bottom', String(bottomTw));
      if (!isLandscape) {
        setAttrW(pgMar, 'right', String(rightTw));
        setAttrW(pgMar, 'left', String(leftTw));
      }
      if (!getAttrW(pgMar, 'header')) setAttrW(pgMar, 'header', '709');
      if (!getAttrW(pgMar, 'footer')) setAttrW(pgMar, 'footer', '709');
      if (!getAttrW(pgMar, 'gutter')) setAttrW(pgMar, 'gutter', '0');
      fixedSections += 1;
    }
    if (fixedSections > 0) {
      changesAr.push(
        `ضبط حجم الورق A4 والهوامش الرسمية (يمين ${langRules.marginsCm.right} سم، يسار ${langRules.marginsCm.left} سم، أعلى ${langRules.marginsCm.top} سم، أسفل ${langRules.marginsCm.bottom} سم) في ${fixedSections} مقطع.`
      );
      changesEn.push(
        `Set A4 paper size and official margins (Right ${langRules.marginsCm.right} cm, Left ${langRules.marginsCm.left} cm, Top ${langRules.marginsCm.top} cm, Bottom ${langRules.marginsCm.bottom} cm) across ${fixedSections} section(s).`
      );
    }
  }

  // 2. Update styles.xml: docDefaults, Normal, headings (by built-in name), and style colors
  let styleColorFixes = 0;
  if ((opts.fontsSizes || opts.spacingIndent || opts.blackText) && zip.file('word/styles.xml')) {
    const stylesDoc = parseXml(await zip.file('word/styles.xml')!.async('string'));
    const bodyHalfPt = String(Math.round(langRules.sizesPt.body * 2));
    const h1HalfPt = String(Math.round(langRules.sizesPt.chapterHeading * 2));
    const h2HalfPt = String(Math.round(langRules.sizesPt.subheading * 2));
    const bodyLineTw = String(Math.round(langRules.lineSpacing.body * 240));

    if (opts.fontsSizes) {
      for (const rf of getByLocalName(stylesDoc, 'rFonts')) {
        if (isProtectedFonts(rf)) continue;
        setOfficialFonts(rf);
      }
      // docDefaults: make sure runs that inherit nothing still get the official fonts
      const rPrDefault = getByLocalName(stylesDoc, 'rPrDefault')[0];
      const defRPr = rPrDefault ? getDirectChild(rPrDefault, 'rPr') : null;
      if (defRPr) {
        const rf = ensureRPrChild(defRPr, 'rFonts');
        if (!isProtectedFonts(rf)) setOfficialFonts(rf);
      }
    }

    for (const styleEl of getByLocalName(stylesDoc, 'style')) {
      const stId = getAttrW(styleEl, 'styleId') || '';
      const stType = getAttrW(styleEl, 'type') || 'paragraph';
      const isNormalStyle = stType === 'paragraph' && getAttrW(styleEl, 'default') === '1';
      const level = stType === 'paragraph' ? resolver.headingLevelOfStyle(stId) : null;
      const isFrontStyle = stId === 'AQUFrontHeading' || stId === 'Front' || stId === 'ListTitle';
      const styleName = resolver.styleName(stId);
      const isCodeStyle = /code|html|macro|plain text/.test(styleName);

      if (opts.fontsSizes && !isCodeStyle) {
        if (isNormalStyle) {
          const rPr = ensureStyleChild(styleEl, 'rPr');
          setOfficialFonts(ensureRPrChild(rPr, 'rFonts'));
          setAttrW(ensureRPrChild(rPr, 'sz'), 'val', bodyHalfPt);
          setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', bodyHalfPt);
        } else if (level === 1 || isFrontStyle) {
          const rPr = ensureStyleChild(styleEl, 'rPr');
          setAttrW(ensureRPrChild(rPr, 'sz'), 'val', h1HalfPt);
          setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', h1HalfPt);
          ensureRPrChild(rPr, 'b');
          ensureRPrChild(rPr, 'bCs');
        } else if (level === 2 || level === 3) {
          const rPr = ensureStyleChild(styleEl, 'rPr');
          setAttrW(ensureRPrChild(rPr, 'sz'), 'val', h2HalfPt);
          setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', h2HalfPt);
          ensureRPrChild(rPr, 'b');
          ensureRPrChild(rPr, 'bCs');
        }
      }

      // Word's built-in headings, hyperlinks and titles are blue by default; the guide requires black text.
      if (opts.blackText && (stType === 'paragraph' || stType === 'character')) {
        const rPr = getDirectChild(styleEl, 'rPr');
        const colorEl = rPr ? getDirectChild(rPr, 'color') : null;
        if (colorEl && setBlack(colorEl)) styleColorFixes += 1;
      }

      if (opts.spacingIndent && isNormalStyle) {
        const pPr = ensureStyleChild(styleEl, 'pPr');
        const sp = ensurePPrChild(pPr, 'spacing');
        setAttrW(sp, 'line', bodyLineTw);
        setAttrW(sp, 'lineRule', 'auto');
        const ind = ensurePPrChild(pPr, 'ind');
        removeAttrW(ind, 'hanging');
        removeAttrW(ind, 'firstLineChars');
        setAttrW(ind, 'firstLine', '0');
      }
    }

    zip.file('word/styles.xml', serializeXml(stylesDoc));
  }

  // 3. Paragraph & Run traversal inside word/document.xml
  const paragraphs = getByLocalName(doc, 'p');
  let fontFixedRuns = 0;
  let sizeFixedRuns = 0;
  let colorFixedRuns = 0;
  let spacingFixedParas = 0;
  let chapterFixedParas = 0;
  let centeredImages = 0;
  let pastFirstHeading = false;

  for (const p of paragraphs) {
    const rp = resolver.paragraph(p); // resolved before any change to this paragraph
    const txt = paragraphText(p).trim();
    const hasDrawing = getByLocalName(p, 'drawing').length > 0;
    const inTable = isTableDescendant(p);
    const pPr = getDirectChild(p, 'pPr');
    const styleId = rp.styleId;
    const jcVal = rp.jc || '';

    const isHeading1 = rp.headingLevel === 1 || /^(الفصل\s+|Chapter\s+)/i.test(txt);
    const isHeading2Plus = rp.headingLevel !== null && rp.headingLevel >= 2;
    const isFrontHeading =
      styleId === 'AQUFrontHeading' ||
      styleId === 'Front' ||
      styleId === 'ListTitle' ||
      /^(إقرار|Declaration|شكر وعرفان|Acknowledgements|الملخص|Abstract|المراجع|قائمة المصادر والمراجع|References|فهرس المحتويات|Table of Contents|التعريفات|التعريفات والمختصرات|Definitions)$/i.test(
        txt
      );

    if (isHeading1 || isFrontHeading) {
      pastFirstHeading = true;
    }

    // Center inline figure paragraphs (paragraphs containing <w:drawing> outside cover layout tables)
    if (opts.centerMedia && hasDrawing && !inTable) {
      const ensuredPPr = ensureFirstChild(p, 'pPr');
      const jc = ensurePPrChild(ensuredPPr, 'jc');
      if (getAttrW(jc, 'val') !== 'center') {
        setAttrW(jc, 'val', 'center');
        centeredImages += 1;
      }
    }

    // Fix Heading 1 page break, start alignment & 7-line top space.
    // Arabic: RTL + justified ("both"), which always sits at the start (right) edge of a heading line,
    // avoiding Word's ambiguous left/right meaning inside RTL paragraphs.
    if (opts.chapterBreaks && rp.headingLevel === 1 && !inTable) {
      const ensuredPPr = ensureFirstChild(p, 'pPr');
      ensurePPrChild(ensuredPPr, 'pageBreakBefore');
      if (isAr) ensurePPrChild(ensuredPPr, 'bidi');
      const sp = ensurePPrChild(ensuredPPr, 'spacing');
      setAttrW(sp, 'before', String(Math.round(rules.shared.chapterTopSpacePt * 20)));
      setAttrW(sp, 'line', '240');
      setAttrW(sp, 'lineRule', 'auto');
      const jc = ensurePPrChild(ensuredPPr, 'jc');
      setAttrW(jc, 'val', isAr ? 'both' : 'left');
      chapterFixedParas += 1;
    }

    const isBodyStyle = rp.isNormal || rp.styleName === 'body text' || rp.styleName === 'normal (web)';
    const isBodyProse =
      pastFirstHeading &&
      !inTable &&
      isBodyStyle &&
      !isHeading1 &&
      !isHeading2Plus &&
      !isFrontHeading &&
      jcVal !== 'center' &&
      !rp.hasNumPr;

    if (opts.spacingIndent && isBodyProse && txt) {
      const ensuredPPr = ensureFirstChild(p, 'pPr');
      const sp = ensurePPrChild(ensuredPPr, 'spacing');
      const paragraphUsesArabic = containsArabic(txt);
      const targetLine = paragraphUsesArabic
        ? Math.round(rules.arabic.lineSpacing.body * 240)
        : Math.round(langRules.lineSpacing.body * 240);
      setAttrW(sp, 'line', String(targetLine));
      setAttrW(sp, 'lineRule', 'auto');

      if ((rp.firstLine ?? 0) !== 0 || (pPr && getDirectChild(pPr, 'ind'))) {
        const ind = ensurePPrChild(ensuredPPr, 'ind');
        removeAttrW(ind, 'hanging');
        removeAttrW(ind, 'firstLineChars');
        setAttrW(ind, 'firstLine', '0');
      }
      spacingFixedParas += 1;
    }

    // Body size follows the paragraph's dominant script (same rule as the checker)
    const bodyHalf = String(
      Math.round((paragraphIsArabic(txt) ? rules.arabic.sizesPt.body : rules.english.sizesPt.body) * 2)
    );

    // Run-level fixes
    const runs = getByLocalName(p, 'r');
    for (const r of runs) {
      if (isInsideMathOrSymbol(r)) continue;
      if (getByLocalName(r, 'drawing').length > 0) continue;

      const rTxt = getByLocalName(r, 't')
        .map((t) => t.textContent ?? '')
        .join('');
      if (!rTxt) continue;

      if (opts.fontsSizes) {
        const eff = resolver.run(r, p);
        const isCodeRun = PROTECTED_FONT_RE.test(`${eff.ascii} ${eff.hAnsi}`);
        if (!isCodeRun) {
          const rPr = ensureFirstChild(r, 'rPr');
          setOfficialFonts(ensureRPrChild(rPr, 'rFonts'));
          fontFixedRuns += 1;

          if (isBodyProse) {
            setAttrW(ensureRPrChild(rPr, 'sz'), 'val', bodyHalf);
            setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', bodyHalf);
            sizeFixedRuns += 1;
          } else if (rp.headingLevel === 1) {
            const h1Half = String(Math.round(langRules.sizesPt.chapterHeading * 2));
            setAttrW(ensureRPrChild(rPr, 'sz'), 'val', h1Half);
            setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', h1Half);
            ensureRPrChild(rPr, 'b');
            ensureRPrChild(rPr, 'bCs');
          } else if (isHeading2Plus) {
            const h2Half = String(Math.round(langRules.sizesPt.subheading * 2));
            setAttrW(ensureRPrChild(rPr, 'sz'), 'val', h2Half);
            setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', h2Half);
            ensureRPrChild(rPr, 'b');
            ensureRPrChild(rPr, 'bCs');
          }
        }
      }

      if (opts.blackText) {
        const rPr = getDirectChild(r, 'rPr');
        const colorEl = rPr ? getDirectChild(rPr, 'color') : null;
        if (colorEl && setBlack(colorEl)) {
          colorFixedRuns += 1;
        }
      }
    }
  }

  // 4. Center data tables (skip invisible borderless cover layout grids)
  if (opts.centerMedia) {
    let centeredTbls = 0;
    for (const tbl of getByLocalName(doc, 'tbl')) {
      const tblPr = ensureFirstChild(tbl, 'tblPr');
      const borders = getDirectChild(tblPr, 'tblBorders');
      const topBdr = borders ? getDirectChild(borders, 'top') : null;
      if (topBdr && getAttrW(topBdr, 'val') === 'none') continue;

      let jc = getDirectChild(tblPr, 'jc');
      if (!jc) {
        jc = doc.createElementNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'w:jc');
        const tblW = getDirectChild(tblPr, 'tblW');
        if (tblW && tblW.nextSibling) {
          tblPr.insertBefore(jc, tblW.nextSibling);
        } else {
          tblPr.appendChild(jc);
        }
      }
      if (getAttrW(jc, 'val') !== 'center') {
        setAttrW(jc, 'val', 'center');
        centeredTbls += 1;
      }
    }
    if (centeredTbls > 0 || centeredImages > 0) {
      changesAr.push(`توسيط ${centeredTbls} جدول و${centeredImages} شكل/صورة مضمنة في منتصف الصفحة.`);
      changesEn.push(`Centered ${centeredTbls} data table(s) and ${centeredImages} inline figure(s).`);
    }
  }

  if (opts.fontsSizes && fontFixedRuns > 0) {
    changesAr.push(
      `توحيد خطوط المتن والأنماط (Simplified Arabic / Times New Roman) وضبط الأحجام الرسمية في ${fontFixedRuns} مقطع نصي.`
    );
    changesEn.push(
      `Standardized fonts (Simplified Arabic / Times New Roman) and official sizes across ${fontFixedRuns} text run(s).`
    );
  }
  if (opts.spacingIndent && spacingFixedParas > 0) {
    changesAr.push(
      `ضبط تباعد الأسطر (${langRules.lineSpacing.body}) وإزالة المسافة البادئة في ${spacingFixedParas} فقرة.`
    );
    changesEn.push(
      `Adjusted line spacing (${langRules.lineSpacing.body}) and removed first-line indent on ${spacingFixedParas} paragraph(s).`
    );
  }
  if (opts.blackText && (colorFixedRuns > 0 || styleColorFixes > 0)) {
    changesAr.push(
      `تحويل ${colorFixedRuns} نص ملون و${styleColorFixes} نمط ملوّن (مثل العناوين الزرقاء) إلى اللون الأسود الرسمي.`
    );
    changesEn.push(
      `Converted ${colorFixedRuns} colored text run(s) and ${styleColorFixes} colored style(s) (e.g. blue headings) to black.`
    );
  }
  if (opts.chapterBreaks && chapterFixedParas > 0) {
    changesAr.push(`ضبط بداية ومحاذاة والمسافة العلوية لـ ${chapterFixedParas} عنوان فصل رئيسي (Heading 1).`);
    changesEn.push(`Standardized page break, alignment, and 7-line top gap on ${chapterFixedParas} chapter heading(s).`);
  }

  zip.file('word/document.xml', serializeXml(doc));

  // 5. Mandatory Cryptographic SHA-256 Plain-Text Integrity Verification!
  const afterFp = await computeDocxTextFingerprint(zip);
  if (beforeFp.sha256 !== afterFp.sha256) {
    throw new Error(
      `TEXT_INTEGRITY_VIOLATION: Pre-fix SHA-256 (${beforeFp.sha256}) != Post-fix SHA-256 (${afterFp.sha256}). Aborting to protect student text.`
    );
  }

  const outputBytes = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });

  const cleanBase = originalFileName.replace(/\.docx$/i, '');
  return {
    outputBytes,
    suggestedFileName: `${cleanBase}_AQU_Formatted.docx`,
    integrityVerified: true,
    sha256Before: beforeFp.sha256,
    sha256After: afterFp.sha256,
    totalCharsVerified: afterFp.totalChars,
    changesAr,
    changesEn
  };
}
