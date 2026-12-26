import {
  FacultiesConfig,
  OptionalArabicIndexId,
  TextsConfig,
  ThesisFormValues
} from '../schemas/configSchema';
import {
  W_NS,
  getAttrW,
  getByLocalName,
  getDirectChild,
  loadAndValidateDocx,
  paragraphText,
  parseXml,
  serializeXml
} from './xmlUtils';

const OPTIONAL_INDEX_TITLES_AR: Record<OptionalArabicIndexId, string> = {
  idx_quran: 'فهرس الآيات القرآنية',
  idx_hadith: 'فهرس الأحاديث النبوية',
  idx_poetry: 'فهرس الأشعار',
  idx_proverbs: 'فهرس الأمثال والحكم',
  idx_figures_people: 'فهرس الأعلام',
  idx_tribes: 'فهرس القبائل',
  idx_places: 'فهرس الأماكن والبلدان',
  idx_hijri_gregorian: 'فهرس التاريخ الهجري والميلادي'
};

function stripUncheckedOptionalBlocks(xmlStr: string, excludedKeys: Set<string>): string {
  let out = xmlStr;
  for (const key of excludedKeys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<!--OPT_START:${escaped}-->[\\s\\S]*?<!--OPT_END:${escaped}-->`, 'g');
    out = out.replace(re, '');
  }
  out = out.replace(/<!--OPT_(?:START|END):[a-zA-Z0-9_-]+-->/g, '');
  return out;
}

function setParagraphSingleText(doc: Document, p: Element, newText: string): void {
  const firstRun = getByLocalName(p, 'r')[0];
  const rPrClone = firstRun ? getDirectChild(firstRun, 'rPr')?.cloneNode(true) : null;
  for (const ch of Array.from(p.childNodes)) {
    if (ch.nodeType === 1 && (ch as Element).localName !== 'pPr') {
      p.removeChild(ch);
    }
  }
  const r = doc.createElementNS(W_NS, 'w:r');
  if (rPrClone) r.appendChild(rPrClone);
  const t = doc.createElementNS(W_NS, 'w:t');
  if (/^\s|\s$/.test(newText) || newText.includes('  ')) {
    t.setAttribute('xml:space', 'preserve');
  }
  t.textContent = newText;
  r.appendChild(t);
  p.appendChild(r);
}

/**
 * Replaces a placeholder paragraph with one or more styled paragraphs (splitting on newline),
 * preserving the template paragraph's exact <w:pPr> and first run's <w:rPr>.
 */
function replaceParagraphWithMultiline(doc: Document, targetP: Element, rawText: string): void {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return;

  const parent = targetP.parentNode;
  if (!parent) return;

  const templateClone = targetP.cloneNode(true) as Element;
  setParagraphSingleText(doc, targetP, lines[0]);

  let insertAfter: Node = targetP;
  for (let i = 1; i < lines.length; i += 1) {
    const newP = templateClone.cloneNode(true) as Element;
    setParagraphSingleText(doc, newP, lines[i]);
    if (insertAfter.nextSibling) {
      parent.insertBefore(newP, insertAfter.nextSibling);
    } else {
      parent.appendChild(newP);
    }
    insertAfter = newP;
  }
}

/**
 * Fills a styled Word table by cloning its second row (row index 1) for every entry.
 */
function populateTableRows(doc: Document, tbl: Element, rowsData: string[][]): void {
  if (rowsData.length === 0) return;
  const existingRows = Array.from(tbl.childNodes).filter(
    (n) => n.nodeType === 1 && (n as Element).localName === 'tr'
  ) as Element[];
  if (existingRows.length < 2) return;

  const templateRow = existingRows[1].cloneNode(true) as Element;
  // Remove old data rows (keep header row at index 0)
  for (let i = 1; i < existingRows.length; i += 1) {
    tbl.removeChild(existingRows[i]);
  }

  for (const rowValues of rowsData) {
    const tr = templateRow.cloneNode(true) as Element;
    const cells = Array.from(tr.childNodes).filter(
      (n) => n.nodeType === 1 && (n as Element).localName === 'tc'
    ) as Element[];
    for (let c = 0; c < cells.length; c += 1) {
      const p = Array.from(cells[c].childNodes).find(
        (n) => n.nodeType === 1 && (n as Element).localName === 'p'
      ) as Element | undefined;
      if (p) {
        setParagraphSingleText(doc, p, rowValues[c] ?? '');
      }
    }
    tbl.appendChild(tr);
  }
}

function formatCommitteeName(rank: string, name: string, isAr: boolean): string {
  const cleanName = name.trim();
  const defaultRank = isAr ? 'د.' : 'Dr.';
  if (!cleanName) return `${rank || defaultRank} ${isAr ? '[الاسم]' : '[Name]'}`;
  // Avoid duplicating rank if student already typed it
  if (/^(أ\.?\s*د\.|د\.|Dr\.|Prof\.)/i.test(cleanName)) {
    return cleanName;
  }
  return `${rank || defaultRank} ${cleanName}`.trim();
}

/**
 * Populates either of the 2 official Al-Quds University .docx templates
 * (AQU_Arabic_Merged.docx or aqu_masters_en.docx)
 * via Double-Write (Custom XML store + visible SDT <w:t> runs) plus full body/table population.
 */
export async function fillThesisTemplate(
  templateBuffer: ArrayBuffer,
  values: ThesisFormValues,
  facultiesCfg: FacultiesConfig,
  textsCfg: TextsConfig
): Promise<ArrayBuffer> {
  const zip = await loadAndValidateDocx(templateBuffer);
  const isAr = values.thesisLanguage === 'ar';

  const faculty = facultiesCfg.faculties.find((f) => f.id === values.facultyId);
  const program = faculty?.programs.find((p) => p.id === values.programId);

  const facultyAr = (values.customFacultyAr || faculty?.nameAr || '[الكلية]').trim();
  const facultyEn = (values.customFacultyEn || faculty?.nameEn || '[Faculty]').trim();
  const programAr = (values.customProgramAr || program?.nameAr || '[اسم البرنامج]').trim();
  const programEn = (values.customProgramEn || program?.nameEn || '[Program name]').trim();
  const degreeEn = (values.degreeEn || program?.degreeEn || 'M.Sc.').trim();
  const degreeAr = (values.degreeAr || program?.degreeAr || 'الماجستير').trim();

  const supArName = values.supervisorNameAr.trim() || '[الاسم]';
  const supEnName = values.supervisorNameEn.trim() || '[Name]';
  const supervisorFullAr = /^(أ\.?\s*د\.|د\.)/.test(supArName)
    ? supArName
    : `${values.supervisorRankAr || 'د.'} ${supArName}`.trim();
  const supervisorFullEn = /^(Dr\.|Prof\.)/i.test(supEnName)
    ? supEnName
    : `${values.supervisorRankEn || 'Dr.'} ${supEnName}`.trim();

  const fieldMap: Record<string, string> = {
    thesisLang: values.thesisLanguage,
    degreeEn,
    degreeAr,
    studentLabelAr: values.studentGender === 'female' ? 'اسم الطالبة' : 'اسم الطالب',
    researcherLabelAr: values.studentGender === 'female' ? 'الباحثة' : 'الباحث',
    studentNameAr: values.studentNameAr.trim() || '[اسم الطالب رباعي]',
    studentNameEn: values.studentNameEn.trim() || '[Student full name]',
    studentId: values.studentId.trim() || (isAr ? '[الرقم]' : '[Number]'),
    facultyAr,
    facultyEn,
    programAr,
    programEn,
    programWithFacultyEn: `${programEn}, ${facultyEn}`,
    titleAr: values.titleAr.trim() || '[عنوان الرسالة]',
    titleEn: values.titleEn.trim() || '[Thesis title]',
    supervisorFullAr,
    supervisorFullEn,
    coSupervisorAr: values.coSupervisorNameAr.trim() || 'د. [الاسم]',
    coSupervisorEn: values.coSupervisorNameEn.trim() || 'Dr. [Name]',
    chairName: formatCommitteeName(values.chairRank, values.chairName, isAr),
    internalExaminer: formatCommitteeName(
      values.internalExaminerRank,
      values.internalExaminerName,
      isAr
    ),
    externalExaminer: formatCommitteeName(
      values.externalExaminerRank,
      values.externalExaminerName,
      isAr
    ),
    hijriYear: values.hijriYear.trim() || '1447',
    gregorianYear: values.gregorianYear.trim() || '2026',
    defenseDate: values.defenseDate.trim() || '   /    /       ',
    declarationTextAr:
      values.studentGender === 'female' ? textsCfg.declarationArFemale : textsCfg.declarationArMale,
    declarationTextEn: textsCfg.declarationEn
  };

  // 1. Update customXml/item1.xml for live Microsoft Word Content Control sync
  const customXmlFile = zip.file('customXml/item1.xml');
  if (customXmlFile) {
    const cxmlStr = await customXmlFile.async('string');
    const cxmlDoc = parseXml(cxmlStr);
    const root = cxmlDoc.documentElement;
    for (const [key, val] of Object.entries(fieldMap)) {
      let child: Element | null = null;
      for (let i = 0; i < root.childNodes.length; i += 1) {
        const n = root.childNodes[i];
        if (n.nodeType === 1 && (n as Element).localName === key) {
          child = n as Element;
          break;
        }
      }
      if (!child) {
        child = cxmlDoc.createElementNS(root.namespaceURI, key);
        root.appendChild(child);
      }
      child.textContent = val;
    }
    zip.file('customXml/item1.xml', serializeXml(cxmlDoc));
  }

  // 2. Strip unchecked optional sections
  const excluded = new Set<string>();
  if (!values.includeDedication) excluded.add('dedication');
  if (!values.includeAcknowledgements) excluded.add('acknowledgements');
  if (!values.includeAbbreviations) excluded.add('abbreviations');

  const rawDocXml = await zip.file('word/document.xml')!.async('string');
  const strippedDocXml = stripUncheckedOptionalBlocks(rawDocXml, excluded);
  const doc = parseXml(strippedDocXml);

  // 3. Double-write visible <w:t> inside every <w:sdt> tagged aqu:<fieldKey>
  const sdts = getByLocalName(doc, 'sdt');
  for (const sdt of sdts) {
    const sdtPr = getDirectChild(sdt, 'sdtPr');
    const tagEl = sdtPr ? getDirectChild(sdtPr, 'tag') : null;
    const tagVal = getAttrW(tagEl, 'val') || '';
    if (!tagVal.startsWith('aqu:')) continue;

    const fieldKey = tagVal.slice(4);
    if (!(fieldKey in fieldMap)) continue;
    const newText = fieldMap[fieldKey];

    const sdtContent = getDirectChild(sdt, 'sdtContent');
    if (!sdtContent) continue;

    const tNodes = getByLocalName(sdtContent, 't');
    if (tNodes.length > 0) {
      tNodes[0].textContent = newText;
      if (/^\s|\s$/.test(newText) || newText.includes('  ')) {
        tNodes[0].setAttribute('xml:space', 'preserve');
      }
      for (let i = 1; i < tNodes.length; i += 1) {
        tNodes[i].textContent = '';
      }
    }
  }

  const body = getByLocalName(doc, 'body')[0];

  // 4. Optional Co-Supervisor insertion on Second Title Page
  if (
    values.hasCoSupervisor &&
    body &&
    (values.coSupervisorNameAr.trim() || values.coSupervisorNameEn.trim())
  ) {
    const paragraphs = getByLocalName(body, 'p');
    for (const p of paragraphs) {
      const txt = paragraphText(p);
      if (
        (isAr && txt.startsWith('المشرف الرئيس:')) ||
        (!isAr && txt.startsWith('Supervisor:'))
      ) {
        const pPr = getDirectChild(p, 'pPr');
        const jc = pPr ? getDirectChild(pPr, 'jc') : null;
        if (getAttrW(jc, 'val') === 'center') {
          const coP = p.cloneNode(true) as Element;
          const coLabel = isAr
            ? `المشرف المشارك: ${fieldMap.coSupervisorAr}`
            : `Co-Supervisor: ${fieldMap.coSupervisorEn}`;
          setParagraphSingleText(doc, coP, coLabel);
          if (p.nextSibling) body.insertBefore(coP, p.nextSibling);
          else body.appendChild(coP);
          break;
        }
      }
    }
  }

  // 5. Fill ALL full-content sections: Dedication, Acknowledgements, Abstracts, Keywords, Chapter details, References, Appendix 1 title
  if (body) {
    const allParas = getByLocalName(body, 'p');
    const headingContentMapAr: Record<string, string> = {
      'مشكلة الدراسة': values.studyProblem,
      'أسئلة الدراسة': values.studyQuestions,
      'فرضيات الدراسة': values.studyHypotheses,
      'أهداف الدراسة': values.studyObjectives,
      'أهمية الدراسة': values.studySignificance,
      'حدود الدراسة': values.studyLimitations,
      'منهج الدراسة': values.studyMethodology,
      'مجتمع الدراسة': values.studyPopulation,
      'عينة الدراسة': values.studySample
    };

    for (let i = 0; i < allParas.length; i += 1) {
      const p = allParas[i];
      const txt = paragraphText(p).trim();

      if (values.dedicationText.trim() && (txt === '[نص الإهداء]' || txt === '[Dedication text]')) {
        replaceParagraphWithMultiline(doc, p, values.dedicationText);
        continue;
      }

      if (
        values.acknowledgementsText.trim() &&
        (txt === '[نص الشكر والتقدير]' || txt === '[نص الشكر]' || txt === '[Acknowledgement text]')
      ) {
        replaceParagraphWithMultiline(doc, p, values.acknowledgementsText);
        continue;
      }

      if (
        values.abstractAr.trim() &&
        txt.startsWith('[اكتب الملخص على شكل فقرات:')
      ) {
        replaceParagraphWithMultiline(doc, p, values.abstractAr);
        continue;
      }

      if (values.keywordsAr.trim() && txt.startsWith('الكلمات المفتاحية:')) {
        setParagraphSingleText(doc, p, `الكلمات المفتاحية: ${values.keywordsAr.trim()}`);
        continue;
      }

      if (
        values.abstractEn.trim() &&
        txt.startsWith('[Write in paragraphs: scope, population')
      ) {
        replaceParagraphWithMultiline(doc, p, values.abstractEn);
        continue;
      }

      if (values.keywordsEn.trim() && txt.startsWith('Keywords:')) {
        setParagraphSingleText(doc, p, `Keywords: ${values.keywordsEn.trim()}`);
        continue;
      }

      if (values.appendix1Title.trim()) {
        if (txt === 'ملحق 1: الاستبانة') {
          setParagraphSingleText(doc, p, `ملحق 1: ${values.appendix1Title.trim()}`);
          continue;
        }
        if (txt === '[Appendix 1.1: Title]') {
          setParagraphSingleText(doc, p, `Appendix 1.1: ${values.appendix1Title.trim()}`);
          continue;
        }
      }

      // Arabic Chapter Heading2 starter text replacement
      if (isAr && txt in headingContentMapAr && headingContentMapAr[txt].trim()) {
        const nextP = allParas[i + 1];
        if (nextP && paragraphText(nextP).trim().startsWith('[نموذج:')) {
          replaceParagraphWithMultiline(doc, nextP, headingContentMapAr[txt]);
        }
      }

      // English Chapter starter text replacement (if user entered core study fields)
      if (!isAr && txt === 'Introduction') {
        const blocks = [
          values.studyProblem.trim() ? `Problem Statement: ${values.studyProblem.trim()}` : '',
          values.studyQuestions.trim() ? `Research Questions: ${values.studyQuestions.trim()}` : '',
          values.studyHypotheses.trim() ? `Hypotheses: ${values.studyHypotheses.trim()}` : '',
          values.studyObjectives.trim() ? `Objectives: ${values.studyObjectives.trim()}` : '',
          values.studySignificance.trim() ? `Significance: ${values.studySignificance.trim()}` : '',
          values.studyLimitations.trim() ? `Scope and Limitations: ${values.studyLimitations.trim()}` : ''
        ].filter(Boolean);
        if (blocks.length > 0) {
          const placeholderP = allParas[i + 2];
          if (placeholderP && paragraphText(placeholderP).includes('[Start writing here')) {
            replaceParagraphWithMultiline(doc, placeholderP, blocks.join('\n'));
          }
        }
      }
      if (!isAr && txt === 'Methodology') {
        const blocks = [
          values.studyMethodology.trim() ? `Design & Method: ${values.studyMethodology.trim()}` : '',
          values.studyPopulation.trim() ? `Population: ${values.studyPopulation.trim()}` : '',
          values.studySample.trim() ? `Sample: ${values.studySample.trim()}` : ''
        ].filter(Boolean);
        if (blocks.length > 0) {
          const placeholderP = allParas[i + 2];
          if (placeholderP && paragraphText(placeholderP).includes('[Start writing here')) {
            replaceParagraphWithMultiline(doc, placeholderP, blocks.join('\n'));
          }
        }
      }
    }

    // 6. Optional References list (Arabic or English)
    const refLines = values.referencesText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (refLines.length > 0) {
      const refPlaceholder = getByLocalName(body, 'p').find((p) => {
        const pt = paragraphText(p).trim();
        return (
          pt.startsWith('[اسم العائلة، الاسم. (السنة). عنوان الكتاب.') ||
          pt.startsWith('[APA style, ordered alphabetically')
        );
      });
      if (refPlaceholder) {
        replaceParagraphWithMultiline(doc, refPlaceholder, refLines.join('\n'));
      }
    }

    // 7. Populate Dynamic Word Tables: Definitions & Abbreviations + Referees (Appendix 2)
    const validDefs = values.definitions
      .filter((d) => d.term.trim() || d.definition.trim())
      .map((d) => [d.term.trim(), d.definition.trim()]);
    const validRefs = values.referees
      .filter((r) => r.name.trim() || r.specialty.trim() || r.workplace.trim())
      .map((r) => [r.name.trim(), r.specialty.trim(), r.workplace.trim()]);

    for (const tbl of getByLocalName(body, 'tbl')) {
      const tblTxt = paragraphText(tbl);
      if (
        validDefs.length > 0 &&
        (tblTxt.includes('المصطلح أو الاختصار') || tblTxt.includes('Term or abbreviation'))
      ) {
        populateTableRows(doc, tbl, validDefs);
      } else if (
        validRefs.length > 0 &&
        tblTxt.includes('التخصص') &&
        tblTxt.includes('مكان العمل')
      ) {
        populateTableRows(doc, tbl, validRefs);
      }
    }

    // 8. Optional Classical Arabic Indexes inserted cleanly right before فهرس المحتويات
    if (isAr && values.optionalArabicIndexes.length > 0) {
      const tocHeadingP = getByLocalName(body, 'p').find(
        (p) => paragraphText(p).trim() === 'فهرس المحتويات'
      );
      if (tocHeadingP) {
        for (const idxId of values.optionalArabicIndexes) {
          const headingTitle = OPTIONAL_INDEX_TITLES_AR[idxId];
          if (!headingTitle) continue;

          const hP = doc.createElementNS(W_NS, 'w:p');
          const hPPr = doc.createElementNS(W_NS, 'w:pPr');
          const pStyle = doc.createElementNS(W_NS, 'w:pStyle');
          pStyle.setAttribute('w:val', 'ListTitle');
          const pageBrk = doc.createElementNS(W_NS, 'w:pageBreakBefore');
          const bidi = doc.createElementNS(W_NS, 'w:bidi');
          hPPr.appendChild(pStyle);
          hPPr.appendChild(pageBrk);
          hPPr.appendChild(bidi);
          hP.appendChild(hPPr);

          const hR = doc.createElementNS(W_NS, 'w:r');
          const hT = doc.createElementNS(W_NS, 'w:t');
          hT.textContent = headingTitle;
          hR.appendChild(hT);
          hP.appendChild(hR);

          const bodyP = doc.createElementNS(W_NS, 'w:p');
          const bPPr = doc.createElementNS(W_NS, 'w:pPr');
          bPPr.appendChild(doc.createElementNS(W_NS, 'w:bidi'));
          bodyP.appendChild(bPPr);
          const bR = doc.createElementNS(W_NS, 'w:r');
          const bT = doc.createElementNS(W_NS, 'w:t');
          bT.textContent = `[أدرج ${headingTitle} هنا]`;
          bR.appendChild(bT);
          bodyP.appendChild(bR);

          body.insertBefore(hP, tocHeadingP);
          body.insertBefore(bodyP, tocHeadingP);
        }
      }
    }

    // 9. Second-language translated title above second-language Abstract
    const updatedParas = getByLocalName(body, 'p');
    if (isAr && values.titleEn.trim()) {
      const enAbsHeading = updatedParas.find((p) => paragraphText(p).trim() === 'Abstract');
      if (enAbsHeading) {
        const tp = doc.createElementNS(W_NS, 'w:p');
        const pPr = doc.createElementNS(W_NS, 'w:pPr');
        const bidi = doc.createElementNS(W_NS, 'w:bidi');
        bidi.setAttribute('w:val', '0');
        const jc = doc.createElementNS(W_NS, 'w:jc');
        jc.setAttribute('w:val', 'center');
        pPr.appendChild(bidi);
        pPr.appendChild(jc);
        tp.appendChild(pPr);

        const r = doc.createElementNS(W_NS, 'w:r');
        const rPr = doc.createElementNS(W_NS, 'w:rPr');
        const rf = doc.createElementNS(W_NS, 'w:rFonts');
        rf.setAttribute('w:ascii', 'Times New Roman');
        rf.setAttribute('w:hAnsi', 'Times New Roman');
        rf.setAttribute('w:cs', 'Times New Roman');
        const b = doc.createElementNS(W_NS, 'w:b');
        const sz = doc.createElementNS(W_NS, 'w:sz');
        sz.setAttribute('w:val', '28');
        const szCs = doc.createElementNS(W_NS, 'w:szCs');
        szCs.setAttribute('w:val', '28');
        rPr.appendChild(rf);
        rPr.appendChild(b);
        rPr.appendChild(sz);
        rPr.appendChild(szCs);
        r.appendChild(rPr);
        const t = doc.createElementNS(W_NS, 'w:t');
        t.textContent = values.titleEn.trim();
        r.appendChild(t);
        tp.appendChild(r);
        body.insertBefore(tp, enAbsHeading);
      }
    } else if (!isAr && values.titleAr.trim()) {
      const arAbsHeading = updatedParas.find((p) => paragraphText(p).trim() === 'الملخص');
      if (arAbsHeading) {
        const tp = doc.createElementNS(W_NS, 'w:p');
        const pPr = doc.createElementNS(W_NS, 'w:pPr');
        pPr.appendChild(doc.createElementNS(W_NS, 'w:bidi'));
        const jc = doc.createElementNS(W_NS, 'w:jc');
        jc.setAttribute('w:val', 'center');
        pPr.appendChild(jc);
        tp.appendChild(pPr);

        const r = doc.createElementNS(W_NS, 'w:r');
        const rPr = doc.createElementNS(W_NS, 'w:rPr');
        const rf = doc.createElementNS(W_NS, 'w:rFonts');
        rf.setAttribute('w:ascii', 'Simplified Arabic');
        rf.setAttribute('w:hAnsi', 'Simplified Arabic');
        rf.setAttribute('w:cs', 'Simplified Arabic');
        const b = doc.createElementNS(W_NS, 'w:b');
        const bCs = doc.createElementNS(W_NS, 'w:bCs');
        const sz = doc.createElementNS(W_NS, 'w:sz');
        sz.setAttribute('w:val', '32');
        const szCs = doc.createElementNS(W_NS, 'w:szCs');
        szCs.setAttribute('w:val', '32');
        const rtl = doc.createElementNS(W_NS, 'w:rtl');
        rPr.appendChild(rf);
        rPr.appendChild(b);
        rPr.appendChild(bCs);
        rPr.appendChild(sz);
        rPr.appendChild(szCs);
        rPr.appendChild(rtl);
        r.appendChild(rPr);
        const t = doc.createElementNS(W_NS, 'w:t');
        t.textContent = values.titleAr.trim();
        r.appendChild(t);
        tp.appendChild(r);
        body.insertBefore(tp, arAbsHeading);
      }
    }
  }

  zip.file('word/document.xml', serializeXml(doc));

  // 10. Update docProps/core.xml metadata
  const coreFile = zip.file('docProps/core.xml');
  if (coreFile) {
    const coreXml = await coreFile.async('string');
    const coreDoc = parseXml(coreXml);
    const creators = coreDoc.getElementsByTagName('dc:creator');
    if (creators[0]) {
      creators[0].textContent = isAr ? fieldMap.studentNameAr : fieldMap.studentNameEn;
    }
    zip.file('docProps/core.xml', serializeXml(coreDoc));
  }

  return zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
}
