import { describe, expect, it, vi } from "vitest";
import type { Language } from "../src/shared/languages.ts";
import type { CompactCorpus } from "../src/shared/types.ts";

import { bootstrap, detectPageSupport } from "../src/content/bootstrap.ts";
import { messages } from "../src/shared/types.ts";
import type { ActionStateReport, LegacyCorpus, Settings } from "../src/shared/types.ts";
import { createDom, settleMutations } from "./helpers/dom.ts";

const CORPUS: LegacyCorpus = [["work", 1, [["wrok", 1]]]];
const settings: Settings = {
  schemaVersion: 4, languages: ["en"],
  enabled: true,
  intensity: 100,
  writingIntensity: 100,
  excludedHosts: [],
  writingSuggestions: false,
};

function eventChannel<T>() {
  const listeners = new Set<T>();
  return {
    listeners,
    addListener(listener: T) { listeners.add(listener); },
    removeListener(listener: T) { listeners.delete(listener); },
  };
}

function chromeMock() {
  return {
    runtime: {
      onMessage: eventChannel<Function>(),
      sendMessage: vi.fn(async (_message: unknown) => undefined),
    },
    storage: { onChanged: eventChannel<Function>() },
  };
}

function reportedActionStates(mock: ReturnType<typeof chromeMock>): string[] {
  return mock.runtime.sendMessage.mock.calls.map(([message]) => (message as ActionStateReport).state);
}

function sendMessage(mock: ReturnType<typeof chromeMock>, type: string): Promise<unknown> {
  const listener = [...mock.runtime.onMessage.listeners][0] as (
    message: { type: string }, sender: unknown, response: (state: unknown) => void,
  ) => boolean;
  return new Promise((resolve) => { listener({ type }, {}, resolve); });
}

