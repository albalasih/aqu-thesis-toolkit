import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORM_VALUES,
  FacultiesConfigSchema,
  isConfiguredGithubRepo,
  RulesConfigSchema,
  TextsConfigSchema,
  ThesisFormValues,
  UpdateSourceConfigSchema
} from '../src/schemas/configSchema';
import {
  clearCachedGithubConfig,
  loadCachedGithubConfig,
  syncRemoteConfigFromGithub
} from '../src/utils/githubAutoUpdate';
import { fillThesisTemplate } from '../src/ooxml/templateFiller';
import { clearStaffSavedConfig, loadStaffSavedConfig, saveStaffSavedConfig } from '../src/utils/staffOverride';
import { checkThesisDocx } from '../src/ooxml/formatChecker';
import { applySafeAutoFix } from '../src/ooxml/safeAutoFix';
import {
  computeDocxTextFingerprint,
  getByLocalName,
  loadAndValidateDocx,
  paragraphText,
  parseXml
} from '../src/ooxml/xmlUtils';
import {
  CONFIG_SIGNATURE_CONTEXT,
  CONFIG_SIGNATURE_FORMAT,
  ConfigSignatureError,
  normalizeConfigText,
  verifySignedConfigBundle
} from '../src/security/configSignature';

const ROOT = path.resolve(__dirname, '..');
const rules = RulesConfigSchema.parse(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'public/config/rules.json'), 'utf-8'))
);
const faculties = FacultiesConfigSchema.parse(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'public/config/faculties.json'), 'utf-8'))
);
const texts = TextsConfigSchema.parse(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'public/config/texts.json'), 'utf-8'))
);

// Ephemeral Ed25519 key pair used to sign mock remote configs in tests.
const testKeys = crypto.generateKeyPairSync('ed25519');
const TEST_PUBLIC_KEY_B64 = Buffer.from(
  testKeys.publicKey.export({ format: 'jwk' }).x as string,
  'base64url'
).toString('base64');

function signConfigTexts(
  fileTexts: Record<string, string>,
  issuedAt = new Date().toISOString(),
  privateKey: crypto.KeyObject = testKeys.privateKey
): string {
  const files: Record<string, string> = {};
  for (const name of ['rules.json', 'faculties.json', 'texts.json']) {
    files[name] = crypto
      .createHash('sha256')
      .update(normalizeConfigText(fileTexts[name]), 'utf8')
      .digest('hex');
  }
  const manifest = JSON.stringify({ issuedAt, files });
  const signature = crypto
    .sign(null, Buffer.from(CONFIG_SIGNATURE_CONTEXT + manifest, 'utf8'), privateKey)
    .toString('base64');
  return JSON.stringify({ format: CONFIG_SIGNATURE_FORMAT, manifest, signature });
}

function mockConfigFetch(fileTexts: Record<string, string>, calledMethods?: string[]): typeof fetch {
  return async (input, init) => {
    calledMethods?.push(init?.method ?? 'GET');
    const url = String(input);
    const name = Object.keys(fileTexts).find((n) => url.includes(`/${n}?`));
    if (!name) return new Response('not found', { status: 404 });
    return new Response(fileTexts[name], { status: 200 });
  };
}

// ---- Realistic Word-style documents (formatting inherited from styles, theme fonts, localized ids) ----
const W_DECL = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const THEME_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme"><a:themeElements>
<a:fontScheme name="Office">
<a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Arab" typeface="Times New Roman"/></a:majorFont>
<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/><a:font script="Arab" typeface="Arial"/></a:minorFont>
</a:fontScheme></a:themeElements></a:theme>`;

interface StyleSpec {
  normalId: string;
  h1Id: string;
  defaultsXml: string;
  normalRPr: string;
  normalPPr: string;
  h1RPr: string;
}

function wordStyles(spec: StyleSpec): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W_DECL}>
<w:docDefaults><w:rPrDefault><w:rPr>${spec.defaultsXml}</w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="${spec.normalId}"><w:name w:val="Normal"/><w:qFormat/>
<w:pPr>${spec.normalPPr}</w:pPr><w:rPr>${spec.normalRPr}</w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="${spec.h1Id}"><w:name w:val="heading 1"/><w:basedOn w:val="${spec.normalId}"/><w:next w:val="${spec.normalId}"/>
<w:pPr><w:keepNext/><w:pageBreakBefore/><w:outlineLvl w:val="0"/></w:pPr><w:rPr>${spec.h1RPr}</w:rPr></w:style>
</w:styles>`;
}

