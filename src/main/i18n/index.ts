import i18next, { type i18n as I18nInstance } from 'i18next';
import { DEFAULT_LOCALE, isLocale, type Locale } from '../../shared/locales.js';
import enMain from '../locales/en/main.json' with { type: 'json' };
import zhMain from '../locales/zh-CN/main.json' with { type: 'json' };

const mainI18n: I18nInstance = i18next.createInstance();

void mainI18n.init({
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: ['zh-CN', 'en'],
  ns: ['main'],
  defaultNS: 'main',
  initAsync: false,
  resources: {
    'zh-CN': { main: zhMain },
    en: { main: enMain },
  },
  interpolation: {
    escapeValue: false,
  },
});

export function setMainLocale(locale: Locale): Locale {
  const next = isLocale(locale) ? locale : DEFAULT_LOCALE;
  void mainI18n.changeLanguage(next);
  return next;
}

export function getMainLocale(): Locale {
  const current = mainI18n.resolvedLanguage || mainI18n.language;
  return isLocale(current) ? current : DEFAULT_LOCALE;
}

export function tMain(key: string, params?: Record<string, string | number>): string {
  return String(mainI18n.t(key, { ns: 'main', ...(params ?? {}) }));
}

export default mainI18n;
