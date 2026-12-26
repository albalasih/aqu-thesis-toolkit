import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Trash2,
  Eye,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Plus
} from 'lucide-react';
import { UILang, translations } from '../i18n/translations';
import {
  DEFAULT_FORM_VALUES,
  DefinitionEntry,
  FacultiesConfig,
  OptionalArabicIndexId,
  OptionalArabicIndexIds,
  RefereeEntry,
  TextsConfig,
  ThesisFormValues
} from '../schemas/configSchema';
import { fillThesisTemplate } from '../ooxml/templateFiller';
import { countWords } from '../ooxml/xmlUtils';
import { loadRuntimeTemplate, saveOutputFile } from '../utils/desktopBridge';

const STORAGE_KEY = 'aqu_thesis_form_draft_v2';

interface ThesisWizardProps {
  uiLang: UILang;
  facultiesCfg: FacultiesConfig;
  textsCfg: TextsConfig;
  onGoToChecker: () => void;
}

type StepNum = 1 | 2 | 3 | 4 | 5;
type PreviewTab = 'cover' | 'title2' | 'approval' | 'declaration' | 'dedication' | 'abstract';

function hasBulletLines(text: string): boolean {
  return text
    .split(/\r?\n/)
    .some((line) => /^\s*([•\-–*]|\d+[.)])\s+/.test(line));
}