function wordBody(h1Id: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W_DECL}><w:body>
<w:p><w:pPr><w:pStyle w:val="${h1Id}"/><w:bidi/></w:pPr><w:r><w:t>الفصل الأول: الإطار العام للدراسة</w:t></w:r></w:p>
<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:t>تتناول هذه الدراسة موضوعاً مهماً في التعليم العالي وتعتمد على نمط المتن الافتراضي دون أي تنسيق مباشر.</w:t></w:r></w:p>
<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:t>وتستخدم الدراسة مصطلح </w:t></w:r><w:r><w:t>Machine Learning</w:t></w:r><w:r><w:t> داخل فقرة عربية.</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1417" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;
}

async function buildWordDoc(spec: StyleSpec): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(readTemplateArrayBuffer('AQU_Arabic_Merged.docx'));
  zip.file('word/document.xml', wordBody(spec.h1Id));
  zip.file('word/styles.xml', wordStyles(spec));
  zip.file('word/theme/theme1.xml', THEME_XML);
  return zip.generateAsync({ type: 'arraybuffer' });
}

const FORMAT_RULE_IDS = ['R03-fonts', 'R04-body-size', 'R05-heading-format', 'R10-line-spacing', 'R14-black-text', 'R21-chapter-start'];
async function failingFormatRules(buf: ArrayBuffer): Promise<string[]> {
  const report = await checkThesisDocx(buf, 'word.docx', rules, 'ar');
  return report.findings
    .filter((f) => FORMAT_RULE_IDS.includes(f.id) && (f.severity === 'error' || f.severity === 'warning'))
    .map((f) => f.id)
    .sort();
}

