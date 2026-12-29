import React, { useCallback, useEffect, useState } from 'react';
import { translations, UILang } from './i18n/translations';
import {
  FacultiesConfig,
  FacultiesConfigSchema,
  RulesConfig,
  RulesConfigSchema,
  TextsConfig,
  TextsConfigSchema
} from './schemas/configSchema';
import { ActiveScreen, Footer, Header } from './components/Header';
import { UpdateBanner } from './components/UpdateBanner';
import { HomeScreen } from './components/HomeScreen';
import { ThesisWizard } from './components/ThesisWizard';
import { CheckerScreen } from './components/CheckerScreen';
import { StaffConfigScreen } from './components/StaffConfigScreen';
import { loadRuntimeConfigWithMeta } from './utils/desktopBridge';
import { applyTheme, getInitialTheme, ThemeMode } from './utils/theme';
import {
  checkForDesktopExeUpdate,
  clearCachedGithubConfig,
  DesktopExeUpdateHandle,
  loadCachedGithubConfig,
  syncRemoteConfigFromGithub
} from './utils/githubAutoUpdate';

import fallbackRulesJson from '../public/config/rules.json';
import fallbackFacultiesJson from '../public/config/faculties.json';
import fallbackTextsJson from '../public/config/texts.json';

export const App: React.FC = () => {
  const [uiLang, setUiLang] = useState<UILang>('ar');
  const [screen, setScreen] = useState<ActiveScreen>('home');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const navigate = (s: ActiveScreen) => {
    setScreen(s);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const toggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next, true);
  };

  const [defaultRules, setDefaultRules] = useState<RulesConfig>(() => {
    const cached = loadCachedGithubConfig();
    return cached ? cached.rules : RulesConfigSchema.parse(fallbackRulesJson);
  });
  const [defaultFaculties, setDefaultFaculties] = useState<FacultiesConfig>(() => {
    const cached = loadCachedGithubConfig();
    return cached ? cached.faculties : FacultiesConfigSchema.parse(fallbackFacultiesJson);
  });
  const [defaultTexts, setDefaultTexts] = useState<TextsConfig>(() => {
    const cached = loadCachedGithubConfig();
    return cached ? cached.texts : TextsConfigSchema.parse(fallbackTextsJson);
  });

  const [rules, setRules] = useState<RulesConfig>(defaultRules);
  const [faculties, setFaculties] = useState<FacultiesConfig>(defaultFaculties);
  const [texts, setTexts] = useState<TextsConfig>(defaultTexts);
  const [configWarning, setConfigWarning] = useState<string>('');
  const [updateNotice, setUpdateNotice] = useState<string>('');
  const [githubSyncedRepo, setGithubSyncedRepo] = useState<string | null>(() => {
    const cached = loadCachedGithubConfig();
    return cached ? cached.repoSlug : null;
  });
  const [pendingExeUpdate, setPendingExeUpdate] = useState<DesktopExeUpdateHandle | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState<boolean>(false);

  // Flip document dir and lang dynamically for true RTL/LTR support
  useEffect(() => {
    document.documentElement.lang = uiLang;
    document.documentElement.dir = uiLang === 'ar' ? 'rtl' : 'ltr';
  }, [uiLang]);

  const applySyncedConfigs = useCallback(
    (nextRules: RulesConfig, nextFaculties: FacultiesConfig, nextTexts: TextsConfig) => {
      setDefaultRules(nextRules);
      setDefaultFaculties(nextFaculties);
      setDefaultTexts(nextTexts);
      setRules(nextRules);
      setFaculties(nextFaculties);
      setTexts(nextTexts);
    },
    []
  );

  // Startup Layer 1-4: Local runtime / sidecar config -> Background GitHub JSON sync + signed .exe update check
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let hasLocalSidecarOverride = false;
      try {
        const [rMeta, fMeta, tMeta] = await Promise.all([
          loadRuntimeConfigWithMeta('rules.json'),
          loadRuntimeConfigWithMeta('faculties.json'),
          loadRuntimeConfigWithMeta('texts.json')
        ]);
        if (cancelled) return;
        hasLocalSidecarOverride =
          rMeta.fromSidecar || fMeta.fromSidecar || tMeta.fromSidecar;

        // Apply sidecar override immediately, or bundled config if no GitHub cache was loaded yet
        if (hasLocalSidecarOverride || !loadCachedGithubConfig()) {
          const parsedR = RulesConfigSchema.parse(rMeta.data);
          const parsedF = FacultiesConfigSchema.parse(fMeta.data);
          const parsedT = TextsConfigSchema.parse(tMeta.data);
          applySyncedConfigs(parsedR, parsedF, parsedT);
        }
      } catch (err) {
        if (!cancelled && !loadCachedGithubConfig()) {
          setConfigWarning(
            `Using built-in validated config fallback (${(err as Error).message}).`
          );
        }
      }

      // Background serverless GitHub checks (completely non-blocking, silent when offline)
      const [configSync, exeUpdate] = await Promise.all([
        hasLocalSidecarOverride
          ? Promise.resolve({ status: 'skipped' as const, reason: 'Local sidecar active' })
          : syncRemoteConfigFromGithub(),
        checkForDesktopExeUpdate()
      ]);

      if (cancelled) return;

      if (configSync.status === 'synced') {
        applySyncedConfigs(configSync.rules, configSync.faculties, configSync.texts);
        setGithubSyncedRepo(configSync.repoSlug);
      }

      if (exeUpdate) {
        setPendingExeUpdate(exeUpdate);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applySyncedConfigs]);

  const handleManualUpdateCheck = async () => {
    setCheckingUpdates(true);
    setUpdateNotice('');
    try {
      const [configSync, exeUpdate] = await Promise.all([
        syncRemoteConfigFromGithub(),
        checkForDesktopExeUpdate()
      ]);
      if (configSync.status === 'synced') {
        applySyncedConfigs(configSync.rules, configSync.faculties, configSync.texts);
        setGithubSyncedRepo(configSync.repoSlug);
      }
      if (exeUpdate) {
        setPendingExeUpdate(exeUpdate);
      } else {
        const t = translations[uiLang];
        setUpdateNotice(
          configSync.status === 'offline' ? t.offlineToast : t.upToDateToast
        );
        setTimeout(() => setUpdateNotice(''), 4500);
      }
    } finally {
      setCheckingUpdates(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <Header
        uiLang={uiLang}
        onToggleLang={() => setUiLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        theme={theme}
        onToggleTheme={toggleTheme}
        activeScreen={screen}
        onNavigate={navigate}
        rules={rules}
        texts={texts}
        githubSyncedRepo={githubSyncedRepo}
        checkingUpdates={checkingUpdates}
        onCheckUpdates={handleManualUpdateCheck}
      />

      {pendingExeUpdate && (
        <UpdateBanner
          uiLang={uiLang}
          update={pendingExeUpdate}
          onDismiss={() => setPendingExeUpdate(null)}
        />
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6 sm:py-10">
        {updateNotice && (
          <div role="status" className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-semibold">
            {updateNotice}
          </div>
        )}

        {configWarning && (
          <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs">
            {configWarning}
          </div>
        )}

        {screen === 'home' && (
          <HomeScreen uiLang={uiLang} onNavigate={navigate} rules={rules} texts={texts} />
        )}

        {screen === 'create' && (
          <ThesisWizard
            uiLang={uiLang}
            facultiesCfg={faculties}
            textsCfg={texts}
            onGoToChecker={() => navigate('checker')}
          />
        )}

        {screen === 'checker' && <CheckerScreen uiLang={uiLang} rules={rules} />}

        {screen === 'staff' && (
          <StaffConfigScreen
            uiLang={uiLang}
            rules={rules}
            faculties={faculties}
            texts={texts}
            onApplyLive={(r, f, tx) => {
              setRules(r);
              setFaculties(f);
              setTexts(tx);
            }}
            onResetDefaults={() => {
              clearCachedGithubConfig();
              const bundledR = RulesConfigSchema.parse(fallbackRulesJson);
              const bundledF = FacultiesConfigSchema.parse(fallbackFacultiesJson);
              const bundledT = TextsConfigSchema.parse(fallbackTextsJson);
              applySyncedConfigs(bundledR, bundledF, bundledT);
              setGithubSyncedRepo(null);
            }}
          />
        )}
      </main>

      <Footer uiLang={uiLang} rules={rules} texts={texts} githubSyncedRepo={githubSyncedRepo} />
    </div>
  );
};
