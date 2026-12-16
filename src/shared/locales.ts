export const SUPPORTED_LOCALES = ['zh-CN', 'en'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];
export type DesktopLocalePreference = 'system' | Locale;

export const DEFAULT_LOCALE: Locale = 'zh-CN';
export const FALLBACK_UNMATCHED_LOCALE: Locale = 'en';

export interface LocaleOption {
  code: Locale;
  nativeName: string;
  shortLabel: string;
  matchPrefixes: readonly string[];
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  {
    code: 'zh-CN',
    nativeName: '简体中文',
    shortLabel: '中文',
    matchPrefixes: ['zh'],
  },
  {
    code: 'en',
    nativeName: 'English',
    shortLabel: 'EN',
    matchPrefixes: ['en'],
  },
] as const;

export const CLEAR_ALL_DATA_CONFIRM_PHRASES: Record<Locale, string> = {
  'zh-CN': '清除全部数据',
  en: 'CLEAR ALL DATA',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function isDesktopLocalePreference(value: unknown): value is DesktopLocalePreference {
  return value === 'system' || isLocale(value);
}

export function normalizeLocale(value: unknown): Locale | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (isLocale(trimmed)) return trimmed;
  const lower = trimmed.replace(/_/g, '-').toLowerCase();
  const matched = LOCALE_OPTIONS.find(
    (opt) =>
      opt.code.toLowerCase() === lower ||
      opt.matchPrefixes.some((p) => lower === p || lower.startsWith(`${p}-`)),
  );
  return matched ? matched.code : null;
}

export function matchLocale(tags: readonly string[] | null | undefined): Locale {
  if (!tags || tags.length === 0) return FALLBACK_UNMATCHED_LOCALE;
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().replace(/_/g, '-').toLowerCase();
    if (!tag) continue;
    const hit = LOCALE_OPTIONS.find((opt) =>
      opt.matchPrefixes.some((prefix) => tag === prefix || tag.startsWith(`${prefix}-`)),
    );
    if (hit) return hit.code;
  }
  return FALLBACK_UNMATCHED_LOCALE;
}

export function resolveDesktopLocale(
  preference: DesktopLocalePreference | null | undefined,
  systemLocales: readonly string[] | null | undefined,
): Locale {
  if (isLocale(preference)) return preference;
  return matchLocale(systemLocales);
}
