import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Download,
  Plus,
  Trash2,
  RotateCcw,
  Save,
  Settings2,
  Building2,
  Ruler,
  FileText,
  Search,
  Send,
  ShieldCheck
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
  /** When the settings in use were saved on this device by staff (null = official settings). */
  savedAt: string | null;
  onSave: (nextRules: RulesConfig, nextFaculties: FacultiesConfig, nextTexts: TextsConfig) => void;
  onResetDefaults: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

export const StaffConfigScreen: React.FC<StaffConfigScreenProps> = ({
  uiLang,
  rules,
  faculties,
  texts,
  savedAt,
  onSave,
  onResetDefaults,
  onDirtyChange
}) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';
  const [facultyQuery, setFacultyQuery] = useState('');
  const matchesFacultyQuery = (fac: FacultiesConfig['faculties'][number]): boolean => {
    const q = facultyQuery.trim().toLowerCase();
    if (!q) return true;
    return [fac.nameAr, fac.nameEn, ...fac.programs.flatMap((pr) => [pr.nameAr, pr.nameEn])].some((v) =>
      v.toLowerCase().includes(q)
    );
  };

  const [tab, setTab] = useState<'faculties' | 'rules' | 'texts'>('faculties');
  const [draftFaculties, setDraftFaculties] = useState<FacultiesConfig>(faculties);
  const [draftRules, setDraftRules] = useState<RulesConfig>(rules);
  const [draftTexts, setDraftTexts] = useState<TextsConfig>(texts);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Unsaved = drafts differ from the settings currently in use
  const isDirty =
    JSON.stringify(draftFaculties) !== JSON.stringify(faculties) ||
    JSON.stringify(draftRules) !== JSON.stringify(rules) ||
    JSON.stringify(draftTexts) !== JSON.stringify(texts);

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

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

  const handleSave = () => {
    const v = validateAll();
    if (!v.ok) {
      setStatusMsg({
        ok: false,
        text: isRtl ? 'يرجى تصحيح أخطاء التحقق أولاً.' : 'Please fix validation errors before saving.'
      });
      return;
    }
    try {
      onSave(draftRules, draftFaculties, draftTexts);
      setStatusMsg({
        ok: true,
        text: isRtl
          ? 'تم حفظ التغييرات على هذا الجهاز وتطبيقها فوراً، وستبقى بعد إغلاق البرنامج. لنشرها لجميع الطلبة صدّر الملف وأرسله لمسؤول الأداة.'
          : 'Changes saved on this device and applied now; they persist after closing the app. To publish to all students, export the file and send it to the administrator.'
      });
    } catch {
      setStatusMsg({
        ok: false,
        text: isRtl ? 'تعذر حفظ التغييرات على هذا الجهاز.' : 'Could not save changes on this device.'
      });
    }
  };

  const handleDiscard = () => {
    setDraftFaculties(faculties);
    setDraftRules(rules);
    setDraftTexts(texts);
    setStatusMsg(null);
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
        ? 'تم تحميل ملف JSON المحدّث. أرسله إلى مسؤول الأداة ليوقّعه وينشره لجميع الطلبة.'
        : 'Downloaded the updated JSON file. Send it to the toolkit administrator to sign and publish it.'
    });
  };

  const exportLabel =
    tab === 'faculties' ? 'faculties.json' : tab === 'rules' ? 'rules.json' : 'texts.json';

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="card p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-ink text-gold flex items-center justify-center shrink-0">
            <Settings2 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-2xl font-extrabold text-ink">{t.staffHeading}</h2>
            <p className="text-sm text-muted leading-relaxed">{t.staffSub}</p>
          </div>
        </div>

        {/* Publishing workflow */}
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            {
              icon: <Download className="w-4 h-4" />,
              title: isRtl ? 'عدّل وصدّر الملف' : 'Edit & export',
              desc: isRtl ? 'عدّل البيانات هنا ثم حمّل ملف JSON.' : 'Edit the data here, then download the JSON file.'
            },
            {
              icon: <Send className="w-4 h-4" />,
              title: isRtl ? 'أرسله لمسؤول الأداة' : 'Send to the administrator',
              desc: isRtl ? 'يوقّع الملف رقمياً ويرفعه إلى GitHub.' : 'They sign the file and push it to GitHub.'
            },
            {
              icon: <ShieldCheck className="w-4 h-4" />,
              title: isRtl ? 'يصل لجميع الطلبة' : 'Reaches every student',
              desc: isRtl
                ? 'تتحقق كل نسخة من التوقيع قبل اعتماد التحديث.'
                : 'Each installed copy verifies the signature first.'
            }
          ].map((st, i) => (
            <li key={i} className="rounded-xl bg-paper p-4 flex gap-3">
              <span className="w-8 h-8 rounded-full bg-gold text-ink flex items-center justify-center shrink-0 font-extrabold text-sm">
                {i + 1}
              </span>
              <div>
                <div className="font-extrabold text-sm text-ink flex items-center gap-1.5">
                  <span className="text-gold-600">{st.icon}</span>
                  {st.title}
                </div>
                <p className="text-xs text-muted mt-0.5 leading-relaxed">{st.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Sticky action bar: validation + actions */}
      <div
        className={`sticky top-[124px] 2xl:top-[76px] z-30 rounded-2xl p-3 sm:p-4 border flex flex-wrap items-center justify-between gap-3 text-sm shadow-sm backdrop-blur ${
          validation.ok ? 'bg-surface/95 border-line' : 'bg-red-50 border-red-300 text-red-900'
        }`}
      >
        <div className="flex items-start gap-2 min-w-0">
          {validation.ok ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="font-bold text-ink flex flex-wrap items-center gap-2">
              {validation.ok && isDirty && (
                <span className="chip bg-amber-50 text-amber-800 border border-amber-200">
                  {isRtl ? 'تغييرات غير محفوظة' : 'Unsaved changes'}
                </span>
              )}
              {validation.ok && !isDirty && savedAt && (
                <span className="chip bg-sky-50 text-navy border border-sky-200">
                  {isRtl ? 'محفوظة على هذا الجهاز' : 'Saved on this device'} •{' '}
                  {new Date(savedAt).toLocaleString(isRtl ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              )}
              {validation.ok
                ? isDirty
                  ? isRtl
                    ? 'الحقول سليمة — اضغط «حفظ التغييرات» لاعتمادها'
                    : 'Fields are valid — press “Save changes” to keep them'
                  : savedAt
                  ? isRtl
                    ? 'تُستخدم إعدادات معدّلة محفوظة على هذا الجهاز'
                    : 'Using edited settings saved on this device'
                  : isRtl
                  ? 'تُستخدم الإعدادات الرسمية المعتمدة'
                  : 'Using the official settings'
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
          {confirmReset ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5">
              <span className="text-xs sm:text-sm font-bold text-ink">
                {isRtl ? 'سيتم حذف كل التعديلات والعودة للإعدادات الرسمية. متأكد؟' : 'All edits will be removed and official settings restored. Sure?'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  setStatusMsg(null);
                  onResetDefaults();
                }}
                className="btn bg-[#b91c1c] hover:bg-[#991b1b] text-white px-3 py-1.5 text-xs sm:text-sm"
              >
                {isRtl ? 'نعم، استعد' : 'Yes, restore'}
              </button>
              <button type="button" onClick={() => setConfirmReset(false)} className="btn btn-ghost px-3 py-1.5 text-xs sm:text-sm">
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!savedAt && !isDirty}
              onClick={() => setConfirmReset(true)}
              className="btn btn-ghost px-3 py-2 text-xs sm:text-sm"
              title={isRtl ? 'العودة إلى الإعدادات الرسمية المعتمدة' : 'Return to the official settings'}
            >
              <RotateCcw className="w-4 h-4" />
              <span>{t.resetDefaultsBtn}</span>
            </button>
          )}
          {isDirty && (
            <button type="button" onClick={handleDiscard} className="btn btn-ghost px-3 py-2 text-xs sm:text-sm">
              <span>{isRtl ? 'تجاهل التعديلات' : 'Discard edits'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!validation.ok}
            onClick={handleExportAll}
            className="btn btn-dark px-3.5 py-2 text-xs sm:text-sm"
            title={exportLabel}
          >
            <Download className="w-4 h-4 text-gold" />
            <span>
              {isRtl ? 'تصدير' : 'Export'} <span dir="ltr">{exportLabel}</span>
            </span>
          </button>
          <button
            type="button"
            disabled={!validation.ok || !isDirty}
            onClick={handleSave}
            className="btn btn-primary px-4 py-2 text-xs sm:text-sm"
          >
            <Save className="w-4 h-4" />
            <span>{isRtl ? 'حفظ التغييرات' : 'Save changes'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`p-3.5 rounded-xl text-sm font-semibold border ${
            statusMsg.ok ? 'bg-sky-50 border-sky-200 text-ink' : 'bg-red-50 border-red-300 text-red-900'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex flex-wrap gap-1 p-1 rounded-2xl bg-surface border border-line" role="tablist">
        {(
          [
            ['faculties', t.tabFaculties, <Building2 key="i" className="w-4 h-4" />],
            ['rules', t.tabRules, <Ruler key="i" className="w-4 h-4" />],
            ['texts', t.tabTexts, <FileText key="i" className="w-4 h-4" />]
          ] as const
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold cursor-pointer transition-all ${
              tab === id ? 'bg-ink text-paper shadow-sm' : 'text-ink-2 hover:bg-paper'
            }`}
          >
            <span className={tab === id ? 'text-gold' : 'text-muted'}>{icon}</span>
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
            className="btn btn-dark"
          >
            <Plus className="w-4 h-4 text-gold" />
            <span>{t.addFacultyBtn}</span>
          </button>

          <label className="relative block max-w-md">
            <Search className="w-4 h-4 text-muted absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="search"
              value={facultyQuery}
              onChange={(e) => setFacultyQuery(e.target.value)}
              placeholder={isRtl ? 'ابحث عن كلية أو برنامج…' : 'Search faculties or programs…'}
              className="w-full ps-9 pe-3 py-2.5 border text-sm"
            />
          </label>

          {draftFaculties.faculties.map((fac, fIdx) => !matchesFacultyQuery(fac) ? null : (
            <div key={fac.id} className="card p-5 space-y-3">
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
                  className="sm:col-span-5 px-3 py-2 rounded-xl border border-line font-bold text-sm"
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
                  className="sm:col-span-6 px-3 py-2 rounded-xl border border-line font-bold text-sm"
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

              <div className="ps-3 border-s-2 border-gold space-y-2">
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
                      className="sm:col-span-4 px-2.5 py-1.5 rounded-xl border border-line"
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
                      className="sm:col-span-5 px-2.5 py-1.5 rounded-xl border border-line"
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
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-xl border border-line"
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
                  className="text-xs font-bold text-navy hover:underline cursor-pointer"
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
        <div className="card p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs sm:text-sm">
          <div>
            <label className="block font-bold mb-1">Guide Version</label>
            <input
              value={draftRules.guideVersion}
              onChange={(e) => setDraftRules((r) => ({ ...r, guideVersion: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-line"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Max Body Pages</label>
            <input
              type="number"
              value={draftRules.maxBodyPages}
              onChange={(e) => setDraftRules((r) => ({ ...r, maxBodyPages: Number(e.target.value) }))}
              className="w-full px-3 py-2 rounded-xl border border-line"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">APA Edition</label>
            <input
              value={draftRules.shared.apaEdition}
              onChange={(e) =>
                setDraftRules((r) => ({ ...r, shared: { ...r.shared, apaEdition: e.target.value } }))
              }
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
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
              className="w-full px-3 py-2 rounded-xl border border-line"
            />
          </div>
        </div>
      )}

      {/* Tab 3: Official Texts */}
      {tab === 'texts' && (
        <div className="card p-6 space-y-4 text-xs sm:text-sm">
          <div>
            <label className="block font-bold mb-1">Deanship Support Email</label>
            <input
              dir="ltr"
              value={draftTexts.supportEmail}
              onChange={(e) => setDraftTexts((x) => ({ ...x, supportEmail: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-line"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">نص الإقرار الرسمي (طالب - مذكر)</label>
            <textarea
              dir="rtl"
              rows={3}
              value={draftTexts.declarationArMale}
              onChange={(e) => setDraftTexts((x) => ({ ...x, declarationArMale: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-line"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">نص الإقرار الرسمي (طالبة - مؤنث)</label>
            <textarea
              dir="rtl"
              rows={3}
              value={draftTexts.declarationArFemale}
              onChange={(e) => setDraftTexts((x) => ({ ...x, declarationArFemale: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-line"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Official English Declaration Text</label>
            <textarea
              dir="ltr"
              rows={3}
              value={draftTexts.declarationEn}
              onChange={(e) => setDraftTexts((x) => ({ ...x, declarationEn: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-line"
            />
          </div>
        </div>
      )}
    </div>
  );
};