function readTemplateArrayBuffer(fileName: string): ArrayBuffer {
  const buf = fs.readFileSync(path.join(ROOT, 'public/templates', fileName));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe('Al-Quds University Master Thesis Formatting Toolkit Suite', () => {
  it('T-01 & T-03 (AR): fills official fixed AQU_Arabic_Merged.docx template with Custom XML + Double-Write & passes with 0 errors', async () => {
    const arTpl = readTemplateArrayBuffer('AQU_Arabic_Merged.docx');
    const form: ThesisFormValues = {
      ...DEFAULT_FORM_VALUES,
      thesisLanguage: 'ar',
      studentGender: 'female',
      studentNameAr: 'مريم خليل إبراهيم المقدسية',
      studentNameEn: 'Maryam Khalil Ibrahim Al-Maqdisiya',
      studentId: '2241988',
      facultyId: 'sci-tech',
      programId: 'cs',
      titleAr: 'توظيف نماذج اللغة الكبيرة في دعم البحث العلمي الأكاديمي',
      titleEn: 'Leveraging Large Language Models in Academic Scientific Research',
      supervisorNameAr: 'محمود أحمد العلي',
      supervisorNameEn: 'Mahmoud Ahmad Al-Ali',
      chairRank: 'أ.د.',
      chairName: 'سامر النتشة',
      internalExaminerRank: 'د.',
      internalExaminerName: 'هدى الشريف',
      externalExaminerRank: 'د.',
      externalExaminerName: 'رامي زيدان',
      defenseDate: '20 / 05 / 2026',
      includeDedication: true,
      dedicationText: 'إلى والديّ الكريمين وعائلتي الغالية.',
      includeAcknowledgements: true,
      acknowledgementsText: 'أتقدم بجزيل الشكر لأستاذي المشرف وجامعة القدس.',
      definitions: [
        { term: 'LLM', definition: 'النماذج اللغوية الكبيرة القائمة على المحولات' },
        { term: 'AQU', definition: 'جامعة القدس – فلسطين' }
      ],
      abstractAr: 'تهدف هذه الدراسة إلى بحث أثر نماذج اللغة الكبيرة.\nوأظهرت النتائج تحسناً ملحوظاً في جودة البحث.',
      keywordsAr: 'الذكاء الاصطناعي، البحث العلمي، جامعة القدس',
      abstractEn: 'This study investigates the impact of large language models.\nFindings indicate significant quality improvements.',
      keywordsEn: 'AI, Scientific Research, Al-Quds University',
      referees: [
        { name: 'أ.د. خليل عودة', specialty: 'مناهج وتدريس', workplace: 'جامعة القدس' }
      ],
      studyProblem: 'تتمثل مشكلة الدراسة في ضعف توظيف أدوات التنسيق الذكية.',
      studyMethodology: 'اعتمدت الدراسة المنهج الوصفي التحليلي.',
      referencesText: 'القرآن الكريم.\nالخطيب، خالد. (2024). الذكاء الاصطناعي في التعليم. القدس: دار النشر.',
      appendix1Title: 'استبانة قياس الرضا بصورتها النهائية',
      optionalArabicIndexes: ['idx_quran']
    };

    const outAb = await fillThesisTemplate(arTpl, form, faculties, texts);
    const zip = await loadAndValidateDocx(outAb);

    // 1. Custom XML updated for live Word sync
    const customXml = await zip.file('customXml/item1.xml')!.async('string');
    expect(customXml).toContain('مريم خليل إبراهيم المقدسية');
    expect(customXml).toContain('اسم الطالبة');
    expect(customXml).toContain('أ.د. سامر النتشة');
    expect(customXml).toContain('أقر أنا الموقعة أدناه معدّة الرسالة');

    // 2. Visible text double-written across ALL sections & dynamic tables
    const docXml = await zip.file('word/document.xml')!.async('string');
    const doc = parseXml(docXml);
    const fullText = getByLocalName(doc, 'p').map(paragraphText).join('\n');
    const occurrences = fullText.split('مريم خليل إبراهيم المقدسية').length - 1;
    expect(occurrences).toBeGreaterThanOrEqual(4);
    expect(fullText).toContain('إلى والديّ الكريمين وعائلتي الغالية.');
    expect(fullText).toContain('أتقدم بجزيل الشكر لأستاذي المشرف وجامعة القدس.');
    expect(fullText).toContain('النماذج اللغوية الكبيرة القائمة على المحولات');
    expect(fullText).toContain('تهدف هذه الدراسة إلى بحث أثر نماذج اللغة الكبيرة.');
    expect(fullText).toContain('وأظهرت النتائج تحسناً ملحوظاً في جودة البحث.');
    expect(fullText).toContain('الذكاء الاصطناعي، البحث العلمي، جامعة القدس');
    expect(fullText).toContain('AI, Scientific Research, Al-Quds University');
    expect(fullText).toContain('أ.د. خليل عودة');
    expect(fullText).toContain('تتمثل مشكلة الدراسة في ضعف توظيف أدوات التنسيق الذكية.');
    expect(fullText).toContain('اعتمدت الدراسة المنهج الوصفي التحليلي.');
    expect(fullText).toContain('القرآن الكريم.');
    expect(fullText).toContain('استبانة قياس الرضا بصورتها النهائية');
    expect(fullText).toContain('فهرس الآيات القرآنية');

    // 3. Arabic TOC is at the end (after Chapters & References)
    const refIdx = Math.max(fullText.indexOf('المراجع'), fullText.indexOf('قائمة المصادر والمراجع'));
    expect(fullText.indexOf('فهرس المحتويات')).toBeGreaterThan(refIdx);

    // 4. T-07: Zero errors when checking a filled Official Arabic Template!
    const report = await checkThesisDocx(outAb, 'Filled_AQU_Arabic_Merged.docx', rules);
    expect(report.thesisLanguage).toBe('ar');
    expect(report.counts.errors).toBe(0);
  });

  it('T-02, T-03 & T-13 (EN): fills English self-filling template with TOC at start, no duplicate Arabic abstract, and 0 errors', async () => {
    const enTpl = readTemplateArrayBuffer('aqu_masters_en.docx');
    const form: ThesisFormValues = {
      ...DEFAULT_FORM_VALUES,
      thesisLanguage: 'en',
      studentNameAr: 'طارق زياد منصور الحسيني',
      studentNameEn: 'Tariq Ziad Mansour Al-Husseini',
      studentId: '2243301',
      facultyId: 'public-health',
      programId: 'mph-epi',
      degreeEn: 'MPH',
      titleAr: 'التحليل الوبائي للأمراض المزمنة في محافظة القدس',
      titleEn: 'Epidemiological Analysis of Chronic Diseases in Jerusalem Governorate',
      supervisorNameAr: 'ليلى حسن البديري',
      supervisorNameEn: 'Layla Hasan Al-Budairi',
      chairName: 'Dr. Nabil Qudsi',
      internalExaminerName: 'Dr. Rania Darwish',
      externalExaminerName: 'Dr. Omar Khatib',
      defenseDate: '12 / 07 / 2026'
    };

    const outAb = await fillThesisTemplate(enTpl, form, faculties, texts);
    const zip = await loadAndValidateDocx(outAb);
    const docXml = await zip.file('word/document.xml')!.async('string');
    const fullText = getByLocalName(parseXml(docXml), 'p').map(paragraphText).join('\n');

    // TOC appears BEFORE Introduction (Chapter 1) in English theses
    expect(fullText.indexOf('Table of Contents')).toBeLessThan(fullText.indexOf('Introduction'));
    // Arabic Abstract appears only once (before Chapter 1, no duplicate after Appendices)
    expect(fullText.lastIndexOf('الملخص')).toBeLessThan(fullText.indexOf('Introduction'));

    const report = await checkThesisDocx(outAb, 'Filled_EN.docx', rules);
    expect(report.thesisLanguage).toBe('en');
    expect(report.counts.errors).toBe(0);
  });

  it('T-08, T-10 & T-11: detects seeded defects, applies Safe Auto-Fix with 100% SHA-256 text immutability, and never alters Hindi digits', async () => {
    // Build a synthetic defective Arabic .docx with Letter paper, wrong margins, Calibri 11pt, 1.5 spacing, indent, red text, OMML math, Hindi digits, bulleted abstract, and Dr. in references
    const zip = await JSZip.loadAsync(readTemplateArrayBuffer('AQU_Arabic_Merged.docx'));
    const defectiveDocXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="AQUFrontHeading"/></w:pPr><w:r><w:t>الملخص</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>نقطة مختصرة في الملخص بدون كلمات مفتاحية.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:t>الفصل الأول: المقدمة</w:t></w:r></w:p>
    <w:p>
      <w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:ind w:firstLine="720"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:color w:val="FF0000"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr><w:t>فقرة عربية بخط كاليبري وحجم 11 ولون أحمر وبها رقم هندي ١٤٤٧ وتباعد مخالف.</w:t></w:r>
      <m:oMath><m:r><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t>x+y=z</m:t></m:r></m:oMath>
    </w:p>
    <w:tbl>
      <w:tblPr><w:tblW w:w="5000" w:type="dxa"/><w:jc w:val="left"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="000000"/></w:tblBorders></w:tblPr>
      <w:tr><w:tc><w:p><w:r><w:t>بيانات</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>المراجع</w:t></w:r></w:p>
    <w:p><w:r><w:t>د. أحمد الخطيب (2023). مرجع يحتوي على لقب علمي ممنوع.</w:t></w:r></w:p>
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;
    zip.file('word/document.xml', defectiveDocXml);
    const badBuf = await zip.generateAsync({ type: 'arraybuffer' });

    const beforeReport = await checkThesisDocx(badBuf, 'Defective.docx', rules, 'ar');
    const errIds = beforeReport.findings.filter((f) => f.severity === 'error' || f.severity === 'warning').map((f) => f.id);

    expect(errIds).toContain('R01-paper-size');
    expect(errIds).toContain('R02-margins');
    expect(errIds).toContain('R03-fonts');
    expect(errIds).toContain('R04-body-size');
    expect(errIds).toContain('R10-line-spacing');
    expect(errIds).toContain('R12-first-line-indent');
    expect(errIds).toContain('R14-black-text');
    expect(errIds).toContain('R16-table-center');
    expect(errIds).toContain('R21-chapter-start');
    expect(errIds).toContain('R26-western-digits');
    expect(errIds).toContain('R28-abstract-wc-ar');
    expect(errIds).toContain('R29-abstract-bullets-ar');
    expect(errIds).toContain('R32-ref-titles');

    // Run Safe Auto-Fix
    const fixRes = await applySafeAutoFix(badBuf, 'Defective.docx', rules, {
      thesisLanguage: 'ar',
      paperMargins: true,
      fontsSizes: true,
      spacingIndent: true,
      blackText: true,
      centerMedia: true,
      chapterBreaks: true
    });

    expect(fixRes.integrityVerified).toBe(true);
    expect(fixRes.sha256Before).toBe(fixRes.sha256After);

    const fixedAb = fixRes.outputBytes;
    const fixedZip = await loadAndValidateDocx(fixedAb);
    const fpCheck = await computeDocxTextFingerprint(fixedZip);
    expect(fpCheck.sha256).toBe(fixRes.sha256Before);

    // T-11: Hindi numeral ١٤٤٧ and Cambria Math equation untouched!
    const fixedXml = await fixedZip.file('word/document.xml')!.async('string');
    expect(fixedXml).toContain('١٤٤٧');
    expect(fixedXml).toContain('Cambria Math');

    // Re-check fixed document: all 6 auto-fixable categories now pass!
    const afterReport = await checkThesisDocx(fixedAb, fixRes.suggestedFileName, rules, 'ar');
    const afterAutoFixRemaining = afterReport.findings.filter(
      (f) => (f.severity === 'error' || f.severity === 'warning') && Boolean(f.autoFixCategory)
    );
    expect(afterAutoFixRemaining).toHaveLength(0);
  });

  it('T-15 & T-16: validates staff JSON schemas and gracefully rejects legacy .doc / invalid files', async () => {
    // Broken rules schema caught cleanly
    const invalidRules = { ...rules, maxBodyPages: -10 };
    expect(RulesConfigSchema.safeParse(invalidRules).success).toBe(false);

    // Legacy OLE2 .doc magic bytes D0 CF 11 E0
    const fakeDoc = new Uint8Array(128);
    fakeDoc.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(loadAndValidateDocx(fakeDoc.buffer, 'old_thesis.doc')).rejects.toThrow(
      'LEGACY_DOC_FORMAT'
    );

    // Non-zip random bytes
    const fakePdf = new TextEncoder().encode('%PDF-1.7 fake document content padding to exceed 64 bytes minimum check length...');
    await expect(loadAndValidateDocx(fakePdf.buffer, 'wrong.docx')).rejects.toThrow(
      'NOT_A_VALID_DOCX_ZIP'
    );
  });

  it('T-17: serverless GitHub config auto-sync validates via Zod, caches for offline launches, and rejects malformed remote edits', async () => {
    clearCachedGithubConfig();

    const fileUpdateSource = UpdateSourceConfigSchema.parse(
      JSON.parse(fs.readFileSync(path.join(ROOT, 'public/config/update-source.json'), 'utf-8'))
    );
    expect(fileUpdateSource.branch).toBe('main');

    // Placeholder owner skips network calls cleanly
    const placeholderSource = {
      enabled: true,
      githubOwner: 'YOUR_GITHUB_USERNAME',
      githubRepo: 'aqu-thesis-toolkit',
      branch: 'main'
    };
    expect(isConfiguredGithubRepo(placeholderSource)).toBe(false);
    const skipped = await syncRemoteConfigFromGithub({ sourceOverride: placeholderSource });
    expect(skipped.status).toBe('skipped');

    // Reject path-traversal / unsafe repo slugs
    expect(
      isConfiguredGithubRepo({
        enabled: true,
        githubOwner: '../evil',
        githubRepo: 'aqu-thesis-toolkit',
        branch: 'main'
      })
    ).toBe(false);

    // Valid signed GitHub remote sync via read-only GET
    const calledMethods: string[] = [];
    const updatedRules = { ...rules, guideVersion: '2025.2-GitHubSync' };
    const remoteTexts: Record<string, string> = {
      'rules.json': JSON.stringify(updatedRules, null, 2),
      'faculties.json': JSON.stringify(faculties, null, 2),
      'texts.json': JSON.stringify(texts, null, 2)
    };
    remoteTexts['config.sig.json'] = signConfigTexts(remoteTexts);
    const mockValidFetch = mockConfigFetch(remoteTexts, calledMethods);

    const synced = await syncRemoteConfigFromGithub({
      sourceOverride: {
        enabled: true,
        githubOwner: 'alquds-edu',
        githubRepo: 'aqu-thesis-toolkit',
        branch: 'main'
      },
      fetchImpl: mockValidFetch,
      publicKeyB64: TEST_PUBLIC_KEY_B64
    });

    expect(synced.status).toBe('synced');
    expect(calledMethods).toEqual(['GET', 'GET', 'GET', 'GET']);
    if (synced.status === 'synced') {
      expect(synced.rules.guideVersion).toBe('2025.2-GitHubSync');
    }

    // Offline cache retains synced config
    const cached = loadCachedGithubConfig();
    expect(cached).not.toBeNull();
    expect(cached?.rules.guideVersion).toBe('2025.2-GitHubSync');
    expect(cached?.repoSlug).toBe('alquds-edu/aqu-thesis-toolkit');

    // Malformed remote JSON edit is rejected by Zod without corrupting cached offline config
    const mockCorruptFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ guideVersion: '' }), { status: 200 });

    const failed = await syncRemoteConfigFromGithub({
      sourceOverride: {
        enabled: true,
        githubOwner: 'alquds-edu',
        githubRepo: 'aqu-thesis-toolkit',
        branch: 'main'
      },
      fetchImpl: mockCorruptFetch,
      publicKeyB64: TEST_PUBLIC_KEY_B64
    });

    expect(failed.status).toBe('failed');
    expect(loadCachedGithubConfig()?.rules.guideVersion).toBe('2025.2-GitHubSync');
    clearCachedGithubConfig();
  });
  it('T-18: remote config must carry a valid Ed25519 signature; tampered, unsigned, foreign-key and rolled-back configs are rejected', async () => {
    clearCachedGithubConfig();
    const source = {
      enabled: true,
      githubOwner: 'alquds-edu',
      githubRepo: 'aqu-thesis-toolkit',
      branch: 'main'
    };
    const base: Record<string, string> = {
      'rules.json': JSON.stringify(rules, null, 2),
      'faculties.json': JSON.stringify(faculties, null, 2),
      'texts.json': JSON.stringify(texts, null, 2)
    };
    const sync = (files: Record<string, string>) =>
      syncRemoteConfigFromGithub({
        sourceOverride: source,
        fetchImpl: mockConfigFetch(files),
        publicKeyB64: TEST_PUBLIC_KEY_B64
      });

    // Committed public/config is signed by the key embedded in the app
    const committed = (name: string) =>
      fs.readFileSync(path.join(ROOT, 'public/config', name), 'utf-8');
    await expect(
      verifySignedConfigBundle(committed('config.sig.json'), {
        'rules.json': committed('rules.json'),
        'faculties.json': committed('faculties.json'),
        'texts.json': committed('texts.json')
      })
    ).resolves.toMatchObject({ files: expect.any(Object) });

    // Signature survives CRLF checkouts (git autocrlf) because hashes use normalized text
    const crlf = Object.fromEntries(
      Object.entries(base).map(([k, v]) => [k, v.replace(/\n/g, '\r\n')])
    );
    const lfSig = signConfigTexts(base, '2026-01-01T00:00:00.000Z');
    expect((await sync({ ...crlf, 'config.sig.json': lfSig })).status).toBe('synced');

    // Tampered file (edited on GitHub without re-signing)
    const tamperedTexts = JSON.parse(base['texts.json']);
    tamperedTexts.universityNameAr = 'جامعة مزيفة';
    const tampered = await sync({
      ...base,
      'texts.json': JSON.stringify(tamperedTexts, null, 2),
      'config.sig.json': signConfigTexts(base, '2026-02-01T00:00:00.000Z')
    });
    expect(tampered.status).toBe('failed');
    if (tampered.status !== 'synced') expect(tampered.reason).toContain('texts.json');

    // Missing signature file
    expect((await sync(base)).status).toBe('failed');

    // Signed by an attacker's own key
    const attacker = crypto.generateKeyPairSync('ed25519');
    const foreign = await sync({
      ...base,
      'config.sig.json': signConfigTexts(base, '2026-03-01T00:00:00.000Z', attacker.privateKey)
    });
    expect(foreign.status).toBe('failed');
    await expect(
      verifySignedConfigBundle(
        signConfigTexts(base, '2026-03-01T00:00:00.000Z', attacker.privateKey),
        base as never,
        TEST_PUBLIC_KEY_B64
      )
    ).rejects.toBeInstanceOf(ConfigSignatureError);

    // Newer signed config is accepted, then an older (validly signed) one is refused
    expect((await sync({ ...base, 'config.sig.json': signConfigTexts(base, '2026-06-01T00:00:00.000Z') })).status).toBe('synced');
    const rolledBack = await sync({
      ...base,
      'config.sig.json': signConfigTexts(base, '2026-04-01T00:00:00.000Z')
    });
    expect(rolledBack.status).toBe('failed');
    expect(loadCachedGithubConfig()?.signedIssuedAt).toBe('2026-06-01T00:00:00.000Z');
    clearCachedGithubConfig();
  });
  it('T-19: reads formatting inherited from Word styles (docDefaults → Normal → direct), not just direct formatting', async () => {
    // Correct thesis: Word defaults are Calibri 11pt, but the Normal style sets Simplified Arabic 14pt single spacing
    const correct = await buildWordDoc({
      normalId: 'Normal',
      h1Id: 'Heading1',
      defaultsXml: '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/>',
      normalPPr: '<w:bidi/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>',
      normalRPr: '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Simplified Arabic"/><w:sz w:val="28"/><w:szCs w:val="28"/>',
      h1RPr: '<w:b/><w:bCs/><w:sz w:val="32"/><w:szCs w:val="32"/>'
    });
    expect(await failingFormatRules(correct)).toEqual([]);

    // Wrong thesis: defaults look fine but the Normal style is Arial 12pt with 1.5 spacing
    const wrong = await buildWordDoc({
      normalId: 'Normal',
      h1Id: 'Heading1',
      defaultsXml: '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Simplified Arabic"/><w:sz w:val="28"/><w:szCs w:val="28"/>',
      normalPPr: '<w:bidi/><w:spacing w:after="0" w:line="360" w:lineRule="auto"/>',
      normalRPr: '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="24"/>',
      h1RPr: '<w:b/><w:bCs/><w:sz w:val="32"/><w:szCs w:val="32"/>'
    });
    expect(await failingFormatRules(wrong)).toEqual(['R03-fonts', 'R04-body-size', 'R10-line-spacing']);
  });

  it('T-20: Arabic-localized Word (style ids "a"/"1", theme fonts, blue headings) is detected and fully fixed by Safe Auto-Fix', async () => {
    const arabicWord = await buildWordDoc({
      normalId: 'a',
      h1Id: '1',
      defaultsXml:
        '<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi"/><w:sz w:val="22"/><w:szCs w:val="22"/>',
      normalPPr: '<w:bidi/>',
      normalRPr: '',
      h1RPr:
        '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi" w:cstheme="majorBidi"/><w:color w:val="2F5496" w:themeColor="accent1" w:themeShade="BF"/><w:sz w:val="32"/><w:szCs w:val="32"/>'
    });

    const before = await failingFormatRules(arabicWord);
    expect(before).toEqual(
      expect.arrayContaining(['R03-fonts', 'R04-body-size', 'R05-heading-format', 'R10-line-spacing', 'R14-black-text'])
    );
    const report = await checkThesisDocx(arabicWord, 'word.docx', rules, 'ar');
    expect(report.findings.find((f) => f.id === 'R03-fonts')?.foundEn).toMatch(/Arial|Calibri/);

    const fixed = await applySafeAutoFix(arabicWord, 'word.docx', rules, {
      thesisLanguage: 'ar',
      paperMargins: true,
      fontsSizes: true,
      spacingIndent: true,
      blackText: true,
      centerMedia: true,
      chapterBreaks: true
    });
    expect(fixed.integrityVerified).toBe(true);
    expect(fixed.sha256Before).toBe(fixed.sha256After);
    expect(await failingFormatRules(fixed.outputBytes)).toEqual([]);

    // Theme font attributes are removed so Word actually uses the official fonts
    const outZip = await JSZip.loadAsync(fixed.outputBytes);
    const stylesXml = await outZip.file('word/styles.xml')!.async('string');
    expect(stylesXml).not.toMatch(/asciiTheme|cstheme|themeColor/);
  });
  it('T-21: checker and Safe Auto-Fix work inside a Web Worker, where DOMParser/XMLSerializer do not exist', async () => {
    const g = globalThis as Record<string, unknown>;
    const savedParser = g.DOMParser;
    const savedSerializer = g.XMLSerializer;
    g.DOMParser = undefined;
    g.XMLSerializer = undefined;
    try {
      expect(typeof DOMParser).toBe('undefined');
      const arabicWord = await buildWordDoc({
        normalId: 'a',
        h1Id: '1',
        defaultsXml:
          '<w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi"/><w:sz w:val="22"/><w:szCs w:val="22"/>',
        normalPPr: '<w:bidi/>',
        normalRPr: '',
        h1RPr: '<w:color w:val="2F5496" w:themeColor="accent1"/><w:sz w:val="32"/><w:szCs w:val="32"/>'
      });
      expect((await failingFormatRules(arabicWord)).length).toBeGreaterThan(0);
      const fixed = await applySafeAutoFix(arabicWord, 'word.docx', rules, {
        thesisLanguage: 'ar',
        paperMargins: true,
        fontsSizes: true,
        spacingIndent: true,
        blackText: true,
        centerMedia: true,
        chapterBreaks: true
      });
      expect(fixed.integrityVerified).toBe(true);
      expect(await failingFormatRules(fixed.outputBytes)).toEqual([]);

      const filled = await fillThesisTemplate(
        readTemplateArrayBuffer('AQU_Arabic_Merged.docx'),
        { ...DEFAULT_FORM_VALUES, studentNameAr: 'اسم تجريبي', titleAr: 'عنوان تجريبي' },
        faculties,
        texts
      );
      const report = await checkThesisDocx(filled, 'filled.docx', rules);
      expect(report.counts.errors).toBe(0);
    } finally {
      g.DOMParser = savedParser;
      g.XMLSerializer = savedSerializer;
    }
  });
  it('T-22: staff settings saved on this device persist, reject invalid data, and are removed by restore', () => {
    clearStaffSavedConfig();
    expect(loadStaffSavedConfig()).toBeNull();
    const edited = {
      ...faculties,
      faculties: faculties.faculties.slice(1).map((f, i) => (i === 0 ? { ...f, nameAr: 'كلية معدّلة' } : f))
    };
    saveStaffSavedConfig(rules, edited, texts);
    const loaded = loadStaffSavedConfig();
    expect(loaded?.faculties.faculties[0].nameAr).toBe('كلية معدّلة');
    expect(loaded?.faculties.faculties.length).toBe(faculties.faculties.length - 1);

    localStorage.setItem('aqu_staff_saved_config_v1', JSON.stringify({ savedAt: 'x', rules: {}, faculties: {}, texts: {} }));
    expect(loadStaffSavedConfig()).toBeNull();

    saveStaffSavedConfig(rules, edited, texts);
    clearStaffSavedConfig();
    expect(loadStaffSavedConfig()).toBeNull();
  });
});
