import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'templates-src');
const OUT_DIR = path.join(ROOT, 'public', 'templates');

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const STORE_ITEM_ID = '{A1B2C3D4-E5F6-4789-ABCD-0123456789AB}';
const NS_URI = 'urn:alquds:thesis:v1';

let sdtIdCounter = 50000;
function nextSdtId() {
  sdtIdCounter += 1;
  return String(sdtIdCounter);
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function childElements(parent) {
  const arr = [];
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const n = parent.childNodes[i];
    if (n.nodeType === 1) arr.push(n);
  }
  return arr;
}

function localNameOf(el) {
  return el.localName || el.tagName.replace(/^.*:/, '');
}

function getParagraphText(p) {
  const ts = p.getElementsByTagNameNS(W_NS, 't');
  let s = '';
  for (let i = 0; i < ts.length; i += 1) {
    s += ts[i].textContent || '';
  }
  return s;
}

function cloneFirstRunRPr(p) {
  const runs = p.getElementsByTagNameNS(W_NS, 'r');
  for (let i = 0; i < runs.length; i += 1) {
    const children = childElements(runs[i]);
    for (const ch of children) {
      if (localNameOf(ch) === 'rPr') {
        return ch.cloneNode(true);
      }
    }
  }
  return null;
}

function clearParagraphRuns(p) {
  const toRemove = [];
  for (let i = 0; i < p.childNodes.length; i += 1) {
    const n = p.childNodes[i];
    if (n.nodeType === 1 && localNameOf(n) !== 'pPr') {
      toRemove.push(n);
    }
  }
  for (const n of toRemove) {
    p.removeChild(n);
  }
}

function makeRun(doc, text, templateRPr) {
  const r = doc.createElementNS(W_NS, 'w:r');
  if (templateRPr) {
    r.appendChild(templateRPr.cloneNode(true));
  }
  const t = doc.createElementNS(W_NS, 'w:t');
  if (/^\s|\s$/.test(text) || text.includes('  ')) {
    t.setAttribute('xml:space', 'preserve');
  }
  t.appendChild(doc.createTextNode(text));
  r.appendChild(t);
  return r;
}

function makeBoundSdt(doc, fieldKey, alias, defaultText, templateRPr, multiLine = false) {
  const sdt = doc.createElementNS(W_NS, 'w:sdt');
  const sdtPr = doc.createElementNS(W_NS, 'w:sdtPr');
  if (templateRPr) {
    sdtPr.appendChild(templateRPr.cloneNode(true));
  }

  const aliasEl = doc.createElementNS(W_NS, 'w:alias');
  aliasEl.setAttribute('w:val', alias);
  sdtPr.appendChild(aliasEl);

  const tagEl = doc.createElementNS(W_NS, 'w:tag');
  tagEl.setAttribute('w:val', `aqu:${fieldKey}`);
  sdtPr.appendChild(tagEl);

  const idEl = doc.createElementNS(W_NS, 'w:id');
  idEl.setAttribute('w:val', nextSdtId());
  sdtPr.appendChild(idEl);

  const dbEl = doc.createElementNS(W_NS, 'w:dataBinding');
  dbEl.setAttribute('w:prefixMappings', `xmlns:ns0='${NS_URI}'`);
  dbEl.setAttribute('w:xpath', `/ns0:aquThesis/ns0:${fieldKey}`);
  dbEl.setAttribute('w:storeItemID', STORE_ITEM_ID);
  sdtPr.appendChild(dbEl);

  const textEl = doc.createElementNS(W_NS, 'w:text');
  if (multiLine) {
    textEl.setAttribute('w:multiLine', '1');
  }
  sdtPr.appendChild(textEl);

  sdt.appendChild(sdtPr);

  const sdtContent = doc.createElementNS(W_NS, 'w:sdtContent');
  sdtContent.appendChild(makeRun(doc, defaultText, templateRPr));
  sdt.appendChild(sdtContent);

  return sdt;
}

