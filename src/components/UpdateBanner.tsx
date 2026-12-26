import React, { useState } from 'react';
import { ArrowDownCircle, RefreshCw, X } from 'lucide-react';
import { translations, UILang } from '../i18n/translations';
import { DesktopExeUpdateHandle } from '../utils/githubAutoUpdate';

interface UpdateBannerProps {
  uiLang: UILang;
  update: DesktopExeUpdateHandle;
  onDismiss: () => void;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({ uiLang, update, onDismiss }) => {
  const t = translations[uiLang];
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const handleUpdateNow = async () => {
    setInstalling(true);
    setErrorMsg('');
    setProgress(2);
    try {
      await update.installAndRelaunch((pct) => setProgress(pct));
    } catch {
      setInstalling(false);
      setErrorMsg(t.updateErrorLabel);
    }
  };

  return (
    <div className="bg-[#11527a] text-white border-b-2 border-[#D8A107] shadow-sm no-print">
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
        <div className="flex items-center gap-2.5">
          <ArrowDownCircle className="w-5 h-5 text-[#D8A107] shrink-0" />
          <div>
            <div className="font-bold flex flex-wrap items-center gap-2">
              <span>{t.updateBannerTitle}</span>
              <span
                dir="ltr"
                className="px-2 py-0.5 rounded bg-[#2b2c36] text-[#D8A107] font-mono text-xs border border-[#D8A107]/50"
              >
                v{update.currentVersion} → v{update.version}
              </span>
            </div>
            {update.body && !installing && (
              <div className="text-xs text-white/85 line-clamp-1 mt-0.5">{update.body}</div>
            )}
            {errorMsg && <div className="text-xs text-amber-200 font-semibold mt-0.5">{errorMsg}</div>}
          </div>
        </div>

        {installing ? (
          <div className="flex items-center gap-3 min-w-[230px]">
            <RefreshCw className="w-4 h-4 text-[#D8A107] animate-spin shrink-0" />
            <div className="flex-1">
              <div className="flex justify-between text-[11px] font-semibold mb-1">
                <span>{t.updateInstallingLabel}</span>
                <span dir="ltr">{progress}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#2b2c36]/70 overflow-hidden">
                <div
                  className="h-full bg-[#D8A107] transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUpdateNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D8A107] hover:bg-[#eab317] text-[#2b2c36] font-extrabold text-xs sm:text-sm shadow-sm cursor-pointer transition-colors"
            >
              <ArrowDownCircle className="w-4 h-4" />
              <span>{t.updateBannerBtn}</span>
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer transition-colors"
              aria-label={t.updateLaterBtn}
            >
              <span>{t.updateLaterBtn}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
