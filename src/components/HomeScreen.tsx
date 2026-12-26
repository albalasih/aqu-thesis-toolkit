import React from 'react';
import {
  FileSpreadsheet,
  Download,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Info,
  Laptop,
  BookOpen
} from 'lucide-react';
import { UILang, translations } from '../i18n/translations';
import { RulesConfig, TextsConfig } from '../schemas/configSchema';
import { ActiveScreen } from './Header';
import {
  ExternalTemplateName,
  loadRuntimeTemplate,
  saveOutputFile
} from '../utils/desktopBridge';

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

  const handleDownloadBlankTemplate = async (
    fileName: ExternalTemplateName,
    suggestedName: string
  ) => {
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
      // Fallback: silent no-op if cancelled or unreachable
    }
  };

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <section className="bg-gradient-to-br from-[#2b2c36] to-[#363845] text-white rounded-2xl p-6 sm:p-10 shadow-lg border border-[#4e5663] relative overflow-hidden">
        <div className="max-w-3xl space-y-3 relative z-10">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-[#D8A107]/20 text-[#D8A107] border border-[#D8A107]/40">
            {isRtl ? 'عمادة الدراسات العليا • إصدار 2025 المعتمد' : 'Deanship of Graduate Studies • Official 2025 Edition'}
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold leading-snug">{t.heroHeading}</h2>
          <p className="text-sm sm:text-base text-[#f2f4f5]/90 leading-relaxed">{t.heroDesc}</p>
        </div>
      </section>

      {/* Three Core Action Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Card 1: Wizard Form */}
        <div className="bg-white rounded-xl p-6 shadow-sm border border-[#dce0e3] flex flex-col justify-between hover:border-[#D8A107] transition-all">
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[#D8A107]/15 text-[#2b2c36] flex items-center justify-center border border-[#D8A107]/40">
              <FileSpreadsheet className="w-6 h-6 text-[#b68604]" />
            </div>
            <h3 className="text-lg font-bold text-[#2b2c36]">{t.card1Title}</h3>
            <p className="text-sm text-[#6b748b] leading-relaxed">{t.card1Desc}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-[#D8A107] hover:bg-[#b68604] text-[#2b2c36] font-bold text-sm shadow-sm transition-colors cursor-pointer"
          >
            <span>{t.card1Btn}</span>
            <ArrowIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Card 2: Blank Self-Filling Templates */}
        <div className="bg-white rounded-xl p-6 shadow-sm border border-[#dce0e3] flex flex-col justify-between hover:border-[#D8A107] transition-all">
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[#2b2c36]/10 text-[#2b2c36] flex items-center justify-center border border-[#2b2c36]/20">
              <Download className="w-6 h-6 text-[#2b2c36]" />
            </div>
            <h3 className="text-lg font-bold text-[#2b2c36]">{t.card2Title}</h3>
            <p className="text-sm text-[#6b748b] leading-relaxed">{t.card2Desc}</p>
          </div>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() =>
                handleDownloadBlankTemplate('AQU_Arabic_Merged.docx', 'AQU_Arabic_Merged.docx')
              }
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#2b2c36] hover:bg-[#363845] text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#D8A107] shrink-0" />
              <span>{t.card2BtnAr}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleDownloadBlankTemplate(
                  'aqu_masters_en.docx',
                  'AQU_Masters_English_2025.docx'
                )
              }
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white hover:bg-[#f2f4f5] text-[#2b2c36] border border-[#2b2c36] font-semibold text-sm transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{t.card2BtnEn}</span>
            </button>
          </div>
        </div>

        {/* Card 3: Format Checker & Safe Auto-Fix */}
        <div className="bg-white rounded-xl p-6 shadow-sm border border-[#dce0e3] flex flex-col justify-between hover:border-[#D8A107] transition-all">
          <div className="space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[#89191c]/10 text-[#89191c] flex items-center justify-center border border-[#89191c]/25">
              <CheckCircle2 className="w-6 h-6 text-[#89191c]" />
            </div>
            <h3 className="text-lg font-bold text-[#2b2c36]">{t.card3Title}</h3>
            <p className="text-sm text-[#6b748b] leading-relaxed">{t.card3Desc}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('checker')}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-[#89191c] hover:bg-[#6f1316] text-white font-bold text-sm shadow-sm transition-colors cursor-pointer"
          >
            <span>{t.card3Btn}</span>
            <ArrowIcon className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Summary of Active Deanship Rules */}
      <section className="bg-white rounded-xl p-6 shadow-sm border border-[#dce0e3] space-y-4">
        <div className="flex items-center gap-2 text-[#2b2c36]">
          <BookOpen className="w-5 h-5 text-[#D8A107]" />
          <h3 className="text-base sm:text-lg font-bold">
            {isRtl
              ? 'ملخص المواصفات الرسمية المعتمدة في النظام (دليل 2025)'
              : 'Summary of Active Official Specifications (2025 Guide)'}
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
          <div className="rounded-lg bg-[#f2f4f5] p-4 space-y-1.5 border border-[#dce0e3]">
            <div className="font-bold text-[#2b2c36]">
              {isRtl ? 'الرسائل باللغة العربية (RTL)' : 'Arabic Theses (RTL)'}
            </div>
            <ul className="space-y-1 text-[#363845]">
              <li>
                • {isRtl ? 'الخط:' : 'Font:'} <strong>{rules.arabic.fonts.body}</strong> ({rules.arabic.sizesPt.body}pt{' '}
                {isRtl ? 'للمتن،' : 'body,'} {rules.arabic.sizesPt.chapterHeading}pt{' '}
                {isRtl ? 'لعناوين الفصول' : 'chapter headings'})
              </li>
              <li>
                • {isRtl ? 'الهوامش:' : 'Margins:'}{' '}
                {isRtl
                  ? `اليمين ${rules.arabic.marginsCm.right} سم، بقية الجهات ${rules.arabic.marginsCm.left} سم (ورق A4)`
                  : `Right ${rules.arabic.marginsCm.right} cm, other sides ${rules.arabic.marginsCm.left} cm (A4)`}
              </li>
              <li>
                • {isRtl ? 'تباعد الأسطر والترقيم:' : 'Line Spacing & Numbering:'} {rules.arabic.lineSpacing.body} |{' '}
                {isRtl ? 'تمهيدي (أبجد هوز) من الإقرار، والفهارس في النهاية' : 'Abjad from Declaration; TOC at the end'}
              </li>
            </ul>
          </div>
          <div className="rounded-lg bg-[#f2f4f5] p-4 space-y-1.5 border border-[#dce0e3]">
            <div className="font-bold text-[#2b2c36]">
              {isRtl ? 'الرسائل باللغة الإنجليزية (LTR)' : 'English Theses (LTR)'}
            </div>
            <ul className="space-y-1 text-[#363845]">
              <li>
                • {isRtl ? 'الخط:' : 'Font:'} <strong>{rules.english.fonts.body}</strong> ({rules.english.sizesPt.body}pt{' '}
                {isRtl ? 'للمتن،' : 'body,'} {rules.english.sizesPt.chapterHeading}pt{' '}
                {isRtl ? 'لعناوين الفصول' : 'chapter headings'})
              </li>
              <li>
                • {isRtl ? 'الهوامش:' : 'Margins:'}{' '}
                {isRtl
                  ? `اليسار ${rules.english.marginsCm.left} سم، بقية الجهات ${rules.english.marginsCm.right} سم (ورق A4)`
                  : `Left ${rules.english.marginsCm.left} cm, other sides ${rules.english.marginsCm.right} cm (A4)`}
              </li>
              <li>
                • {isRtl ? 'تباعد الأسطر والترقيم:' : 'Line Spacing & Numbering:'} {rules.english.lineSpacing.body} |{' '}
                {isRtl ? 'تمهيدي (i, ii, iii) من الإقرار، والفهارس في البداية' : 'Roman (i, ii, iii) from Declaration; TOC at start'}
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Essential Word Tips + macOS Font Notice */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl p-5 border border-[#dce0e3] space-y-2.5">
          <div className="flex items-center gap-2 font-bold text-[#2b2c36]">
            <Info className="w-5 h-5 text-[#D8A107] shrink-0" />
            <h4>{t.quickTipsTitle}</h4>
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-[#363845]">
            <li>{t.tip1}</li>
            <li>{t.tip2}</li>
            <li>{t.tip3}</li>
          </ol>
        </div>

        <div className="bg-[#fffbeb] rounded-xl p-5 border border-[#D8A107]/60 space-y-2">
          <div className="flex items-center gap-2 font-bold text-[#2b2c36] text-sm">
            <Laptop className="w-4 h-4 text-[#b68604] shrink-0" />
            <h4>{isRtl ? 'ملاحظة لمستخدمي أجهزة Mac' : 'macOS & LibreOffice Note'}</h4>
          </div>
          <p className="text-xs text-[#363845] leading-relaxed">
            {isRtl ? texts.macFontWarningAr : texts.macFontWarningEn}
          </p>
        </div>
      </section>
    </div>
  );
};
