import { extensionApi, sendRuntimeMessage } from "../shared/browser.ts";
import { languagesEqual } from "../shared/languages.ts";
import type { Language } from "../shared/languages.ts";
import {
  canonicalizeHost,
  DEFAULT_SETTINGS,
  isRelevantSettingsChange,
  loadSettings,
  normalizeSettings,
  SETTINGS_KEY,
} from "../shared/settings.ts";
import { isPageMessage, messages, pageStateToActionVisualState } from "../shared/types.ts";
import type {
  ActionStateReport,
  ActionVisualState,
  CompactCorpus,
  CorpusIndex,
  LegacyCorpus,
  PageState,
  Settings,
} from "../shared/types.ts";
import { createLanguageCorpusLoader } from "./corpus-loader.ts";
import { DomController } from "./dom-controller.ts";
import type { DomControllerOptions } from "./dom-controller.ts";
import { EditableController } from "./editable-controller.ts";
import type { EditableControllerOptions } from "./editable-controller.ts";
import { GoogleDocsController } from "./google-docs-controller.ts";
import { isGoogleDocs } from "./google-docs-protocol.ts";

interface ChromeApi {
  runtime?: Pick<typeof chrome.runtime, "onMessage">
    & { sendMessage?: (message: unknown) => Promise<unknown> };
  storage?: {
    onChanged: typeof chrome.storage.onChanged;
  };
}

export interface BootstrapOptions {
  window?: Window;
  document?: Document;
  chrome?: ChromeApi;
  settings?: Settings;
  storageArea?: Pick<chrome.storage.StorageArea, "get" | "set">;
  corpus?: CompactCorpus | CorpusIndex | LegacyCorpus;
  corpusLoader?: (languages: readonly Language[]) => Promise<CompactCorpus>;
  rng?: () => number;
  schedule?: DomControllerOptions["schedule"];
  MutationObserver?: typeof MutationObserver;
  editable?: Omit<Partial<EditableControllerOptions>,
    "document" | "window" | "hostname" | "settings" | "corpus" | "onNeedsCorpus">;
}

export interface ContentRuntime {
  controller: DomController | null;
  editableController: EditableController | null;
  googleDocsController: GoogleDocsController | null;
  getPageState(): PageState;
  destroy(): void;
}

export function detectPageSupport(windowObject: Window, documentObject: Document): PageState {
  let isTopFrame = false;
  try {
    isTopFrame = windowObject.top === windowObject;
  } catch {
    isTopFrame = false;
  }
  if (!isTopFrame) return unsupported("subframe");
  const location = windowObject.location ?? documentObject.location;
  if (location.protocol !== "http:" && location.protocol !== "https:") return unsupported("unsupported-protocol");
  const hostname = canonicalizeHost(location.hostname);
  const contentType = (documentObject.contentType ?? "").split(";", 1)[0]?.trim().toLowerCase();
  if (contentType === "application/pdf") return unsupported("pdf", hostname);
  if (!documentObject.body) return unsupported("missing-body", hostname);
  return {
    supported: true,
    hostname,
    status: "initializing",
    ready: false,
    replacementCount: 0,
  };
}

function unsupported(reason: string, hostname: string | null = null): PageState {
  return { supported: false, hostname, status: "unsupported", ready: true, replacementCount: 0, reason };
}

