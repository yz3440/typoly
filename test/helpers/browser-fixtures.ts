import assert from "node:assert/strict";
import http from "node:http";

export const originalText = "work people hello";
export const inputText = "work people hello";
export const textareaText = "hello work people";
export const contenteditableText = "people hello work";

export function editorMarkup(): string {
  return `<style>
    section { all: unset !important; background: rgb(255 0 255) !important; color: rgb(0 128 0) !important; }
    button { all: unset !important; background: rgb(255 0 255) !important; color: rgb(0 128 0) !important; font-size: 48px !important; }
  </style>
  <input id="editor-input" type="text" value="${inputText}">
  <textarea id="editor-textarea" spellcheck="false">${textareaText}</textarea>
  <form role="search">
    <textarea id="editor-search" name="q" role="combobox" aria-autocomplete="both"
      autocomplete="off" spellcheck="false">${textareaText}</textarea>
  </form>
  <div spellcheck="false">
    <div id="editor-contenteditable" contenteditable="true">${contenteditableText}</div>
  </div>
  <input id="editor-password" type="password" spellcheck="false" value="work people">
  <input id="editor-sensitive" type="email" spellcheck="false" value="work@example.com">
  <input id="editor-no-spellcheck" type="text" spellcheck="false" value="${textareaText}">
  <div id="editor-complex" class="ProseMirror" contenteditable="true" spellcheck="false">work people</div>
  <div id="editor-shadow-host"></div>
  <script>
    document.querySelector("#editor-shadow-host").attachShadow({ mode: "open" }).innerHTML =
      '<input id="editor-shadow" type="text" value="work people">';
  </script>`;
}

export function markup(frame = false, editors = false): string {
  return `<!doctype html><html><head><title>fixture</title></head><body><p id="target">${originalText}</p>${editors ? editorMarkup() : ""}${frame ? '<iframe src="/frame"></iframe>' : ""}</body></html>`;
}

export function frameMarkup(): string {
  return `<!doctype html><html><body><p id="target">${originalText}</p><input id="frame-editor" type="text" value="work people"></body></html>`;
}

export function largeMarkup(): string {
  const nodes = Array.from({ length: 10_000 }, (_, index) => `<span class="seed" data-index="${index}">work</span>`).join("");
  return `<!doctype html><html><body><main id="app">${nodes}</main></body></html>`;
}

export async function fixtureServer(): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    if (request.url === "/large") response.end(largeMarkup());
    else if (request.url === "/languages") response.end(`<!doctype html><html><head><meta charset="utf-8"></head><body>
      <p id="french">Bibliothèque</p><p id="spanish">APLICACIÓN</p><p id="english">work</p>
      <input id="editor-input" value="bibliothèque aplicación " style="width:400px">
      <input id="editor-password" type="password" value="bibliothèque aplicación">
    </body></html>`);
    else if (request.url === "/frame") response.end(frameMarkup());
    else if (request.url === "/first") response.end(markup(true, true));
    else response.end(markup(true));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "0.0.0.0", resolve);
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  return { server, port: address.port };
}
