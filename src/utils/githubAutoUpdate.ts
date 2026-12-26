import {
  FacultiesConfig,
  FacultiesConfigSchema,
  isConfiguredGithubRepo,
  resolveGithubConfigBaseUrl,
  RulesConfig,
  RulesConfigSchema,
  TextsConfig,
  TextsConfigSchema,
  UpdateSourceConfig,
  UpdateSourceConfigSchema
} from '../schemas/configSchema';
import { isTauriDesktop, loadRuntimeConfigJson } from './desktopBridge';

const CACHED_CONFIG_STORAGE_KEY = 'aqu_github_synced_config_v1';

export interface CachedGithubConfigBundle {
  syncedAt: string;
  repoSlug: string;
  rules: RulesConfig;
  faculties: FacultiesConfig;
  texts: TextsConfig;
}

export type GithubConfigSyncOutcome =
  | {
      status: 'synced';
      syncedAt: string;
      repoSlug: string;
      rules: RulesConfig;
      faculties: FacultiesConfig;
      texts: TextsConfig;
    }
  | {
      status: 'skipped' | 'offline' | 'failed';
      reason: string;
    };

export interface DesktopExeUpdateHandle {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
  installAndRelaunch: (onProgress?: (percent: number) => void) => Promise<void>;
}

/**
 * Reads any previously synced & validated GitHub config from localStorage
 * so offline launches still retain the newest faculties and rules.
 */
export function loadCachedGithubConfig(): CachedGithubConfigBundle | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(CACHED_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.syncedAt !== 'string' || typeof parsed.repoSlug !== 'string') {
      return null;
    }
    return {
      syncedAt: parsed.syncedAt,
      repoSlug: parsed.repoSlug,
      rules: RulesConfigSchema.parse(parsed.rules),
      faculties: FacultiesConfigSchema.parse(parsed.faculties),
      texts: TextsConfigSchema.parse(parsed.texts)
    };
  } catch {
    return null;
  }
}

export function clearCachedGithubConfig(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(CACHED_CONFIG_STORAGE_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export async function loadUpdateSourceConfig(): Promise<UpdateSourceConfig | null> {
  try {
    const raw = await loadRuntimeConfigJson('update-source.json');
    return UpdateSourceConfigSchema.parse(raw);
  } catch {
    return null;
  }
}

async function fetchJsonReadOnly(url: string, timeoutMs = 4500, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} for ${url}`);
    }
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Channel 1 (Serverless Live Config Sync):
 * Performs strictly read-only GET requests against GitHub Raw / Pages for
 * rules.json, faculties.json, and texts.json, validates all 3 with Zod,
 * and caches them locally for offline use. Never sends any user data.
 */
export async function syncRemoteConfigFromGithub(options?: {
  sourceOverride?: UpdateSourceConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<GithubConfigSyncOutcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline', reason: 'Device is offline' };
  }

  const src = options?.sourceOverride ?? (await loadUpdateSourceConfig());
  if (!src || !isConfiguredGithubRepo(src)) {
    return {
      status: 'skipped',
      reason: 'GitHub repository owner/repo is not configured yet'
    };
  }

  const baseUrl = resolveGithubConfigBaseUrl(src);
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 4500;
  const cacheBust = `?t=${Date.now()}`;

  try {
    const [rawRules, rawFaculties, rawTexts] = await Promise.all([
      fetchJsonReadOnly(`${baseUrl}/rules.json${cacheBust}`, timeoutMs, fetchFn),
      fetchJsonReadOnly(`${baseUrl}/faculties.json${cacheBust}`, timeoutMs, fetchFn),
      fetchJsonReadOnly(`${baseUrl}/texts.json${cacheBust}`, timeoutMs, fetchFn)
    ]);

    const rules = RulesConfigSchema.parse(rawRules);
    const faculties = FacultiesConfigSchema.parse(rawFaculties);
    const texts = TextsConfigSchema.parse(rawTexts);

    const syncedAt = new Date().toISOString();
    const repoSlug = src.customConfigBaseUrl
      ? src.customConfigBaseUrl
      : `${src.githubOwner}/${src.githubRepo}`;

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const bundle: CachedGithubConfigBundle = {
          syncedAt,
          repoSlug,
          rules,
          faculties,
          texts
        };
        window.localStorage.setItem(CACHED_CONFIG_STORAGE_KEY, JSON.stringify(bundle));
      } catch {
        // Ignore localStorage quota failures
      }
    }

    return {
      status: 'synced',
      syncedAt,
      repoSlug,
      rules,
      faculties,
      texts
    };
  } catch (err) {
    return {
      status: 'failed',
      reason: err instanceof Error ? err.message : 'Remote config sync failed'
    };
  }
}

/**
 * Channel 2 (Serverless .exe Binary Auto-Update via GitHub Releases):
 * Silently checks GitHub Releases `latest.json`, verifies Ed25519 signature via Tauri,
 * and exposes a one-click download, passive install, and app relaunch handle.
 */
export async function checkForDesktopExeUpdate(
  sourceOverride?: UpdateSourceConfig | null
): Promise<DesktopExeUpdateHandle | null> {
  if (!isTauriDesktop()) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const src = sourceOverride ?? (await loadUpdateSourceConfig());
  if (!src || !isConfiguredGithubRepo(src)) return null;

  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check({ timeout: 5000 });
    if (!update) return null;

    return {
      version: update.version,
      currentVersion: update.currentVersion,
      date: update.date,
      body: update.body,
      installAndRelaunch: async (onProgress) => {
        let downloaded = 0;
        let total = 0;
        await update.downloadAndInstall((event) => {
          if (event.event === 'Started') {
            total = event.data.contentLength ?? 0;
            onProgress?.(2);
          } else if (event.event === 'Progress') {
            downloaded += event.data.chunkLength;
            if (total > 0) {
              const pct = Math.min(99, Math.max(2, Math.round((downloaded / total) * 100)));
              onProgress?.(pct);
            }
          } else if (event.event === 'Finished') {
            onProgress?.(100);
          }
        });
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      }
    };
  } catch {
    // Silent skip when offline, firewalled, or before first GitHub Release is published
    return null;
  }
}
