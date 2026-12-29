import { RulesConfig } from '../schemas/configSchema';
import {
  containsArabic,
  containsLatin,
  countWords,
  getAttrW,
  getByLocalName,
  getDirectChild,
  isInsideMathOrSymbol,
  loadAndValidateDocx,
  paragraphText,
  parseXml,
  twipsToCm
} from './xmlUtils';
import { isBlackColor, StyleResolver } from './styleResolver';

export type CheckSeverity = 'error' | 'warning' | 'pass' | 'human';

export type AutoFixCategory =
  | 'paperMargins'
  | 'fontsSizes'
  | 'spacingIndent'
  | 'blackText'
  | 'centerMedia'
  | 'chapterBreaks';

export interface CheckFinding {
  id: string;
  ruleCode: string;
  severity: CheckSeverity;
  titleAr: string;
  titleEn: string;
  sourcePageAr: string;
  sourcePageEn: string;
  foundAr: string;
  foundEn: string;
  expectedAr: string;
  expectedEn: string;
  howToFixAr: string;
  howToFixEn: string;
  samples?: string[];
  autoFixCategory?: AutoFixCategory;
}

export interface FormatCheckReport {
  fileName: string;
  thesisLanguage: 'ar' | 'en';
  detectedLanguage: 'ar' | 'en';
  checkedAtIso: string;
  paragraphCount: number;
  tableCount: number;
  approxPages: number | null;
  findings: CheckFinding[];
  counts: {
    errors: number;
    warnings: number;
    passed: number;
    human: number;
    autoFixable: number;
  };
}

function detectThesisLanguage(doc: Document): 'ar' | 'en' {
  const paragraphs = getByLocalName(doc, 'p');
  let arChars = 0;
  let enChars = 0;
  for (const p of paragraphs) {
    const txt = paragraphText(p);
    const arMatches = txt.match(/[\u0600-\u06FF]/g);
    const enMatches = txt.match(/[A-Za-z]/g);
    if (arMatches) arChars += arMatches.length;
    if (enMatches) enChars += enMatches.length;
  }
  return arChars >= enChars ? 'ar' : 'en';
}

function fmtSpacing(n: number): string {
  return Number.isInteger(n) ? n.toFixed(1) : String(n);
}

