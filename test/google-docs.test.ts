import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GoogleDocsClient } from "../src/content/google-docs-client.ts";
import { GoogleDocsController } from "../src/content/google-docs-controller.ts";
import { docsIssues, mapDocsRuns } from "../src/content/google-docs-layout.ts";
import type { DocsRun } from "../src/content/google-docs-layout.ts";
import { installGoogleDocsBridge } from "../src/content/google-docs-main.ts";
import type { DocsWindow } from "../src/content/google-docs-main.ts";
import { DOCS_PROTOCOL, DOCS_REQUEST_EVENT, DOCS_RESPONSE_EVENT, docsText, parseDocsRequest, parseDocsResponse } from "../src/content/google-docs-protocol.ts";
import type { EditorOverlayPort } from "../src/content/editable-controller.ts";
import type { EditorOverlayOptions, OverlayIssue } from "../src/content/editor-overlay.tsx";
import { DomController } from "../src/content/dom-controller.ts";
import type { Settings } from "../src/shared/types.ts";

const SETTINGS: Settings = { schemaVersion: 4, languages: ["en"], enabled: true, writingSuggestions: true, intensity: 100, writingIntensity: 100, excludedHosts: [] };
const cleanup: Array<() => void> = [];
afterEach(() => { cleanup.splice(0).reverse().forEach((dispose) => dispose()); vi.useRealTimers(); vi.restoreAllMocks(); });

function fixture(initial = "\u0003work people\n", install = true) {
  const dom = new JSDOM(`<!doctype html><body><button id="outside">Outside</button>
    <div class="kix-appview-editor"><span>work people</span><svg><rect aria-label="work people" data-font-css="16px Arial" /></svg></div>
    <iframe class="docs-texteventtarget-iframe"></iframe></body>`, {
    url: "https://docs.google.com/document/d/fixture/edit", pretendToBeVisual: true,
  });
  cleanup.push(() => dom.window.close());
  const window = dom.window as unknown as DocsWindow;
  const document = window.document;
  const frame = document.querySelector("iframe") as HTMLIFrameElement;
  const inputDocument = frame.contentDocument as Document;
  inputDocument.body.setAttribute("contenteditable", "true");
  inputDocument.body.tabIndex = 0;
  let raw = initial;
  let selection = { start: initial.length - 1, end: initial.length - 1 };
  const getText = vi.fn(() => raw);
  const setSelection = vi.fn((start: number, end: number) => { selection = { start, end }; });
  window._docs_annotate_getAnnotatedText = vi.fn(() => ({ getText, setSelection, getSelection: () => [selection] }));
  const replace = (text: string): void => {
    raw = raw.slice(0, selection.start) + text + raw.slice(selection.end);
    selection = { start: selection.start + text.length, end: selection.start + text.length };
  };
  const command = vi.fn((_command: string, _ui: boolean, text: string) => { replace(text); return true; });
  Object.defineProperty(inputDocument, "execCommand", { value: command });
  const paste = vi.fn((event: Event) => { replace((event as ClipboardEvent).clipboardData?.getData("text/plain") ?? ""); });
  inputDocument.body.addEventListener("paste", paste);
  class TestTransfer {
    private text = "";
    setData(_format: string, text: string) { this.text = text; }
    getData() { return this.text; }
  }
  window.DataTransfer = TestTransfer as unknown as typeof DataTransfer;
  window.ClipboardEvent = class extends dom.window.Event {
    clipboardData: DataTransfer | null;
    constructor(type: string, options: ClipboardEventInit) { super(type, options); this.clipboardData = options.clipboardData ?? null; }
  } as unknown as typeof ClipboardEvent;
  if (install) cleanup.push(installGoogleDocsBridge(window));
  const client = new GoogleDocsClient(document, window);
  cleanup.push(() => client.destroy());
  return { dom, window, document, inputDocument, client, command, paste, getText, setSelection,
    get raw() { return raw; }, set raw(value: string) { raw = value; },
    get selection() { return selection; }, set selection(value: { start: number; end: number }) { selection = value; } };
}

