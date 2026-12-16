import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '../src/shared/locales.js';

function flattenKeys(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof obj === 'string') {
    out.set(prefix, obj);
    return out;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error(`Unexpected non-object/non-string value at key "${prefix}"`);
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const next = prefix ? `${prefix}.${k}` : k;
    for (const [fk, fv] of flattenKeys(v, next)) {
      out.set(fk, fv);
    }
  }
  return out;
}

function extractPlaceholders(value: string): string[] {
  const matches = value.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g);
  return Array.from(new Set(Array.from(matches, (m) => m[1]))).sort();
}

function describeLocaleRoot(label: string, localesDir: string, minNamespaces: number) {
  describe(`i18n locale files parity & integrity (${label})`, () => {
    const baseLocale = 'zh-CN';
    const baseDir = path.join(localesDir, baseLocale);
    const namespaces = fs
      .readdirSync(baseDir)
      .filter((f) => f.endsWith('.json'))
      .sort();

    it('has _context.json with valid JSON object', () => {
      const contextPath = path.join(localesDir, '_context.json');
      expect(fs.existsSync(contextPath)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(contextPath, 'utf8')) as unknown;
      expect(parsed && typeof parsed === 'object' && !Array.isArray(parsed)).toBe(true);
    });

    it('has matching namespace files across all supported locales', () => {
      expect(namespaces.length).toBeGreaterThanOrEqual(minNamespaces);
      for (const locale of SUPPORTED_LOCALES) {
        const dir = path.join(localesDir, locale);
        expect(fs.existsSync(dir), `Missing locale directory: ${locale}`).toBe(true);
        const files = fs
          .readdirSync(dir)
          .filter((f) => f.endsWith('.json'))
          .sort();
        expect(files).toEqual(namespaces);
      }
    });

    for (const file of namespaces) {
      it(`keeps keys, non-empty values, and {{vars}} aligned in ${file}`, () => {
        const baseData = JSON.parse(fs.readFileSync(path.join(baseDir, file), 'utf8')) as unknown;
        const baseMap = flattenKeys(baseData);
        const baseKeys = Array.from(baseMap.keys()).sort();

        for (const locale of SUPPORTED_LOCALES) {
          const localePath = path.join(localesDir, locale, file);
          const localeData = JSON.parse(fs.readFileSync(localePath, 'utf8')) as unknown;
          const localeMap = flattenKeys(localeData);
          const localeKeys = Array.from(localeMap.keys()).sort();

          expect(localeKeys, `${locale}/${file} key mismatch`).toEqual(baseKeys);

          for (const key of baseKeys) {
            const baseVal = baseMap.get(key) ?? '';
            const localeVal = localeMap.get(key) ?? '';
            expect(localeVal.trim().length, `${locale}/${file}:${key} is empty`).toBeGreaterThan(0);

            const baseVars = extractPlaceholders(baseVal);
            const localeVars = extractPlaceholders(localeVal);
            expect(
              localeVars,
              `${locale}/${file}:${key} placeholder mismatch (${baseVars.join(',')} vs ${localeVars.join(',')})`,
            ).toEqual(baseVars);
          }
        }
      });
    }
  });
}

describeLocaleRoot('main', path.resolve(process.cwd(), 'src/main/locales'), 1);
describeLocaleRoot('renderer', path.resolve(process.cwd(), 'src/renderer/locales'), 8);