function paragraphIsArabic(text: string): boolean {
  const ar = (text.match(/[؀-ۿ]/g) || []).length;
  const la = (text.match(/[A-Za-z]/g) || []).length;
  return ar >= la;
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

export async function checkThesisDocx(
  buffer: ArrayBuffer,
  fileName: string,
  rules: RulesConfig,
  overrideLanguage?: 'ar' | 'en'
): Promise<FormatCheckReport> {
  const zip = await loadAndValidateDocx(buffer, fileName);
  const docXml = await zip.file('word/document.xml')!.async('string');
  const doc = parseXml(docXml);

  const detectedLanguage = detectThesisLanguage(doc);
  const lang = overrideLanguage ?? detectedLanguage;
  const isAr = lang === 'ar';
  const langRules = isAr ? rules.arabic : rules.english;

  const findings: CheckFinding[] = [];
  const paragraphs = getByLocalName(doc, 'p');
  const tables = getByLocalName(doc, 'tbl');
  const sectPrs = getByLocalName(doc, 'sectPr');

  // Effective formatting must follow Word's style hierarchy (docDefaults → styles → direct),
  // including theme fonts and localized style ids (Arabic Word names Normal "a", Heading 1 "1").
  const resolver = await StyleResolver.fromZip(zip);

  // R01: Paper Size A4
  let badPaperCount = 0;
  let foundPaperDesc = 'A4 (210 × 297 mm)';
  for (const sp of sectPrs) {
    const pgSz = getDirectChild(sp, 'pgSz');
    if (!pgSz) continue;
    const w = Number(getAttrW(pgSz, 'w') || 0);
    const h = Number(getAttrW(pgSz, 'h') || 0);
    const orient = getAttrW(pgSz, 'orient');
    const expW = orient === 'landscape' ? rules.paper.heightTwips : rules.paper.widthTwips;
    const expH = orient === 'landscape' ? rules.paper.widthTwips : rules.paper.heightTwips;
    if (
      Math.abs(w - expW) > rules.paper.toleranceTwips ||
      Math.abs(h - expH) > rules.paper.toleranceTwips
    ) {
      badPaperCount += 1;
      foundPaperDesc = `${Math.round((w / 1440) * 25.4)} × ${Math.round((h / 1440) * 25.4)} mm`;
    }
  }
  findings.push({
    id: 'R01-paper-size',
    ruleCode: 'R01',
    severity: badPaperCount > 0 ? 'error' : 'pass',
    titleAr: 'حجم الورق المعتمد (A4)',
    titleEn: 'Paper Size (A4)',
    sourcePageAr: 'الدليل ص 2 (بند 1) وص 5 (بند 4)',
    sourcePageEn: 'Guide p.2 (#1) & p.5 (#4)',
    foundAr: badPaperCount > 0 ? `حجم غير مطابق (${foundPaperDesc})` : 'A4 (210 × 297 مم)',
    foundEn: badPaperCount > 0 ? `Non-A4 size (${foundPaperDesc})` : 'A4 (210 × 297 mm)',
    expectedAr: 'ورق A4 أبيض (210 × 297 مم)',
    expectedEn: 'A4 paper (210 × 297 mm)',
    howToFixAr: 'تخطيط (Layout) ← الحجم (Size) ← اختر A4 لجميع المقاطع.',
    howToFixEn: 'Layout → Size → Select A4 across all sections.',
    autoFixCategory: 'paperMargins'
  });

  // R02: Margins (3.0cm binding side, 2.5cm others)
  const expM = langRules.marginsCm;
  let badMarginSections = 0;
  let sampleMarginFound = '';
  for (const sp of sectPrs) {
    const pgSz = getDirectChild(sp, 'pgSz');
    if (getAttrW(pgSz, 'orient') === 'landscape') continue;
    const pgMar = getDirectChild(sp, 'pgMar');
    if (!pgMar) continue;
    const top = twipsToCm(Number(getAttrW(pgMar, 'top') || 0));
    const bottom = twipsToCm(Number(getAttrW(pgMar, 'bottom') || 0));
    const right = twipsToCm(Number(getAttrW(pgMar, 'right') || 0));
    const left = twipsToCm(Number(getAttrW(pgMar, 'left') || 0));
    if (
      Math.abs(top - expM.top) > expM.toleranceCm ||
      Math.abs(bottom - expM.bottom) > expM.toleranceCm ||
      Math.abs(right - expM.right) > expM.toleranceCm ||
      Math.abs(left - expM.left) > expM.toleranceCm
    ) {
      badMarginSections += 1;
      sampleMarginFound = `أعلى ${top}، أسفل ${bottom}، يمين ${right}، يسار ${left} سم`;
    }
  }
  findings.push({
    id: 'R02-margins',
    ruleCode: 'R02',
    severity: badMarginSections > 0 ? 'error' : 'pass',
    titleAr: `هوامش الصفحة (جهة التجليد ${isAr ? expM.right : expM.left} سم والبقية ${expM.top} سم)`,
    titleEn: `Page Margins (${isAr ? expM.right : expM.left} cm binding side, ${expM.top} cm other sides)`,
    sourcePageAr: 'الدليل ص 2 (بند 11) وص 5 (بند 5)',
    sourcePageEn: 'Guide p.2 (#11) & p.5 (#5)',
    foundAr:
      badMarginSections > 0
        ? `${sampleMarginFound} (في ${badMarginSections} مقطع)`
        : `يمين ${expM.right} سم، يسار ${expM.left} سم، أعلى ${expM.top} سم، أسفل ${expM.bottom} سم`,
    foundEn:
      badMarginSections > 0
        ? `Mismatched margins in ${badMarginSections} section(s)`
        : `Right ${expM.right} cm, Left ${expM.left} cm, Top ${expM.top} cm, Bottom ${expM.bottom} cm`,
    expectedAr: isAr
      ? `اليمين ${expM.right} سم | الأعلى ${expM.top} والأسفل ${expM.bottom} واليسار ${expM.left} سم`
      : `اليسار ${expM.left} سم | الأعلى ${expM.top} والأسفل ${expM.bottom} واليمين ${expM.right} سم`,
    expectedEn: isAr
      ? `Right ${expM.right} cm | Top ${expM.top}, Bottom ${expM.bottom}, Left ${expM.left} cm`
      : `Left ${expM.left} cm | Top ${expM.top}, Bottom ${expM.bottom}, Right ${expM.right} cm`,
    howToFixAr: `تخطيط (Layout) ← هوامش (Margins) ← هوامش مخصصة ← اضبط جهة التجليد ${isAr ? expM.right : expM.left} سم وبقية الجهات ${expM.top} سم.`,
    howToFixEn: `Layout → Margins → Custom Margins → Set the binding side to ${isAr ? expM.right : expM.left} cm and the other sides to ${expM.top} cm.`,
    autoFixCategory: 'paperMargins'
  });

  // Scan body paragraphs for Fonts, Sizes, Line Spacing, Indentation, Color, Hindi Numerals
  let wrongFontRuns = 0;
  const wrongFontNames = new Set<string>();
  let wrongBodySizeRuns = 0;
  const wrongSizesFound = new Set<string>();
  let wrongSpacingParas = 0;
  let indentedParas = 0;
  let coloredRuns = 0;
  const coloredSamples: string[] = [];
  let hindiDigitCount = 0;
  const hindiSamples: string[] = [];
  let smallTableCellRuns = 0;
  let uncenteredTables = 0;
  let badH1AlignmentOrBreak = 0;
  let unfilledPlaceholders = 0;
  let badHeadingFormat = 0;
  const badHeadingSamples: string[] = [];
  let chapterHeadingCount = 0;
  let previousEndedPage = true; // the document start counts as a page start

  // Track sections like Abstract, Declaration, References for content rules
  let currentMajorHeading = '';
  const abstractArParas: Element[] = [];
  const abstractEnParas: Element[] = [];
  const declarationParas: Element[] = [];
  const referenceParas: Element[] = [];
  let pastFirstHeading = false;

  for (const p of paragraphs) {
    const rp = resolver.paragraph(p);
    const pPr = getDirectChild(p, 'pPr');
    const endsPage =
      Boolean(pPr && getDirectChild(pPr, 'sectPr')) ||
      getByLocalName(p, 'br').some((br) => getAttrW(br, 'type') === 'page') ||
      getByLocalName(p, 'lastRenderedPageBreak').length > 0;
    const startsOnNewPage = previousEndedPage || rp.pageBreakBefore === true;
    const txt = paragraphText(p).trim();
    if (!txt) {
      previousEndedPage = previousEndedPage || endsPage;
      continue;
    }
    previousEndedPage = endsPage;

    if (
      /\[(اسم الطالب|عنوان الرسالة|عنوان رسالة|الاسم|الرقم|Student full name|Student Full Name|Thesis title|Master's Thesis Title|Number|2240000)/i.test(
        txt
      )
    ) {
      unfilledPlaceholders += 1;
    }

    // Detect Hindi numerals U+0660 - U+0669
    const hindiMatch = txt.match(/[\u0660-\u0669]+/g);
    if (hindiMatch) {
      hindiDigitCount += hindiMatch.join('').length;
      if (hindiSamples.length < 4) {
        hindiSamples.push(txt.slice(0, 75));
      }
    }

    const styleId = rp.styleId;
    const jcVal = rp.jc || '';
    const inTable = isTableDescendant(p);

    const isHeading1 = rp.headingLevel === 1 || /^(الفصل\s+|Chapter\s+)/i.test(txt);
    const isFrontHeading =
      styleId === 'AQUFrontHeading' ||
      styleId === 'Front' ||
      styleId === 'ListTitle' ||
      /^(إقرار|Declaration|شكر وعرفان|Acknowledgements|الملخص|Abstract|المراجع|قائمة المصادر والمراجع|References|فهرس المحتويات|Table of Contents|التعريفات|التعريفات والمختصرات|Definitions|Definitions and Abbreviations)$/i.test(
        txt
      );

    const hasPageBreak = rp.pageBreakBefore === true;
    if (isHeading1 || isFrontHeading) {
      pastFirstHeading = true;
      currentMajorHeading = txt;
    } else if (hasPageBreak && /^(الملخص|ملخص|Abstract)$/i.test(currentMajorHeading)) {
      // Stop collecting previous abstract when a new page begins (e.g. translated title page of 2nd abstract)
      currentMajorHeading = '';
    } else if (currentMajorHeading && !inTable) {
      if (/^(الملخص|ملخص)$/i.test(currentMajorHeading)) {
        abstractArParas.push(p);
      } else if (/^Abstract$/i.test(currentMajorHeading)) {
        abstractEnParas.push(p);
      } else if (/^(إقرار|Declaration)$/i.test(currentMajorHeading)) {
        declarationParas.push(p);
      } else if (/^(المراجع|قائمة المراجع|قائمة المصادر والمراجع|أولاً:\s*المراجع العربية|ثانياً:\s*المراجع الأجنبية|References)$/i.test(currentMajorHeading)) {
        referenceParas.push(p);
      }
    }

    // R21: Chapter Heading 1 starts on a new page & is start-aligned (never centered).
    // In RTL paragraphs Word stores left/right logically, so only centering is reliably wrong there.
    if (rp.headingLevel === 1 && !inTable) {
      chapterHeadingCount += 1;
      const misaligned =
        jcVal === 'center' || jcVal === 'distribute' || (!isAr && !rp.bidi && (jcVal === 'right' || jcVal === 'end'));
      if (misaligned || !startsOnNewPage) {
        badH1AlignmentOrBreak += 1;
      }
    }

    // Body-only paragraph spacing & first-line indent checks (skip cover pages before first heading & skip tables/lists/references)
    const isBodyStyle = rp.isNormal || rp.styleName === 'body text' || rp.styleName === 'normal (web)';
    const isBodyProse =
      pastFirstHeading &&
      !inTable &&
      isBodyStyle &&
      rp.headingLevel === null &&
      !isHeading1 &&
      !isFrontHeading &&
      jcVal !== 'center' &&
      !rp.hasNumPr;

    if (isBodyProse) {
      if ((rp.firstLine ?? 0) > 60) {
        indentedParas += 1;
      }

      // Only enforce thesis-language spacing on paragraphs written predominantly in the thesis language
      const matchesThesisScript = isAr ? containsArabic(txt) : containsLatin(txt) && !containsArabic(txt);
      if (matchesThesisScript) {
        const expectedTwips = Math.round(langRules.lineSpacing.body * 240);
        const lineRule = rp.lineRule || 'auto';
        const lineVal = rp.line ?? 240;
        if (lineRule !== 'auto' || Math.abs(lineVal - expectedTwips) > 16) {
          wrongSpacingParas += 1;
        }
      }
    }

    // Run-level checks: Font family, font size, black text
    const runs = getByLocalName(p, 'r');
    let headingRunFlagged = false;
    // Body size follows the paragraph's dominant script: English words inside an Arabic paragraph
    // take the Arabic size, while a whole English paragraph (e.g. the English abstract) takes 12pt.
    const paraIsArabic = paragraphIsArabic(txt);
    const bodyExpectedHalf = Math.round(
      (paraIsArabic ? rules.arabic.sizesPt.body : rules.english.sizesPt.body) * 2
    );
    for (const r of runs) {
      if (isInsideMathOrSymbol(r)) continue;
      const rTxt = getByLocalName(r, 't')
        .map((t) => t.textContent ?? '')
        .join('');
      if (!rTxt.trim()) continue;

      const eff = resolver.run(r, p);
      const runHasArabic = containsArabic(rTxt);
      const runIsLatin = containsLatin(rTxt) && !runHasArabic;

      if (runHasArabic && eff.cs.toLowerCase() !== 'simplified arabic') {
        wrongFontRuns += 1;
        wrongFontNames.add(eff.cs);
      }
      if (runIsLatin) {
        const lowAscii = eff.ascii.toLowerCase();
        const okLatin = isAr
          ? lowAscii === 'times new roman' || lowAscii === 'simplified arabic'
          : lowAscii === 'times new roman';
        if (!okLatin) {
          wrongFontRuns += 1;
          wrongFontNames.add(eff.ascii);
        }
      }

      // Color check (must be black / 000000 / auto) — includes colors inherited from styles (e.g. blue Word headings)
      if (!isBlackColor(eff.color)) {
        coloredRuns += 1;
        if (coloredSamples.length < 3) coloredSamples.push(`${rTxt.slice(0, 40)} (${eff.color.startsWith('theme:') ? eff.color : `#${eff.color}`})`);
      }

      // Size check: Arabic script renders with szCs, Latin script with sz
      const runHalf = runHasArabic ? eff.szCsHalf : eff.szHalf;
      const runPt = runHalf / 2;

      if (inTable && pastFirstHeading) {
        const minTablePt = runHasArabic ? rules.arabic.sizesPt.tableMin : rules.english.sizesPt.tableMin;
        if (runPt < minTablePt) {
          smallTableCellRuns += 1;
        }
      } else if (isBodyProse && (runHasArabic || runIsLatin)) {
        if (Math.abs(runHalf - bodyExpectedHalf) > 1) {
          wrongBodySizeRuns += 1;
          wrongSizesFound.add(`${runPt}pt`);
        }
      } else if (!inTable && (rp.headingLevel === 1 || rp.headingLevel === 2) && !headingRunFlagged) {
        const expPt = rp.headingLevel === 1 ? langRules.sizesPt.chapterHeading : langRules.sizesPt.subheading;
        if (Math.abs(runPt - expPt) > 0.5 || !eff.bold) {
          headingRunFlagged = true;
          badHeadingFormat += 1;
          if (badHeadingSamples.length < 4) {
            badHeadingSamples.push(`${txt.slice(0, 50)} (${runPt}pt${eff.bold ? '' : ', not bold'})`);
          }
        }
      }
    }
  }

  // R05: Heading sizes & bold
  findings.push({
    id: 'R05-heading-format',
    ruleCode: 'R05',
    severity: badHeadingFormat > 0 ? 'error' : 'pass',
    titleAr: `حجم العناوين وغمقها (الرئيسة ${langRules.sizesPt.chapterHeading} / الفرعية ${langRules.sizesPt.subheading} غامق)`,
    titleEn: `Heading Size & Bold (Chapter ${langRules.sizesPt.chapterHeading}pt / Sub ${langRules.sizesPt.subheading}pt, bold)`,
    sourcePageAr: 'الدليل ص 2 (بند 7 وبند 14) وص 3 (تنسيق الخط)',
    sourcePageEn: 'Guide p.2 (#7, #14) & p.3 (Font formatting)',
    foundAr:
      badHeadingFormat > 0
        ? `${badHeadingFormat} عنوان بحجم أو غمق غير مطابق`
        : 'العناوين مطابقة',
    foundEn:
      badHeadingFormat > 0
        ? `${badHeadingFormat} heading(s) with wrong size or not bold`
        : 'Headings compliant',
    expectedAr: `عناوين الفصول ${langRules.sizesPt.chapterHeading} غامق والعناوين الفرعية ${langRules.sizesPt.subheading} غامق`,
    expectedEn: `Chapter headings ${langRules.sizesPt.chapterHeading}pt bold; subheadings ${langRules.sizesPt.subheading}pt bold`,
    howToFixAr: 'عدّل نمطي Heading 1 و Heading 2 (العنوان 1 والعنوان 2) من معرض الأنماط إلى الحجم المطلوب مع الخط الغامق.',
    howToFixEn: 'Modify the Heading 1 and Heading 2 styles to the required size and bold.',
    samples: badHeadingSamples,
    autoFixCategory: 'fontsSizes'
  });

  // R03: Fonts
  findings.push({
    id: 'R03-fonts',
    ruleCode: 'R03',
    severity: wrongFontRuns > 0 ? 'error' : 'pass',
    titleAr: 'نوع الخط المعتمد (Simplified Arabic للعربية / Times New Roman للإنجليزية)',
    titleEn: 'Approved Font Family (Simplified Arabic / Times New Roman)',
    sourcePageAr: 'الدليل ص 2 (بند 8)',
    sourcePageEn: 'Guide p.2 (#8)',
    foundAr:
      wrongFontRuns > 0
        ? `عُثر على ${wrongFontRuns} موضع بخط غير معتمد (${Array.from(wrongFontNames).join(', ')})`
        : 'Simplified Arabic / Times New Roman',
    foundEn:
      wrongFontRuns > 0
        ? `Found ${wrongFontRuns} text run(s) using ${Array.from(wrongFontNames).join(', ')}`
        : 'Simplified Arabic / Times New Roman',
    expectedAr: 'Simplified Arabic للنص العربي و Times New Roman للنص الإنجليزي',
    expectedEn: 'Simplified Arabic for Arabic script and Times New Roman for English script',
    howToFixAr: 'عدّل نمط Normal وأنماط العناوين إلى خط Simplified Arabic (عربي) و Times New Roman (لاتيني).',
    howToFixEn: 'Modify Normal and Heading styles to use Simplified Arabic (Complex Script) and Times New Roman (Latin).',
    autoFixCategory: 'fontsSizes'
  });

  // R04: Body Font Size
  findings.push({
    id: 'R04-body-size',
    ruleCode: 'R04',
    severity: wrongBodySizeRuns > 0 ? 'error' : 'pass',
    titleAr: 'حجم خط المتن (14 للعربية / 12 للإنجليزية)',
    titleEn: 'Body Text Font Size (14pt Arabic / 12pt English)',
    sourcePageAr: 'الدليل ص 2 (بند 7) وص 3 (بند 17.d)',
    sourcePageEn: 'Guide p.2 (#7) & p.3 (#17.d)',
    foundAr:
      wrongBodySizeRuns > 0
        ? `عُثر على ${wrongBodySizeRuns} مقطع في المتن بأحجام مخالفة (${Array.from(wrongSizesFound).join(', ')})`
        : `${langRules.sizesPt.body} pt`,
    foundEn:
      wrongBodySizeRuns > 0
        ? `Found ${wrongBodySizeRuns} body run(s) with non-standard sizes (${Array.from(wrongSizesFound).join(', ')})`
        : `${langRules.sizesPt.body} pt`,
    expectedAr: `${rules.arabic.sizesPt.body} للفقرات العربية و${rules.english.sizesPt.body} للفقرات الإنجليزية (الكلمة الإنجليزية داخل فقرة عربية تأخذ حجم الفقرة)`,
    expectedEn: `${rules.arabic.sizesPt.body}pt for Arabic paragraphs and ${rules.english.sizesPt.body}pt for English paragraphs (embedded words follow their paragraph)`,
    howToFixAr: 'اضبط حجم خط نمط المتن (Normal) إلى 14 للرسائل العربية و12 للرسائل الإنجليزية.',
    howToFixEn: 'Set the Normal paragraph style font size to 14pt (Arabic) or 12pt (English).',
    autoFixCategory: 'fontsSizes'
  });

  // R10: Line Spacing
  findings.push({
    id: 'R10-line-spacing',
    ruleCode: 'R10',
    severity: wrongSpacingParas > 0 ? 'error' : 'pass',
    titleAr: `تباعد الأسطر في المتن (${fmtSpacing(langRules.lineSpacing.body)})`,
    titleEn: `Body Line Spacing (${fmtSpacing(langRules.lineSpacing.body)})`,
    sourcePageAr: 'الدليل ص 2 (بند 9) وص 7 (بند 10)',
    sourcePageEn: 'Guide p.2 (#9) & p.7 (#10)',
    foundAr:
      wrongSpacingParas > 0
        ? `${wrongSpacingParas} فقرة في المتن بتباعد أسطر مخالف`
        : `تباعد مطابق (${fmtSpacing(langRules.lineSpacing.body)})`,
    foundEn:
      wrongSpacingParas > 0
        ? `${wrongSpacingParas} body paragraph(s) with non-compliant line spacing`
        : `Compliant (${fmtSpacing(langRules.lineSpacing.body)})`,
    expectedAr: isAr ? 'مسافة مفردة (1.0) للكتابة بالعربية' : '1.15 للكتابة بالإنجليزية و1.0 للعناوين والمراجع',
    expectedEn: isAr ? 'Single (1.0) line spacing for Arabic' : '1.15 for English body; 1.0 for headings, captions & references',
    howToFixAr: 'الشريط الرئيسي ← تباعد الأسطر والفقرات ← اضبط المتن على 1.0 (عربي) أو 1.15 (إنجليزي).',
    howToFixEn: 'Home → Line and Paragraph Spacing → Set body paragraphs to 1.0 (Arabic) or 1.15 (English).',
    autoFixCategory: 'spacingIndent'
  });

  // R12: Zero First-Line Indent
  findings.push({
    id: 'R12-first-line-indent',
    ruleCode: 'R12',
    severity: indentedParas > 0 ? 'warning' : 'pass',
    titleAr: 'بدء الفقرات من بداية السطر بدون مسافة بادئة',
    titleEn: 'Zero First-Line Paragraph Indentation',
    sourcePageAr: 'الدليل ص 7 (بند 10)',
    sourcePageEn: 'Guide p.7 (#10)',
    foundAr: indentedParas > 0 ? `${indentedParas} فقرة تحتوي على مسافة بادئة في السطر الأول` : '0 سم (بدون إدخال)',
    foundEn: indentedParas > 0 ? `${indentedParas} paragraph(s) have a first-line indent` : '0 cm (flush start)',
    expectedAr: 'تبدأ الفقرة من بداية السطر مباشرة وبدون مسافة بادئة (0 سم)',
    expectedEn: 'Paragraphs start flush with the margin with no first-line indent (0 cm)',
    howToFixAr: 'إعدادات الفقرة ← المسافة البادئة ← خاص (Special): بلا (None).',
    howToFixEn: 'Paragraph Settings → Indentation → Special: (none).',
    autoFixCategory: 'spacingIndent'
  });

  // R14: Black Text Only
  findings.push({
    id: 'R14-black-text',
    ruleCode: 'R14',
    severity: coloredRuns > 0 ? 'error' : 'pass',
    titleAr: 'لون الخط الأسود في متن الرسالة',
    titleEn: 'Black Text Only Outside Figures & Charts',
    sourcePageAr: 'الدليل ص 3 (بند 19)',
    sourcePageEn: 'Guide p.3 (#19)',
    foundAr: coloredRuns > 0 ? `${coloredRuns} نص ملون في المتن` : 'اللون الأسود فقط',
    foundEn: coloredRuns > 0 ? `${coloredRuns} colored text run(s) found` : 'Black text only',
    expectedAr: 'تُكتب الرسالة باللون الأسود فقط، ويُسمح بالألوان داخل الرسومات والأشكال والصور فقط',
    expectedEn: 'All thesis text must be pure black (#000000); colors are permitted inside figures/charts/images only',
    howToFixAr: 'حدّد النصوص الملونة واختر لون الخط: تلقائي / أسود.',
    howToFixEn: 'Select colored text and set Font Color to Automatic / Black.',
    samples: coloredSamples,
    autoFixCategory: 'blackText'
  });

  // R15 & R16: Table alignment and table minimum font size (skip cover header layout tables before first heading)
  let bodyTableIndex = 0;
  for (const tbl of tables) {
    // Check if table has borders (data table vs invisible cover header grid)
    const tblPr = getDirectChild(tbl, 'tblPr');
    const borders = tblPr ? getDirectChild(tblPr, 'tblBorders') : null;
    const topBdr = borders ? getDirectChild(borders, 'top') : null;
    const isBorderlessCoverGrid = topBdr && getAttrW(topBdr, 'val') === 'none';
    if (isBorderlessCoverGrid) continue;

    bodyTableIndex += 1;
    const jc = tblPr ? getDirectChild(tblPr, 'jc') : null;
    const jcVal = getAttrW(jc, 'val') || '';
    if (jcVal !== 'center') {
      uncenteredTables += 1;
    }
  }

  findings.push({
    id: 'R15-table-font-min',
    ruleCode: 'R15',
    severity: smallTableCellRuns > 0 ? 'warning' : 'pass',
    titleAr: `الحد الأدنى لحجم خط محتويات الجداول (${langRules.sizesPt.tableMin} pt)`,
    titleEn: `Minimum Table Cell Font Size (${langRules.sizesPt.tableMin} pt)`,
    sourcePageAr: 'الدليل ص 9 (بند 14)',
    sourcePageEn: 'Guide p.9 (#14)',
    foundAr:
      smallTableCellRuns > 0
        ? `عُثر على ${smallTableCellRuns} نص داخل الجداول أصغر من الحد المسموح`
        : `مطابق (لا يقل عن ${langRules.sizesPt.tableMin})`,
    foundEn:
      smallTableCellRuns > 0
        ? `${smallTableCellRuns} table run(s) smaller than ${langRules.sizesPt.tableMin}pt`
        : `Compliant (≥ ${langRules.sizesPt.tableMin}pt)`,
    expectedAr: `الأصل ${langRules.sizesPt.tableDefault}، ويجوز التصغير بحد أدنى ${langRules.sizesPt.tableMin}`,
    expectedEn: `Default ${langRules.sizesPt.tableDefault}pt; minimum permitted size is ${langRules.sizesPt.tableMin}pt`,
    howToFixAr: 'كبّر خط خلايا الجدول أو قسّم الجدول العريض/استخدم صفحة أفقية (Landscape).',
    howToFixEn: 'Increase table cell font size or place wide tables on a Landscape section.'
  });

  findings.push({
    id: 'R16-table-center',
    ruleCode: 'R16',
    severity: uncenteredTables > 0 ? 'warning' : 'pass',
    titleAr: 'توسيط الجداول والأشكال في منتصف الصفحة',
    titleEn: 'Horizontal Centering of Tables & Figures',
    sourcePageAr: 'الدليل ص 8 (بند 11)',
    sourcePageEn: 'Guide p.8 (#11)',
    foundAr:
      uncenteredTables > 0
        ? `${uncenteredTables} من أصل ${bodyTableIndex} جدول غير متوسط الصفحة`
        : `جميع الجداول متوسطة الصفحة (${bodyTableIndex})`,
    foundEn:
      uncenteredTables > 0
        ? `${uncenteredTables} of ${bodyTableIndex} data table(s) not centered`
        : `All data tables centered (${bodyTableIndex})`,
    expectedAr: 'موقع الجداول والأشكال في منتصف الصفحة وليس يمينها أو يسارها',
    expectedEn: 'Tables and figures must be centered horizontally on the page',
    howToFixAr: 'خصائص الجدول (Table Properties) ← المحاذاة (Alignment): توسيط (Center).',
    howToFixEn: 'Table Properties → Table tab → Alignment: Center.',
    autoFixCategory: 'centerMedia'
  });

  // R21: Chapter Heading alignment / page break
  findings.push({
    id: 'R21-chapter-start',
    ruleCode: 'R21',
    severity: badH1AlignmentOrBreak > 0 ? 'warning' : 'pass',
    titleAr: 'بداية الفصول في صفحة جديدة ومحاذاة العناوين',
    titleEn: 'Chapter Headings on New Page & Margin Alignment',
    sourcePageAr: 'الدليل ص 2 (بند 6) وص 6 (بند 7)',
    sourcePageEn: 'Guide p.2 (#6) & p.6 (#7)',
    foundAr:
      badH1AlignmentOrBreak > 0
        ? `${badH1AlignmentOrBreak} من ${chapterHeadingCount} عنوان فصل لا يبدأ بصفحة جديدة أو بمحاذاة غير مطابقة`
        : isAr
        ? 'يمين الصفحة في بداية صفحة جديدة'
        : 'يسار الصفحة في بداية صفحة جديدة',
    foundEn:
      badH1AlignmentOrBreak > 0
        ? `${badH1AlignmentOrBreak} of ${chapterHeadingCount} chapter heading(s) not on a new page or misaligned`
        : isAr
        ? 'Right-aligned on a new page'
        : 'Left-aligned on a new page',
    expectedAr: isAr
      ? 'تبدأ عناوين الفصول في رأس صفحة جديدة على اليمين مع مسافة علوية تعادل 7 أسطر'
      : 'تبدأ عناوين الفصول في رأس صفحة جديدة على اليسار',
    expectedEn: isAr
      ? 'Chapter headings start on a new page, right-aligned, with 7 blank lines top space'
      : 'Chapter headings start on a new page, left-aligned, with 7 blank lines top space',
    howToFixAr: 'طبّق نمط Heading 1 وتأكد من تفعيل "فاصل صفحات قبل" والمحاذاة لليمين (عربي) أو لليسار (إنجليزي).',
    howToFixEn: 'Apply Heading 1 style with "Page break before" enabled and start alignment.',
    autoFixCategory: 'chapterBreaks'
  });

  // R23: Page numbering format check
  const fmFmts = sectPrs
    .map((sp) => getAttrW(getDirectChild(sp, 'pgNumType'), 'fmt'))
    .filter(Boolean) as string[];
  const hasExpectedFrontNum = fmFmts.includes(langRules.frontMatterNumberFormat);
  const hasDecimalBodyNum = fmFmts.includes('decimal');
  findings.push({
    id: 'R23-page-numbering',
    ruleCode: 'R23',
    severity: hasExpectedFrontNum && hasDecimalBodyNum ? 'pass' : 'warning',
    titleAr: 'نظام ترقيم الصفحات التمهيدية والمتن',
    titleEn: 'Front-Matter & Body Page Numbering Scheme',
    sourcePageAr: 'الدليل ص 3 (بند 15) وص 6 (بند 6)',
    sourcePageEn: 'Guide p.3 (#15) & p.6 (#6)',
    foundAr:
      hasExpectedFrontNum && hasDecimalBodyNum
        ? isAr
          ? 'تمهيدي (أ، ب، ج...) من الإقرار + متن (1, 2, 3...) وسط أسفل الصفحة'
          : 'تمهيدي (i, ii, iii...) من الإقرار + متن (1, 2, 3...) وسط أسفل الصفحة'
        : `أنماط الترقيم المكتشفة في المقاطع: ${fmFmts.join(', ') || 'مقطع واحد فقط'}`,
    foundEn:
      hasExpectedFrontNum && hasDecimalBodyNum
        ? `Front matter (${langRules.frontMatterNumberFormat}) + Body (1, 2, 3) bottom-center`
        : `Detected section numbering formats: ${fmFmts.join(', ') || 'single section'}`,
    expectedAr: isAr
      ? 'بدون رقم للغلاف والإجازة والإهداء؛ (أبجد هوز) من الإقرار؛ (1, 2, 3) من الفصل الأول وسط أسفل الصفحة'
      : 'بدون رقم للغلاف والإجازة والإهداء؛ (i, ii, iii) من الإقرار؛ (1, 2, 3) من الفصل الأول وسط أسفل الصفحة',
    expectedEn: isAr
      ? 'Unnumbered covers/approval/dedication; Abjad (أ، ب، ج) from Declaration; 1, 2, 3 from Ch.1 bottom-center'
      : 'Unnumbered covers/approval/dedication; Roman (i, ii, iii) from Declaration; 1, 2, 3 from Ch.1 bottom-center',
    howToFixAr: 'افصل الغلاف والصفحات التمهيدية والفصل الأول بفواصل مقاطع (Section Breaks - Next Page) واضبط تنسيق رقم الصفحة لكل مقطع.',
    howToFixEn: 'Use Section Breaks (Next Page) between covers, Declaration, and Chapter 1, then set Page Number Format per section.'
  });

  // R26: Western / Arabic numerals 1, 2, 3 only (NO Hindi numerals ١٢٣) — NEVER auto-fixed silently!
  findings.push({
    id: 'R26-western-digits',
    ruleCode: 'R26',
    severity: hindiDigitCount > 0 ? 'error' : 'pass',
    titleAr: 'استخدام الأرقام العربية (1, 2, 3) فقط وعدم استخدام الهندية (١، ٢، ٣)',
    titleEn: 'Western/Arabic Digits (1, 2, 3) Only — No Hindi Digits (١, ٢, ٣)',
    sourcePageAr: 'الدليل ص 5 (بند 2)',
    sourcePageEn: 'Guide p.5 (#2)',
    foundAr:
      hindiDigitCount > 0
        ? `عُثر على ${hindiDigitCount} رقماً هندياً (١-٩) داخل النص`
        : 'جميع الأرقام بصيغة (1, 2, 3)',
    foundEn:
      hindiDigitCount > 0
        ? `Found ${hindiDigitCount} Hindi digit character(s) (١–٩) in text`
        : 'All digits use 1, 2, 3',
    expectedAr: 'تُستخدم الأرقام (1, 2, 3...) فقط في الرسائل العربية والإنجليزية مهما كان الهدف منها',
    expectedEn: 'Only Western/Arabic numerals (1, 2, 3...) are permitted across both Arabic and English theses',
    howToFixAr:
      'استبدل الأرقام الهندية يدوياً بالأرقام (1, 2, 3)، واضبط في Word: ملف ← خيارات ← خيارات متقدمة ← الأرقام (Numeral): العربية (Arabic). (لا يقوم الإصلاح الآمن بتعديل الأرقام حفاظاً على نصك).',
    howToFixEn:
      'Replace ١–٩ digits with 0–9 and set Word → Options → Advanced → Numeral: Arabic. (Safe Auto-Fix never edits characters in your text.)',
    samples: hindiSamples
  });

  // R28 & R29: Abstract Word Count, Keywords, and No Bullet Points
  const evaluateAbstract = (paras: Element[], labelAr: string, labelEn: string, codeSuffix: string) => {
    if (paras.length === 0) {
      findings.push({
        id: `R28-abstract-missing-${codeSuffix}`,
        ruleCode: 'R28',
        severity: 'warning',
        titleAr: `وجود ${labelAr} والكلمات المفتاحية`,
        titleEn: `${labelEn} Presence & Keywords`,
        sourcePageAr: 'الدليل ص 4 (بند 22) وص 12 (بند 20)',
        sourcePageEn: 'Guide p.4 (#22) & p.12 (#20)',
        foundAr: `لم يُعثر على عنوان مستقل لـ "${labelAr}"`,
        foundEn: `Could not locate a dedicated "${labelEn}" section heading`,
        expectedAr: 'يجب إرفاق ملخصين (عربي وإنجليزي) من 200-300 كلمة مع الكلمات المفتاحية',
        expectedEn: 'Both Arabic and English abstracts (200–300 words) with keywords are mandatory',
        howToFixAr: 'تأكد من وجود عنوان "الملخص" وعنوان "Abstract" متبوعَين بالكلمات المفتاحية.',
        howToFixEn: 'Ensure both "Abstract" and "الملخص" headings exist and end with Keywords / الكلمات المفتاحية.'
      });
      return;
    }

    let hasBullets = false;
    let hasKeywords = false;
    const bodyWords: string[] = [];
    for (const p of paras) {
      const t = paragraphText(p).trim();
      const pPr = getDirectChild(p, 'pPr');
      if ((pPr && getDirectChild(pPr, 'numPr')) || /^[•\-–*]\s/.test(t)) {
        hasBullets = true;
      }
      if (/^(الكلمات المفتاحية|Keywords)\s*[:：]/i.test(t)) {
        hasKeywords = true;
      } else {
        bodyWords.push(t);
      }
    }
    const wc = countWords(bodyWords.join(' '));
    let sev: CheckSeverity = 'pass';
    if (!hasKeywords || wc > rules.shared.abstractHardMaxWords) {
      sev = 'error';
    } else if (wc < rules.shared.abstractMinWords || wc > rules.shared.abstractTargetMaxWords) {
      sev = 'warning';
    }

    findings.push({
      id: `R28-abstract-wc-${codeSuffix}`,
      ruleCode: 'R28',
      severity: sev,
      titleAr: `${labelAr}: عدد الكلمات والكلمات المفتاحية`,
      titleEn: `${labelEn}: Word Count & Keywords`,
      sourcePageAr: 'الدليل ص 4 (بند 22) وص 12 (بند 20)',
      sourcePageEn: 'Guide p.4 (#22) & p.12 (#20)',
      foundAr: `${wc} كلمة | الكلمات المفتاحية: ${hasKeywords ? 'موجودة ✓' : 'مفقودة ✗'}`,
      foundEn: `${wc} words | Keywords line: ${hasKeywords ? 'Present ✓' : 'Missing ✗'}`,
      expectedAr: `${rules.shared.abstractMinWords}–${rules.shared.abstractTargetMaxWords} كلمة (وبحد أقصى ${rules.shared.abstractHardMaxWords}) مع الكلمات المفتاحية في نهايته`,
      expectedEn: `${rules.shared.abstractMinWords}–${rules.shared.abstractTargetMaxWords} words (hard max ${rules.shared.abstractHardMaxWords}) ending with Keywords`,
      howToFixAr: 'حرر الملخص ليكون بين 200 و300 كلمة وأضف سطر "الكلمات المفتاحية:" في نهايته.',
      howToFixEn: 'Edit the abstract to 200–300 words and include a "Keywords:" line at the bottom.'
    });

    findings.push({
      id: `R29-abstract-bullets-${codeSuffix}`,
      ruleCode: 'R29',
      severity: hasBullets ? 'error' : 'pass',
      titleAr: `${labelAr}: كتابة الملخص كفقرات وليس نقاطاً`,
      titleEn: `${labelEn}: Paragraph Form (No Bullet Points)`,
      sourcePageAr: 'الدليل ص 12 (بند 20)',
      sourcePageEn: 'Guide p.12 (#20)',
      foundAr: hasBullets ? 'يحتوي على تعداد نقطي أو رقمي' : 'مكتوب على شكل فقرات متصلة',
      foundEn: hasBullets ? 'Contains bulleted or numbered list items' : 'Written in paragraph form',
      expectedAr: 'أن يُكتب الملخص على شكل فقرات وليس على شكل نقاط',
      expectedEn: 'Abstract must be written as paragraphs, never as bullet points',
      howToFixAr: 'أزل التعداد النقطي/الرقمي من الملخص وادمجه في فقرات مترابطة.',
      howToFixEn: 'Remove bullets/numbering inside the abstract and format as prose paragraphs.'
    });
  };

  evaluateAbstract(abstractArParas, 'الملخص العربي', 'Arabic Abstract', 'ar');
  evaluateAbstract(abstractEnParas, 'الملخص الإنجليزي (Abstract)', 'English Abstract', 'en');

  // R30: Single-language Declaration
  if (declarationParas.length > 0 && rules.shared.singleLanguageDeclaration) {
    const declTxt = declarationParas.map((p) => paragraphText(p)).join(' ');
    const hasBothScripts = containsArabic(declTxt) && /[A-Za-z]{15,}/.test(declTxt.replace(/\s+/g, ''));
    findings.push({
      id: 'R30-declaration-lang',
      ruleCode: 'R30',
      severity: hasBothScripts ? 'warning' : 'pass',
      titleAr: 'لغة صفحة الإقرار مطابقة للغة الرسالة فقط',
      titleEn: 'Declaration Page in Thesis Language Only',
      sourcePageAr: 'الدليل ص 4 (بند 23)',
      sourcePageEn: 'Guide p.4 (#23)',
      foundAr: hasBothScripts ? 'تحتوي صفحة الإقرار على نص مزدوج بالعربية والإنجليزية معاً' : 'بلغة الرسالة فقط',
      foundEn: hasBothScripts ? 'Declaration contains both Arabic and English paragraphs' : 'Single thesis language only',
      expectedAr: 'إذا كانت الرسالة بالعربية يكون الإقرار بالعربية فقط، وإذا بالإنجليزية فبالإنجليزية فقط',
      expectedEn: 'Declaration must be written strictly in the language of the thesis (Arabic only or English only)',
      howToFixAr: 'احذف الترجمة الثانية من صفحة الإقرار وأبقِ النص المعتمد بلغة الرسالة فقط.',
      howToFixEn: 'Keep only the Declaration text matching the thesis language.'
    });
  }

  // R31: Cached Page Count <= 250
  let approxPages: number | null = null;
  if (zip.file('docProps/app.xml')) {
    const appDoc = parseXml(await zip.file('docProps/app.xml')!.async('string'));
    const pagesEl = appDoc.getElementsByTagName('Pages')[0];
    if (pagesEl && pagesEl.textContent) {
      approxPages = Number(pagesEl.textContent);
    }
  }
  findings.push({
    id: 'R31-max-pages',
    ruleCode: 'R31',
    severity: approxPages && approxPages > rules.maxBodyPages ? 'warning' : 'pass',
    titleAr: `الحد الأعلى لعدد صفحات الرسالة (${rules.maxBodyPages} صفحة)`,
    titleEn: `Maximum Page Count (${rules.maxBodyPages} Pages Excl. References & Appendices)`,
    sourcePageAr: 'الدليل ص 2 (بند 1)',
    sourcePageEn: 'Guide p.2 (#1)',
    foundAr: approxPages ? `عدد الصفحات المسجّل في خصائص الملف: ~${approxPages} صفحة` : 'يُتحقق منه بصرياً في Word',
    foundEn: approxPages ? `Cached Word page count: ~${approxPages} pages` : 'Verify page count in Word status bar',
    expectedAr: `لا يتجاوز ${rules.maxBodyPages} صفحة (باستثناء المراجع والملحقات)`,
    expectedEn: `Maximum ${rules.maxBodyPages} pages (excluding References and Appendices)`,
    howToFixAr: 'راجع عدد صفحات المتن في شريط الحالة أسفل Word مع مراعاة الاختصار وعدم التكرار.',
    howToFixEn: 'Check body page count in Word and condense repetitive sections if exceeding 250 pages.'
  });

  // R32: Academic titles in References (د. / أ.د. / Dr. / Prof.)
  if (rules.shared.forbidAcademicTitlesInReferences && referenceParas.length > 0) {
    const titleHits: string[] = [];
    const titleRe = /(^|\s)(أ\.?\s*د\.|د\.|الأستاذ الدكتور|الدكتور|Dr\.|Prof\.|Professor)\s+/i;
    for (const rp of referenceParas) {
      const rt = paragraphText(rp).trim();
      if (titleRe.test(rt)) {
        titleHits.push(rt.slice(0, 75));
      }
    }
    findings.push({
      id: 'R32-ref-titles',
      ruleCode: 'R32',
      severity: titleHits.length > 0 ? 'error' : 'pass',
      titleAr: 'خلو قائمة المراجع من الألقاب العلمية (د. / أ.د. / Dr. / Prof.)',
      titleEn: 'No Academic Titles in References List',
      sourcePageAr: 'الدليل ص 3 (بند 18)',
      sourcePageEn: 'Guide p.3 (#18)',
      foundAr: titleHits.length > 0 ? `عُثر على ألقاب علمية في ${titleHits.length} مرجع` : 'لا توجد ألقاب علمية في المراجع',
      foundEn: titleHits.length > 0 ? `Found academic titles in ${titleHits.length} reference(s)` : 'No academic titles detected',
      expectedAr: 'تُرتب المراجع هجائياً حسب اسم العائلة وفق APA مع وضع القرآن الكريم أولاً ومنع الألقاب العلمية',
      expectedEn: 'Format per APA alphabetically by surname (Holy Quran first unsorted if cited); forbid academic titles',
      howToFixAr: 'احذف الألقاب مثل (د.، أ.د.، Dr.، Prof.) من قائمة المراجع.',
      howToFixEn: 'Remove titles such as Dr., Prof., د., أ.د. from all reference entries.',
      samples: titleHits.slice(0, 4)
    });
  }

  // R37: Unfilled template placeholders & Track Changes warning
  if (unfilledPlaceholders > 0) {
    findings.push({
      id: 'R37-placeholders',
      ruleCode: 'R37',
      severity: 'warning',
      titleAr: 'حقول نموذج لم تُستبدل بعد ([...])',
      titleEn: 'Unfilled Template Placeholders ([...])',
      sourcePageAr: 'الدليل ص 13–21 (النماذج التمهيدية)',
      sourcePageEn: 'Guide p.13–21 (Front-Matter Models)',
      foundAr: `${unfilledPlaceholders} فقرة لا تزال تحتوي على نص إرشادي بين أقواس [...]`,
      foundEn: `${unfilledPlaceholders} paragraph(s) still contain bracketed placeholder text [...]`,
      expectedAr: 'استبدال جميع الحقول الإرشادية بالبيانات الفعلية قبل التسليم النهائي',
      expectedEn: 'Replace all bracketed placeholders with final thesis data before submission',
      howToFixAr: 'راجع صفحات الغلاف والإجازة والإقرار واستبدل النصوص الموضوعة بين معقوفتين [...].',
      howToFixEn: 'Review cover, approval, and body placeholders [...] and enter final details.'
    });
  }

  const hasTrackChanges =
    getByLocalName(doc, 'ins').length > 0 || getByLocalName(doc, 'del').length > 0;
  if (hasTrackChanges) {
    findings.push({
      id: 'R35-track-changes',
      ruleCode: 'R35',
      severity: 'warning',
      titleAr: 'وجود تعديلات متعقبة (Track Changes) غير مقبولة أو مرفوضة',
      titleEn: 'Unresolved Track Changes Present',
      sourcePageAr: 'الدليل ص 2 (بند 3)',
      sourcePageEn: 'Guide p.2 (#3)',
      foundAr: 'يحتوي الملف على تعديلات معلّقة (إضافات/حذف)',
      foundEn: 'Document contains pending tracked insertions/deletions',
      expectedAr: 'تسليم النسخة خالية من الشطب والتعديلات المعلقة',
      expectedEn: 'Submit clean final copy with all Track Changes accepted or rejected',
      howToFixAr: 'مراجعة (Review) ← قبول الكل أو رفض الكل ← إيقاف تعقب التغييرات قبل الإصلاح الآمن.',
      howToFixEn: 'Review → Accept/Reject All Changes → Turn off Track Changes before final export.'
    });
  }

  // Mandatory Human-Review-Only Checklist (Rules that software must never pretend to certify 100%)
  const humanChecklist: Array<{
    code: string;
    ar: string;
    en: string;
    pageAr: string;
    pageEn: string;
    descAr: string;
    descEn: string;
  }> = [
    {
      code: 'R35',
      ar: 'التدقيق اللغوي والنحوي والإملائي والمطبعي',
      en: 'Grammar, Spelling, and Typographical Proofreading',
      pageAr: 'ص 2 (بند 2–3)',
      pageEn: 'p.2 (#2–3)',
      descAr: 'تأكد من مراجعة الرسالة لغوياً وخلوها التام من الأخطاء النحوية والإملائية والشطب.',
      descEn: 'Verify the thesis has been thoroughly proofread and is free of grammatical or spelling errors.'
    },
    {
      code: 'R33',
      ar: 'عدم بدء أي جملة برقم أو اختصار أو رمز',
      en: 'No Sentence Starts with a Digit, Abbreviation, or Symbol',
      pageAr: 'ص 2 (بند 4)',
      pageEn: 'p.2 (#4)',
      descAr: 'إذا وقعت أرقام أو اختصارات أو رموز في بداية الجملة، يجب كتابتها بالكلمات.',
      descEn: 'Spell out numbers, abbreviations, or symbols whenever they appear at the start of a sentence.'
    },
    {
      code: 'R34',
      ar: 'تعريف المختصرات عند أول ورود + قائمة المختصرات',
      en: 'First-Use Abbreviation Expansion & Abbreviations List',
      pageAr: 'ص 2 (بند 5)',
      pageEn: 'p.2 (#5)',
      descAr: 'اكتب المصطلح كاملاً عند أول ذكر مع الاختصار بين قوسين مثل (FAO)، ثم استخدم الاختصار وحده لاحقاً.',
      descEn: 'Write the full term followed by (ACRONYM) at first mention, then use the acronym alone without parentheses.'
    },
    {
      code: 'R17/R19',
      ar: 'موضع عناوين الجداول (أعلى) والأشكال (أسفل) وظهورها فور ذكرها',
      en: 'Table Captions Above, Figure Captions Below & Immediate Placement',
      pageAr: 'ص 2–3 (بند 12–13) وص 8–9',
      pageEn: 'p.2–3 (#12–13) & p.8–9',
      descAr: 'عنوان الجدول أعلاه وعنوان الشكل أسفله بترقيم متسلسل حسب الفصل (1.1، 1.2) ومباشرة بعد الإشارة إليها في النص.',
      descEn: 'Place table captions above and figure captions below (Chapter.Seq) immediately after mentioning them in the text.'
    },
    {
      code: 'R20/R24',
      ar: 'تقسيم الجداول الطويلة (أ، ب، ج) وترقيم الصفحات الأفقية (Landscape)',
      en: 'Multi-Page Tables (أ, ب, ج / a, b, c) & Landscape Page Numbers',
      pageAr: 'ص 3 (بند 15 وبند 20)',
      pageEn: 'p.3 (#15 & #20)',
      descAr: 'كرر رقم وعنوان الجدول الطويل أعلى كل جزء، وفي الصفحات الأفقية يوضع رقم الصفحة في الأعلى دون تصغير حجمه.',
      descEn: 'Repeat table number/title on split pages, and place page numbers at the top (unscaled) on Landscape pages.'
    },
    {
      code: 'R28',
      ar: 'اكتمال العناصر الخمسة الإلزامية في الملخصين العربي والإنجليزي',
      en: 'All 5 Mandatory Elements Included in Both Abstracts',
      pageAr: 'ص 12 (بند 20)',
      pageEn: 'p.12 (#20)',
      descAr: 'تحقق من تضمّن الملخص: (1) حدود الدراسة ومجتمعها وعينتها (2) ماذا بحثت (3) المنهجية (4) أهم النتائج (5) أهم التوصيات.',
      descEn: 'Confirm both abstracts cover: (1) scope/sample, (2) what was studied, (3) methodology, (4) main results, (5) main recommendations.'
    },
    {
      code: 'R32',
      ar: 'توثيق وترتيب المراجع وفق أسلوب APA والقرآن الكريم في البداية',
      en: 'APA Reference Accuracy, Alphabetical Order & Holy Quran Placement',
      pageAr: 'ص 3 (بند 18)',
      pageEn: 'p.3 (#18)',
      descAr: `تحقق من تطابق المراجع في المتن والقائمة وفق (${rules.shared.apaEdition}) وترتيبها هجائياً باسم العائلة، ووضع القرآن الكريم أولاً دون ترتيب.`,
      descEn: `Verify in-text and bibliography alignment per ${rules.shared.apaEdition}, alphabetical by surname, with the Holy Quran listed first unsorted.`
    }
  ];

  for (const item of humanChecklist) {
    findings.push({
      id: `HUMAN-${item.code}`,
      ruleCode: item.code,
      severity: 'human',
      titleAr: item.ar,
      titleEn: item.en,
      sourcePageAr: `الدليل ${item.pageAr}`,
      sourcePageEn: `Guide ${item.pageEn}`,
      foundAr: 'يتطلب مراجعة بشرية من الطالب والمشرف',
      foundEn: 'Requires human verification by student & supervisor',
      expectedAr: item.descAr,
      expectedEn: item.descEn,
      howToFixAr: item.descAr,
      howToFixEn: item.descEn
    });
  }

  const counts = {
    errors: findings.filter((f) => f.severity === 'error').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    passed: findings.filter((f) => f.severity === 'pass').length,
    human: findings.filter((f) => f.severity === 'human').length,
    autoFixable: findings.filter(
      (f) => (f.severity === 'error' || f.severity === 'warning') && Boolean(f.autoFixCategory)
    ).length
  };

  return {
    fileName,
    thesisLanguage: lang,
    detectedLanguage,
    checkedAtIso: new Date().toISOString(),
    paragraphCount: paragraphs.length,
    tableCount: bodyTableIndex,
    approxPages,
    findings,
    counts
  };
}
