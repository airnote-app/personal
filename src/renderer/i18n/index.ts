import i18n from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@shared/locales';
import commonZh from '@renderer/locales/zh-CN/common.json';
import dataZh from '@renderer/locales/zh-CN/data.json';
import editorZh from '@renderer/locales/zh-CN/editor.json';
import errorsZh from '@renderer/locales/zh-CN/errors.json';
import privacyZh from '@renderer/locales/zh-CN/privacy.json';
import searchZh from '@renderer/locales/zh-CN/search.json';
import settingsZh from '@renderer/locales/zh-CN/settings.json';
import workspaceZh from '@renderer/locales/zh-CN/workspace.json';
import { pseudoLocalizeObject } from './pseudo';

export const PSEUDO_LOCALE = 'en-XA';

export const I18N_NAMESPACES = [
  'common',
  'workspace',
  'editor',
  'search',
  'settings',
  'privacy',
  'data',
  'errors',
] as const;

export type I18nNamespace = (typeof I18N_NAMESPACES)[number];

export const zhCNResources = {
  common: commonZh,
  workspace: workspaceZh,
  editor: editorZh,
  search: searchZh,
  settings: settingsZh,
  privacy: privacyZh,
  data: dataZh,
  errors: errorsZh,
} as const;

export function getActiveLocale(): Locale {
  const current = i18n.resolvedLanguage || i18n.language;
  if (isLocale(current)) return current;
  return DEFAULT_LOCALE;
}

function syncDocumentLang(lng: string): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lng === PSEUDO_LOCALE ? 'en' : lng;
}

const isDev = Boolean(import.meta.env?.DEV);

const enModules = import.meta.glob<Record<string, unknown>>('../locales/en/*.json', {
  import: 'default',
});

async function loadNamespace(language: string, namespace: string): Promise<Record<string, unknown>> {
  if (language === 'zh-CN') {
    return zhCNResources[namespace as I18nNamespace] as unknown as Record<string, unknown>;
  }
  const loader = enModules[`../locales/en/${namespace}.json`];
  if (!loader) {
    throw new Error(`Missing locale bundle: ${language}/${namespace}`);
  }
  const mod = await loader();
  if (language === PSEUDO_LOCALE && isDev) {
    return pseudoLocalizeObject(mod);
  }
  return mod;
}

export const i18nReady = i18n
  .use(resourcesToBackend((language: string, namespace: string) => loadNamespace(language, namespace)))
  .use(initReactI18next)
  .init({
    lng: DEFAULT_LOCALE,
    fallbackLng: DEFAULT_LOCALE,
    supportedLngs: isDev ? ['zh-CN', 'en', PSEUDO_LOCALE] : ['zh-CN', 'en'],
    ns: [...I18N_NAMESPACES],
    defaultNS: 'common',
    partialBundledLanguages: true,
    resources: {
      'zh-CN': zhCNResources,
    },
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  });

syncDocumentLang(DEFAULT_LOCALE);
i18n.on('languageChanged', syncDocumentLang);

let latestLocaleSeq = 0;
let latestTargetLocale: Locale = DEFAULT_LOCALE;
let localeSyncChain: Promise<void> = Promise.resolve();

export function syncDesktopLocale(locale: Locale): Promise<Locale> {
  const target = isLocale(locale) ? locale : DEFAULT_LOCALE;
  latestLocaleSeq += 1;
  latestTargetLocale = target;
  const mySeq = latestLocaleSeq;

  const run = async (): Promise<Locale> => {
    if (mySeq !== latestLocaleSeq) {
      return latestTargetLocale;
    }
    if (i18n.language !== target) {
      await i18n.changeLanguage(target);
    }
    const finalTarget = latestTargetLocale;
    if (i18n.language !== finalTarget) {
      await i18n.changeLanguage(finalTarget);
    }
    syncDocumentLang(finalTarget);
    return finalTarget;
  };

  const next = localeSyncChain.then(run, run);
  localeSyncChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export default i18n;