describe("content bootstrap", () => {
  it("restores disabled languages and ignores an old dictionary load finishing late", async () => {
    const dom = createDom("<p>work bibliothèque aplicación</p>");
    const mock = chromeMock();
    const pending = new Map<string, (corpus: CompactCorpus) => void>();
    const loader = vi.fn((languages: readonly Language[]) => new Promise<CompactCorpus>((resolve) => {
      pending.set(languages.join(","), resolve);
    }));
    const runtime = await bootstrap({ window: dom.window as unknown as Window, document: dom.window.document,
      chrome: mock as never, settings, corpusLoader: loader, rng: () => 0, MutationObserver: dom.window.MutationObserver });
    const change = [...mock.storage.onChanged.listeners][0] as Function;
    const french = { ...settings, languages: ["fr"] };
    change({ settings: { oldValue: settings, newValue: french } }, "local");
    await settleMutations();
    pending.get("fr")?.({ bibliothèque: [1, "bibliotèque", 1] });
    await settleMutations();
    await runtime.controller?.whenIdle();
    expect(dom.window.document.body.textContent).toBe("work bibliotèque aplicación");
    pending.get("en")?.({ work: [1, "wrok", 1] });
    await settleMutations();
    expect(dom.window.document.body.textContent).toBe("work bibliotèque aplicación");
    const spanish = { ...settings, languages: ["es"] };
    change({ settings: { oldValue: french, newValue: spanish } }, "local");
    await settleMutations();
    expect(dom.window.document.body.textContent).toBe("work bibliothèque aplicación");
    pending.get("es")?.({ aplicación: [1, "aplicacoin", 1] });
    await settleMutations();
    await runtime.controller?.whenIdle();
    expect(dom.window.document.body.textContent).toBe("work bibliothèque aplicacoin");
    change({ settings: { oldValue: spanish, newValue: { ...settings, languages: [] } } }, "local");
    await settleMutations();
    expect(dom.window.document.body.textContent).toBe("work bibliothèque aplicación");
    expect(runtime.getPageState()).toMatchObject({ status: "inactive", reason: "no-languages" });
    expect(loader).toHaveBeenCalledTimes(3);
    runtime.destroy(); dom.window.close();
  });

  it("defers corpus loading while inactive and honors restore during loading", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    let resolveCorpus: ((value: { work: readonly [number, string, number] }) => void) | undefined;
    const corpusLoader = vi.fn(() => new Promise<{ work: readonly [number, string, number] }>((resolve) => {
      resolveCorpus = resolve;
    }));
    const disabled = { ...settings, enabled: false, writingSuggestions: true };
    const runtime = await bootstrap({
      window: dom.window as unknown as Window, document: dom.window.document, chrome: mock as never,
      settings: disabled, corpusLoader, rng: () => 0, MutationObserver: dom.window.MutationObserver,
    });
    expect(corpusLoader).not.toHaveBeenCalled();
    const listener = [...mock.storage.onChanged.listeners][0] as Function;
    listener({ settings: { oldValue: disabled, newValue: settings } }, "local");
    await settleMutations();
    expect(corpusLoader).toHaveBeenCalledOnce();
    expect(runtime.getPageState().status).toBe("initializing");
    expect(await sendMessage(mock, messages.RESTORE_PAGE)).toMatchObject({ status: "restored" });
    resolveCorpus?.({ work: [1, "wrok", 1] });
    await settleMutations();
    expect(dom.window.document.body.textContent).toBe("work");
    expect(runtime.getPageState().status).toBe("restored");
    expect(await sendMessage(mock, messages.REAPPLY_PAGE)).toMatchObject({ status: "initializing" });
    await runtime.controller?.whenIdle();
    expect(dom.window.document.body.textContent).toBe("wrok");
    expect(reportedActionStates(mock)).toEqual(["inactive", "active", "inactive", "active"]);
    runtime.destroy();
    dom.window.close();
  });

  it("exposes state and handles restore/reapply", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    const runtime = await bootstrap({
      window: dom.window as unknown as Window,
      document: dom.window.document,
      chrome: mock as never,
      settings,
      corpus: CORPUS,
      rng: () => 0,
      MutationObserver: dom.window.MutationObserver,
    });
    await runtime.controller?.whenIdle();
    expect(dom.window.document.body.textContent).toBe("wrok");
    expect(await sendMessage(mock, messages.GET_PAGE_STATE)).toMatchObject({ status: "active", ready: true, replacementCount: 1 });
    expect(await sendMessage(mock, messages.RESTORE_PAGE)).toMatchObject({ status: "restored" });
    expect(dom.window.document.body.textContent).toBe("work");
    expect(await sendMessage(mock, messages.REAPPLY_PAGE)).toMatchObject({ status: "initializing" });
    await runtime.controller?.whenIdle();
    expect(reportedActionStates(mock)).toEqual(["active", "inactive", "active"]);
    runtime.destroy();
    expect(mock.runtime.onMessage.listeners.size).toBe(0);
    expect(dom.window.document.body.textContent).toBe("work");
    dom.window.close();
  });

  it("responds with initializing before storage and scanning finish", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    let resolveGet: ((value: Record<string, unknown>) => void) | undefined;
    const area = {
      get: () => new Promise<Record<string, unknown>>((resolve) => { resolveGet = resolve; }),
      set: async () => undefined,
    } as unknown as Pick<chrome.storage.StorageArea, "get" | "set">;
    const pending = bootstrap({
      window: dom.window as unknown as Window,
      document: dom.window.document,
      chrome: mock as never,
      storageArea: area,
      corpus: CORPUS,
      MutationObserver: dom.window.MutationObserver,
    });
    await expect(sendMessage(mock, messages.GET_PAGE_STATE)).resolves.toMatchObject({ status: "initializing", ready: false });
    expect(reportedActionStates(mock)).toEqual([]);
    resolveGet?.({ settings });
    const runtime = await pending;
    expect(reportedActionStates(mock)).toEqual(["active"]);
    runtime.destroy();
    dom.window.close();
  });

  it("acknowledges page actions before storage hydration and applies the latest action", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    let resolveGet: ((value: Record<string, unknown>) => void) | undefined;
    const area = {
      get: () => new Promise<Record<string, unknown>>((resolve) => { resolveGet = resolve; }),
      set: async () => undefined,
    } as unknown as Pick<chrome.storage.StorageArea, "get" | "set">;
    const pending = bootstrap({
      window: dom.window as unknown as Window,
      document: dom.window.document,
      chrome: mock as never,
      storageArea: area,
      corpus: CORPUS,
      rng: () => 0,
      MutationObserver: dom.window.MutationObserver,
    });

    await expect(sendMessage(mock, messages.RESTORE_PAGE)).resolves.toMatchObject({
      status: "restored", ready: true, reason: "manual-restore",
    });
    await expect(sendMessage(mock, messages.GET_PAGE_STATE)).resolves.toMatchObject({ status: "restored" });
    await expect(sendMessage(mock, messages.REAPPLY_PAGE)).resolves.toMatchObject({
      status: "initializing", ready: false,
    });

    resolveGet?.({ settings });
    const runtime = await pending;
    await runtime.controller?.whenIdle();
    expect(dom.window.document.body.textContent).toBe("wrok");
    expect(runtime.getPageState()).toMatchObject({ status: "active", replacementCount: 1 });
    runtime.destroy();
    dom.window.close();
  });

  it("keeps an early restore paused when initialization eventually completes", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    let resolveGet: ((value: Record<string, unknown>) => void) | undefined;
    const area = {
      get: () => new Promise<Record<string, unknown>>((resolve) => { resolveGet = resolve; }),
      set: async () => undefined,
    } as unknown as Pick<chrome.storage.StorageArea, "get" | "set">;
    const pending = bootstrap({
      window: dom.window as unknown as Window,
      document: dom.window.document,
      chrome: mock as never,
      storageArea: area,
      corpus: CORPUS,
      rng: () => 0,
      MutationObserver: dom.window.MutationObserver,
    });

    await expect(sendMessage(mock, messages.RESTORE_PAGE)).resolves.toMatchObject({ status: "restored" });
    resolveGet?.({ settings });
    const runtime = await pending;
    await runtime.controller?.whenIdle();
    expect(dom.window.document.body.textContent).toBe("work");
    expect(runtime.getPageState()).toMatchObject({ status: "restored", reason: "manual-restore" });
    runtime.destroy();
    dom.window.close();
  });

  it("applies relevant live setting changes", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    const runtime = await bootstrap({
      window: dom.window as unknown as Window, document: dom.window.document, chrome: mock as never,
      settings, corpus: CORPUS, rng: () => 0, MutationObserver: dom.window.MutationObserver,
    });
    const listener = [...mock.storage.onChanged.listeners][0] as Function;
    listener({ settings: { oldValue: settings, newValue: { ...settings, enabled: false } } }, "local");
    await settleMutations();
    expect(dom.window.document.body.textContent).toBe("work");
    expect(runtime.getPageState().status).toBe("inactive");
    expect(reportedActionStates(mock)).toEqual(["active", "inactive"]);
    runtime.destroy();
    dom.window.close();
  });

  it("deduplicates unchanged visual state reports", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    const runtime = await bootstrap({
      window: dom.window as unknown as Window, document: dom.window.document, chrome: mock as never,
      settings, corpus: CORPUS, rng: () => 0, MutationObserver: dom.window.MutationObserver,
    });
    const listener = [...mock.storage.onChanged.listeners][0] as Function;
    listener({ settings: {
      oldValue: settings,
      newValue: { ...settings, writingSuggestions: true },
    } }, "local");
    await settleMutations();

    expect(reportedActionStates(mock)).toEqual(["active"]);
    runtime.destroy();
    dom.window.close();
  });

  it("reports corpus failure as inactive", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    const runtime = await bootstrap({
      window: dom.window as unknown as Window, document: dom.window.document, chrome: mock as never,
      settings, corpusLoader: async () => { throw new Error("missing corpus"); },
      MutationObserver: dom.window.MutationObserver,
    });
    await settleMutations();

    expect(runtime.getPageState()).toMatchObject({ status: "inactive", reason: "corpus-unavailable" });
    expect(reportedActionStates(mock)).toEqual(["active", "inactive"]);
    runtime.destroy();
    dom.window.close();
  });

  it("force-resynchronizes the current state on pageshow and stops after destroy", async () => {
    const dom = createDom("<p>work</p>");
    const mock = chromeMock();
    const runtime = await bootstrap({
      window: dom.window as unknown as Window, document: dom.window.document, chrome: mock as never,
      settings, corpus: CORPUS, rng: () => 0, MutationObserver: dom.window.MutationObserver,
    });
    mock.runtime.sendMessage.mockClear();

    dom.window.dispatchEvent(new dom.window.Event("pageshow"));
    dom.window.dispatchEvent(new dom.window.Event("pageshow"));
    expect(reportedActionStates(mock)).toEqual(["active", "active"]);

    runtime.destroy();
    dom.window.dispatchEvent(new dom.window.Event("pageshow"));
    expect(reportedActionStates(mock)).toEqual(["active", "active"]);
    dom.window.close();
  });

  it("shares the corpus with enabled editor suggestions without coupling them to page restore", async () => {
    const dom = createDom("<p>work</p><input value='work '>");
    const mock = chromeMock();
    const suggestionSettings = { ...settings, writingSuggestions: true };
    const runtime = await bootstrap({
      window: dom.window as unknown as Window,
      document: dom.window.document,
      chrome: mock as never,
      settings: suggestionSettings,
      corpus: CORPUS,
      rng: () => 0,
      MutationObserver: dom.window.MutationObserver,
      editable: {
        debounceMs: 0,
        overlayFactory: () => ({
          host: dom.window.document.createElement("div"),
          update() { /* geometry is covered by EditableController tests */ },
          hitTest() { return null; },
          showSuggestion() { /* interaction is covered by EditableController tests */ },
          hideSuggestion() { /* interaction is covered by EditableController tests */ },
          isSuggestionOpen() { return false; },
          containsEvent() { return false; },
          containsFocus() { return false; },
          destroy() { /* no mounted overlay in this bootstrap integration test */ },
        }),
      },
    });
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    await runtime.editableController?.whenIdle();
    expect(runtime.editableController?.getOpportunities()).toMatchObject([{ original: "work" }]);

    await sendMessage(mock, messages.RESTORE_PAGE);
    expect(input.value).toBe("work ");
    expect(runtime.editableController?.getActiveEditor()).toBe(input);

    const listener = [...mock.storage.onChanged.listeners][0] as Function;
    listener({ settings: {
      oldValue: suggestionSettings,
      newValue: { ...suggestionSettings, writingSuggestions: false },
    } }, "local");
    await settleMutations();
    expect(runtime.editableController?.getActiveEditor()).toBeNull();
    runtime.destroy();
    dom.window.close();
  });

  it("rejects unsupported protocols, PDFs, and subframes", () => {
    const fileDom = createDom("<p>work</p>", { url: "file:///tmp/page.html" });
    expect(detectPageSupport(fileDom.window as unknown as Window, fileDom.window.document)).toMatchObject({
      status: "unsupported", reason: "unsupported-protocol",
    });
    const dom = createDom();
    Object.defineProperty(dom.window.document, "contentType", { configurable: true, value: "application/pdf" });
    expect(detectPageSupport(dom.window as unknown as Window, dom.window.document)).toMatchObject({ reason: "pdf" });
    const subframe = { top: {}, location: dom.window.location } as unknown as Window;
    expect(detectPageSupport(subframe, dom.window.document)).toMatchObject({ reason: "subframe" });
    fileDom.window.close();
    dom.window.close();
  });

  it("reports unsupported documents as neutral", async () => {
    const dom = createDom("<p>work</p>", { url: "file:///tmp/page.html" });
    const mock = chromeMock();
    const runtime = await bootstrap({
      window: dom.window as unknown as Window,
      document: dom.window.document,
      chrome: mock as never,
      settings,
      corpus: CORPUS,
      MutationObserver: dom.window.MutationObserver,
    });
    expect(runtime.controller).toBeNull();
    expect(reportedActionStates(mock)).toEqual(["neutral"]);
    runtime.destroy();
    dom.window.close();
  });
});