export const ThesisWizard: React.FC<ThesisWizardProps> = ({
  uiLang,
  facultiesCfg,
  textsCfg,
  onGoToChecker
}) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';
  const NextIcon = isRtl ? ArrowLeft : ArrowRight;
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const [step, setStep] = useState<StepNum>(1);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('cover');
  const [values, setValues] = useState<ThesisFormValues>(() => {
    try {
      const saved =
        localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem('aqu_thesis_form_draft_v1');
      if (saved) {
        return { ...DEFAULT_FORM_VALUES, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_FORM_VALUES;
  });

  const [validationError, setValidationError] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedBytes, setGeneratedBytes] = useState<ArrayBuffer | null>(null);
  const [generatedFileName, setGeneratedFileName] = useState<string>('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
    } catch {
      // ignore quota errors
    }
  }, [values]);

  const currentFaculty = useMemo(
    () => facultiesCfg.faculties.find((f) => f.id === values.facultyId) ?? facultiesCfg.faculties[0],
    [facultiesCfg, values.facultyId]
  );

  const currentProgram = useMemo(
    () =>
      currentFaculty?.programs.find((p) => p.id === values.programId) ??
      currentFaculty?.programs[0],
    [currentFaculty, values.programId]
  );

  const updateField = <K extends keyof ThesisFormValues>(key: K, val: ThesisFormValues[K]) => {
    setValidationError('');
    setValues((prev) => ({ ...prev, [key]: val }));
  };

  const handleFacultyChange = (newFacultyId: string) => {
    const fac = facultiesCfg.faculties.find((f) => f.id === newFacultyId);
    const firstProg = fac?.programs[0];
    setValues((prev) => ({
      ...prev,
      facultyId: newFacultyId,
      programId: firstProg?.id ?? '',
      degreeEn: firstProg?.degreeEn ?? prev.degreeEn,
      degreeAr: firstProg?.degreeAr ?? prev.degreeAr
    }));
  };

  const handleProgramChange = (newProgramId: string) => {
    const prog = currentFaculty?.programs.find((p) => p.id === newProgramId);
    setValues((prev) => ({
      ...prev,
      programId: newProgramId,
      degreeEn: prog?.degreeEn ?? prev.degreeEn,
      degreeAr: prog?.degreeAr ?? prev.degreeAr
    }));
  };

  const toggleArabicIndex = (id: OptionalArabicIndexId) => {
    setValues((prev) => {
      const exists = prev.optionalArabicIndexes.includes(id);
      return {
        ...prev,
        optionalArabicIndexes: exists
          ? prev.optionalArabicIndexes.filter((x) => x !== id)
          : [...prev.optionalArabicIndexes, id]
      };
    });
  };

  const addDefinition = () => {
    setValues((prev) => ({
      ...prev,
      definitions: [...prev.definitions, { term: '', definition: '' }]
    }));
  };

  const updateDefinition = (idx: number, field: keyof DefinitionEntry, val: string) => {
    setValues((prev) => {
      const list = [...prev.definitions];
      list[idx] = { ...list[idx], [field]: val };
      return { ...prev, definitions: list };
    });
  };

  const removeDefinition = (idx: number) => {
    setValues((prev) => ({
      ...prev,
      definitions: prev.definitions.filter((_, i) => i !== idx)
    }));
  };

  const addReferee = () => {
    setValues((prev) => ({
      ...prev,
      referees: [...prev.referees, { name: '', specialty: '', workplace: '' }]
    }));
  };

  const updateReferee = (idx: number, field: keyof RefereeEntry, val: string) => {
    setValues((prev) => {
      const list = [...prev.referees];
      list[idx] = { ...list[idx], [field]: val };
      return { ...prev, referees: list };
    });
  };

  const removeReferee = (idx: number) => {
    setValues((prev) => ({
      ...prev,
      referees: prev.referees.filter((_, i) => i !== idx)
    }));
  };

  const validateCurrentStep = (s: number): boolean => {
    if (s === 1) {
      if (!values.studentNameAr.trim() || !values.studentNameEn.trim() || !values.studentId.trim()) {
        setValidationError(
          isRtl
            ? 'يرجى إدخال اسم الطالب بالعربية والإنجليزية والرقم الجامعي.'
            : 'Please fill in Student Name (Arabic & English) and University Registration No.'
        );
        return false;
      }
      if (/[\u0660-\u0669]/.test(values.studentId)) {
        setValidationError(
          isRtl
            ? 'يرجى كتابة الرقم الجامعي بالأرقام العربية المعتمدة (1, 2, 3) وليس الهندية (١، ٢، ٣).'
            : 'Please use Western digits (0–9) rather than Hindi digits (١–٩) for Registration No.'
        );
        return false;
      }
    }
    if (s === 2) {
      if (!values.titleAr.trim() || !values.titleEn.trim()) {
        setValidationError(
          isRtl
            ? 'يرجى إدخال عنوان الرسالة باللغتين العربية والإنجليزية.'
            : 'Please enter the thesis title in both Arabic and English.'
        );
        return false;
      }
      if (!values.hijriYear.trim() || !values.gregorianYear.trim()) {
        setValidationError(
          isRtl ? 'يرجى إدخال السنة الهجرية والسنة الميلادية.' : 'Please enter both Hijri and Gregorian years.'
        );
        return false;
      }
      if (!values.supervisorNameAr.trim() || !values.supervisorNameEn.trim()) {
        setValidationError(
          isRtl
            ? 'يرجى إدخال اسم المشرف الرئيس بالعربية والإنجليزية.'
            : 'Please enter the Main Supervisor name in both Arabic and English.'
        );
        return false;
      }
    }
    setValidationError('');
    return true;
  };

  const handleNext = () => {
    if (!validateCurrentStep(step)) return;
    if (step < 5) setStep((step + 1) as StepNum);
  };

  const handleClearDraft = () => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('aqu_thesis_form_draft_v1');
    setValues(DEFAULT_FORM_VALUES);
    setGeneratedBytes(null);
    setStep(1);
    setValidationError('');
  };

  const handleGenerateDocx = async () => {
    if (!validateCurrentStep(1) || !validateCurrentStep(2)) return;
    setIsGenerating(true);
    setValidationError('');
    try {
      const tplName =
        values.thesisLanguage === 'en' ? 'aqu_masters_en.docx' : 'AQU_Arabic_Merged.docx';
      const buf = await loadRuntimeTemplate(tplName);

      const outBytes = await fillThesisTemplate(buf, values, facultiesCfg, textsCfg);
      const safeId = values.studentId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'Student';
      const fname = `AQU_Thesis_${values.thesisLanguage.toUpperCase()}_${safeId}.docx`;

      setGeneratedBytes(outBytes);
      setGeneratedFileName(fname);

      await saveOutputFile({
        data: outBytes,
        suggestedFileName: fname,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        filterName: 'Word Document',
        extension: 'docx'
      });
    } catch (err) {
      setValidationError(
        isRtl
          ? `تعذر إنشاء الملف: ${(err as Error).message}`
          : `Could not generate .docx: ${(err as Error).message}`
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const stepsMeta: Array<{ num: StepNum; label: string }> = [
    { num: 1, label: t.wizardStep1 },
    { num: 2, label: t.wizardStep2 },
    { num: 3, label: t.wizardStep3 },
    { num: 4, label: t.wizardStep4 },
    { num: 5, label: t.wizardStep5 }
  ];

  const isThesisAr = values.thesisLanguage === 'ar';
  const arAbsWords = countWords(values.abstractAr);
  const enAbsWords = countWords(values.abstractEn);
  const arAbsBullets = hasBulletLines(values.abstractAr);
  const enAbsBullets = hasBulletLines(values.abstractEn);

  const wordCountBadge = (wc: number) => {
    if (wc === 0) {
      return (
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f2f4f5] text-[#6b748b] font-semibold">
          {isRtl ? '0 كلمة (المستهدف: 200–300)' : '0 words (target: 200–300)'}
        </span>
      );
    }
    if (wc >= 200 && wc <= 300) {
      return (
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
          ✓ {wc} {isRtl ? 'كلمة (مطابق للدليل)' : 'words (ideal)'}
        </span>
      );
    }
    if (wc > 600) {
      return (
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold">
          ✗ {wc} {isRtl ? 'كلمة (تجاوز الحد الأقصى 600)' : 'words (exceeds 600 max)'}
        </span>
      );
    }
    return (
      <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
        ! {wc} {isRtl ? 'كلمة (المستهدف 200–300)' : 'words (target: 200–300)'}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Step Progress Bar */}
      <div className="bg-white rounded-xl p-4 shadow-sm border border-[#dce0e3]">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {stepsMeta.map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => {
                  if (s.num < step || validateCurrentStep(step)) {
                    setStep(s.num);
                  }
                }}
                className={`flex items-center gap-2 p-2.5 rounded-lg text-start text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#2b2c36] text-white ring-2 ring-[#D8A107]'
                    : done
                    ? 'bg-[#D8A107]/15 text-[#2b2c36]'
                    : 'bg-[#f2f4f5] text-[#6b748b]'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    active
                      ? 'bg-[#D8A107] text-[#2b2c36]'
                      : done
                      ? 'bg-[#2b2c36] text-[#D8A107]'
                      : 'bg-white text-[#6b748b] border border-[#dce0e3]'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : s.num}
                </span>
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Generated Success Banner */}
      {generatedBytes && (
        <div className="bg-emerald-50 border-2 border-emerald-600 rounded-xl p-5 space-y-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-emerald-900 font-bold text-base sm:text-lg">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
              <span>{t.readyHeading}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  saveOutputFile({
                    data: generatedBytes,
                    suggestedFileName: generatedFileName,
                    mimeType:
                      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                    filterName: 'Word Document',
                    extension: 'docx'
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{t.downloadAgainBtn}</span>
              </button>
              <button
                type="button"
                onClick={onGoToChecker}
                className="px-3.5 py-2 rounded-lg bg-white border border-emerald-700 text-emerald-800 text-sm font-semibold hover:bg-emerald-100 cursor-pointer"
              >
                {t.goToCheckerBtn}
              </button>
            </div>
          </div>
          <p className="text-xs sm:text-sm text-emerald-900">
            <strong>{generatedFileName}</strong> — {t.tip2}
          </p>
        </div>
      )}

      {/* Main Split Grid: Form + Live Cover Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form Card */}
        <div className="lg:col-span-7 bg-white rounded-xl p-5 sm:p-6 shadow-sm border border-[#dce0e3] space-y-5">
          {validationError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-300 text-red-900 text-xs sm:text-sm">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}

          {/* STEP 1: Student & Program */}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-[#2b2c36] mb-2">{t.thesisLangLabel}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => updateField('thesisLanguage', 'ar')}
                    className={`p-3 rounded-lg border text-start text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                      values.thesisLanguage === 'ar'
                        ? 'border-[#2b2c36] bg-[#D8A107]/15 ring-2 ring-[#D8A107] text-[#2b2c36]'
                        : 'border-[#dce0e3] hover:bg-[#f2f4f5] text-[#363845]'
                    }`}
                  >
                    {t.thesisLangAr}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField('thesisLanguage', 'en')}
                    className={`p-3 rounded-lg border text-start text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                      values.thesisLanguage === 'en'
                        ? 'border-[#2b2c36] bg-[#D8A107]/15 ring-2 ring-[#D8A107] text-[#2b2c36]'
                        : 'border-[#dce0e3] hover:bg-[#f2f4f5] text-[#363845]'
                    }`}
                  >
                    {t.thesisLangEn}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                    {t.studentNameArLabel}
                  </label>
                  <input
                    dir="rtl"
                    type="text"
                    value={values.studentNameAr}
                    onChange={(e) => updateField('studentNameAr', e.target.value)}
                    placeholder="أحمد محمد محمود المقدسي"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                    {t.studentNameEnLabel}
                  </label>
                  <input
                    dir="ltr"
                    type="text"
                    value={values.studentNameEn}
                    onChange={(e) => updateField('studentNameEn', e.target.value)}
                    placeholder="Ahmad Mohammad Mahmoud Al-Maqdisi"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                    {t.studentIdLabel}
                  </label>
                  <input
                    dir="ltr"
                    type="text"
                    value={values.studentId}
                    onChange={(e) => updateField('studentId', e.target.value)}
                    placeholder="2241055"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                    {t.genderLabel}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateField('studentGender', 'male')}
                      className={`py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-semibold cursor-pointer ${
                        values.studentGender === 'male'
                          ? 'bg-[#2b2c36] text-white border-[#2b2c36]'
                          : 'bg-white text-[#363845] border-[#dce0e3]'
                      }`}
                    >
                      {t.genderMale}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateField('studentGender', 'female')}
                      className={`py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-semibold cursor-pointer ${
                        values.studentGender === 'female'
                          ? 'bg-[#2b2c36] text-white border-[#2b2c36]'
                          : 'bg-white text-[#363845] border-[#dce0e3]'
                      }`}
                    >
                      {t.genderFemale}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                    {t.facultyLabel}
                  </label>
                  <select
                    value={values.facultyId}
                    onChange={(e) => handleFacultyChange(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#dce0e3] bg-white focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                  >
                    {facultiesCfg.faculties.map((fac) => (
                      <option key={fac.id} value={fac.id}>
                        {isRtl ? fac.nameAr : fac.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                    {t.programLabel}
                  </label>
                  <select
                    value={values.programId}
                    onChange={(e) => handleProgramChange(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#dce0e3] bg-white focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                  >
                    {currentFaculty?.programs.map((prog) => (
                      <option key={prog.id} value={prog.id}>
                        {isRtl ? `${prog.nameAr} (${prog.degreeEn})` : `${prog.nameEn} (${prog.degreeEn})`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                    {t.degreeEnLabel}
                  </label>
                  <input
                    dir="ltr"
                    type="text"
                    value={values.degreeEn}
                    onChange={(e) => updateField('degreeEn', e.target.value)}
                    placeholder="M.Sc."
                    className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                    {isRtl ? 'مسمى الدرجة بالعربية' : 'Degree Title (Arabic)'}
                  </label>
                  <input
                    dir="rtl"
                    type="text"
                    value={values.degreeAr}
                    onChange={(e) => updateField('degreeAr', e.target.value)}
                    placeholder="الماجستير في العلوم"
                    className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Title, Dates, Supervision & Examining Committee */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                  {t.titleArLabel}
                </label>
                <textarea
                  dir="rtl"
                  rows={2}
                  value={values.titleAr}
                  onChange={(e) => updateField('titleAr', e.target.value)}
                  placeholder="أثر توظيف تقنيات الذكاء الاصطناعي في تحسين جودة التعليم العالي في فلسطين"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-semibold text-[#2b2c36] mb-1">
                  {t.titleEnLabel}
                </label>
                <textarea
                  dir="ltr"
                  rows={2}
                  value={values.titleEn}
                  onChange={(e) => updateField('titleEn', e.target.value)}
                  placeholder="The Impact of Artificial Intelligence Technologies on Higher Education Quality in Palestine"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                    {t.hijriYearLabel}
                  </label>
                  <input
                    dir="ltr"
                    type="text"
                    value={values.hijriYear}
                    onChange={(e) => updateField('hijriYear', e.target.value)}
                    placeholder="1447"
                    className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                    {t.gregorianYearLabel}
                  </label>
                  <input
                    dir="ltr"
                    type="text"
                    value={values.gregorianYear}
                    onChange={(e) => updateField('gregorianYear', e.target.value)}
                    placeholder="2026"
                    className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                    {isRtl ? 'تاريخ المناقشة (اختياري)' : 'Defense Date (opt.)'}
                  </label>
                  <input
                    dir="ltr"
                    type="text"
                    value={values.defenseDate}
                    onChange={(e) => updateField('defenseDate', e.target.value)}
                    placeholder="15 / 06 / 2026"
                    className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                  />
                </div>
              </div>

              <div className="border-t border-[#dce0e3] pt-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                      {t.supervisorRankLabel}
                    </label>
                    <select
                      value={values.supervisorRankAr}
                      onChange={(e) => {
                        const arRank = e.target.value;
                        const enRank = arRank === 'أ.د.' ? 'Prof.' : 'Dr.';
                        setValues((prev) => ({
                          ...prev,
                          supervisorRankAr: arRank,
                          supervisorRankEn: enRank
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] bg-white text-sm"
                    >
                      <option value="د.">د. / Dr.</option>
                      <option value="أ.د.">أ.د. / Prof.</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                      {t.supervisorArLabel}
                    </label>
                    <input
                      dir="rtl"
                      type="text"
                      value={values.supervisorNameAr}
                      onChange={(e) => updateField('supervisorNameAr', e.target.value)}
                      placeholder="خالد عبد الله الخطيب"
                      className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                      {t.supervisorEnLabel}
                    </label>
                    <input
                      dir="ltr"
                      type="text"
                      value={values.supervisorNameEn}
                      onChange={(e) => updateField('supervisorNameEn', e.target.value)}
                      placeholder="Khaled Abdullah Al-Khatib"
                      className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#2b2c36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={values.hasCoSupervisor}
                    onChange={(e) => updateField('hasCoSupervisor', e.target.checked)}
                    className="w-4 h-4 accent-[#D8A107]"
                  />
                  <span>{t.hasCoSupervisorLabel}</span>
                </label>

                {values.hasCoSupervisor && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-[#f2f4f5] border border-[#dce0e3]">
                    <input
                      dir="rtl"
                      type="text"
                      value={values.coSupervisorNameAr}
                      onChange={(e) => updateField('coSupervisorNameAr', e.target.value)}
                      placeholder={t.coSupervisorArLabel}
                      className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] bg-white text-sm"
                    />
                    <input
                      dir="ltr"
                      type="text"
                      value={values.coSupervisorNameEn}
                      onChange={(e) => updateField('coSupervisorNameEn', e.target.value)}
                      placeholder={t.coSupervisorEnLabel}
                      className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] bg-white text-sm"
                    />
                  </div>
                )}
              </div>

              <div className="border-t border-[#dce0e3] pt-3 space-y-2.5">
                <p className="text-xs text-[#6b748b]">{t.committeeHint}</p>
                {(
                  [
                    ['chairRank', 'chairName', t.chairLabel],
                    ['internalExaminerRank', 'internalExaminerName', t.internalExaminerLabel],
                    ['externalExaminerRank', 'externalExaminerName', t.externalExaminerLabel]
                  ] as const
                ).map(([rankKey, nameKey, label]) => (
                  <div key={nameKey} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-4 sm:col-span-3 text-xs font-semibold text-[#2b2c36]">
                      {label}
                    </div>
                    <select
                      value={values[rankKey]}
                      onChange={(e) => updateField(rankKey, e.target.value)}
                      className="col-span-3 sm:col-span-2 px-2 py-2 rounded-lg border border-[#dce0e3] bg-white text-xs sm:text-sm"
                    >
                      {isThesisAr ? (
                        <>
                          <option value="د.">د.</option>
                          <option value="أ.د.">أ.د.</option>
                        </>
                      ) : (
                        <>
                          <option value="Dr.">Dr.</option>
                          <option value="Prof.">Prof.</option>
                        </>
                      )}
                    </select>
                    <input
                      type="text"
                      dir={isThesisAr ? 'rtl' : 'ltr'}
                      value={values[nameKey]}
                      onChange={(e) => updateField(nameKey, e.target.value)}
                      placeholder={isThesisAr ? 'الاسم الكامل' : 'Full name'}
                      className="col-span-5 sm:col-span-7 px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 3: Dedication, Acknowledgements & Definitions Table */}
          {step === 3 && (
            <div className="space-y-5">
              {/* Dedication */}
              <div className="space-y-2 p-3.5 rounded-lg border border-[#dce0e3] bg-[#f2f4f5]/40">
                <label className="inline-flex items-center gap-2 text-sm font-bold text-[#2b2c36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={values.includeDedication}
                    onChange={(e) => updateField('includeDedication', e.target.checked)}
                    className="w-4 h-4 accent-[#D8A107]"
                  />
                  <span>{t.optDedication}</span>
                </label>
                {values.includeDedication && (
                  <textarea
                    dir={isThesisAr ? 'rtl' : 'ltr'}
                    rows={3}
                    value={values.dedicationText}
                    onChange={(e) => updateField('dedicationText', e.target.value)}
                    placeholder={
                      isThesisAr
                        ? 'إلى والديّ الكريمين، وعائلتي، وكل من كان عوناً لي في مسيرتي العلمية...'
                        : 'To my parents, family, and everyone who supported me throughout this journey...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] bg-white focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                  />
                )}
              </div>

              {/* Acknowledgements */}
              <div className="space-y-2 p-3.5 rounded-lg border border-[#dce0e3] bg-[#f2f4f5]/40">
                <label className="inline-flex items-center gap-2 text-sm font-bold text-[#2b2c36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={values.includeAcknowledgements}
                    onChange={(e) => updateField('includeAcknowledgements', e.target.checked)}
                    className="w-4 h-4 accent-[#D8A107]"
                  />
                  <span>{t.optAcknowledgements}</span>
                </label>
                {values.includeAcknowledgements && (
                  <textarea
                    dir={isThesisAr ? 'rtl' : 'ltr'}
                    rows={4}
                    value={values.acknowledgementsText}
                    onChange={(e) => updateField('acknowledgementsText', e.target.value)}
                    placeholder={
                      isThesisAr
                        ? 'الحمد لله رب العالمين... أتقدم بخالص الشكر والتقدير إلى أستاذي المشرف وأعضاء لجنة المناقشة وجامعة القدس...'
                        : 'I would like to express my sincere gratitude to my supervisor, committee members, Al-Quds University...'
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] bg-white focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm"
                  />
                )}
              </div>

              {/* Definitions & Abbreviations Dynamic Table */}
              <div className="space-y-3 p-3.5 rounded-lg border border-[#dce0e3] bg-[#f2f4f5]/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-sm font-bold text-[#2b2c36] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={values.includeAbbreviations}
                      onChange={(e) => updateField('includeAbbreviations', e.target.checked)}
                      className="w-4 h-4 accent-[#D8A107]"
                    />
                    <span>{t.optAbbreviations}</span>
                  </label>
                  {values.includeAbbreviations && (
                    <button
                      type="button"
                      onClick={addDefinition}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#2b2c36] text-[#D8A107] text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'إضافة مصطلح/مختصر' : 'Add Term'}</span>
                    </button>
                  )}
                </div>

                {values.includeAbbreviations && (
                  <div className="space-y-2">
                    {values.definitions.length === 0 && (
                      <p className="text-xs text-[#6b748b]">
                        {isRtl
                          ? 'أضف المصطلحات أو الاختصارات (مثل FAO) مع تعريفها لتُدرج تلقائياً في جدول التعريفات.'
                          : 'Add terms or acronyms (e.g., FAO) and definitions to populate the Word table automatically.'}
                      </p>
                    )}
                    {values.definitions.map((item, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          dir={isThesisAr ? 'rtl' : 'ltr'}
                          type="text"
                          value={item.term}
                          onChange={(e) => updateDefinition(idx, 'term', e.target.value)}
                          placeholder={isRtl ? 'المصطلح / الاختصار' : 'Term / Acronym'}
                          className="col-span-4 px-2.5 py-1.5 rounded border border-[#dce0e3] bg-white text-xs sm:text-sm"
                        />
                        <input
                          dir={isThesisAr ? 'rtl' : 'ltr'}
                          type="text"
                          value={item.definition}
                          onChange={(e) => updateDefinition(idx, 'definition', e.target.value)}
                          placeholder={isRtl ? 'التعريف الإجرائي أو المعنى' : 'Definition'}
                          className="col-span-7 px-2.5 py-1.5 rounded border border-[#dce0e3] bg-white text-xs sm:text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => removeDefinition(idx)}
                          className="col-span-1 p-1.5 text-red-600 hover:bg-red-50 rounded flex justify-center cursor-pointer"
                          title="Remove"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: Both Abstracts & Keywords */}
          {step === 4 && (
            <div className="space-y-5">
              {/* Arabic Abstract */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-bold text-[#2b2c36]">
                    {isRtl ? 'الملخص باللغة العربية' : 'Arabic Abstract (الملخص)'}
                  </label>
                  {wordCountBadge(arAbsWords)}
                </div>
                <textarea
                  dir="rtl"
                  rows={5}
                  value={values.abstractAr}
                  onChange={(e) => updateField('abstractAr', e.target.value)}
                  placeholder="اكتب الملخص على شكل فقرات مترابطة (بدون نقاط) بحيث يغطي: حدود الدراسة ومجتمعها وعينتها، ما بحثته الدراسة، المنهجية، أهم النتائج، وأهم التوصيات..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm leading-relaxed"
                />
                {arAbsBullets && (
                  <p className="text-xs text-red-700 font-semibold">
                    ⚠ {isRtl ? 'ينص دليل العمادة (ص 12) على كتابة الملخص على شكل فقرات وليس نقاطاً.' : 'Guide p.12 requires paragraph form (no bullet points) in abstracts.'}
                  </p>
                )}
                <input
                  dir="rtl"
                  type="text"
                  value={values.keywordsAr}
                  onChange={(e) => updateField('keywordsAr', e.target.value)}
                  placeholder="الكلمات المفتاحية: التعليم العالي، الذكاء الاصطناعي، جامعة القدس، فلسطين"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#dce0e3] text-sm"
                />
              </div>

              {/* English Abstract */}
              <div className="space-y-2 border-t border-[#dce0e3] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-bold text-[#2b2c36]">
                    {isRtl ? 'الملخص باللغة الإنجليزية (Abstract)' : 'English Abstract'}
                  </label>
                  {wordCountBadge(enAbsWords)}
                </div>
                <textarea
                  dir="ltr"
                  rows={5}
                  value={values.abstractEn}
                  onChange={(e) => updateField('abstractEn', e.target.value)}
                  placeholder="Write cohesive paragraphs (no bullets) covering: study scope/population/sample, what was studied, methodology, main findings, and key recommendations..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#dce0e3] focus:outline-none focus:ring-2 focus:ring-[#D8A107] text-sm leading-relaxed"
                />
                {enAbsBullets && (
                  <p className="text-xs text-red-700 font-semibold">
                    ⚠ {isRtl ? 'ينص دليل العمادة (ص 12) على كتابة الملخص على شكل فقرات وليس نقاطاً.' : 'Guide p.12 requires paragraph form (no bullet points) in abstracts.'}
                  </p>
                )}
                <input
                  dir="ltr"
                  type="text"
                  value={values.keywordsEn}
                  onChange={(e) => updateField('keywordsEn', e.target.value)}
                  placeholder="Keywords: Higher Education, Artificial Intelligence, Al-Quds University, Palestine"
                  className="w-full px-3.5 py-2 rounded-lg border border-[#dce0e3] text-sm"
                />
              </div>
            </div>
          )}

          {/* STEP 5: Study Details, Referees, References, Optional Indexes & Download */}
          {step === 5 && (
            <div className="space-y-5">
              {/* Optional Starter Chapters Content */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#2b2c36]">
                    {isRtl
                      ? 'معلومات فصول الدراسة الأساسية (اختياري — تُدرج مباشرة داخل الفصول)'
                      : 'Core Study Content (Optional — Inserted Directly into Chapters)'}
                  </h3>
                  <p className="text-xs text-[#6b748b]">
                    {isRtl
                      ? 'يمكنك تعبئة ما هو جاهز لديك الآن أو ترك أي حقل فارغاً لإكماله لاحقاً داخل Microsoft Word.'
                      : 'Fill whatever you already have ready now, or leave any field blank to finish later in Word.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      ['studyProblem', isRtl ? 'مشكلة الدراسة' : 'Problem Statement'],
                      ['studyQuestions', isRtl ? 'أسئلة الدراسة' : 'Research Questions'],
                      ['studyHypotheses', isRtl ? 'فرضيات الدراسة' : 'Hypotheses'],
                      ['studyObjectives', isRtl ? 'أهداف الدراسة' : 'Objectives'],
                      ['studySignificance', isRtl ? 'أهمية الدراسة' : 'Significance'],
                      ['studyLimitations', isRtl ? 'حدود الدراسة' : 'Scope & Limitations'],
                      ['studyMethodology', isRtl ? 'منهج الدراسة' : 'Research Methodology'],
                      ['studyPopulation', isRtl ? 'مجتمع الدراسة' : 'Study Population']
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                        {label}
                      </label>
                      <textarea
                        dir={isThesisAr ? 'rtl' : 'ltr'}
                        rows={2}
                        value={values[key]}
                        onChange={(e) => updateField(key, e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-xs sm:text-sm"
                      />
                    </div>
                  ))}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                      {isRtl ? 'عينة الدراسة' : 'Study Sample'}
                    </label>
                    <textarea
                      dir={isThesisAr ? 'rtl' : 'ltr'}
                      rows={2}
                      value={values.studySample}
                      onChange={(e) => updateField('studySample', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-xs sm:text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* References & Appendix 1 */}
              <div className="border-t border-[#dce0e3] pt-4 space-y-3">
                <div>
                  <label className="block text-xs sm:text-sm font-bold text-[#2b2c36] mb-1">
                    {isRtl
                      ? 'قائمة المراجع الأولية (مرجع في كل سطر بأسلوب APA — اختياري)'
                      : 'Initial References List (one APA reference per line — optional)'}
                  </label>
                  <textarea
                    dir={isThesisAr ? 'rtl' : 'ltr'}
                    rows={3}
                    value={values.referencesText}
                    onChange={(e) => updateField('referencesText', e.target.value)}
                    placeholder={
                      isThesisAr
                        ? 'القرآن الكريم.\nالخطيب، خالد. (2024). الذكاء الاصطناعي في التعليم. القدس: دار النشر.'
                        : 'Author, A. A. (2024). Title of study. Publisher.'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-xs sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#2b2c36] mb-1">
                    {isRtl ? 'عنوان الملحق الأول (اختياري)' : 'Appendix 1 Title (optional)'}
                  </label>
                  <input
                    dir={isThesisAr ? 'rtl' : 'ltr'}
                    type="text"
                    value={values.appendix1Title}
                    onChange={(e) => updateField('appendix1Title', e.target.value)}
                    placeholder={isRtl ? 'الاستبانة بصورتها النهائية' : 'Final Questionnaire Instrument'}
                    className="w-full px-3 py-2 rounded-lg border border-[#dce0e3] text-sm"
                  />
                </div>
              </div>

              {/* Referees / Arbitrators Dynamic Table (Arabic template Appendix 2) */}
              {isThesisAr && (
                <div className="border-t border-[#dce0e3] pt-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-[#2b2c36]">
                      {isRtl
                        ? 'ملحق 2: قائمة بأسماء المحكمين (اختياري)'
                        : 'Appendix 2: Referees / Arbitrators List (optional)'}
                    </h4>
                    <button
                      type="button"
                      onClick={addReferee}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#2b2c36] text-[#D8A107] text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'إضافة محكّم' : 'Add Referee'}</span>
                    </button>
                  </div>
                  {values.referees.map((refItem, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        dir="rtl"
                        value={refItem.name}
                        onChange={(e) => updateReferee(idx, 'name', e.target.value)}
                        placeholder={isRtl ? 'الاسم' : 'Name'}
                        className="col-span-4 px-2 py-1.5 rounded border border-[#dce0e3] text-xs"
                      />
                      <input
                        dir="rtl"
                        value={refItem.specialty}
                        onChange={(e) => updateReferee(idx, 'specialty', e.target.value)}
                        placeholder={isRtl ? 'التخصص' : 'Specialty'}
                        className="col-span-3 px-2 py-1.5 rounded border border-[#dce0e3] text-xs"
                      />
                      <input
                        dir="rtl"
                        value={refItem.workplace}
                        onChange={(e) => updateReferee(idx, 'workplace', e.target.value)}
                        placeholder={isRtl ? 'مكان العمل' : 'Workplace'}
                        className="col-span-4 px-2 py-1.5 rounded border border-[#dce0e3] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeReferee(idx)}
                        className="col-span-1 p-1 text-red-600 hover:bg-red-50 rounded flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Optional Classical Arabic Indexes */}
              {isThesisAr && (
                <div className="border-t border-[#dce0e3] pt-4 space-y-2.5">
                  <div className="text-xs sm:text-sm font-bold text-[#2b2c36]">
                    {t.optArabicIndexesTitle}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {OptionalArabicIndexIds.map((idxId) => (
                      <label
                        key={idxId}
                        className="flex items-center gap-2 p-2 rounded-lg border border-[#dce0e3] hover:bg-[#f2f4f5] cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={values.optionalArabicIndexes.includes(idxId)}
                          onChange={() => toggleArabicIndex(idxId)}
                          className="w-4 h-4 accent-[#D8A107]"
                        />
                        <span>{t[idxId]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Controls inside Form Card */}
          <div className="border-t border-[#dce0e3] pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs text-[#6b748b]">
              <span>✓ {t.autosavedNote}</span>
              <button
                type="button"
                onClick={handleClearDraft}
                className="inline-flex items-center gap-1 text-[#89191c] hover:underline font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.clearDraftBtn}</span>
              </button>
            </div>

            <div className="flex items-center gap-2.5 ms-auto">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((step - 1) as StepNum)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#dce0e3] hover:bg-[#f2f4f5] text-sm font-semibold cursor-pointer"
                >
                  <BackIcon className="w-4 h-4" />
                  <span>{t.backBtn}</span>
                </button>
              )}

              {step < 5 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#2b2c36] hover:bg-[#363845] text-white text-sm font-bold cursor-pointer"
                >
                  <span>{t.nextBtn}</span>
                  <NextIcon className="w-4 h-4 text-[#D8A107]" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={handleGenerateDocx}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D8A107] hover:bg-[#b68604] text-[#2b2c36] text-sm font-extrabold shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  <span>{isGenerating ? t.generatingBtn : t.generateBtn}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Live Paper Preview Card */}
        <div className="lg:col-span-5 bg-white rounded-xl p-4 sm:p-5 shadow-sm border border-[#dce0e3] space-y-3 lg:sticky lg:top-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#2b2c36]">
              <Eye className="w-4 h-4 text-[#D8A107]" />
              <span>{t.livePreviewTitle}</span>
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded bg-[#f2f4f5] text-[#6b748b] font-semibold">
              A4 • {isThesisAr ? 'Simplified Arabic' : 'Times New Roman'}
            </span>
          </div>

          <div className="flex flex-wrap gap-1 border-b border-[#dce0e3] pb-2">
            {(
              [
                ['cover', t.previewTabCover],
                ['title2', t.previewTabTitle2],
                ['approval', t.previewTabApproval],
                ['dedication', t.previewTabDedication],
                ['declaration', t.previewTabDeclaration],
                ['abstract', t.previewTabAbstract]
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPreviewTab(id)}
                className={`px-2 py-1 rounded text-[11px] sm:text-xs font-semibold cursor-pointer ${
                  previewTab === id
                    ? 'bg-[#2b2c36] text-[#D8A107]'
                    : 'bg-[#f2f4f5] text-[#363845] hover:bg-[#dce0e3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Simulated A4 Paper Sheet */}
          <div
            dir={isThesisAr ? 'rtl' : 'ltr'}
            className={`bg-white border-2 border-[#dce0e3] rounded-lg p-6 min-h-[430px] flex flex-col justify-between text-black shadow-inner ${
              isThesisAr ? 'thesis-preview-ar' : 'thesis-preview-en'
            }`}
          >
            {previewTab === 'cover' && (
              <>
                <div className="text-center space-y-2">
                  <img
                    src="./assets/aqu-seal-tight.png"
                    alt="AQU Seal"
                    className="w-14 h-14 mx-auto object-contain"
                  />
                  <div className="text-xs sm:text-sm font-bold leading-relaxed pt-1">
                    <div>{isThesisAr ? textsCfg.deanshipNameAr : textsCfg.deanshipNameEn}</div>
                    <div>{isThesisAr ? textsCfg.universityNameAr : textsCfg.universityNameEn}</div>
                  </div>
                </div>
                <div className="text-center space-y-6 my-6">
                  <div className="text-base sm:text-lg font-bold leading-relaxed">
                    {(isThesisAr ? values.titleAr : values.titleEn) ||
                      (isThesisAr ? '[عنوان الرسالة]' : '[Thesis title]')}
                  </div>
                  <div className="text-sm sm:text-base font-bold">
                    {(isThesisAr ? values.studentNameAr : values.studentNameEn) ||
                      (isThesisAr ? '[اسم الطالب رباعي]' : '[Student full name]')}
                  </div>
                  <div className="text-sm font-bold">
                    {isThesisAr ? 'رسالة ماجستير' : `${values.degreeEn || 'M.Sc.'} Thesis`}
                  </div>
                </div>
                <div className="text-center text-xs sm:text-sm font-bold space-y-1">
                  <div>{isThesisAr ? textsCfg.cityCountryAr : textsCfg.cityCountryEn}</div>
                  <div>
                    {`${values.hijriYear || (isThesisAr ? '[السنة الهجرية]' : '[Hijri year]')} / ${
                      values.gregorianYear || (isThesisAr ? '[السنة الميلادية]' : '[Gregorian year]')
                    }`}
                  </div>
                </div>
              </>
            )}

            {previewTab === 'title2' && (
              <>
                <div className="text-center text-base font-bold mt-2">
                  {(isThesisAr ? values.titleAr : values.titleEn) ||
                    (isThesisAr ? '[عنوان الرسالة]' : '[Thesis title]')}
                </div>
                <div className="text-center space-y-3 my-6 text-xs sm:text-sm">
                  <div className="font-bold">{isThesisAr ? 'إعداد' : 'Prepared by'}</div>
                  <div className="font-bold">
                    {(isThesisAr ? values.studentNameAr : values.studentNameEn) || '...'}
                  </div>
                  <div className="font-bold pt-2">
                    {isThesisAr
                      ? `المشرف الرئيس: ${values.supervisorRankAr} ${values.supervisorNameAr || '...'}`
                      : `Supervisor: ${values.supervisorRankEn} ${values.supervisorNameEn || '...'}`}
                  </div>
                  {values.hasCoSupervisor && (values.coSupervisorNameAr || values.coSupervisorNameEn) && (
                    <div className="font-bold text-xs">
                      {isThesisAr
                        ? `المشرف المشارك: ${values.coSupervisorNameAr}`
                        : `Co-Supervisor: ${values.coSupervisorNameEn}`}
                    </div>
                  )}
                  <p className="pt-4 leading-relaxed font-semibold">
                    {isThesisAr
                      ? `قدمت هذه الرسالة استكمالاً لمتطلبات درجة الماجستير في ${currentProgram?.nameAr ?? ''}، ${currentFaculty?.nameAr ?? ''}، جامعة القدس`
                      : `A thesis submitted in partial fulfilment of the requirements for the Master’s degree in ${currentProgram?.nameEn ?? ''}, ${currentFaculty?.nameEn ?? ''}, Deanship of Graduate Studies, Al-Quds University`}
                  </p>
                </div>
                <div className="text-center text-xs font-bold">
                  {values.hijriYear} / {values.gregorianYear}
                </div>
              </>
            )}

            {previewTab === 'approval' && (
              <div className="space-y-3 text-xs leading-relaxed">
                <div className="text-center space-y-1 font-bold">
                  <img src="./assets/aqu-seal-tight.png" alt="Seal" className="w-11 h-11 mx-auto object-contain" />
                  <div>
                    {isThesisAr
                      ? `${textsCfg.universityNameAr} - ${textsCfg.deanshipNameAr}`
                      : `${textsCfg.universityNameEn} - ${textsCfg.deanshipNameEn}`}
                  </div>
                  <div>
                    {isThesisAr
                      ? `برنامج ${currentProgram?.nameAr}`
                      : `${currentProgram?.nameEn} Program`}
                  </div>
                </div>
                <div className="text-center font-bold text-sm pt-1">
                  {isThesisAr ? 'إجازة الرسالة' : 'Thesis Approval'}
                </div>
                <div>
                  <strong>
                    {isThesisAr
                      ? values.studentGender === 'female'
                        ? 'اسم الطالبة: '
                        : 'اسم الطالب: '
                      : 'Prepared by: '}
                  </strong>
                  {(isThesisAr ? values.studentNameAr : values.studentNameEn) || '...'}
                </div>
                <div>
                  <strong>{isThesisAr ? 'الرقم الجامعي: ' : 'Registration no.: '}</strong>
                  {values.studentId || '...'}
                </div>
                <div className="space-y-1.5 pt-2">
                  <div className="grid grid-cols-3 gap-1 border-b border-gray-200 pb-1">
                    <span>{isThesisAr ? 'رئيس لجنة المناقشة' : 'Head of committee'}</span>
                    <span>
                      {values.chairName
                        ? `${values.chairRank} ${values.chairName}`
                        : isThesisAr
                        ? 'د. [الاسم]'
                        : 'Dr. [Name]'}
                    </span>
                    <span>{isThesisAr ? 'التوقيع:' : 'Signature:'}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 border-b border-gray-200 pb-1">
                    <span>{isThesisAr ? 'ممتحناً داخلياً' : 'Internal examiner'}</span>
                    <span>
                      {values.internalExaminerName
                        ? `${values.internalExaminerRank} ${values.internalExaminerName}`
                        : isThesisAr
                        ? 'د. [الاسم]'
                        : 'Dr. [Name]'}
                    </span>
                    <span>{isThesisAr ? 'التوقيع:' : 'Signature:'}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <span>{isThesisAr ? 'ممتحناً خارجياً' : 'External examiner'}</span>
                    <span>
                      {values.externalExaminerName
                        ? `${values.externalExaminerRank} ${values.externalExaminerName}`
                        : isThesisAr
                        ? 'د. [الاسم]'
                        : 'Dr. [Name]'}
                    </span>
                    <span>{isThesisAr ? 'التوقيع:' : 'Signature:'}</span>
                  </div>
                </div>
              </div>
            )}

            {previewTab === 'dedication' && (
              <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4 px-2">
                <div className="font-bold text-lg">{isThesisAr ? 'الإهداء' : 'Dedication'}</div>
                <p className="text-sm whitespace-pre-line leading-relaxed">
                  {values.dedicationText ||
                    (isThesisAr ? '[نص الإهداء سيظهر هنا]' : '[Your dedication text will appear here]')}
                </p>
              </div>
            )}

            {previewTab === 'declaration' && (
              <div className="space-y-4 text-xs sm:text-sm leading-relaxed flex-1 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="font-bold text-base">{isThesisAr ? 'إقرار' : 'Declaration'}</div>
                  <p className="text-justify">
                    {isThesisAr
                      ? values.studentGender === 'female'
                        ? textsCfg.declarationArFemale
                        : textsCfg.declarationArMale
                      : textsCfg.declarationEn}
                  </p>
                  <div className="pt-4 space-y-2">
                    <div>
                      <strong>{isThesisAr ? 'الاسم: ' : 'Name: '}</strong>
                      {(isThesisAr ? values.studentNameAr : values.studentNameEn) || '...'}
                    </div>
                    <div>
                      <strong>{isThesisAr ? 'التوقيع: ' : 'Signature: '}</strong>....................
                    </div>
                  </div>
                </div>
                <div className="text-center font-bold text-xs pt-4">{isThesisAr ? 'أ' : 'i'}</div>
              </div>
            )}

            {previewTab === 'abstract' && (
              <div className="space-y-3 text-xs leading-relaxed flex-1 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="font-bold text-sm">{isThesisAr ? 'الملخص' : 'Abstract'}</div>
                  <p className="text-justify whitespace-pre-line">
                    {(isThesisAr ? values.abstractAr : values.abstractEn) ||
                      (isThesisAr
                        ? '[اكتب الملخص في الخطوة 4 ليظهر هنا مباشرة مع عدّاد الكلمات]'
                        : '[Enter your abstract in Step 4 to preview it here with live word count]')}
                  </p>
                  <div className="pt-2">
                    <strong>{isThesisAr ? 'الكلمات المفتاحية: ' : 'Keywords: '}</strong>
                    {(isThesisAr ? values.keywordsAr : values.keywordsEn) || '...'}
                  </div>
                </div>
                <div className="text-center font-bold text-xs pt-3">{isThesisAr ? 'د' : 'iii'}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
