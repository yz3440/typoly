import {
  DOCS_MAX_TEXT, DOCS_PROTOCOL, DOCS_REQUEST_EVENT, DOCS_REQUEST_TIMEOUT, DOCS_RESPONSE_EVENT,
  docsInput, docsText, isGoogleDocs, parseDocsRequest,
} from "./google-docs-protocol.ts";
import type { DocsRequestMessage, DocsSelection, DocsSnapshot } from "./google-docs-protocol.ts";

interface AnnotatedText {
  getText(): string;
  getSelection?(): unknown[];
  setSelection?(start: number, end: number): void;
}
export interface DocsWindow extends Window {
  _docs_annotate_canvas_by_ext?: unknown;
  _docs_annotate_getAnnotatedText?: () => AnnotatedText | Promise<AnnotatedText>;
  CustomEvent: typeof CustomEvent;
  DataTransfer: typeof DataTransfer;
  ClipboardEvent: typeof ClipboardEvent;
}

function selectionOf(annotated: AnnotatedText): DocsSelection | null {
  const value = annotated.getSelection?.()?.[0];
  if (!value || typeof value !== "object") return null;
  const selection = value as Record<string, unknown>;
  for (const [startKey, endKey] of [["anchor", "focus"], ["base", "extent"], ["start", "end"]] as const) {
    const start = selection[startKey];
    const end = selection[endKey];
    if (typeof start === "number" && typeof end === "number" && Number.isSafeInteger(start)
      && Number.isSafeInteger(end) && start >= 0 && end >= 0) return { start, end };
  }
  return null;
}

