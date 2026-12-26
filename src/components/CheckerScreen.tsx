import React, { useRef, useState } from 'react';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  UserCheck,
  Wrench,
  Printer,
  RefreshCw,
  ShieldCheck,
  Download
} from 'lucide-react';
import { UILang, translations } from '../i18n/translations';
import { RulesConfig } from '../schemas/configSchema';
import { checkThesisDocx, FormatCheckReport } from '../ooxml/formatChecker';
import { applySafeAutoFix, SafeAutoFixOptions, SafeAutoFixResult } from '../ooxml/safeAutoFix';
import type { WorkerRequest, WorkerResponse } from '../workers/docxWorker';
import { saveOutputFile } from '../utils/desktopBridge';

interface CheckerScreenProps {
  uiLang: UILang;
  rules: RulesConfig;
}

type FilterMode = 'all' | 'error' | 'warning' | 'autofix' | 'pass' | 'human';

function friendlyFileError(code: string, isRtl: boolean): string {
  if (code.includes('LEGACY_DOC_FORMAT')) {
    return isRtl
      ? 'هذا الملف بصيغة Word القديمة (.doc). يرجى فتحه في Microsoft Word وحفظه بصيغة (.docx) أولاً ثم إعادة الفحص.'
      : 'This file uses the legacy binary .doc format. Please open it in Microsoft Word, choose "Save As → Word Document (.docx)", and try again.';
  }
  if (code.includes('ENCRYPTED_OR_OLE_DOCX')) {
    return isRtl
      ? 'هذا الملف محمي بكلمة مرور ومشفّر. يرجى إزالة كلمة المرور من Word أولاً ليتمكن المتصفح من فحص التنسيق محلياً.'
      : 'This .docx file appears to be password-protected/encrypted. Remove password protection in Word first so your browser can inspect it locally.';
  }
  if (code.includes('NOT_A_VALID_DOCX_ZIP') || code.includes('MISSING_WORD_DOCUMENT_XML')) {
    return isRtl
      ? 'الملف المختار ليس مستند Word صالحاً (.docx). يرجى التأكد من اختيار ملف .docx سليم.'
      : 'The selected file is not a valid Word (.docx) document.';
  }
  return isRtl ? `تعذر قراءة الملف: ${code}` : `Could not read file: ${code}`;
}