describe("Google Docs bridge", () => {
  it.each([
    ["bibliothèque", "bibliotèque"], ["bibliothe\u0300que", "bibliotèque"], ["APLICACIÓN", "APLICACÓIN"],
  ])("accepts accented Latin replacement requests for %s", async (original, replacement) => {
    const f = fixture(`\u0003😀 ${original}\n`);
    const snapshot = (await f.client.request({ kind: "start" }))!.snapshot;
    const result = await f.client.request({ kind: "replace", version: snapshot.version,
      start: 3, end: 3 + original.length, original, replacement });
    expect(result?.applied).toBe(true);
    expect(f.raw).toBe(`\u0003😀 ${replacement}\n`);
    expect(f.setSelection).toHaveBeenCalledWith(4, 4 + original.length);
  });

  it("boots without reading text and preserves another extension's compatibility marker", async () => {
    const f = fixture(undefined, false);
    f.window._docs_annotate_canvas_by_ext = "another-extension";
    cleanup.push(installGoogleDocsBridge(f.window));
    expect(f.window._docs_annotate_canvas_by_ext).toBe("another-extension");
    expect(f.getText).not.toHaveBeenCalled();
    const response = await f.client.request({ kind: "start" });
    expect(response?.snapshot).toMatchObject({ status: "available", text: "work people", version: 1 });
  });

  it("keeps reversible UTF-16 offsets for sentinels, emoji, and trailing line breaks", async () => {
    expect(docsText("\u0003😀 work\n\n")).toEqual({ text: "😀 work\n", rawStart: 1 });
    expect(docsText("work")).toEqual({ text: "work", rawStart: 0 });
    const f = fixture("\u0003😀 work\n");
    const snapshot = (await f.client.request({ kind: "start" }))?.snapshot;
    const result = await f.client.request({ kind: "replace", version: snapshot?.version ?? 0,
      start: 3, end: 7, original: "work", replacement: "wrok" });
    expect(result?.applied).toBe(true);
    expect(f.raw).toBe("\u0003😀 wrok\n");
    expect(f.setSelection).toHaveBeenCalledWith(4, 8);
    expect(f.paste).not.toHaveBeenCalled();
  });

  it("rejects stale versions even when a different occurrence now occupies the same offset", async () => {
    const f = fixture("\u0003work work\n");
    const response = await f.client.request({ kind: "start" });
    f.raw = "\u0003work work work\n";
    const result = await f.client.request({ kind: "replace", version: response?.snapshot.version ?? 0,
      start: 5, end: 9, original: "work", replacement: "wrok" });
    expect(result?.applied).toBe(false);
    expect(f.command).not.toHaveBeenCalled();
    expect(f.raw).toBe("\u0003work work work\n");
  });

  it("falls back to paste only after a rejected command leaves text and selection unchanged", async () => {
    const f = fixture();
    f.command.mockImplementation(() => false);
    const response = await f.client.request({ kind: "start" });
    const result = await f.client.request({ kind: "replace", version: response?.snapshot.version ?? 0,
      start: 0, end: 4, original: "work", replacement: "wrok" });
    expect(result?.applied).toBe(true);
    expect(f.paste).toHaveBeenCalledOnce();
    expect(f.raw).toBe("\u0003wrok people\n");
  });

  it.each(["accepted", "changed-text", "changed-selection"])("does not paste again after an uncertain %s outcome", async (outcome) => {
    const f = fixture();
    f.command.mockImplementation(() => {
      if (outcome === "changed-text") f.raw = "\u0003another document\n";
      if (outcome === "changed-selection") f.selection = { start: 3, end: 3 };
      return outcome === "accepted";
    });
    const response = await f.client.request({ kind: "start" });
    const result = await f.client.request({ kind: "replace", version: response?.snapshot.version ?? 0,
      start: 0, end: 4, original: "work", replacement: "wrok" });
    expect(result?.applied).toBe(false);
    expect(f.paste).not.toHaveBeenCalled();
  });

  it("does not replace during composition or in a read-only document", async () => {
    const f = fixture();
    const response = await f.client.request({ kind: "start" });
    f.inputDocument.body.dispatchEvent(new f.dom.window.CompositionEvent("compositionstart", { bubbles: true }));
    const result = await f.client.request({ kind: "replace", version: response?.snapshot.version ?? 0,
      start: 0, end: 4, original: "work", replacement: "wrok" });
    expect(result?.applied).toBe(false);
    expect(f.command).not.toHaveBeenCalled();
    f.inputDocument.body.setAttribute("contenteditable", "false");
    expect((await f.client.request({ kind: "snapshot" }))?.snapshot.status).toBe("read-only");
  });

  it("handles a missing Docs API and ignores malformed or expired requests", async () => {
    const f = fixture();
    delete f.window._docs_annotate_getAnnotatedText;
    expect((await f.client.request({ kind: "start" }))?.snapshot.status).toBe("unavailable");
    const listener = vi.fn();
    f.document.addEventListener(DOCS_RESPONSE_EVENT, listener);
    for (const detail of ["{", JSON.stringify({ protocol: DOCS_PROTOCOL, session: "bad", id: 4,
      expires: Date.now() - 1, request: { kind: "start" } })]) {
      f.document.dispatchEvent(new f.dom.window.CustomEvent(DOCS_REQUEST_EVENT, { detail }));
    }
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
    expect(parseDocsRequest(JSON.stringify({ protocol: DOCS_PROTOCOL, session: "x", id: 1, expires: Date.now(),
      request: { kind: "replace", version: 1, start: 0, end: 4, original: "work", replacement: "<script>" } }))).toBeNull();
    expect(parseDocsResponse(JSON.stringify({ protocol: DOCS_PROTOCOL, session: "x", id: 1, applied: false,
      snapshot: { status: "available", version: 1, text: "x", selection: { start: 9, end: 9 } } }))).toBeNull();
  });

  it("cancels a pending replacement when the session ends", async () => {
    const f = fixture();
    const start = await f.client.request({ kind: "start" });
    const original = f.window._docs_annotate_getAnnotatedText;
    let resolve!: (value: Awaited<ReturnType<NonNullable<typeof original>>>) => void;
    f.window._docs_annotate_getAnnotatedText = () => new Promise((done) => { resolve = done; });
    const replacement = f.client.request({ kind: "replace", version: start?.snapshot.version ?? 0,
      start: 0, end: 4, original: "work", replacement: "wrok" });
    await Promise.resolve();
    f.client.destroy();
    resolve(await original!());
    expect(await replacement).toBeNull();
    expect(f.command).not.toHaveBeenCalled();
  });


});

