import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { FR } from '../../src/i18n/fr';

/** The literals a call to `t` can be given: one string, or either side of a condition. */
function literals(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return literals(node.expression);
  if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  return [];
}

function said(file: string): { text: string; at: string }[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: { text: string; at: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't' && node.arguments[0]) {
      const at = `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      for (const text of literals(node.arguments[0])) found.push({ text, at });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('the French', () => {
  // Anything missing shows in English, which nobody who writes the app in English would notice.
  it('has every sentence the app says', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.startsWith('i18n'))
      .map((f) => join('src', f));
    const all = files.flatMap(said);
    expect(all.length).toBeGreaterThan(500);
    expect(all.filter(({ text }) => /[a-z]{2}/i.test(text) && !(text in FR)).map(({ text, at }) => `${at} ${text}`)).toEqual([]);
  });
});
