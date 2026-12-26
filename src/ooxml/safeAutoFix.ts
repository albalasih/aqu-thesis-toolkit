import { RulesConfig } from '../schemas/configSchema';
import {
  cmToTwips,
  computeDocxTextFingerprint,
  containsArabic,
  containsLatin,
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
  setAttrW
} from './xmlUtils';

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

function isInsideHyperlink(el: Element): boolean {
  let cur: Node | null = el.parentNode;
  while (cur && cur.nodeType === 1) {
    const ln = (cur as Element).localName || (cur as Element).tagName.replace(/^.*:/, '');
    if (ln === 'hyperlink') return true;
    cur = cur.parentNode;
  }
  return false;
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
        `ضبط حجم الورق A4 والهوامش الرسمية (يمين ${langRules.marginsCm.right} سم، يسار ${langRules.marginsCm.left} سم، أعلى/أسفل 2.5 سم) في ${fixedSections} مقطع.`
      );
      changesEn.push(
        `Set A4 paper size and official margins (Right ${langRules.marginsCm.right} cm, Left ${langRules.marginsCm.left} cm, Top/Bottom 2.5 cm) across ${fixedSections} section(s).`
      );
    }
  }

  // 2. Update styles.xml base defaults if fontsSizes or spacingIndent enabled
  if ((opts.fontsSizes || opts.spacingIndent) && zip.file('word/styles.xml')) {
    const stylesDoc = parseXml(await zip.file('word/styles.xml')!.async('string'));
    const bodyHalfPt = String(Math.round(langRules.sizesPt.body * 2));
    const h1HalfPt = String(Math.round(langRules.sizesPt.chapterHeading * 2));
    const h2HalfPt = String(Math.round(langRules.sizesPt.subheading * 2));
    const bodyLineTw = String(Math.round(langRules.lineSpacing.body * 240));

    if (opts.fontsSizes) {
      for (const rf of getByLocalName(stylesDoc, 'rFonts')) {
        const ascii = (getAttrW(rf, 'ascii') || '').toLowerCase();
        if (ascii.includes('symbol') || ascii.includes('wingdings') || ascii.includes('math')) continue;
        setAttrW(rf, 'ascii', 'Times New Roman');
        setAttrW(rf, 'hAnsi', 'Times New Roman');
        setAttrW(rf, 'cs', 'Simplified Arabic');
      }
    }

    for (const styleEl of getByLocalName(stylesDoc, 'style')) {
      const stId = getAttrW(styleEl, 'styleId') || '';
      const rPr = getDirectChild(styleEl, 'rPr');
      const pPr = getDirectChild(styleEl, 'pPr');

      if (opts.fontsSizes && rPr) {
        if (stId === 'Normal') {
          setAttrW(ensureRPrChild(rPr, 'sz'), 'val', bodyHalfPt);
          setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', bodyHalfPt);
        } else if (/^Heading1$/i.test(stId) || stId === 'AQUFrontHeading' || stId === 'Front' || stId === 'ListTitle') {
          setAttrW(ensureRPrChild(rPr, 'sz'), 'val', h1HalfPt);
          setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', h1HalfPt);
          ensureRPrChild(rPr, 'b');
          ensureRPrChild(rPr, 'bCs');
        } else if (/^Heading[23]$/i.test(stId)) {
          setAttrW(ensureRPrChild(rPr, 'sz'), 'val', h2HalfPt);
          setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', h2HalfPt);
          ensureRPrChild(rPr, 'b');
          ensureRPrChild(rPr, 'bCs');
        }
      }

      if (opts.spacingIndent && pPr && stId === 'Normal') {
        const sp = ensurePPrChild(pPr, 'spacing');
        setAttrW(sp, 'line', bodyLineTw);
        setAttrW(sp, 'lineRule', 'auto');
        const ind = ensurePPrChild(pPr, 'ind');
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
    const txt = paragraphText(p).trim();
    const hasDrawing = getByLocalName(p, 'drawing').length > 0;
    const inTable = isTableDescendant(p);
    const pPr = getDirectChild(p, 'pPr');
    const styleId = getAttrW(pPr ? getDirectChild(pPr, 'pStyle') : null, 'val') || 'Normal';
    const jcVal = getAttrW(pPr ? getDirectChild(pPr, 'jc') : null, 'val') || '';

    const isHeading1 = /^Heading1$/i.test(styleId) || /^(الفصل\s+|Chapter\s+)/i.test(txt);
    const isHeading2Plus = /^Heading[2-6]$/i.test(styleId);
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

    // Fix Heading 1 pageBreakBefore, alignment & 7-line top space
    if (opts.chapterBreaks && /^Heading1$/i.test(styleId) && !inTable) {
      const ensuredPPr = ensureFirstChild(p, 'pPr');
      ensurePPrChild(ensuredPPr, 'pageBreakBefore');
      if (isAr) ensurePPrChild(ensuredPPr, 'bidi');
      const sp = ensurePPrChild(ensuredPPr, 'spacing');
      setAttrW(sp, 'before', String(Math.round(rules.shared.chapterTopSpacePt * 20)));
      setAttrW(sp, 'line', '240');
      setAttrW(sp, 'lineRule', 'auto');
      const jc = ensurePPrChild(ensuredPPr, 'jc');
      setAttrW(jc, 'val', isAr ? 'right' : 'left');
      chapterFixedParas += 1;
    }

    const isBodyProse =
      pastFirstHeading &&
      !inTable &&
      styleId === 'Normal' &&
      !isHeading1 &&
      !isHeading2Plus &&
      !isFrontHeading &&
      jcVal !== 'center' &&
      !(pPr && getDirectChild(pPr, 'numPr'));

    if (opts.spacingIndent && isBodyProse && txt) {
      const ensuredPPr = ensureFirstChild(p, 'pPr');
      const sp = ensurePPrChild(ensuredPPr, 'spacing');
      const paragraphUsesArabic = containsArabic(txt);
      const targetLine = paragraphUsesArabic
        ? Math.round(rules.arabic.lineSpacing.body * 240)
        : Math.round(langRules.lineSpacing.body * 240);
      setAttrW(sp, 'line', String(targetLine));
      setAttrW(sp, 'lineRule', 'auto');

      const ind = ensurePPrChild(ensuredPPr, 'ind');
      if (getAttrW(ind, 'firstLine') && getAttrW(ind, 'firstLine') !== '0') {
        setAttrW(ind, 'firstLine', '0');
      }
      spacingFixedParas += 1;
    }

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
        const rPr = ensureFirstChild(r, 'rPr');
        const rf = ensureRPrChild(rPr, 'rFonts');
        setAttrW(rf, 'ascii', 'Times New Roman');
        setAttrW(rf, 'hAnsi', 'Times New Roman');
        setAttrW(rf, 'cs', 'Simplified Arabic');
        fontFixedRuns += 1;

        if (isBodyProse) {
          const arHalf = String(Math.round(rules.arabic.sizesPt.body * 2));
          const enHalf = String(Math.round(rules.english.sizesPt.body * 2));
          const targetHalf = containsArabic(rTxt) ? arHalf : isAr && !containsLatin(rTxt) ? arHalf : enHalf;
          setAttrW(ensureRPrChild(rPr, 'sz'), 'val', isAr && containsArabic(rTxt) ? arHalf : enHalf);
          setAttrW(ensureRPrChild(rPr, 'szCs'), 'val', arHalf);
          if (targetHalf) sizeFixedRuns += 1;
        } else if (/^Heading1$/i.test(styleId)) {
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

      if (opts.blackText && !isInsideHyperlink(r)) {
        const rPr = getDirectChild(r, 'rPr');
        const colorEl = rPr ? getDirectChild(rPr, 'color') : null;
        const val = (getAttrW(colorEl, 'val') || 'auto').toLowerCase();
        if (colorEl && val !== 'auto' && val !== '000000') {
          setAttrW(colorEl, 'val', '000000');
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
  if (opts.blackText && colorFixedRuns > 0) {
    changesAr.push(`تحويل ${colorFixedRuns} نص ملون في المتن إلى اللون الأسود الرسمي.`);
    changesEn.push(`Converted ${colorFixedRuns} colored text run(s) to official black (#000000).`);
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
