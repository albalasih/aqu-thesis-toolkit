import {
  FacultiesConfig,
  FacultiesConfigSchema,
  RulesConfig,
  RulesConfigSchema,
  TextsConfig,
  TextsConfigSchema
} from '../schemas/configSchema';

/**
 * Settings that Deanship staff saved on THIS device from the Staff screen.
 * They take priority over the official (GitHub / bundled) settings until
 * "Restore original settings" clears them. Publishing to every student still
 * goes through export → administrator signs → GitHub.
 */
const STORAGE_KEY = 'aqu_staff_saved_config_v1';

export interface StaffSavedConfig {
  savedAt: string;
  rules: RulesConfig;
  faculties: FacultiesConfig;
  texts: TextsConfig;
}

export function loadStaffSavedConfig(): StaffSavedConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed.savedAt !== 'string') return null;
    return {
      savedAt: parsed.savedAt,
      rules: RulesConfigSchema.parse(parsed.rules),
      faculties: FacultiesConfigSchema.parse(parsed.faculties),
      texts: TextsConfigSchema.parse(parsed.texts)
    };
  } catch {
    return null; // unreadable or no longer valid: fall back to official settings
  }
}

export function saveStaffSavedConfig(rules: RulesConfig, faculties: FacultiesConfig, texts: TextsConfig): StaffSavedConfig {
  const bundle: StaffSavedConfig = { savedAt: new Date().toISOString(), rules, faculties, texts };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(bundle));
  return bundle;
}

export function clearStaffSavedConfig(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
