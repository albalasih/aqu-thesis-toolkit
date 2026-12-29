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
import {
  CONFIG_SIGNATURE_FILE,
  SignedConfigFileName,
  verifySignedConfigBundle
} from '../security/configSignature';

const CACHED_CONFIG_STORAGE_KEY = 'aqu_github_synced_config_v1';

export interface CachedGithubConfigBundle {
  syncedAt: string;
  /** `issuedAt` of the signed manifest that was accepted; used to refuse rollbacks. */
  signedIssuedAt?: string;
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
      signedIssuedAt: typeof parsed.signedIssuedAt === 'string' ? parsed.signedIssuedAt : undefined,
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

async function fetchTextReadOnly(url: string, timeoutMs = 4500, fetchImpl: typeof fetch = fetch): Promise<string> {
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
    // Read raw text (not resp.json()) so the exact signed bytes can be hashed before parsing.
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Channel 1 (Serverless Live Config Sync):
 * Performs strictly read-only GET requests against GitHub Raw / Pages for
 * rules.json, faculties.json, texts.json and config.sig.json, verifies the Ed25519
 * signature (embedded public key) and per-file SHA-256 hashes, refuses a manifest older
 * than the one already accepted (rollback), validates all 3 with Zod, and caches them
 * locally for offline use. Unsigned or tampered files are rejected and the previous
 * config stays in use. Never sends any user data.
 */
export async function syncRemoteConfigFromGithub(options?: {
  sourceOverride?: UpdateSourceConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Test hook: trust this raw base64 Ed25519 public key instead of the embedded one. */
  publicKeyB64?: string;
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
    const [rulesText, facultiesText, textsText, signatureText] = await Promise.all([
      fetchTextReadOnly(`${baseUrl}/rules.json${cacheBust}`, timeoutMs, fetchFn),
      fetchTextReadOnly(`${baseUrl}/faculties.json${cacheBust}`, timeoutMs, fetchFn),
      fetchTextReadOnly(`${baseUrl}/texts.json${cacheBust}`, timeoutMs, fetchFn),
      fetchTextReadOnly(`${baseUrl}/${CONFIG_SIGNATURE_FILE}${cacheBust}`, timeoutMs, fetchFn)
    ]);

    const fileTexts: Record<SignedConfigFileName, string> = {
      'rules.json': rulesText,
      'faculties.json': facultiesText,
      'texts.json': textsText
    };
    const verified = options?.publicKeyB64
      ? await verifySignedConfigBundle(signatureText, fileTexts, options.publicKeyB64)
      : await verifySignedConfigBundle(signatureText, fileTexts);

    const previous = loadCachedGithubConfig();
    const previousIssuedMs = previous?.signedIssuedAt ? Date.parse(previous.signedIssuedAt) : NaN;
    if (Number.isFinite(previousIssuedMs) && verified.issuedAtMs < previousIssuedMs) {
      throw new Error(
        `Refusing older signed config (${verified.issuedAt}) than the one already in use (${previous!.signedIssuedAt})`
      );
    }

    const rules = RulesConfigSchema.parse(JSON.parse(rulesText));
    const faculties = FacultiesConfigSchema.parse(JSON.parse(facultiesText));
    const texts = TextsConfigSchema.parse(JSON.parse(textsText));

    const syncedAt = new Date().toISOString();
    const repoSlug = src.customConfigBaseUrl
      ? src.customConfigBaseUrl
      : `${src.githubOwner}/${src.githubRepo}`;

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const bundle: CachedGithubConfigBundle = {
          syncedAt,
          signedIssuedAt: verified.issuedAt,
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
