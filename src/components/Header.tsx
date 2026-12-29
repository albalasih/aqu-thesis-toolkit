import React from 'react';
import { ShieldCheck, Globe, FileText, CheckCircle2, Settings, Home, RefreshCw, Cloud, Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../utils/theme';
import { UILang, translations } from '../i18n/translations';
import { RulesConfig, TextsConfig } from '../schemas/configSchema';

export type ActiveScreen = 'home' | 'create' | 'checker' | 'staff';

interface HeaderProps {
  uiLang: UILang;
  onToggleLang: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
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
  theme,
  onToggleTheme,
  activeScreen,
  onNavigate,
  texts,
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

  const nav = (
    <nav aria-label={isRtl ? 'التنقل الرئيسي' : 'Main navigation'} className="flex items-center gap-1">
      {navItems.map((item) => {
        const active = activeScreen === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onNavigate(item.id)}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
              active ? 'bg-ink text-paper shadow-sm' : 'text-ink-2 hover:bg-paper hover:text-ink'
            }`}
          >
            <span className={active ? 'text-gold' : 'text-muted'}>{item.icon}</span>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur border-b border-line no-print">
      <div className="h-1 bg-gradient-to-l from-gold via-gold-600 to-maroon" />
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-3 text-start min-w-0 cursor-pointer focus:outline-none"
        >
          <img
            src="./assets/aqu-seal-tight.png"
            alt={isRtl ? texts.universityNameAr : texts.universityNameEn}
            className="w-10 h-10 sm:w-11 sm:h-11 object-contain shrink-0 rounded-xl bg-white p-0.5"
          />
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs font-bold text-gold-600 truncate">
              {isRtl
                ? `${texts.universityNameAr} • ${texts.deanshipNameAr}`
                : `${texts.universityNameEn} • ${texts.deanshipNameEn}`}
            </div>
            <div className="text-sm sm:text-base font-extrabold text-ink truncate">{t.appTitle}</div>
          </div>
        </button>

        <div className="hidden 2xl:block">{nav}</div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onCheckUpdates && (
            <button
              type="button"
              disabled={checkingUpdates}
              onClick={onCheckUpdates}
              title={checkingUpdates ? t.checkingUpdatesBtn : t.checkUpdatesBtn}
              aria-label={t.checkUpdatesBtn}
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl text-muted hover:text-ink hover:bg-paper transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4.5 h-4.5 ${checkingUpdates ? 'animate-spin text-gold-600' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? (isRtl ? 'الوضع الفاتح' : 'Light mode') : isRtl ? 'الوضع الداكن' : 'Dark mode'}
            aria-label={theme === 'dark' ? (isRtl ? 'الوضع الفاتح' : 'Light mode') : isRtl ? 'الوضع الداكن' : 'Dark mode'}
            className="w-10 h-10 inline-flex items-center justify-center rounded-xl text-muted hover:text-ink hover:bg-paper transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4.5 h-4.5 text-gold" /> : <Moon className="w-4.5 h-4.5" />}
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            className="btn btn-ghost px-3 py-2"
            aria-label="Switch interface language"
          >
            <Globe className="w-4 h-4" />
            <span>{t.switchLang}</span>
          </button>
        </div>
      </div>

      {/* Mobile / tablet navigation */}
      <div className="2xl:hidden border-t border-line overflow-x-auto">
        <div className="max-w-7xl mx-auto px-3 py-1.5">{nav}</div>
      </div>
    </header>
  );
};

export const Footer: React.FC<{
  uiLang: UILang;
  rules: RulesConfig;
  texts: TextsConfig;
  githubSyncedRepo?: string | null;
}> = ({ uiLang, rules, texts, githubSyncedRepo }) => {
  const t = translations[uiLang];
  const isRtl = uiLang === 'ar';

  return (
    <footer className="bg-[#16181f] text-[#a7abb8] mt-16 no-print border-t border-line">
      <div className="max-w-7xl mx-auto px-4 py-8 grid gap-6 sm:grid-cols-3 text-xs sm:text-sm">
        <div className="flex items-start gap-3">
          <img
            src="./assets/aqu-header-shield.png"
            alt="Al-Quds University"
            className="h-11 w-auto rounded-lg bg-white/5 p-1"
          />
          <div className="space-y-1">
            <div className="text-white font-bold leading-snug">
              {isRtl ? rules.authorityAr : rules.authorityEn}
            </div>
            <div>{isRtl ? texts.cityCountryAr : texts.cityCountryEn}</div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-gold shrink-0 mt-0.5" />
            <span>{t.privacyBadge}</span>
          </div>
          <div>
            {t.supportLabel}{' '}
            <a href={`mailto:${texts.supportEmail}`} className="text-gold hover:underline font-semibold">
              {texts.supportEmail}
            </a>
          </div>
        </div>

        <div className="space-y-2 sm:text-end">
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <span>
              {t.rulesVersionLabel}: <span className="text-white font-bold">{rules.guideVersion}</span>
            </span>
            {githubSyncedRepo && (
              <span
                title={githubSyncedRepo}
                className="chip bg-emerald-950/60 text-emerald-300 border border-emerald-700/60"
              >
                <Cloud className="w-3 h-3" />
                {t.githubSyncedBadge}
              </span>
            )}
          </div>
          <div className="text-[11px]">
            {isRtl ? 'تطوير وترخيص: ' : 'Developed & Licensed by '}
            <a
              href="https://github.com/albalasih"
              target="_blank"
              rel="noreferrer"
              className="text-gold hover:underline font-bold"
            >
              Aflak AI
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};
