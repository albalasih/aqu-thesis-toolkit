import React from 'react';
import {
  FileSpreadsheet,
  Download,
  ScanSearch,
  ArrowRight,
  ArrowLeft,
  Info,
  Laptop,
  BookOpen,
  ShieldCheck,
  PenLine,
  Wand2
} from 'lucide-react';
import { UILang, translations } from '../i18n/translations';
import { RulesConfig, TextsConfig } from '../schemas/configSchema';
import { ActiveScreen } from './Header';
import { ExternalTemplateName, loadRuntimeTemplate, saveOutputFile } from '../utils/desktopBridge';

interface HomeScreenProps {
  uiLang: UILang;
  onNavigate: (s: ActiveScreen) => void;
  rules: RulesConfig;
  texts: TextsConfig;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({ uiLang, onNavigate, rules, texts }) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';
  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  const handleDownloadBlankTemplate = async (fileName: ExternalTemplateName, suggestedName: string) => {
    try {
      const buf = await loadRuntimeTemplate(fileName);
      await saveOutputFile({
        data: buf,
        suggestedFileName: suggestedName,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        filterName: 'Word Document',
        extension: 'docx'
      });
    } catch {
      // Cancelled or unreachable: nothing to do
    }
  };

  const steps = [
    {
      icon: <FileSpreadsheet className="w-5 h-5" />,
      title: isRtl ? 'عبّئ بياناتك' : 'Fill in your details',
      desc: isRtl
        ? 'الاسم والعنوان والمشرف ولجنة المناقشة مرة واحدة فقط.'
        : 'Name, title, supervisor and committee — entered once.'
    },
    {
      icon: <PenLine className="w-5 h-5" />,
      title: isRtl ? 'اكتب في Word' : 'Write in Word',
      desc: isRtl
        ? 'ملف جاهز بالصفحات التمهيدية والأنماط الرسمية، تكتب فيه فصولك.'
        : 'A ready file with front pages and official styles for your chapters.'
    },
    {
      icon: <Wand2 className="w-5 h-5" />,
      title: isRtl ? 'افحص وأصلح' : 'Check & fix',
      desc: isRtl
        ? 'تقرير مفصّل بالمخالفات ونسخة مُصلَحة دون تغيير أي حرف من نصك.'
        : 'A detailed report and a repaired copy without changing a single character.'
    }
  ];

  const specRows = (lang: 'ar' | 'en') => {
    const r = lang === 'ar' ? rules.arabic : rules.english;
    const binding = lang === 'ar' ? r.marginsCm.right : r.marginsCm.left;
    const other = lang === 'ar' ? r.marginsCm.left : r.marginsCm.right;
    return [
      [isRtl ? 'الخط' : 'Font', r.fonts.body],
      [isRtl ? 'حجم المتن / الفصول' : 'Body / chapter size', `${r.sizesPt.body} pt / ${r.sizesPt.chapterHeading} pt`],
      [
        isRtl ? 'الهوامش' : 'Margins',
        isRtl
          ? `${binding} سم للتجليد (${lang === 'ar' ? 'يمين' : 'يسار'}) • ${other} سم للبقية`
          : `${binding} cm binding (${lang === 'ar' ? 'right' : 'left'}) • ${other} cm others`
      ],
      [isRtl ? 'تباعد الأسطر' : 'Line spacing', fmtSpacing(r.lineSpacing.body)],
      [
        isRtl ? 'ترقيم الصفحات التمهيدية' : 'Front-matter numbering',
        lang === 'ar' ? (isRtl ? 'أ، ب، ج (أبجد هوز)' : 'Abjad (أ، ب، ج)') : 'i, ii, iii'
      ],
      [
        isRtl ? 'موضع الفهارس' : 'Indexes position',
        r.tocPlacement === 'end' ? (isRtl ? 'في نهاية الرسالة' : 'At the end') : isRtl ? 'في بداية الرسالة' : 'At the start'
      ]
    ];
  };

  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="card relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-gold-50 via-surface to-surface" aria-hidden />
        <div
          className="absolute -top-24 -end-24 w-80 h-80 rounded-full bg-gold/10 blur-3xl"
          aria-hidden
        />
        <div className="relative grid lg:grid-cols-5 gap-8 p-6 sm:p-10 items-center">
          <div className="lg:col-span-3 space-y-5">
            <span className="chip bg-gold-100 text-ink border border-gold/40">
              {isRtl
                ? `${texts.deanshipNameAr} • دليل ${rules.guideVersion.split('.')[0]} المعتمد`
                : `${texts.deanshipNameEn} • Official ${rules.guideVersion.split('.')[0]} Guide`}
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight text-ink">{t.heroHeading}</h2>
            <p className="text-base text-ink-2/80 leading-relaxed max-w-2xl">{t.heroDesc}</p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button type="button" onClick={() => onNavigate('create')} className="btn btn-primary px-6 py-3 text-base">
                <FileSpreadsheet className="w-5 h-5" />
                <span>{t.card1Btn}</span>
              </button>
              <button type="button" onClick={() => onNavigate('checker')} className="btn btn-ghost px-6 py-3 text-base">
                <ScanSearch className="w-5 h-5" />
                <span>{t.card3Btn}</span>
              </button>
            </div>
            <div className="flex items-center gap-2 text-xs sm:text-sm text-muted">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{t.privacyBadge}</span>
            </div>
          </div>

