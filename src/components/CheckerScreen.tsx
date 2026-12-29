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
  Download,
  Loader2,
  FileSearch,
  PartyPopper,
  Info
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

type FilterMode = 'attention' | 'all' | 'error' | 'warning' | 'autofix' | 'pass' | 'human';

const SEVERITY_ORDER = { error: 0, warning: 1, human: 2, pass: 3 } as const;

/** Errors that describe the file itself; anything else from the worker is retried on the main thread. */
const FILE_ERROR_RE = /LEGACY_DOC_FORMAT|ENCRYPTED_OR_OLE_DOCX|NOT_A_VALID_DOCX_ZIP|MISSING_WORD_DOCUMENT_XML|TEXT_INTEGRITY_VIOLATION/;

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
  const [filter, setFilter] = useState<FilterMode>('attention');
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
            // A worker-environment problem must not block the student: retry on the main thread.
            if (FILE_ERROR_RE.test(ev.data.errorCode)) reject(new Error(ev.data.errorCode));
            else fallback().then(resolve).catch(reject);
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
      setFilter(rep.counts.errors + rep.counts.warnings > 0 ? 'attention' : 'all');
    } catch (err) {
      setReport(null);
      setErrorMsg(friendlyFileError((err as Error).message, isRtl));
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    if (fileInputRef.current) fileInputRef.current.value = ''; // allow re-selecting the same file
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

  const recheckFixedFile = async () => {
    if (!fixResult) return;
    const buf = fixResult.outputBytes.slice(0);
    setFileBuffer(buf);
    setFileName(fixResult.suggestedFileName);
    setFileSizeKb(Math.round(buf.byteLength / 1024));
    await executeCheck(buf, fixResult.suggestedFileName, report?.thesisLanguage);
  };

  const filteredFindings = (
    report?.findings.filter((f) => {
      if (filter === 'all') return true;
      if (filter === 'attention') return f.severity === 'error' || f.severity === 'warning';
      if (filter === 'autofix')
        return (f.severity === 'error' || f.severity === 'warning') && Boolean(f.autoFixCategory);
      return f.severity === filter;
    }) ?? []
  ).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const issues = report ? report.counts.errors + report.counts.warnings : 0;
  const scored = report ? report.counts.passed + issues : 0;
  const score = report && scored > 0 ? Math.round((report.counts.passed / scored) * 100) : 0;
  const scoreColor = !report
    ? '#d8a107'
    : report.counts.errors > 0
    ? '#dc2626'
    : report.counts.warnings > 0
    ? '#d97706'
    : '#059669';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ink">{t.checkerHeading}</h2>
          {!report && (
            <p className="text-sm text-muted">
              {isRtl
                ? 'ارفع ملف رسالتك لتحصل على تقرير مفصّل مقابل دليل العمادة، ثم نسخة مُصلَحة بضغطة واحدة.'
                : 'Upload your thesis to get a detailed report against the Deanship guide, then a fixed copy in one click.'}
            </p>
          )}
        </div>
        {report && (
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button type="button" onClick={() => window.print()} className="btn btn-ghost">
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
              className="btn btn-dark"
            >
              <RefreshCw className="w-4 h-4 text-gold" />
              <span>{t.chooseAnotherBtn}</span>
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div role="alert" className="flex items-start gap-3 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-900 text-sm font-semibold">
          <XCircle className="w-5 h-5 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Upload Dropzone */}
      {!report && (
        <div
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFileSelected(e.dataTransfer.files?.[0]);
          }}
          onClick={() => !isBusy && fileInputRef.current?.click()}
          className="card border-2 border-dashed border-line hover:border-gold hover:bg-gold-50/40 p-10 sm:p-16 text-center space-y-5 cursor-pointer transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,.doc"
            className="hidden"
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
          />
          <div className="w-20 h-20 mx-auto rounded-3xl bg-gold-100 flex items-center justify-center">
            {isBusy ? (
              <Loader2 className="w-9 h-9 text-gold-600 animate-spin" />
            ) : (
              <Upload className="w-9 h-9 text-gold-600" />
            )}
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg sm:text-xl font-extrabold text-ink">
              {isBusy ? (isRtl ? 'جارٍ فحص الملف…' : 'Checking your file…') : t.checkerDropTitle}
            </h3>
            <p className="text-sm text-muted">{t.checkerDropSub}</p>
          </div>
          {!isBusy && (
            <span className="btn btn-dark px-6">
              <FileSearch className="w-4 h-4 text-gold" />
              <span>{t.selectFileBtn}</span>
            </span>
          )}
        </div>
      )}

      {/* Active Report */}
      {report && (
        <div className="space-y-6">
          {/* Summary */}
          <section className="card p-5 sm:p-6 print-card">
            <div className="flex flex-col md:flex-row md:items-center gap-6">
              <div className="flex items-center gap-5">
                <div
                  className="relative w-28 h-28 rounded-full shrink-0"
                  style={{ background: `conic-gradient(${scoreColor} ${score * 3.6}deg, #e3e6ea 0deg)` }}
                  aria-label={`${score}%`}
                >
                  <div className="absolute inset-2.5 rounded-full bg-surface flex flex-col items-center justify-center">
                    <span className="text-2xl font-extrabold" style={{ color: scoreColor }}>
                      {score}%
                    </span>
                    <span className="text-[11px] text-muted font-semibold">{isRtl ? 'مطابقة' : 'compliant'}</span>
                  </div>
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="text-lg font-extrabold text-ink flex items-center gap-2">
                    {issues === 0 ? (
                      <>
                        <PartyPopper className="w-5 h-5 text-emerald-600" />
                        {isRtl ? 'رسالتك مطابقة لقواعد التنسيق' : 'Your thesis meets the formatting rules'}
                      </>
                    ) : isRtl ? (
                      `${issues} ${issues === 1 ? 'ملاحظة تحتاج' : 'ملاحظات تحتاج'} انتباهك`
                    ) : (
                      `${issues} item${issues === 1 ? '' : 's'} need${issues === 1 ? 's' : ''} your attention`
                    )}
                  </div>
                  <div className="text-sm text-muted break-all">
                    <span className="font-bold text-ink-2">{report.fileName}</span> • {fileSizeKb} KB •{' '}
                    {report.paragraphCount} {isRtl ? 'فقرة' : 'paragraphs'} • {report.tableCount}{' '}
                    {isRtl ? 'جداول' : 'tables'}
                  </div>
                  <label className="inline-flex items-center gap-2 text-sm no-print">
                    <span className="text-muted">{t.detectedLangLabel}</span>
                    <select
                      value={report.thesisLanguage}
                      onChange={(e) => {
                        if (fileBuffer) executeCheck(fileBuffer, fileName, e.target.value as 'ar' | 'en');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-line bg-paper font-bold text-ink"
                    >
                      <option value="ar">{isRtl ? 'العربية (RTL)' : 'Arabic Thesis (RTL)'}</option>
                      <option value="en">{isRtl ? 'الإنجليزية (LTR)' : 'English Thesis (LTR)'}</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 md:ms-auto">
                <Stat value={report.counts.errors} label={t.scoreErrors} cls="text-red-700 bg-red-50 border-red-100" />
                <Stat value={report.counts.warnings} label={t.scoreWarnings} cls="text-amber-700 bg-amber-50 border-amber-100" />
                <Stat value={report.counts.passed} label={t.scorePassed} cls="text-emerald-700 bg-emerald-50 border-emerald-100" />
                <Stat value={report.counts.human} label={t.scoreHuman} cls="text-navy bg-sky-50 border-sky-100" />
              </div>
            </div>
          </section>

          {/* Safe Auto-Fix Panel */}
          <section className="card p-5 sm:p-6 space-y-4 no-print border-gold/50">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-ink text-gold flex items-center justify-center shrink-0">
                <Wrench className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-extrabold text-ink text-lg">{t.safeFixTitle}</h3>
                <p className="text-sm text-muted leading-relaxed">{t.safeFixDesc}</p>
                {report.counts.autoFixable > 0 && (
                  <span className="chip bg-gold-100 text-ink">
                    {isRtl
                      ? `${report.counts.autoFixable} ملاحظة يمكن إصلاحها تلقائياً`
                      : `${report.counts.autoFixable} item(s) can be fixed automatically`}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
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
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    fixOpts[key] ? 'border-gold/60 bg-gold-50' : 'border-line bg-surface hover:border-gold/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={fixOpts[key]}
                    onChange={(e) => setFixOpts((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="w-4 h-4 mt-0.5 accent-[#d8a107]"
                  />
                  <span className="text-ink-2">{label}</span>
                </label>
              ))}
            </div>

            <button type="button" disabled={isFixing} onClick={handleRunSafeFix} className="btn btn-primary px-6 py-3">
              {isFixing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span>{isFixing ? t.fixingBtn : t.runAutoFixBtn}</span>
            </button>

            {fixResult && (
              <div role="status" className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-3 text-sm">
                <div className="flex items-center gap-2 text-emerald-800 font-extrabold">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{t.integrityVerified}</span>
                </div>
                {(isRtl ? fixResult.changesAr : fixResult.changesEn).length > 0 && (
                  <ul className="space-y-1 text-emerald-900">
                    {(isRtl ? fixResult.changesAr : fixResult.changesEn).map((c, idx) => (
                      <li key={idx} className="flex gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      saveOutputFile({
                        data: fixResult.outputBytes,
                        suggestedFileName: fixResult.suggestedFileName,
                        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                        filterName: 'Word Document',
                        extension: 'docx'
                      })
                    }
                    className="btn bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <Download className="w-4 h-4" />
                    <span className="break-all">{fixResult.suggestedFileName}</span>
                  </button>
                  <button type="button" onClick={recheckFixedFile} className="btn btn-ghost">
                    <FileSearch className="w-4 h-4" />
                    <span>{isRtl ? 'افحص النسخة المُصلَحة' : 'Check the fixed copy'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-emerald-800/70 font-mono break-all">
                  SHA-256: {fixResult.sha256After} ({fixResult.totalCharsVerified} chars)
                </div>
              </div>
            )}
          </section>

          {/* Filter Pills */}
          <div className="flex flex-wrap gap-2 no-print" role="tablist">
            {(
              [
                ['attention', `${isRtl ? 'تحتاج انتباهاً' : 'Needs attention'} (${issues})`],
                ['autofix', `${t.filterAutoFix} (${report.counts.autoFixable})`],
                ['human', `${t.filterHuman} (${report.counts.human})`],
                ['pass', `${t.filterPassed} (${report.counts.passed})`],
                ['all', `${t.filterAll} (${report.findings.length})`]
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={filter === mode}
                onClick={() => setFilter(mode)}
                className={`px-4 py-2 rounded-full text-sm font-bold cursor-pointer transition-all ${
                  filter === mode ? 'bg-ink text-paper' : 'bg-surface border border-line text-ink-2 hover:border-gold'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Findings List */}
          {filteredFindings.length === 0 && (
            <div className="card p-8 text-center text-sm text-muted">
              <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-600" />
              {isRtl ? 'لا توجد عناصر في هذا التصنيف.' : 'Nothing in this category.'}
            </div>
          )}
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
                  ? 'text-red-600 bg-red-50'
                  : f.severity === 'warning'
                  ? 'text-amber-600 bg-amber-50'
                  : f.severity === 'pass'
                  ? 'text-emerald-600 bg-emerald-50'
                  : 'text-navy bg-sky-50';
              const accent =
                f.severity === 'error'
                  ? 'border-s-red-500'
                  : f.severity === 'warning'
                  ? 'border-s-amber-500'
                  : f.severity === 'pass'
                  ? 'border-s-emerald-500'
                  : 'border-s-sky-500';

              if (f.severity === 'pass') {
                return (
                  <div key={f.id} className={`card border-s-4 ${accent} px-4 py-3 flex items-center gap-3 print-card`}>
                    <span className={`p-1.5 rounded-lg ${colorCls} shrink-0`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-ink">{isRtl ? f.titleAr : f.titleEn}</div>
                      <div className="text-xs text-muted truncate">{isRtl ? f.foundAr : f.foundEn}</div>
                    </div>
                    <span className="text-[11px] text-muted shrink-0">{f.ruleCode}</span>
                  </div>
                );
              }

              return (
                <div key={f.id} className={`card border-s-4 ${accent} p-4 sm:p-5 space-y-3 print-card`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-3">
                      <span className={`p-1.5 rounded-lg ${colorCls} shrink-0 mt-0.5`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <div>
                        <h4 className="font-extrabold text-sm sm:text-base text-ink">{isRtl ? f.titleAr : f.titleEn}</h4>
                        <span className="text-xs text-muted">
                          {f.ruleCode} • {isRtl ? f.sourcePageAr : f.sourcePageEn}
                        </span>
                      </div>
                    </div>
                    {f.severity !== 'human' && (
                      <span
                        className={`chip ${
                          f.autoFixCategory ? 'bg-gold-100 text-ink border border-gold/50' : 'bg-paper text-ink-2 border border-line'
                        }`}
                      >
                        {f.autoFixCategory ? <Wrench className="w-3 h-3" /> : null}
                        {f.autoFixCategory ? t.autoFixBadge : t.manualBadge}
                      </span>
                    )}
                  </div>

                  {f.severity !== 'human' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                      <div className="rounded-xl bg-paper p-3">
                        <div className="text-xs font-bold text-muted mb-0.5">{t.currentValLabel}</div>
                        <div className="text-ink">{isRtl ? f.foundAr : f.foundEn}</div>
                      </div>
                      <div className="rounded-xl bg-emerald-50/60 p-3">
                        <div className="text-xs font-bold text-muted mb-0.5">{t.expectedValLabel}</div>
                        <div className="text-ink">{isRtl ? f.expectedAr : f.expectedEn}</div>
                      </div>
                    </div>
                  )}

                  {f.samples && f.samples.length > 0 && (
                    <div className="text-xs bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-1">
                      {f.samples.map((s, idx) => (
                        <div key={idx} className="font-mono text-ink">
                          • {s}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="text-sm text-ink-2 flex gap-2">
                    <Info className="w-4 h-4 text-gold-600 shrink-0 mt-0.5" />
                    <span>
                      {f.severity !== 'human' && <strong className="text-ink">{t.howToFixLabel} </strong>}
                      {isRtl ? f.howToFixAr : f.howToFixEn}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

const Stat: React.FC<{ value: number; label: string; cls: string }> = ({ value, label, cls }) => (
  <div className={`rounded-xl border px-4 py-3 min-w-24 ${cls}`}>
    <div className="text-2xl font-extrabold leading-none">{value}</div>
    <div className="text-xs font-bold text-ink-2 mt-1">{label}</div>
  </div>
);
