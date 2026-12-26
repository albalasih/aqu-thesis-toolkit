import React from 'react';
import { ShieldCheck, Globe, FileText, CheckCircle2, Settings, Home, RefreshCw, Cloud } from 'lucide-react';
import { UILang, translations } from '../i18n/translations';
import { RulesConfig, TextsConfig } from '../schemas/configSchema';

export type ActiveScreen = 'home' | 'create' | 'checker' | 'staff';

interface HeaderProps {
  uiLang: UILang;
  onToggleLang: () => void;
  activeScreen: ActiveScreen;
  onNavigate: (s: ActiveScreen) => void;
  rules: RulesConfig;
  texts: TextsConfig;
  githubSyncedRepo?: string | null;
  checkingUpdates?: boolean;
  onCheckUpdates?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  uiLang,
  onToggleLang,
  activeScreen,
  onNavigate,
  rules,
  texts,
  githubSyncedRepo,
  checkingUpdates,
  onCheckUpdates
}) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';

  const navItems: Array<{ id: ActiveScreen; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: t.navHome, icon: <Home className="w-4 h-4" /> },
    { id: 'create', label: t.navCreate, icon: <FileText className="w-4 h-4" /> },
    { id: 'checker', label: t.navChecker, icon: <CheckCircle2 className="w-4 h-4" /> },
    { id: 'staff', label: t.navStaff, icon: <Settings className="w-4 h-4" /> }
  ];

  return (
    <header className="bg-[#2b2c36] text-white border-b-4 border-[#D8A107] shadow-md no-print">
      {/* Top Privacy & Version Bar */}
      <div className="bg-[#202129] text-xs text-[#f2f4f5]/90 border-b border-[#4e5663]/50">
        <div className="max-w-7xl mx-auto px-4 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#D8A107] shrink-0" />
            <span>{t.privacyBadge}</span>
          </div>
          <div className="flex items-center gap-3 text-[#9698a3]">
            {githubSyncedRepo && (
              <span
                title={githubSyncedRepo}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-700/60 text-[11px] font-semibold"
              >
                <Cloud className="w-3 h-3" />
                <span>{t.githubSyncedBadge}</span>
              </span>
            )}
            <span>
              {t.rulesVersionLabel}: <strong className="text-[#D8A107]">{rules.guideVersion}</strong>
            </span>
            {onCheckUpdates && (
              <button
                type="button"
                disabled={checkingUpdates}
                onClick={onCheckUpdates}
                className="inline-flex items-center gap-1 text-[11px] text-[#f2f4f5]/80 hover:text-[#D8A107] transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${checkingUpdates ? 'animate-spin text-[#D8A107]' : ''}`} />
                <span>{checkingUpdates ? t.checkingUpdatesBtn : t.checkUpdatesBtn}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main University Identity Header */}
      <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-3 text-start group focus:outline-none"
        >
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg bg-white p-1.5 flex items-center justify-center shrink-0 ring-2 ring-[#D8A107]/80 shadow-sm">
            <img
              src="./assets/aqu-seal-tight.png"
              alt={isRtl ? texts.universityNameAr : texts.universityNameEn}
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <div className="text-xs sm:text-sm font-semibold text-[#D8A107] tracking-wide">
              {isRtl
                ? `${texts.universityNameAr} • ${texts.deanshipNameAr}`
                : `${texts.universityNameEn} • ${texts.deanshipNameEn}`}
            </div>
            <h1 className="text-base sm:text-xl font-bold text-white group-hover:text-[#D8A107] transition-colors">
              {t.appTitle}
            </h1>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#363845] hover:bg-[#D8A107] hover:text-[#2b2c36] text-white text-sm font-bold border border-[#4e5663] transition-colors cursor-pointer"
            aria-label="Switch interface language"
          >
            <Globe className="w-4 h-4" />
            <span>{t.switchLang}</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <nav className="bg-[#363845]/90 border-t border-[#4e5663]/50">
        <div className="max-w-7xl mx-auto px-4 flex items-center gap-1 overflow-x-auto py-1.5">
          {navItems.map((item) => {
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-[#D8A107] text-[#2b2c36] shadow-sm'
                    : 'text-[#f2f4f5] hover:bg-[#2b2c36]/70 hover:text-[#D8A107]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
};

export const Footer: React.FC<{ uiLang: UILang; rules: RulesConfig; texts: TextsConfig }> = ({
  uiLang,
  rules,
  texts
}) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';

  return (
    <footer className="bg-[#2b2c36] text-[#9698a3] border-t border-[#4e5663] mt-12 no-print">
      <div className="max-w-7xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm">
        <div className="flex items-center gap-3">
          <img
            src="./assets/aqu-header-shield.png"
            alt="Al-Quds University"
            className="h-10 w-auto rounded border border-[#D8A107]/40"
          />
          <div>
            <div className="text-white font-semibold">
              {isRtl ? rules.authorityAr : rules.authorityEn}
            </div>
            <div>
              {t.supportLabel}{' '}
              <a
                href={`mailto:${texts.supportEmail}`}
                className="text-[#D8A107] hover:underline font-medium"
              >
                {texts.supportEmail}
              </a>
            </div>
          </div>
        </div>
        <div className="text-center sm:text-end">
          <div>
            {t.rulesVersionLabel}: <span className="text-white font-semibold">{rules.guideVersion}</span>
          </div>
          <div className="text-xs text-[#9698a3]/80">
            {isRtl ? texts.cityCountryAr : texts.cityCountryEn}
          </div>
          <div className="text-[11px] text-[#9698a3]/75 mt-1">
            {isRtl ? 'تطوير وترخيص: ' : 'Developed & Licensed by '}
            <a
              href="https://github.com/albalasih"
              target="_blank"
              rel="noreferrer"
              className="text-[#D8A107] hover:underline font-semibold"
            >
              Aflak AI
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};