          <div className="lg:col-span-2 hidden sm:flex justify-center">
            <div className="relative w-64 h-64">
              <div className="absolute inset-0 rounded-full border-2 border-dashed border-gold/40" />
              <div className="absolute inset-6 rounded-full bg-white shadow-xl ring-1 ring-line flex items-center justify-center">
                <img src="./assets/aqu-seal-tight.png" alt="" className="w-32 h-32 object-contain" />
              </div>
              <span dir="ltr" className="chip absolute top-4 -start-6 bg-surface shadow-md border border-line text-ink">
                A4 • {rules.arabic.marginsCm.right.toFixed(1)} cm
              </span>
              <span dir="ltr" className="chip absolute bottom-10 -end-8 bg-surface shadow-md border border-line text-ink">
                Simplified Arabic {rules.arabic.sizesPt.body}
              </span>
              <span className="chip absolute -bottom-2 start-6 bg-emerald-50 shadow-md border border-emerald-200 text-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" /> SHA-256
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="space-y-4">
        <h3 className="text-lg font-extrabold text-ink">{isRtl ? 'كيف تعمل الأداة؟' : 'How it works'}</h3>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={i} className="card p-5 flex gap-4">
              <div className="relative shrink-0">
                <div className="w-11 h-11 rounded-xl bg-ink text-gold flex items-center justify-center">{s.icon}</div>
                <span className="absolute -top-2 -end-2 w-6 h-6 rounded-full bg-gold text-ink text-xs font-extrabold flex items-center justify-center ring-2 ring-surface">
                  {i + 1}
                </span>
              </div>
              <div className="space-y-1">
                <div className="font-extrabold text-ink">{s.title}</div>
                <p className="text-sm text-muted leading-relaxed">{s.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Main actions */}
      <section className="grid gap-5 lg:grid-cols-3">
        <ActionCard
          icon={<FileSpreadsheet className="w-6 h-6" />}
          tone="gold"
          title={t.card1Title}
          desc={t.card1Desc}
        >
          <button type="button" onClick={() => onNavigate('create')} className="btn btn-primary w-full py-3">
            <span>{t.card1Btn}</span>
            <ArrowIcon className="w-4 h-4" />
          </button>
        </ActionCard>