function run(text: string, visible = true): DocsRun {
  return { text, font: "16px Arial", visible, rect: { left: 10, top: 20, width: text.length * 10, height: 20 } };
}
describe("Google Docs word geometry", () => {
  it("disambiguates repeated runs by document order and skips ambiguous virtualized fragments", () => {
    expect(mapDocsRuns("work work", [run("work")])).toEqual([]);
    expect(mapDocsRuns("work work", [run("work"), run("work")]).map(({ start }) => start)).toEqual([0, 5]);
    expect(mapDocsRuns("first work last\nwork", [run("first "), run("work"), run(" last")]).map(({ start }) => start)).toEqual([0, 6, 10]);
    expect(mapDocsRuns("a\u00a0work", [run("a work")])[0]?.start).toBe(0);
  });
  it("measures split formatted words using run fonts and actual scaled bounds", () => {
    const runs = mapDocsRuns("work", [{ ...run("wo"), rect: { left: 20, top: 20, width: 40, height: 20 } },
      { ...run("rk"), rect: { left: 60, top: 20, width: 20, height: 20 } }]);
    const issues = docsIssues([{ start: 0, end: 4, original: "work", candidates: ["wrok"] }], runs, (_font, text) => text.length * 10);
    expect(issues[0]?.rects).toEqual([{ left: 20, top: 20, width: 40, height: 20 }, { left: 60, top: 20, width: 20, height: 20 }]);
    expect(docsIssues(issues.map(({ opportunity }) => opportunity), runs.slice(0, 1), (_font, text) => text.length)).toEqual([]);
  });
  it("does not underline invisible runs or incomplete ranges", () => {
    const opportunities = [{ start: 0, end: 4, original: "work", candidates: ["wrok"] }];
    expect(docsIssues(opportunities, mapDocsRuns("work", [run("work", false)]), (_font, text) => text.length)).toEqual([]);
    expect(docsIssues(opportunities, mapDocsRuns("work", [run("work")]), () => 0)).toEqual([]);
  });
});

