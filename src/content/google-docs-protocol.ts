/** The only messages exchanged with the unprivileged Google Docs page world. */
export const DOCS_REQUEST_EVENT = "typoly:docs:request";
export const DOCS_RESPONSE_EVENT = "typoly:docs:response";
export const DOCS_PROTOCOL = "typoly-docs/1";
export const DOCS_EDITOR_SELECTOR = ".kix-appview-editor";
export const DOCS_IFRAME_SELECTOR = ".docs-texteventtarget-iframe";
export const DOCS_MAX_TEXT = 2_000_000;
export const DOCS_REQUEST_TIMEOUT = 2_000;

export type DocsStatus = "initializing" | "available" | "unavailable" | "read-only";
export interface DocsSelection { start: number; end: number }
export interface DocsSnapshot {
  status: DocsStatus;
  version: number;
  text: string;
  selection: DocsSelection | null;
}
export type DocsRequest =
  | { kind: "start" }
  | { kind: "snapshot" }
  | { kind: "stop" }
  | { kind: "select"; version: number; selection: DocsSelection }
  | { kind: "replace"; version: number; start: number; end: number; original: string; replacement: string };
export interface DocsRequestMessage {
  protocol: typeof DOCS_PROTOCOL;
  session: string;
  id: number;
  expires: number;
  request: DocsRequest;
}
export interface DocsResponseMessage {
  protocol: typeof DOCS_PROTOCOL;
  session: string;
  id: number;
  snapshot: DocsSnapshot;
  applied: boolean;
}

export function isGoogleDocs(document: Document): boolean {
  return document.location.hostname === "docs.google.com"
    && document.location.protocol === "https:"
    && /^\/document\/(?:u\/\d+\/)?d\//u.test(document.location.pathname);
}

/** JS string offsets are UTF-16, as are the Docs selection API and our analyzer. */
export function docsText(raw: string): { text: string; rawStart: number } {
  const rawStart = raw.startsWith("\u0003") ? 1 : 0;
  const end = raw.endsWith("\n") ? Math.max(rawStart, raw.length - 1) : raw.length;
  return { text: raw.slice(rawStart, end), rawStart };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function offset(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= DOCS_MAX_TEXT;
}
export function isDocsSelection(value: unknown): value is DocsSelection {
  return record(value) && offset(value.start) && offset(value.end);
}
function parse(value: unknown): unknown {
  if (typeof value !== "string" || value.length > DOCS_MAX_TEXT * 6 + 4096) return null;
  try { return JSON.parse(value); } catch { return null; }
}
export function parseDocsRequest(detail: unknown): DocsRequestMessage | null {
  const value = parse(detail);
  if (!record(value) || value.protocol !== DOCS_PROTOCOL || typeof value.session !== "string"
    || value.session.length > 100 || !offset(value.id) || typeof value.expires !== "number"
    || !Number.isSafeInteger(value.expires) || !record(value.request)) return null;
  const request = value.request;
  if (request.kind === "start" || request.kind === "snapshot" || request.kind === "stop") {
    return value as unknown as DocsRequestMessage;
  }
  if (!offset(request.version)) return null;
  if (request.kind === "select" && isDocsSelection(request.selection)) return value as unknown as DocsRequestMessage;
  if (request.kind !== "replace" || !offset(request.start) || !offset(request.end) || request.start >= request.end
    || typeof request.original !== "string" || typeof request.replacement !== "string"
    || request.original.length > 100 || request.replacement.length > 100
    || !/^(?:\p{Script=Latin}\p{M}*)+$/u.test(request.original)
    || !/^(?:\p{Script=Latin}\p{M}*)+$/u.test(request.replacement)
    || request.end - request.start !== request.original.length) return null;
  return value as unknown as DocsRequestMessage;
}
export function parseDocsResponse(detail: unknown): DocsResponseMessage | null {
  const value = parse(detail);
  if (!record(value) || value.protocol !== DOCS_PROTOCOL || typeof value.session !== "string"
    || !offset(value.id) || typeof value.applied !== "boolean" || !record(value.snapshot)) return null;
  const snapshot = value.snapshot;
  if (!["initializing", "available", "unavailable", "read-only"].includes(String(snapshot.status))
    || !offset(snapshot.version) || typeof snapshot.text !== "string" || snapshot.text.length > DOCS_MAX_TEXT
    || (snapshot.selection !== null && (!isDocsSelection(snapshot.selection)
      || snapshot.selection.start > snapshot.text.length || snapshot.selection.end > snapshot.text.length))) return null;
  return value as unknown as DocsResponseMessage;
}

export function docsInput(document: Document): HTMLElement | null {
  try {
    const frame = document.querySelector<HTMLIFrameElement>(DOCS_IFRAME_SELECTOR);
    const inner = frame?.contentDocument;
    const target = inner?.activeElement;
    const editable = target?.closest<HTMLElement>('[contenteditable="true"], [contenteditable="plaintext-only"]')
      ?? inner?.querySelector<HTMLElement>('[contenteditable="true"], [contenteditable="plaintext-only"]');
    if (!editable || editable.closest('[aria-readonly="true"], [inert], [hidden]')) return null;
    return editable;
  } catch { return null; }
}