        <ActionCard icon={<Download className="w-6 h-6" />} tone="ink" title={t.card2Title} desc={t.card2Desc}>
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => handleDownloadBlankTemplate('AQU_Arabic_Merged.docx', 'AQU_Arabic_Merged.docx')}
              className="btn btn-dark w-full"
            >
              <Download className="w-4 h-4 text-gold" />
              <span>{t.card2BtnAr}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadBlankTemplate('aqu_masters_en.docx', 'AQU_Masters_English_2025.docx')}
              className="btn btn-ghost w-full"
            >
              <Download className="w-4 h-4" />
              <span>{t.card2BtnEn}</span>
            </button>
          </div>
        </ActionCard>

        <ActionCard icon={<ScanSearch className="w-6 h-6" />} tone="maroon" title={t.card3Title} desc={t.card3Desc}>
          <button type="button" onClick={() => onNavigate('checker')} className="btn btn-dark w-full py-3">
            <span>{t.card3Btn}</span>
            <ArrowIcon className="w-4 h-4" />
          </button>
        </ActionCard>
      </section>

      {/* Official specifications */}
      <section className="card p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2.5">
          <BookOpen className="w-5 h-5 text-gold-600" />
          <h3 className="text-lg font-extrabold text-ink">
            {isRtl ? `المواصفات الرسمية المعتمدة (دليل ${rules.guideVersion})` : `Official specifications (Guide ${rules.guideVersion})`}
          </h3>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          {(['ar', 'en'] as const).map((lang) => (
            <div key={lang} className="rounded-xl border border-line overflow-hidden">
              <div className="px-4 py-2.5 bg-paper font-extrabold text-sm text-ink">
                {lang === 'ar'
                  ? isRtl
                    ? 'الرسائل باللغة العربية'
                    : 'Arabic theses'
                  : isRtl
                  ? 'الرسائل باللغة الإنجليزية'
                  : 'English theses'}
              </div>
              <dl className="divide-y divide-line text-sm">
                {specRows(lang).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-4 px-4 py-2.5">
                    <dt className="text-muted">{k}</dt>
                    <dd dir="auto" className="font-bold text-ink text-end">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </section>

      {/* Tips */}
      <section className="grid gap-5 lg:grid-cols-3">
        <div className="card lg:col-span-2 p-6 space-y-3">
          <div className="flex items-center gap-2 font-extrabold text-ink">
            <Info className="w-5 h-5 text-gold-600 shrink-0" />
            <h4>{t.quickTipsTitle}</h4>
          </div>
          <ol className="space-y-2.5 text-sm text-ink-2">
            {[t.tip1, t.tip2, t.tip3].map((tip, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-6 h-6 rounded-full bg-gold-100 text-ink text-xs font-extrabold flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span className="leading-relaxed">{tip}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="rounded-2xl p-6 bg-gold-50 border border-gold/40 space-y-2">
          <div className="flex items-center gap-2 font-extrabold text-ink text-sm">
            <Laptop className="w-4 h-4 text-gold-600 shrink-0" />
            <h4>{isRtl ? 'ملاحظة لمستخدمي أجهزة Mac' : 'macOS & LibreOffice note'}</h4>
          </div>
          <p className="text-sm text-ink-2 leading-relaxed">{isRtl ? texts.macFontWarningAr : texts.macFontWarningEn}</p>
        </div>
      </section>
    </div>
  );
};

function fmtSpacing(n: number): string {
  return Number.isInteger(n) ? n.toFixed(1) : String(n);
}

const TONES = {
  gold: 'bg-gold-100 text-gold-600',
  ink: 'bg-ink/5 text-ink',
  maroon: 'bg-maroon/10 text-maroon'
} as const;

const ActionCard: React.FC<{
  icon: React.ReactNode;
  tone: keyof typeof TONES;
  title: string;
  desc: string;
  children: React.ReactNode;
}> = ({ icon, tone, title, desc, children }) => (
  <div className="card p-6 flex flex-col gap-5 transition-all hover:-translate-y-0.5 hover:shadow-lg hover:border-gold/60">
    <div className="space-y-3 flex-1">
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${TONES[tone]}`}>{icon}</div>
      <h3 className="text-lg font-extrabold text-ink">{title}</h3>
      <p className="text-sm text-muted leading-relaxed">{desc}</p>
    </div>
    {children}
  </div>
);