/**
 * Replaces the runs of a paragraph with a sequence of static strings and bound SDT descriptors,
 * preserving the paragraph's exact <w:pPr> and original run <w:rPr>.
 */
function rewriteParagraphSegments(doc, p, segments) {
  const rPr = cloneFirstRunRPr(p);
  clearParagraphRuns(p);
  for (const seg of segments) {
    if (typeof seg === 'string') {
      if (seg.length > 0) {
        p.appendChild(makeRun(doc, seg, rPr));
      }
    } else {
      p.appendChild(
        makeBoundSdt(doc, seg.key, seg.alias, seg.text, rPr, Boolean(seg.multiLine))
      );
    }
  }
}

function wrapRangeWithOptionalMarkers(doc, body, startEl, endEl, optKey) {
  body.insertBefore(doc.createComment(`OPT_START:${optKey}`), startEl);
  if (endEl.nextSibling) {
    body.insertBefore(doc.createComment(`OPT_END:${optKey}`), endEl.nextSibling);
  } else {
    body.appendChild(doc.createComment(`OPT_END:${optKey}`));
  }
}

function bindCommitteeTable(doc, tbl, isArabic) {
  const rows = childElements(tbl).filter((el) => localNameOf(el) === 'tr');
  const keys = [
    ['chairName', isArabic ? 'رئيس لجنة المناقشة' : 'Head of Committee'],
    ['internalExaminer', isArabic ? 'الممتحن الداخلي' : 'Internal Examiner'],
    ['externalExaminer', isArabic ? 'الممتحن الخارجي' : 'External Examiner']
  ];
  for (let rIdx = 0; rIdx < Math.min(rows.length, 3); rIdx += 1) {
    const cells = childElements(rows[rIdx]).filter((el) => localNameOf(el) === 'tc');
    if (cells[1]) {
      const p = childElements(cells[1]).find((el) => localNameOf(el) === 'p');
      if (p) {
        const curTxt = getParagraphText(p).trim() || (isArabic ? 'د. [الاسم]' : 'Dr. [Name]');
        rewriteParagraphSegments(doc, p, [
          { key: keys[rIdx][0], alias: keys[rIdx][1], text: curTxt }
        ]);
      }
    }
  }
}