export const CheckerScreen: React.FC<CheckerScreenProps> = ({ uiLang, rules }) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [fileSizeKb, setFileSizeKb] = useState<number>(0);
  const [report, setReport] = useState<FormatCheckReport | null>(null);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [fixOpts, setFixOpts] = useState<Omit<SafeAutoFixOptions, 'thesisLanguage'>>({
    paperMargins: true,
    fontsSizes: true,
    spacingIndent: true,
    blackText: true,
    centerMedia: true,
    chapterBreaks: true
  });
  const [isFixing, setIsFixing] = useState(false);
  const [fixResult, setFixResult] = useState<SafeAutoFixResult | null>(null);

  const runWorkerOrFallback = <T,>(
    buildReq: (id: number, bufCopy: ArrayBuffer) => WorkerRequest,
    fallback: () => Promise<T>,
    extract: (res: WorkerResponse) => T
  ): Promise<T> => {
    if (!fileBuffer && buildReq.length < 0) return fallback();
    if (typeof Worker === 'undefined') return fallback();

    return new Promise<T>((resolve, reject) => {
      try {
        const worker = new Worker(new URL('../workers/docxWorker.ts', import.meta.url), {
          type: 'module'
        });
        const id = Date.now();
        worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
          worker.terminate();
          if (!ev.data.ok) {
            reject(new Error(ev.data.errorCode));
          } else {
            resolve(extract(ev.data));
          }
        };
        worker.onerror = () => {
          worker.terminate();
          fallback().then(resolve).catch(reject);
        };
        const req = buildReq(id, new ArrayBuffer(0));
        worker.postMessage(req, { transfer: [req.buffer] });
      } catch {
        fallback().then(resolve).catch(reject);
      }
    });
  };

  const executeCheck = async (buf: ArrayBuffer, name: string, overrideLang?: 'ar' | 'en') => {
    setIsBusy(true);
    setErrorMsg('');
    setFixResult(null);
    try {
      const clonedForWorker = buf.slice(0);
      const rep = await runWorkerOrFallback<FormatCheckReport>(
        (id) => ({
          id,
          type: 'check',
          buffer: clonedForWorker,
          fileName: name,
          rules,
          overrideLanguage: overrideLang
        }),
        () => checkThesisDocx(buf, name, rules, overrideLang),
        (res) => {
          if (res.ok && res.type === 'check') return res.report;
          throw new Error('Unexpected worker response');
        }
      );
      setReport(rep);
      setFilter(rep.counts.errors > 0 ? 'all' : 'all');
    } catch (err) {
      setReport(null);
      setErrorMsg(friendlyFileError((err as Error).message, isRtl));
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    const buf = await file.arrayBuffer();
    setFileBuffer(buf);
    setFileName(file.name);
    setFileSizeKb(Math.round(file.size / 1024));
    await executeCheck(buf, file.name);
  };

  const handleRunSafeFix = async () => {
    if (!fileBuffer || !report) return;
    setIsFixing(true);
    setErrorMsg('');
    try {
      const fullOpts: SafeAutoFixOptions = {
        thesisLanguage: report.thesisLanguage,
        ...fixOpts
      };
      const cloned = fileBuffer.slice(0);
      const res = await runWorkerOrFallback<SafeAutoFixResult>(
        (id) => ({
          id,
          type: 'autofix',
          buffer: cloned,
          fileName,
          rules,
          options: fullOpts
        }),
        () => applySafeAutoFix(fileBuffer, fileName, rules, fullOpts),
        (wres) => {
          if (wres.ok && wres.type === 'autofix') return wres.result;
          throw new Error('Unexpected worker autofix response');
        }
      );

      setFixResult(res);
      await saveOutputFile({
        data: res.outputBytes,
        suggestedFileName: res.suggestedFileName,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        filterName: 'Word Document',
        extension: 'docx'
      });
    } catch (err) {
      setErrorMsg(friendlyFileError((err as Error).message, isRtl));
    } finally {
      setIsFixing(false);
    }
  };

  const filteredFindings =
    report?.findings.filter((f) => {
      if (filter === 'all') return true;
      if (filter === 'autofix')
        return (f.severity === 'error' || f.severity === 'warning') && Boolean(f.autoFixCategory);
      return f.severity === filter;
    }) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl sm:text-2xl font-extrabold text-[#2b2c36]">{t.checkerHeading}</h2>
        {report && (
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#dce0e3] hover:bg-[#f2f4f5] text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{t.printReportBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setReport(null);
                setFileBuffer(null);
                setFixResult(null);
                setErrorMsg('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2b2c36] text-white hover:bg-[#363845] text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 text-[#D8A107]" />
              <span>{t.chooseAnotherBtn}</span>
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-50 border-2 border-red-300 text-red-900 text-sm font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Upload Dropzone */}
      {!report && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFileSelected(e.dataTransfer.files?.[0]);
          }}
          onClick={() => fileInputRef.current?.click()}
          className="bg-white border-2 border-dashed border-[#6b748b] hover:border-[#D8A107] rounded-2xl p-10 sm:p-14 text-center space-y-4 cursor-pointer transition-all shadow-sm"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,.doc"
            className="hidden"
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
          />
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#D8A107]/15 flex items-center justify-center border border-[#D8A107]/40">
            <Upload className="w-8 h-8 text-[#b68604]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-[#2b2c36]">{t.checkerDropTitle}</h3>
            <p className="text-xs sm:text-sm text-[#6b748b]">{t.checkerDropSub}</p>
          </div>
          <button
            type="button"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2b2c36] text-white font-bold text-sm"
          >
            <span>{isBusy ? '...' : t.selectFileBtn}</span>
          </button>
        </div>
      )}

      {/* Active Report */}
      {report && (
        <div className="space-y-6">
          {/* File Metadata & Language Selector */}
          <div className="bg-white rounded-xl p-4 shadow-sm border border-[#dce0e3] flex flex-wrap items-center justify-between gap-4 print-card">
            <div>
              <div className="font-bold text-sm sm:text-base text-[#2b2c36]">{report.fileName}</div>
              <div className="text-xs text-[#6b748b]">
                {fileSizeKb} KB • {report.paragraphCount} {isRtl ? 'فقرة' : 'paragraphs'} •{' '}
                {report.tableCount} {isRtl ? 'جداول بيانات' : 'data tables'}
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs sm:text-sm no-print">
              <span className="font-semibold text-[#363845]">{t.detectedLangLabel}</span>
              <select
                value={report.thesisLanguage}
                onChange={(e) => {
                  if (fileBuffer) {
                    executeCheck(fileBuffer, fileName, e.target.value as 'ar' | 'en');
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-[#dce0e3] bg-[#f2f4f5] font-bold text-[#2b2c36]"
              >
                <option value="ar">{isRtl ? 'العربية (RTL)' : 'Arabic Thesis (RTL)'}</option>
                <option value="en">{isRtl ? 'الإنجليزية (LTR)' : 'English Thesis (LTR)'}</option>
              </select>
            </div>
          </div>

          {/* 4-Card Scorecard */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-4 border-s-4 border-red-600 shadow-sm print-card">
              <div className="text-2xl font-extrabold text-red-700">{report.counts.errors}</div>
              <div className="text-xs sm:text-sm font-bold text-[#2b2c36]">{t.scoreErrors}</div>
            </div>
            <div className="bg-white rounded-xl p-4 border-s-4 border-amber-500 shadow-sm print-card">
              <div className="text-2xl font-extrabold text-amber-600">{report.counts.warnings}</div>
              <div className="text-xs sm:text-sm font-bold text-[#2b2c36]">{t.scoreWarnings}</div>
            </div>
            <div className="bg-white rounded-xl p-4 border-s-4 border-emerald-600 shadow-sm print-card">
              <div className="text-2xl font-extrabold text-emerald-700">{report.counts.passed}</div>
              <div className="text-xs sm:text-sm font-bold text-[#2b2c36]">{t.scorePassed}</div>
            </div>
            <div className="bg-white rounded-xl p-4 border-s-4 border-[#11527a] shadow-sm print-card">
              <div className="text-2xl font-extrabold text-[#11527a]">{report.counts.human}</div>
              <div className="text-xs sm:text-sm font-bold text-[#2b2c36]">{t.scoreHuman}</div>
            </div>
          </div>

          {/* Safe Auto-Fix Panel */}
          <section className="bg-gradient-to-br from-[#2b2c36] to-[#363845] text-white rounded-xl p-5 sm:p-6 shadow-md space-y-4 no-print">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[#D8A107] font-bold text-base sm:text-lg">
                  <Wrench className="w-5 h-5" />
                  <h3>{t.safeFixTitle}</h3>
                </div>
                <p className="text-xs sm:text-sm text-[#f2f4f5]/85">{t.safeFixDesc}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs sm:text-sm">
              {(
                [
                  ['paperMargins', t.fixOptPaperMargins],
                  ['fontsSizes', t.fixOptFontsSizes],
                  ['spacingIndent', t.fixOptSpacingIndent],
                  ['blackText', t.fixOptBlackText],
                  ['centerMedia', t.fixOptCenterMedia],
                  ['chapterBreaks', t.fixOptChapterBreaks]
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg bg-[#202129]/70 border border-[#4e5663] cursor-pointer hover:border-[#D8A107]"
                >
                  <input
                    type="checkbox"
                    checked={fixOpts[key]}
                    onChange={(e) => setFixOpts((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="w-4 h-4 mt-0.5 accent-[#D8A107]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={isFixing}
                onClick={handleRunSafeFix}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D8A107] hover:bg-[#b68604] text-[#2b2c36] font-extrabold text-sm shadow cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>{isFixing ? t.fixingBtn : t.runAutoFixBtn}</span>
              </button>
            </div>

            {fixResult && (
              <div className="rounded-xl bg-emerald-950/90 border border-emerald-500 p-4 space-y-2 text-xs sm:text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold">
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                    <span>{t.integrityVerified}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      saveOutputFile({
                        data: fixResult.outputBytes,
                        suggestedFileName: fixResult.suggestedFileName,
                        mimeType:
                          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                        filterName: 'Word Document',
                        extension: 'docx'
                      })
                    }
                    className="px-3 py-1.5 rounded bg-emerald-500 text-emerald-950 font-bold text-xs cursor-pointer"
                  >
                    ⬇ {fixResult.suggestedFileName}
                  </button>
                </div>
                <div className="text-[11px] text-emerald-200/80 font-mono break-all">
                  SHA-256: {fixResult.sha256After} ({fixResult.totalCharsVerified} chars verified)
                </div>
                {(isRtl ? fixResult.changesAr : fixResult.changesEn).length > 0 && (
                  <ul className="list-disc list-inside space-y-1 text-emerald-100 pt-1">
                    {(isRtl ? fixResult.changesAr : fixResult.changesEn).map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-2 no-print">
            {(
              [
                ['all', `${t.filterAll} (${report.findings.length})`],
                ['error', `${t.filterErrors} (${report.counts.errors})`],
                ['warning', `${t.filterWarnings} (${report.counts.warnings})`],
                ['autofix', `${t.filterAutoFix} (${report.counts.autoFixable})`],
                ['pass', `${t.filterPassed} (${report.counts.passed})`],
                ['human', `${t.filterHuman} (${report.counts.human})`]
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilter(mode)}
                className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold cursor-pointer transition-all ${
                  filter === mode
                    ? 'bg-[#2b2c36] text-[#D8A107]'
                    : 'bg-white border border-[#dce0e3] text-[#363845] hover:bg-[#f2f4f5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Findings List */}
          <div className="space-y-3">
            {filteredFindings.map((f) => {
              const Icon =
                f.severity === 'error'
                  ? XCircle
                  : f.severity === 'warning'
                  ? AlertTriangle
                  : f.severity === 'pass'
                  ? CheckCircle2
                  : UserCheck;
              const colorCls =
                f.severity === 'error'
                  ? 'text-red-600 bg-red-50 border-red-200'
                  : f.severity === 'warning'
                  ? 'text-amber-600 bg-amber-50 border-amber-200'
                  : f.severity === 'pass'
                  ? 'text-emerald-600 bg-emerald-50 border-emerald-200'
                  : 'text-[#11527a] bg-sky-50 border-sky-200';

              return (
                <div
                  key={f.id}
                  className="bg-white rounded-xl p-4 sm:p-5 border border-[#dce0e3] shadow-sm space-y-2.5 print-card"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <span className={`p-1.5 rounded-lg border ${colorCls} shrink-0 mt-0.5`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <div>
                        <h4 className="font-bold text-sm sm:text-base text-[#2b2c36]">
                          {isRtl ? f.titleAr : f.titleEn}
                        </h4>
                        <span className="text-xs text-[#6b748b]">
                          {f.ruleCode} • {isRtl ? f.sourcePageAr : f.sourcePageEn}
                        </span>
                      </div>
                    </div>

                    {f.severity !== 'pass' && (
                      <span
                        className={`text-xs px-2.5 py-1 rounded-full font-bold ${
                          f.autoFixCategory
                            ? 'bg-[#D8A107]/20 text-[#2b2c36] border border-[#D8A107]'
                            : 'bg-[#f2f4f5] text-[#363845] border border-[#dce0e3]'
                        }`}
                      >
                        {f.autoFixCategory ? t.autoFixBadge : t.manualBadge}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs sm:text-sm bg-[#f2f4f5]/70 rounded-lg p-3">
                    <div>
                      <strong className="text-[#2b2c36]">{t.currentValLabel} </strong>
                      <span className="text-[#363845]">{isRtl ? f.foundAr : f.foundEn}</span>
                    </div>
                    <div>
                      <strong className="text-[#2b2c36]">{t.expectedValLabel} </strong>
                      <span className="text-[#363845]">{isRtl ? f.expectedAr : f.expectedEn}</span>
                    </div>
                  </div>

                  {f.samples && f.samples.length > 0 && (
                    <div className="text-xs bg-amber-50/70 border border-amber-200 rounded p-2.5 space-y-1">
                      {f.samples.map((s, idx) => (
                        <div key={idx} className="font-mono text-[#2b2c36]">
                          • {s}
                        </div>
                      ))}
                    </div>
                  )}

                  {f.severity !== 'pass' && (
                    <div className="text-xs sm:text-sm text-[#2b2c36] pt-0.5">
                      <strong>{t.howToFixLabel} </strong>
                      <span>{isRtl ? f.howToFixAr : f.howToFixEn}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