export function bootstrap(options: BootstrapOptions = {}): Promise<ContentRuntime> {
  const windowObject = options.window ?? globalThis.window;
  const documentObject = options.document ?? windowObject.document;
  const chromeApi: ChromeApi = options.chrome ?? {
    runtime: { onMessage: extensionApi().runtime.onMessage, sendMessage: sendRuntimeMessage },
    storage: extensionApi().storage,
  };
  const support = detectPageSupport(windowObject, documentObject);
  let controller: DomController | null = null;
  let editableController: EditableController | null = null;
  let googleDocsController: GoogleDocsController | null = null;
  let destroyed = false;
  let settingsResolved = false;
  let pendingPageAction: "restore" | "reapply" | null = null;
  let corpusPromise: Promise<CompactCorpus> | null = null;
  const loadCorpus = options.corpusLoader ?? createLanguageCorpusLoader();
  let currentSettings = normalizeSettings(options.settings);
  let corpusGeneration = 0;
  let switchingLanguages = false;
  let lastReportedActionState: ActionVisualState | null = null;
  let resolveReady: (controller: DomController | null) => void = () => undefined;
  const controllerReady = new Promise<DomController | null>((resolve) => { resolveReady = resolve; });

  const currentState = (): PageState => {
    if (controller) return { ...controller.getPageState(),
      ...(googleDocsController ? { writingSupport: googleDocsController.getStatus() } : {}) };
    if (support.supported && pendingPageAction === "restore") {
      return {
        ...support,
        status: "restored",
        ready: true,
        reason: "manual-restore",
      };
    }
    return support;
  };
  const currentActionState = (): ActionVisualState => {
    if (!support.supported) return "neutral";
    if (!settingsResolved) return pendingPageAction === "restore" ? "inactive" : "neutral";
    return pageStateToActionVisualState(currentState());
  };
  const reportActionState = (force = false): void => {
    if (destroyed) return;
    const state = currentActionState();
    if (!force && state === lastReportedActionState) return;
    lastReportedActionState = state;
    const runtime = chromeApi.runtime;
    if (!runtime?.sendMessage) return;
    const report: ActionStateReport = { type: messages.REPORT_ACTION_STATE, state };
    try {
      void runtime.sendMessage(report).catch(() => undefined);
    } catch {
      // A report is advisory; page behavior must not depend on the worker.
    }
  };
  const ensureCorpus = (): void => {
    if (switchingLanguages || corpusPromise || currentSettings.languages.length === 0
      || (!controller?.needsCorpus() && !editableController?.needsCorpus() && !googleDocsController?.needsCorpus()) || destroyed) return;
    const generation = corpusGeneration;
    corpusPromise = loadCorpus(currentSettings.languages);
    void corpusPromise.then((corpus) => {
      if (!destroyed && generation === corpusGeneration) {
        corpusPromise = null;
        controller?.setCorpus(corpus);
        editableController?.setCorpus(corpus);
        googleDocsController?.setCorpus(corpus);
        reportActionState();
      }
    }, () => {
      if (generation !== corpusGeneration || destroyed) return;
      corpusPromise = null;
      if (!destroyed) {
        controller?.markCorpusUnavailable();
        reportActionState();
      }
    });
  };
  const messageListener = (
    message: unknown,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: PageState) => void,
  ): boolean => {
    if (!isPageMessage(message)) return false;
    if (message.type === messages.GET_PAGE_STATE) {
      sendResponse(currentState());
      return false;
    }
    if (controller) {
      const state = message.type === messages.RESTORE_PAGE ? controller.restore() : controller.reapply();
      if (message.type === messages.REAPPLY_PAGE) ensureCorpus();
      reportActionState();
      sendResponse(state);
      return false;
    }
    pendingPageAction = message.type === messages.RESTORE_PAGE ? "restore" : "reapply";
    reportActionState();
    sendResponse(currentState());
    return false;
  };

  const storageListener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (!isRelevantSettingsChange(changes, areaName)) return;
    const next = normalizeSettings(changes[SETTINGS_KEY]?.newValue);
    void controllerReady.then((readyController) => {
      if (!destroyed) {
        switchingLanguages = !languagesEqual(currentSettings.languages, next.languages);
        currentSettings = next;
        if (switchingLanguages) {
          corpusGeneration += 1;
          corpusPromise = null;
          readyController?.clearCorpus();
          editableController?.clearCorpus();
          googleDocsController?.clearCorpus();
        }
        readyController?.updateSettings(next);
        editableController?.updateSettings(next);
        googleDocsController?.updateSettings(next);
        switchingLanguages = false;
        ensureCorpus();
        reportActionState();
      }
    });
  };
  const pageshowListener = (): void => reportActionState(true);

  chromeApi.runtime?.onMessage.addListener(messageListener);
  chromeApi.storage?.onChanged.addListener(storageListener);
  windowObject.addEventListener("pageshow", pageshowListener);
  if (!support.supported) reportActionState(true);

  return (async (): Promise<ContentRuntime> => {
    if (support.supported) {
      let initialSettings = options.settings;
      if (!initialSettings) {
        try {
          initialSettings = await loadSettings(options.storageArea);
        } catch {
          initialSettings = normalizeSettings(DEFAULT_SETTINGS);
        }
      }
      if (!destroyed) {
        currentSettings = normalizeSettings(initialSettings);
        controller = new DomController({
          document: documentObject,
          window: windowObject,
          hostname: support.hostname ?? "",
          settings: initialSettings,
          corpus: options.corpus ?? null,
          ...(options.rng ? { rng: options.rng } : {}),
          ...(options.schedule ? { schedule: options.schedule } : {}),
          ...(options.MutationObserver ? { MutationObserver: options.MutationObserver } : {}),
        });
        editableController = new EditableController({
          ...options.editable,
          document: documentObject,
          window: windowObject,
          hostname: support.hostname ?? "",
          settings: initialSettings,
          corpus: options.corpus ?? null,
          onNeedsCorpus: ensureCorpus,
          ...(options.MutationObserver ? { MutationObserver: options.MutationObserver } : {}),
        });
        if (isGoogleDocs(documentObject)) {
          googleDocsController = new GoogleDocsController({
            document: documentObject, window: windowObject, settings: initialSettings,
            corpus: options.corpus ?? null, onNeedsCorpus: ensureCorpus,
            ...(options.editable?.stylesheetUrl === undefined ? {} : { stylesheetUrl: options.editable.stylesheetUrl }),
          });
        }
        controller.start();
        editableController.start();
        googleDocsController?.start();
        if (pendingPageAction === "restore") controller.restore();
        else if (pendingPageAction === "reapply") controller.reapply();
        pendingPageAction = null;
        settingsResolved = true;
        ensureCorpus();
        reportActionState();
      }
    }
    resolveReady(controller);
    return {
      get controller() { return controller; },
      get editableController() { return editableController; },
      get googleDocsController() { return googleDocsController; },
      getPageState: currentState,
      destroy(): void {
        if (destroyed) return;
        destroyed = true;
        controller?.destroy();
        editableController?.destroy();
        googleDocsController?.destroy();
        chromeApi.runtime?.onMessage.removeListener(messageListener);
        chromeApi.storage?.onChanged.removeListener(storageListener);
        windowObject.removeEventListener("pageshow", pageshowListener);
      },
    };
  })();
}
