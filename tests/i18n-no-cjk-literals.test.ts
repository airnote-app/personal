import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC_DIR = path.resolve(process.cwd(), 'src');
const CJK_RE = /[\u4e00-\u9fff]/;

/**
 * Documented permanent exceptions where CJK characters in source code are intentional:
 * - src/main/locales/** & src/renderer/locales/** : locale dictionary files
 * - src/shared/locales.ts : native language name ("简体中文") and zh-CN wipe confirmation phrase
 * - src/main/db/client.ts : bilingual initial welcome workspace seed (zh-CN + en)
 * - src/main/db/scoped.ts : backward-compatible fallback default section name ('默认分区')
 * - src/renderer/utils/markdown.ts : backward-compatible default parameter fallback ('无标题页面')
 */
const ALLOWED_FILES = new Set([
  'src/shared/locales.ts',
  'src/main/db/client.ts',
  'src/main/db/scoped.ts',
  'src/renderer/utils/markdown.ts',
]);

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'locales') continue;
      walkTsFiles(full, out);
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.cts'))
    ) {
      out.push(full);
    }
  }
  return out;
}

describe('i18n guard — no stray CJK literals in source code', () => {
  it('finds zero unexpected CJK string literals outside locales and documented allowlist', () => {
    const files = walkTsFiles(SRC_DIR);
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
      if (ALLOWED_FILES.has(rel)) continue;

      const raw = fs.readFileSync(file, 'utf8');
      const scriptKind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      const sf = ts.createSourceFile(file, raw, ts.ScriptTarget.Latest, true, scriptKind);

      const visit = (node: ts.Node) => {
        if (
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node) ||
          ts.isJsxText(node)
        ) {
          if (CJK_RE.test(node.text)) {
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
            violations.push(`${rel}:${line + 1}: ${node.text.trim()}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(violations).toEqual([]);
  });
});