/** Standalone MAIN-world bridge: no extension APIs, corpus, settings, or network. */
export function installGoogleDocsBridge(window: DocsWindow): () => void {
  const document = window.document;
  if (window.top !== window || !isGoogleDocs(document)) return () => undefined;
  // Witty Works' published compatibility marker, also used by Harper. This is
  // a Docs hook value, not Typoly's extension identity. Do not replace another
  // extension's marker. The marker and `_docs_annotate_getAnnotatedText` are
  // undocumented Docs internals, not supported Workspace APIs. Provenance:
  // https://github.com/witty-works/browser-extension/blob/main/source/assets/googleDocsSupport.js
  // https://github.com/Automattic/harper/blob/master/packages/chrome-plugin/public/google-docs-bridge.js
  window._docs_annotate_canvas_by_ext ??= "hokifickgkhplphjiodbggjmoafhignh";
  let session = "";
  let raw = "";
  let version = 0;
  let busy = false;
  let composing = false;
  let frameDocument: Document | null = null;
  let generation = 0;
  let lastId = -1;
  const empty = (status: DocsSnapshot["status"] = "unavailable"): DocsSnapshot =>
    ({ status, text: "", selection: null, version });
  const reset = (): void => { session = ""; raw = ""; version = 0; lastId = -1; generation += 1; };
  const compositionStart = (): void => { composing = true; };
  const compositionEnd = (): void => { composing = false; };
  const observeInput = (): void => {
    const next = docsInput(document)?.ownerDocument ?? null;
    if (next === frameDocument) return;
    frameDocument?.removeEventListener("compositionstart", compositionStart, true);
    frameDocument?.removeEventListener("compositionend", compositionEnd, true);
    frameDocument = next;
    composing = false;
    next?.addEventListener("compositionstart", compositionStart, true);
    next?.addEventListener("compositionend", compositionEnd, true);
  };
  const valid = (message: DocsRequestMessage, expectedGeneration: number): boolean =>
    session === message.session && generation === expectedGeneration && Date.now() <= message.expires;
  const getAnnotated = async (): Promise<AnnotatedText | null> => {
    const annotated = await window._docs_annotate_getAnnotatedText?.();
    return annotated && typeof annotated.getText === "function" ? annotated : null;
  };
  const snapshotOf = (annotated: AnnotatedText): DocsSnapshot => {
    const nextRaw = annotated.getText();
    if (typeof nextRaw !== "string" || nextRaw.length > DOCS_MAX_TEXT) return empty();
    if (raw !== nextRaw) { version += 1; raw = nextRaw; }
    const { text, rawStart } = docsText(raw);
    const rawSelection = selectionOf(annotated);
    const selection = rawSelection ? {
      start: Math.min(text.length, Math.max(0, rawSelection.start - rawStart)),
      end: Math.min(text.length, Math.max(0, rawSelection.end - rawStart)),
    } : null;
    const writable = typeof annotated.setSelection === "function" && selection !== null && docsInput(document) !== null;
    return { status: writable ? "available" : "read-only", version, text, selection };
  };
  const send = (message: DocsRequestMessage, snapshot: DocsSnapshot, applied = false): void => {
    document.dispatchEvent(new window.CustomEvent(DOCS_RESPONSE_EVENT, {
      detail: JSON.stringify({ protocol: DOCS_PROTOCOL, session: message.session, id: message.id, snapshot, applied }),
    }));
  };
  const handle = async (message: DocsRequestMessage): Promise<void> => {
    const request = message.request;
    if (request.kind === "stop") {
      if (message.session === session) { reset(); observeInputCleanup(); }
      return;
    }
    if (busy) return;
    if (request.kind === "start") { reset(); session = message.session; }
    if (message.session !== session || message.id <= lastId) return;
    lastId = message.id;
    busy = true;
    const operationGeneration = generation;
    try {
      observeInput();
      const annotated = await getAnnotated();
      if (!valid(message, operationGeneration)) return;
      if (!annotated) { send(message, empty()); return; }
      const snapshot = snapshotOf(annotated);
      if (request.kind === "start" || request.kind === "snapshot") { send(message, snapshot); return; }
      if (snapshot.status !== "available" || composing || request.version !== snapshot.version) {
        send(message, snapshot); return;
      }
      const { rawStart } = docsText(raw);
      if (request.kind === "select") {
        if (request.selection.start <= snapshot.text.length && request.selection.end <= snapshot.text.length) {
          docsInput(document)?.focus({ preventScroll: true });
          if (valid(message, operationGeneration) && annotated.getText() === raw) {
            annotated.setSelection?.(request.selection.start + rawStart, request.selection.end + rawStart);
            send(message, snapshotOf(annotated), true);
            return;
          }
        }
        send(message, snapshot); return;
      }
      if (request.kind !== "replace" || snapshot.text.slice(request.start, request.end) !== request.original) {
        send(message, snapshot); return;
      }
      const target = docsInput(document);
      if (!target || !snapshot.selection) { send(message, snapshot); return; }
      const sourceRaw = raw;
      target.focus({ preventScroll: true });
      if (!valid(message, operationGeneration) || composing || annotated.getText() !== sourceRaw
        || docsInput(document) !== target) { send(message, snapshot); return; }
      annotated.setSelection?.(request.start + rawStart, request.end + rawStart);
      const selected = selectionOf(annotated);
      if (!selected || selected.start !== request.start + rawStart || selected.end !== request.end + rawStart
        || annotated.getText() !== sourceRaw) { send(message, snapshot); return; }
      const expected = sourceRaw.slice(0, request.start + rawStart) + request.replacement
        + sourceRaw.slice(request.end + rawStart);
      let commandAccepted = false;
      try { commandAccepted = target.ownerDocument.execCommand("insertText", false, request.replacement); } catch { /* Try guarded paste. */ }
      // Never trust execCommand's return value as evidence that Docs saved an edit.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      let fresh = await getAnnotated();
      if (!valid(message, operationGeneration) || !fresh) return;
      let freshRaw = fresh.getText();
      const freshSelection = selectionOf(fresh);
      if (!commandAccepted && freshRaw === sourceRaw && !composing && docsInput(document) === target
        && freshSelection?.start === selected.start && freshSelection.end === selected.end) {
        const data = new window.DataTransfer();
        data.setData("text/plain", request.replacement);
        target.dispatchEvent(new window.ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        fresh = await getAnnotated();
        if (!valid(message, operationGeneration) || !fresh) return;
        freshRaw = fresh.getText();
      }
      const applied = freshRaw === expected;
      if (!applied && freshRaw === sourceRaw) {
        fresh.setSelection?.(snapshot.selection.start + rawStart, snapshot.selection.end + rawStart);
      }
      send(message, snapshotOf(fresh), applied);
    } catch {
      if (valid(message, operationGeneration)) send(message, empty());
    } finally { busy = false; }
  };
  const listener = (event: Event): void => {
    const message = parseDocsRequest((event as CustomEvent<unknown>).detail);
    if (!message || message.expires < Date.now() || message.expires > Date.now() + DOCS_REQUEST_TIMEOUT) return;
    void handle(message);
  };
  const observeInputCleanup = (): void => {
    frameDocument?.removeEventListener("compositionstart", compositionStart, true);
    frameDocument?.removeEventListener("compositionend", compositionEnd, true);
    frameDocument = null;
    composing = false;
  };
  const pagehide = (): void => { reset(); observeInputCleanup(); };
  document.addEventListener(DOCS_REQUEST_EVENT, listener);
  window.addEventListener("pagehide", pagehide);
  return () => {
    pagehide();
    document.removeEventListener(DOCS_REQUEST_EVENT, listener);
    window.removeEventListener("pagehide", pagehide);
  };
}

if (typeof window !== "undefined") installGoogleDocsBridge(window as DocsWindow);
