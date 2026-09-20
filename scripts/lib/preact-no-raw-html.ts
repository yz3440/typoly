import assert from "node:assert/strict";

import ts from "typescript";
import type { Plugin } from "vite";

// Typoly renders dictionary and page text as text children, never raw HTML.
// Disable Preact's unused HTML parser at build time in both browser packages.
// Parse the pinned dependency rather than matching its minified variable names.
export function disablePreactRawHtml(code: string): string {
  const source = ts.createSourceFile("preact.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const edits: { start: number; end: number; replacement: string }[] = [];
  let rawWrites = 0;
  let clears = 0;
  function visit(node: ts.Node): void {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isPropertyAccessExpression(node.left) && node.left.name.text === "innerHTML") {
      const clear = ts.isStringLiteral(node.right) && node.right.text === "";
      if (clear) clears += 1;
      else rawWrites += 1;
      edits.push({
        start: node.getStart(source),
        end: node.end,
        replacement: clear
          ? `${node.left.expression.getText(source)}.replaceChildren()`
          : '(() => { throw new Error("Raw HTML rendering is disabled in Typoly"); })()',
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  // Dependency upgrades must explicitly review any changes to this renderer.
  assert.equal(rawWrites, 1, "Expected one Preact raw HTML write; review the pinned renderer");
  assert.equal(clears, 1, "Expected one Preact HTML clear; review the pinned renderer");
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    code = code.slice(0, edit.start) + edit.replacement + code.slice(edit.end);
  }
  return code;
}

export function preactNoRawHtmlPlugin(): Plugin {
  let transformed = false;
  return {
    name: "typoly-preact-no-raw-html",
    enforce: "pre",
    transform(code, id) {
      if (!/\/preact\/dist\/preact\.(?:module\.js|mjs)$/u.test(id)) return;
      transformed = true;
      return { code: disablePreactRawHtml(code), map: null };
    },
    buildEnd(error) {
      if (!error && !transformed) this.error("Preact renderer was not processed by the raw HTML guard");
    },
  };
}
