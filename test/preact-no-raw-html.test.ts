// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { runInNewContext } from "node:vm";

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { disablePreactRawHtml } from "../scripts/lib/preact-no-raw-html.ts";

const require = createRequire(import.meta.url);
const rendererPath = path.join(path.dirname(require.resolve("preact/package.json")), "dist/preact.module.js");
const renderer = readFileSync(rendererPath, "utf8");

function guardedPreact(): typeof import("preact") {
  const code = ts.transpileModule(disablePreactRawHtml(renderer), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(code, { exports, document, setTimeout, clearTimeout });
  return exports as typeof import("preact");
}

describe("Preact build without raw HTML", () => {
  it("renders and updates markup-like text literally while preserving events", () => {
    const { h, render } = guardedPreact();
    const host = document.createElement("div");
    const click = vi.fn();
    const text = '<img src=x onerror="alert(1)">';
    render(h("button", { onClick: click }, text), host);
    expect(host.textContent).toBe(text);
    expect(host.querySelector("img")).toBeNull();
    host.querySelector("button")!.click();
    expect(click).toHaveBeenCalledOnce();
    render(h("button", null, "updated"), host);
    expect(host.textContent).toBe("updated");
    render(null, host);
    expect(host.childNodes).toHaveLength(0);
  });

  it("rejects raw HTML without invoking the browser HTML parser", () => {
    const { h, render } = guardedPreact();
    const host = document.createElement("div");
    const setter = vi.spyOn(Element.prototype, "innerHTML", "set");
    expect(() => render(h("div", {
      dangerouslySetInnerHTML: { __html: '<img src=x onerror="alert(1)">' },
    }), host)).toThrow("Raw HTML rendering is disabled in Typoly");
    expect(setter).not.toHaveBeenCalled();
    expect(host.querySelector("img")).toBeNull();
  });

  it("fails closed if a dependency upgrade changes the expected HTML writes", () => {
    expect(() => disablePreactRawHtml("export const changed = true;")).toThrow("review the pinned renderer");
    expect(() => disablePreactRawHtml(`${renderer}\nnode.innerHTML = untrusted;`)).toThrow("review the pinned renderer");
  });
});
