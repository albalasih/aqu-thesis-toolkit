import React, { useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Download,
  Plus,
  Trash2,
  RotateCcw,
  Save
} from 'lucide-react';
import { UILang, translations } from '../i18n/translations';
import {
  FacultiesConfig,
  FacultiesConfigSchema,
  RulesConfig,
  RulesConfigSchema,
  TextsConfig,
  TextsConfigSchema
} from '../schemas/configSchema';
import { saveOutputFile } from '../utils/desktopBridge';

interface StaffConfigScreenProps {
  uiLang: UILang;
  rules: RulesConfig;
  faculties: FacultiesConfig;
  texts: TextsConfig;
  onApplyLive: (nextRules: RulesConfig, nextFaculties: FacultiesConfig, nextTexts: TextsConfig) => void;
  onResetDefaults: () => void;
}

export const StaffConfigScreen: React.FC<StaffConfigScreenProps> = ({
  uiLang,
  rules,
  faculties,
  texts,
  onApplyLive,
  onResetDefaults
}) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';

  const [tab, setTab] = useState<'faculties' | 'rules' | 'texts'>('faculties');
  const [draftFaculties, setDraftFaculties] = useState<FacultiesConfig>(faculties);
  const [draftRules, setDraftRules] = useState<RulesConfig>(rules);
  const [draftTexts, setDraftTexts] = useState<TextsConfig>(texts);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const validateAll = (): { ok: boolean; errors: string[] } => {
    const errs: string[] = [];
    const rRes = RulesConfigSchema.safeParse(draftRules);
    if (!rRes.success) {
      errs.push(...rRes.error.issues.map((i) => `rules.json → ${i.path.join('.')}: ${i.message}`));
    }
    const fRes = FacultiesConfigSchema.safeParse(draftFaculties);
    if (!fRes.success) {
      errs.push(...fRes.error.issues.map((i) => `faculties.json → ${i.path.join('.')}: ${i.message}`));
    }
    const tRes = TextsConfigSchema.safeParse(draftTexts);
    if (!tRes.success) {
      errs.push(...tRes.error.issues.map((i) => `texts.json → ${i.path.join('.')}: ${i.message}`));
    }
    return { ok: errs.length === 0, errors: errs };
  };

  const validation = validateAll();

  const downloadJson = async (fileName: string, data: unknown) => {
    await saveOutputFile({
      data: JSON.stringify(data, null, 2),
      suggestedFileName: fileName,
      mimeType: 'application/json',
      filterName: 'JSON Configuration',
      extension: 'json'
    });
  };

  const handleApplySession = () => {
    const v = validateAll();
    if (!v.ok) {
      setStatusMsg({
        ok: false,
        text: isRtl ? 'يرجى تصحيح أخطاء التحقق أولاً.' : 'Please fix validation errors before applying.'
      });
      return;
    }
    onApplyLive(draftRules, draftFaculties, draftTexts);
    setStatusMsg({
      ok: true,
      text: isRtl
        ? 'تم تطبيق التحديثات فوراً في هذه الجلسة! يمكنك الآن تجربتها في النموذج أو أداة الفحص.'
        : 'Changes applied live in this browser session! Test them immediately in the Form or Checker.'
    });
  };

  const handleExportAll = () => {
    const v = validateAll();
    if (!v.ok) return;
    if (tab === 'faculties') downloadJson('faculties.json', draftFaculties);
    else if (tab === 'rules') downloadJson('rules.json', draftRules);
    else downloadJson('texts.json', draftTexts);
    setStatusMsg({
      ok: true,
      text: isRtl
        ? 'تم تحميل ملف JSON المحدّث. استبدله داخل مجلد public/config/ ليظهر لجميع الطلبة دون تعديل أي كود.'
        : 'Downloaded updated JSON file. Replace it inside public/config/ on your static host — zero code rebuild needed.'
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl p-6 shadow-sm border border-[#dce0e3] space-y-2">
        <h2 className="text-xl font-extrabold text-[#2b2c36]">{t.staffHeading}</h2>
        <p className="text-xs sm:text-sm text-[#6b748b]">{t.staffSub}</p>
        <div className="mt-3 p-3 rounded-lg bg-[#f2f4f5] border border-[#dce0e3] text-xs text-[#363845]">
          <span className="font-bold text-[#11527a]">{t.staffGithubGuideTitle}: </span>
          <span>{t.staffGithubGuideDesc}</span>
        </div>
      </div>

      {/* Live Schema Validation Banner */}
      <div
        className={`rounded-xl p-4 border flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm ${
          validation.ok
            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
            : 'bg-red-50 border-red-300 text-red-900'
        }`}
      >
        <div className="flex items-start gap-2">
          {validation.ok ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
          )}
          <div>
            <div className="font-bold">
              {validation.ok
                ? isRtl
                  ? 'التحقق التلقائي (Zod Schema): جميع الحقول سليمة وجاهزة للنشر'
                  : 'Schema Validation Passed: 0 errors, all bilingual fields valid'
                : isRtl
                ? `يوجد ${validation.errors.length} خطأ في البيانات المدخلة:`
                : `${validation.errors.length} validation error(s):`}
            </div>
            {!validation.ok && (
              <ul className="list-disc list-inside text-xs pt-1">
                {validation.errors.slice(0, 5).map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!validation.ok}
            onClick={handleApplySession}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2b2c36] text-white font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4 text-[#D8A107]" />
            <span>{t.applySessionBtn}</span>
          </button>
          <button
            type="button"
            disabled={!validation.ok}
            onClick={handleExportAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D8A107] text-[#2b2c36] font-extrabold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{t.exportJsonBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onResetDefaults();
              setStatusMsg(null);
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-[#dce0e3] text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t.resetDefaultsBtn}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3.5 rounded-lg text-xs sm:text-sm font-semibold border ${
            statusMsg.ok ? 'bg-sky-50 border-sky-300 text-sky-900' : 'bg-red-50 border-red-300 text-red-900'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['faculties', t.tabFaculties],
            ['rules', t.tabRules],
            ['texts', t.tabTexts]
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
              tab === id ? 'bg-[#2b2c36] text-[#D8A107]' : 'bg-white border border-[#dce0e3] text-[#363845]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Faculties & Programs */}
      {tab === 'faculties' && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() =>
              setDraftFaculties((prev) => ({
                ...prev,
                updatedAt: new Date().toISOString().slice(0, 10),
                faculties: [
                  {
                    id: `fac-${Date.now()}`,
                    nameAr: 'كلية جديدة',
                    nameEn: 'New Faculty',
                    programs: [
                      {
                        id: `prog-${Date.now()}`,
                        nameAr: 'برنامج ماجستير جديد',
                        nameEn: 'New Master Program',
                        degreeEn: 'M.A.',
                        degreeAr: 'الماجستير'
                      }
                    ]
                  },
                  ...prev.faculties
                ]
              }))
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2b2c36] text-white text-xs sm:text-sm font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#D8A107]" />
            <span>{t.addFacultyBtn}</span>
          </button>

          {draftFaculties.faculties.map((fac, fIdx) => (
            <div key={fac.id} className="bg-white rounded-xl p-5 border border-[#dce0e3] shadow-sm space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <input
                  dir="rtl"
                  value={fac.nameAr}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftFaculties((prev) => {
                      const list = [...prev.faculties];
                      list[fIdx] = { ...list[fIdx], nameAr: val };
                      return { ...prev, faculties: list };
                    });
                  }}
                  className="sm:col-span-5 px-3 py-2 rounded border border-[#dce0e3] font-bold text-sm"
                  placeholder="اسم الكلية بالعربية"
                />
                <input
                  dir="ltr"
                  value={fac.nameEn}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftFaculties((prev) => {
                      const list = [...prev.faculties];
                      list[fIdx] = { ...list[fIdx], nameEn: val };
                      return { ...prev, faculties: list };
                    });
                  }}
                  className="sm:col-span-6 px-3 py-2 rounded border border-[#dce0e3] font-bold text-sm"
                  placeholder="Faculty Name (EN)"
                />
                <button
                  type="button"
                  disabled={draftFaculties.faculties.length <= 1}
                  onClick={() =>
                    setDraftFaculties((prev) => ({
                      ...prev,
                      faculties: prev.faculties.filter((_, idx) => idx !== fIdx)
                    }))
                  }
                  className="sm:col-span-1 p-2 text-red-600 hover:bg-red-50 rounded flex justify-center cursor-pointer disabled:opacity-30"
                  title="Remove faculty"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="ps-3 border-s-2 border-[#D8A107] space-y-2">
                {fac.programs.map((prog, pIdx) => (
                  <div key={prog.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                    <input
                      dir="rtl"
                      value={prog.nameAr}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftFaculties((prev) => {
                          const list = [...prev.faculties];
                          const progs = [...list[fIdx].programs];
                          progs[pIdx] = { ...progs[pIdx], nameAr: val };
                          list[fIdx] = { ...list[fIdx], programs: progs };
                          return { ...prev, faculties: list };
                        });
                      }}
                      className="sm:col-span-4 px-2.5 py-1.5 rounded border border-[#dce0e3]"
                    />
                    <input
                      dir="ltr"
                      value={prog.nameEn}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftFaculties((prev) => {
                          const list = [...prev.faculties];
                          const progs = [...list[fIdx].programs];
                          progs[pIdx] = { ...progs[pIdx], nameEn: val };
                          list[fIdx] = { ...list[fIdx], programs: progs };
                          return { ...prev, faculties: list };
                        });
                      }}
                      className="sm:col-span-5 px-2.5 py-1.5 rounded border border-[#dce0e3]"
                    />
                    <input
                      dir="ltr"
                      value={prog.degreeEn}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftFaculties((prev) => {
                          const list = [...prev.faculties];
                          const progs = [...list[fIdx].programs];
                          progs[pIdx] = { ...progs[pIdx], degreeEn: val };
                          list[fIdx] = { ...list[fIdx], programs: progs };
                          return { ...prev, faculties: list };
                        });
                      }}
                      className="sm:col-span-2 px-2.5 py-1.5 rounded border border-[#dce0e3]"
                    />
                    <button
                      type="button"
                      disabled={fac.programs.length <= 1}
                      onClick={() =>
                        setDraftFaculties((prev) => {
                          const list = [...prev.faculties];
                          list[fIdx] = {
                            ...list[fIdx],
                            programs: list[fIdx].programs.filter((_, idx) => idx !== pIdx)
                          };
                          return { ...prev, faculties: list };
                        })
                      }
                      className="sm:col-span-1 p-1.5 text-red-600 hover:bg-red-50 rounded flex justify-center cursor-pointer disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setDraftFaculties((prev) => {
                      const list = [...prev.faculties];
                      list[fIdx] = {
                        ...list[fIdx],
                        programs: [
                          ...list[fIdx].programs,
                          {
                            id: `p-${Date.now()}`,
                            nameAr: 'تخصص جديد',
                            nameEn: 'New Program',
                            degreeEn: 'M.Sc.',
                            degreeAr: 'الماجستير'
                          }
                        ]
                      };
                      return { ...prev, faculties: list };
                    })
                  }
                  className="text-xs font-bold text-[#11527a] hover:underline cursor-pointer"
                >
                  {t.addProgramBtn}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 2: Formatting Rules */}
      {tab === 'rules' && (
        <div className="bg-white rounded-xl p-6 border border-[#dce0e3] shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs sm:text-sm">
          <div>
            <label className="block font-bold mb-1">Guide Version</label>
            <input
              value={draftRules.guideVersion}
              onChange={(e) => setDraftRules((r) => ({ ...r, guideVersion: e.target.value }))}
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Max Body Pages</label>
            <input
              type="number"
              value={draftRules.maxBodyPages}
              onChange={(e) => setDraftRules((r) => ({ ...r, maxBodyPages: Number(e.target.value) }))}
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">APA Edition</label>
            <input
              value={draftRules.shared.apaEdition}
              onChange={(e) =>
                setDraftRules((r) => ({ ...r, shared: { ...r.shared, apaEdition: e.target.value } }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>

          <div>
            <label className="block font-bold mb-1">Arabic Body Size (pt)</label>
            <input
              type="number"
              value={draftRules.arabic.sizesPt.body}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  arabic: {
                    ...r.arabic,
                    sizesPt: { ...r.arabic.sizesPt, body: Number(e.target.value) }
                  }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Arabic Chapter Heading (pt)</label>
            <input
              type="number"
              value={draftRules.arabic.sizesPt.chapterHeading}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  arabic: {
                    ...r.arabic,
                    sizesPt: { ...r.arabic.sizesPt, chapterHeading: Number(e.target.value) }
                  }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Arabic Binding Margin Right (cm)</label>
            <input
              type="number"
              step="0.1"
              value={draftRules.arabic.marginsCm.right}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  arabic: {
                    ...r.arabic,
                    marginsCm: { ...r.arabic.marginsCm, right: Number(e.target.value) }
                  }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>

          <div>
            <label className="block font-bold mb-1">English Body Size (pt)</label>
            <input
              type="number"
              value={draftRules.english.sizesPt.body}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  english: {
                    ...r.english,
                    sizesPt: { ...r.english.sizesPt, body: Number(e.target.value) }
                  }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">English Chapter Heading (pt)</label>
            <input
              type="number"
              value={draftRules.english.sizesPt.chapterHeading}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  english: {
                    ...r.english,
                    sizesPt: { ...r.english.sizesPt, chapterHeading: Number(e.target.value) }
                  }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">English Line Spacing</label>
            <input
              type="number"
              step="0.05"
              value={draftRules.english.lineSpacing.body}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  english: {
                    ...r.english,
                    lineSpacing: { ...r.english.lineSpacing, body: Number(e.target.value) }
                  }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>

          <div>
            <label className="block font-bold mb-1">Abstract Min Words</label>
            <input
              type="number"
              value={draftRules.shared.abstractMinWords}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  shared: { ...r.shared, abstractMinWords: Number(e.target.value) }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Abstract Target Max Words</label>
            <input
              type="number"
              value={draftRules.shared.abstractTargetMaxWords}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  shared: { ...r.shared, abstractTargetMaxWords: Number(e.target.value) }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Abstract Hard Max Words</label>
            <input
              type="number"
              value={draftRules.shared.abstractHardMaxWords}
              onChange={(e) =>
                setDraftRules((r) => ({
                  ...r,
                  shared: { ...r.shared, abstractHardMaxWords: Number(e.target.value) }
                }))
              }
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
        </div>
      )}

      {/* Tab 3: Official Texts */}
      {tab === 'texts' && (
        <div className="bg-white rounded-xl p-6 border border-[#dce0e3] shadow-sm space-y-4 text-xs sm:text-sm">
          <div>
            <label className="block font-bold mb-1">Deanship Support Email</label>
            <input
              dir="ltr"
              value={draftTexts.supportEmail}
              onChange={(e) => setDraftTexts((x) => ({ ...x, supportEmail: e.target.value }))}
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">نص الإقرار الرسمي (طالب - مذكر)</label>
            <textarea
              dir="rtl"
              rows={3}
              value={draftTexts.declarationArMale}
              onChange={(e) => setDraftTexts((x) => ({ ...x, declarationArMale: e.target.value }))}
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">نص الإقرار الرسمي (طالبة - مؤنث)</label>
            <textarea
              dir="rtl"
              rows={3}
              value={draftTexts.declarationArFemale}
              onChange={(e) => setDraftTexts((x) => ({ ...x, declarationArFemale: e.target.value }))}
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Official English Declaration Text</label>
            <textarea
              dir="ltr"
              rows={3}
              value={draftTexts.declarationEn}
              onChange={(e) => setDraftTexts((x) => ({ ...x, declarationEn: e.target.value }))}
              className="w-full px-3 py-2 rounded border border-[#dce0e3]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