function buildCustomXml(defaults) {
  const tags = Object.entries(defaults)
    .map(([k, v]) => `  <${k}>${esc(v)}</${k}>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<aquThesis xmlns="${NS_URI}">\n${tags}\n</aquThesis>`;
}

function buildCustomXmlProps() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<ds:datastoreItem ds:itemID="${STORE_ITEM_ID}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml">
  <ds:schemaRefs>
    <ds:schemaRef ds:uri="${NS_URI}"/>
  </ds:schemaRefs>
</ds:datastoreItem>`;
}

async function enrichOfficialTemplate(srcFileName, outFileName, isArabic) {
  const rawBytes = fs.readFileSync(path.join(SRC_DIR, srcFileName));
  const zip = await JSZip.loadAsync(rawBytes);

  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  const docXml = await zip.file('word/document.xml').async('string');
  const doc = parser.parseFromString(docXml, 'application/xml');
  const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
  const children = childElements(body);

  let dedicationHeading = null;
  let dedicationSectBreak = null;
  let ackHeading = null;
  let ackEnd = null;
  let abbrHeading = null;
  let abbrTable = null;
  let pastFirstChapter = false;

  for (let i = 0; i < children.length; i += 1) {
    const el = children[i];
    const tag = localNameOf(el);
    if (tag === 'tbl') {
      const tblTxt = getParagraphText(el);
      if (tblTxt.includes('Head of committee') || tblTxt.includes('رئيس لجنة المناقشة')) {
        bindCommitteeTable(doc, el, isArabic);
      } else if (abbrHeading && !abbrTable && (tblTxt.includes('Term or abbreviation') || tblTxt.includes('المصطلح أو الاختصار'))) {
        abbrTable = el;
      }
      continue;
    }

    if (tag !== 'p') continue;
    const txt = getParagraphText(el).trim();

    if (/^(Introduction|مقدمة الدراسة|خلفية الدراسة ومشكلتها)$/.test(txt)) {
      pastFirstChapter = true;
    }
    if (pastFirstChapter) continue;

    // English front-matter bindings
    if (!isArabic) {
      if (txt === '[Thesis title]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'titleEn', alias: 'Thesis Title', text: '[Thesis title]', multiLine: true }
        ]);
      } else if (txt === '[Student full name]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'studentNameEn', alias: 'Student Full Name', text: '[Student full name]' }
        ]);
      } else if (txt === 'M.Sc. Thesis') {
        rewriteParagraphSegments(doc, el, [
          { key: 'degreeEn', alias: 'Degree', text: 'M.Sc.' },
          ' Thesis'
        ]);
      } else if (txt === '[Hijri year] / [Gregorian year]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'hijriYear', alias: 'Hijri Year', text: '[Hijri year]' },
          ' / ',
          { key: 'gregorianYear', alias: 'Gregorian Year', text: '[Gregorian year]' }
        ]);
      } else if (txt === 'Supervisor: Dr. [Name]') {
        rewriteParagraphSegments(doc, el, [
          'Supervisor: ',
          { key: 'supervisorFullEn', alias: 'Supervisor', text: 'Dr. [Name]' }
        ]);
      } else if (txt.startsWith('A thesis submitted in partial fulfilment')) {
        rewriteParagraphSegments(doc, el, [
          'A thesis submitted in partial fulfilment of the requirements for the Master’s degree in ',
          { key: 'programWithFacultyEn', alias: 'Program', text: '[program]' },
          ', Deanship of Graduate Studies, Al-Quds University'
        ]);
      } else if (txt === '[Program name] Program') {
        rewriteParagraphSegments(doc, el, [
          { key: 'programEn', alias: 'Program Name', text: '[Program name]' },
          ' Program'
        ]);
      } else if (txt === 'Prepared by: [Full name]') {
        rewriteParagraphSegments(doc, el, [
          'Prepared by: ',
          { key: 'studentNameEn', alias: 'Student Full Name', text: '[Full name]' }
        ]);
      } else if (txt === 'Registration no.: [Number]') {
        rewriteParagraphSegments(doc, el, [
          'Registration no.: ',
          { key: 'studentId', alias: 'Registration No.', text: '[Number]' }
        ]);
      } else if (txt.startsWith('This thesis was discussed and approved on')) {
        rewriteParagraphSegments(doc, el, [
          'This thesis was discussed and approved on ',
          { key: 'defenseDate', alias: 'Approval Date', text: '   /    /       ' },
          ' by the examining committee:'
        ]);
      } else if (txt === 'Dedication') {
        dedicationHeading = el;
        // Next paragraph is [Dedication text], followed by its vertically centered section-break paragraph
        if (children[i + 2] && children[i + 2].getElementsByTagNameNS(W_NS, 'sectPr').length > 0) {
          dedicationSectBreak = children[i + 2];
        }
      } else if (txt.startsWith('I, the undersigned, declare that this thesis')) {
        rewriteParagraphSegments(doc, el, [
          { key: 'declarationTextEn', alias: 'Declaration Text', text: txt, multiLine: true }
        ]);
      } else if (txt === 'Name:') {
        rewriteParagraphSegments(doc, el, [
          'Name: ',
          { key: 'studentNameEn', alias: 'Student Full Name', text: '' }
        ]);
      } else if (txt === 'Date:') {
        rewriteParagraphSegments(doc, el, [
          'Date: ',
          { key: 'defenseDate', alias: 'Date', text: '' }
        ]);
      } else if (txt === 'Acknowledgements') {
        ackHeading = el;
        ackEnd = children[i + 1] || el;
      } else if (txt === 'Definitions and Abbreviations') {
        abbrHeading = el;
      }
    } else {
      // Arabic front-matter bindings (both General and Detailed templates)
      if (txt === '[عنوان الرسالة]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'titleAr', alias: 'عنوان الرسالة', text: '[عنوان الرسالة]', multiLine: true }
        ]);
      } else if (txt === '[اسم الطالب رباعي]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'studentNameAr', alias: 'اسم الطالب رباعي', text: '[اسم الطالب رباعي]' }
        ]);
      } else if (txt === '[السنة الهجرية] / [السنة الميلادية]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'hijriYear', alias: 'السنة الهجرية', text: '[السنة الهجرية]' },
          ' / ',
          { key: 'gregorianYear', alias: 'السنة الميلادية', text: '[السنة الميلادية]' }
        ]);
      } else if (txt === 'المشرف الرئيس: د. [الاسم]') {
        rewriteParagraphSegments(doc, el, [
          'المشرف الرئيس: ',
          { key: 'supervisorFullAr', alias: 'المشرف الرئيس', text: 'د. [الاسم]' }
        ]);
      } else if (txt.startsWith('قدمت هذه الرسالة استكمالاً لمتطلبات درجة الماجستير')) {
        rewriteParagraphSegments(doc, el, [
          'قدمت هذه الرسالة استكمالاً لمتطلبات درجة الماجستير في ',
          { key: 'programAr', alias: 'اسم البرنامج', text: '[اسم البرنامج]' },
          '، ',
          { key: 'facultyAr', alias: 'الكلية', text: '[الكلية]' },
          '، جامعة القدس'
        ]);
      } else if (txt === 'برنامج [اسم البرنامج]') {
        rewriteParagraphSegments(doc, el, [
          'برنامج ',
          { key: 'programAr', alias: 'اسم البرنامج', text: '[اسم البرنامج]' }
        ]);
      } else if (txt === 'اسم الطالب: [الاسم رباعي]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'studentLabelAr', alias: 'صفة الطالب', text: 'اسم الطالب' },
          ': ',
          { key: 'studentNameAr', alias: 'اسم الطالب رباعي', text: '[الاسم رباعي]' }
        ]);
      } else if (txt === 'الرقم الجامعي: [الرقم]') {
        rewriteParagraphSegments(doc, el, [
          'الرقم الجامعي: ',
          { key: 'studentId', alias: 'الرقم الجامعي', text: '[الرقم]' }
        ]);
      } else if (txt.startsWith('نوقشت هذه الرسالة وأجيزت بتاريخ:')) {
        rewriteParagraphSegments(doc, el, [
          'نوقشت هذه الرسالة وأجيزت بتاريخ: ',
          { key: 'defenseDate', alias: 'تاريخ المناقشة', text: '   /    /       ' },
          ' من أعضاء لجنة المناقشة المدرجة أسماؤهم وتواقيعهم:'
        ]);
      } else if (txt === 'الإهداء') {
        dedicationHeading = el;
        if (children[i + 2] && children[i + 2].getElementsByTagNameNS(W_NS, 'sectPr').length > 0) {
          dedicationSectBreak = children[i + 2];
        }
      } else if (txt.startsWith('أقر أنا الموقع أدناه معد الرسالة')) {
        rewriteParagraphSegments(doc, el, [
          { key: 'declarationTextAr', alias: 'نص الإقرار', text: txt, multiLine: true }
        ]);
      } else if (txt === 'الاسم:') {
        rewriteParagraphSegments(doc, el, [
          'الاسم: ',
          { key: 'studentNameAr', alias: 'اسم الطالب رباعي', text: '' }
        ]);
      } else if (txt === 'التاريخ:') {
        rewriteParagraphSegments(doc, el, [
          'التاريخ: ',
          { key: 'defenseDate', alias: 'التاريخ', text: '' }
        ]);
      } else if (txt === 'شكر وعرفان') {
        ackHeading = el;
        ackEnd = children[i + 1] || el;
      } else if (txt === 'الباحث/ة: [الاسم]') {
        rewriteParagraphSegments(doc, el, [
          { key: 'researcherLabelAr', alias: 'الباحث/ة', text: 'الباحث/ة' },
          ': ',
          { key: 'studentNameAr', alias: 'اسم الطالب رباعي', text: '[الاسم]' }
        ]);
        ackEnd = el;
      } else if (txt === 'التعريفات والمختصرات') {
        abbrHeading = el;
      }
    }
  }

  // Wrap optional sections with clean XML comment markers so templateFiller can strip unchecked ones losslessly
  if (dedicationHeading && dedicationSectBreak) {
    wrapRangeWithOptionalMarkers(doc, body, dedicationHeading, dedicationSectBreak, 'dedication');
  }
  if (ackHeading && ackEnd) {
    wrapRangeWithOptionalMarkers(doc, body, ackHeading, ackEnd, 'acknowledgements');
  }
  if (abbrHeading && abbrTable) {
    wrapRangeWithOptionalMarkers(doc, body, abbrHeading, abbrTable, 'abbreviations');
  }

  // Ensure English template styles.xml uses Simplified Arabic for Complex Script (cs) so Arabic Abstract renders in Simplified Arabic
  if (!isArabic && zip.file('word/styles.xml')) {
    const stDoc = parser.parseFromString(
      await zip.file('word/styles.xml').async('string'),
      'application/xml'
    );
    const rFontsList = stDoc.getElementsByTagNameNS(W_NS, 'rFonts');
    for (let i = 0; i < rFontsList.length; i += 1) {
      const rf = rFontsList[i];
      if (rf.getAttribute('w:ascii') === 'Times New Roman') {
        rf.setAttribute('w:cs', 'Simplified Arabic');
      }
    }
    zip.file('word/styles.xml', serializer.serializeToString(stDoc));
  }

  // Ensure settings.xml prompts Word to update TOC/LOT/LOF fields automatically when opened
  if (zip.file('word/settings.xml')) {
    const settingsDoc = parser.parseFromString(
      await zip.file('word/settings.xml').async('string'),
      'application/xml'
    );
    if (settingsDoc.getElementsByTagNameNS(W_NS, 'updateFields').length === 0) {
      const uf = settingsDoc.createElementNS(W_NS, 'w:updateFields');
      uf.setAttribute('w:val', 'true');
      settingsDoc.documentElement.appendChild(uf);
      zip.file('word/settings.xml', serializer.serializeToString(settingsDoc));
    }
  }

  // Add Custom XML store & relationships
  const customDefaults = isArabic
    ? {
        thesisLang: 'ar',
        degreeEn: 'M.Sc.',
        degreeAr: 'الماجستير',
        studentLabelAr: 'اسم الطالب',
        researcherLabelAr: 'الباحث/ة',
        studentNameAr: '[اسم الطالب رباعي]',
        studentNameEn: '[Student full name]',
        studentId: '[الرقم]',
        facultyAr: '[الكلية]',
        facultyEn: '[Faculty]',
        programAr: '[اسم البرنامج]',
        programEn: '[Program name]',
        programWithFacultyEn: '[program]',
        titleAr: '[عنوان الرسالة]',
        titleEn: '[Thesis title]',
        supervisorFullAr: 'د. [الاسم]',
        supervisorFullEn: 'Dr. [Name]',
        coSupervisorAr: 'د. [الاسم]',
        coSupervisorEn: 'Dr. [Name]',
        chairName: 'د. [الاسم]',
        internalExaminer: 'د. [الاسم]',
        externalExaminer: 'د. [الاسم]',
        hijriYear: '[السنة الهجرية]',
        gregorianYear: '[السنة الميلادية]',
        defenseDate: '   /    /       ',
        declarationTextAr:
          'أقر أنا الموقع أدناه معد الرسالة أنها قدمت لجامعة القدس لنيل درجة الماجستير، وأنها نتيجة أبحاثي الخاصة باستثناء ما تم الإشارة إليه حيثما ورد، وأن هذه الرسالة أو جزءاً منها لم يقدم لنيل أي درجة عليا لأي جامعة أو معهد.',
        declarationTextEn:
          "I, the undersigned, declare that this thesis, submitted to Al-Quds University for the Master's degree, is the result of my own research, except where otherwise indicated, and that neither it nor any part of it has been submitted for a higher degree to any other university or institute."
      }
    : {
        thesisLang: 'en',
        degreeEn: 'M.Sc.',
        degreeAr: 'الماجستير',
        studentLabelAr: 'اسم الطالب',
        researcherLabelAr: 'الباحث/ة',
        studentNameAr: '[اسم الطالب رباعي]',
        studentNameEn: '[Student full name]',
        studentId: '[Number]',
        facultyAr: '[الكلية]',
        facultyEn: '[Faculty]',
        programAr: '[اسم البرنامج]',
        programEn: '[Program name]',
        programWithFacultyEn: '[program]',
        titleAr: '[عنوان الرسالة]',
        titleEn: '[Thesis title]',
        supervisorFullAr: 'د. [الاسم]',
        supervisorFullEn: 'Dr. [Name]',
        coSupervisorAr: 'د. [الاسم]',
        coSupervisorEn: 'Dr. [Name]',
        chairName: 'Dr. [Name]',
        internalExaminer: 'Dr. [Name]',
        externalExaminer: 'Dr. [Name]',
        hijriYear: '[Hijri year]',
        gregorianYear: '[Gregorian year]',
        defenseDate: '   /    /       ',
        declarationTextAr:
          'أقر أنا الموقع أدناه معد الرسالة أنها قدمت لجامعة القدس لنيل درجة الماجستير، وأنها نتيجة أبحاثي الخاصة باستثناء ما تم الإشارة إليه حيثما ورد، وأن هذه الرسالة أو جزءاً منها لم يقدم لنيل أي درجة عليا لأي جامعة أو معهد.',
        declarationTextEn:
          "I, the undersigned, declare that this thesis, submitted to Al-Quds University for the Master's degree, is the result of my own research, except where otherwise indicated, and that neither it nor any part of it has been submitted for a higher degree to any other university or institute."
      };

  zip.file('word/document.xml', serializer.serializeToString(doc));
  zip.file('customXml/item1.xml', buildCustomXml(customDefaults));
  zip.file('customXml/itemProps1.xml', buildCustomXmlProps());
  zip.file(
    'customXml/_rels/item1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="itemProps1.xml"/>
</Relationships>`
  );

  // Register customXml relationship in word/_rels/document.xml.rels
  const relsStr = await zip.file('word/_rels/document.xml.rels').async('string');
  if (!relsStr.includes('customXml/item1.xml')) {
    const updatedRels = relsStr.replace(
      '</Relationships>',
      '<Relationship Id="rIdCustomXml1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="../customXml/item1.xml"/></Relationships>'
    );
    zip.file('word/_rels/document.xml.rels', updatedRels);
  }

  // Register customXmlProps Override in [Content_Types].xml
  const ctStr = await zip.file('[Content_Types].xml').async('string');
  if (!ctStr.includes('/customXml/itemProps1.xml')) {
    const updatedCt = ctStr.replace(
      '</Types>',
      '<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/></Types>'
    );
    zip.file('[Content_Types].xml', updatedCt);
  }

  const outBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(path.join(OUT_DIR, outFileName), outBuf);
  return outBuf.length;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const enLen = await enrichOfficialTemplate('source_en.docx', 'aqu_masters_en.docx', false);
  const arMergedLen = await enrichOfficialTemplate(
    'source_ar_detailed.docx',
    'AQU_Arabic_Merged.docx',
    true
  );
  // Remove obsolete variant outputs if present so only the two official templates remain
  for (const oldFile of ['aqu_masters_ar.docx', 'aqu_masters_ar_detailed.docx']) {
    const p = path.join(OUT_DIR, oldFile);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  console.log(
    `Enriched official templates: AQU_Arabic_Merged.docx (${arMergedLen} B), aqu_masters_en.docx (${enLen} B)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