describe("Google Docs controller", () => {
  it("loads lazily, renders suggestions, pauses for composition, and cleans up on blur/disable", async () => {
    vi.useFakeTimers();
    const f = fixture();
    vi.spyOn(f.document, "hasFocus").mockReturnValue(true);
    const editor = f.document.querySelector(".kix-appview-editor") as HTMLElement;
    const rect = f.document.querySelector("rect") as unknown as SVGRectElement;
    editor.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 500, width: 600, height: 500 } as DOMRect);
    rect.getBoundingClientRect = () => ({ left: 10, top: 20, right: 120, bottom: 40, width: 110, height: 20 } as DOMRect);
    const needsCorpus = vi.fn();
    let issues: readonly OverlayIssue[] = [];
    let callbacks!: EditorOverlayOptions;
    const destroyed = vi.fn();
    const show = vi.fn();
    const hide = vi.fn();
    const controller = new GoogleDocsController({ document: f.document, window: f.window, settings: { ...SETTINGS, intensity: 0 },
      corpus: null, onNeedsCorpus: needsCorpus, measureText: (_font, text) => text.length * 10,
      overlayFactory(options): EditorOverlayPort {
        callbacks = options;
        return { host: f.document.createElement("div"), update: (layout) => { issues = layout.issues; },
          hitTest: (x) => x < 80 ? issues[0] ?? null : null, showSuggestion: show, hideSuggestion: hide, isSuggestionOpen: () => false,
          containsEvent: () => false, containsFocus: () => false, destroy: destroyed };
      },
    });
    cleanup.push(() => controller.destroy());
    controller.start();
    expect(needsCorpus).not.toHaveBeenCalled();
    f.inputDocument.body.focus();
    await vi.advanceTimersByTimeAsync(300);
    expect(needsCorpus).toHaveBeenCalledOnce();
    controller.setCorpus({ work: [1, "wrok", 1] });
    expect(issues[0]?.opportunity.original).toBe("work");
    const initialIssues = issues;
    controller.updateSettings(SETTINGS);
    expect(issues).toBe(initialIssues);
    controller.updateSettings({ ...SETTINGS, writingIntensity: 0 });
    expect(controller.getOpportunities()).toHaveLength(0);
    const pausedReads = f.getText.mock.calls.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(f.getText).toHaveBeenCalledTimes(pausedReads);
    controller.updateSettings({ ...SETTINGS, intensity: 0 });
    await vi.advanceTimersByTimeAsync(300);
    expect(issues[0]?.opportunity.original).toBe("work");
    expect(f.setSelection).not.toHaveBeenCalled();
    editor.dispatchEvent(new f.dom.window.MouseEvent("pointermove", { bubbles: true, clientX: 20, clientY: 25, buttons: 0 }));
    await vi.advanceTimersByTimeAsync(249);
    expect(show).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ id: "docs-0-4" }), undefined, false);
    expect(f.document.activeElement?.tagName).toBe("IFRAME");
    expect(f.setSelection).not.toHaveBeenCalled();
    const hides = hide.mock.calls.length;
    editor.dispatchEvent(new f.dom.window.MouseEvent("pointermove", { bubbles: true, clientX: 300, clientY: 25, buttons: 0 }));
    await vi.advanceTimersByTimeAsync(250);
    expect(hide.mock.calls.length).toBeGreaterThan(hides);
    f.inputDocument.body.dispatchEvent(new f.dom.window.CompositionEvent("compositionstart", { bubbles: true }));
    expect(issues).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(500);
    f.inputDocument.body.dispatchEvent(new f.dom.window.CompositionEvent("compositionend", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    expect(issues).toHaveLength(1);
    callbacks.onChoose(issues[0] as OverlayIssue, "wrok");
    await vi.advanceTimersByTimeAsync(20);
    expect(f.raw).toBe("\u0003wrok people\n");
    (f.document.querySelector("#outside") as HTMLElement).focus();
    await vi.advanceTimersByTimeAsync(300);
    expect(destroyed).toHaveBeenCalled();
    const reads = f.getText.mock.calls.length;
    controller.updateSettings({ ...SETTINGS, writingSuggestions: false });
    f.inputDocument.body.focus();
    await vi.advanceTimersByTimeAsync(500);
    expect(f.getText).toHaveBeenCalledTimes(reads);
    expect(controller.getOpportunities()).toEqual([]);
  });

  it("keeps Docs document surfaces out of automatic webpage transformations", async () => {
    const f = fixture();
    const controller = new DomController({ document: f.document, window: f.window, settings: SETTINGS,
      corpus: { work: [1, "wrok", 1], people: [1, "poeple", 1] } });
    cleanup.push(() => controller.destroy());
    controller.start();
    await controller.whenIdle();
    expect(f.document.querySelector(".kix-appview-editor span")?.textContent).toBe("work people");
  });
});
