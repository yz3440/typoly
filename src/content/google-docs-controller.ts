import { findTypoOpportunities } from "../core/analyzer.ts";
import { isHostExcluded, normalizeSettings, settingsEqual } from "../shared/settings.ts";
import type { Settings } from "../shared/types.ts";
import type { EditableCorpus, EditorOverlayPort } from "./editable-controller.ts";
import { EditorOverlay } from "./editor-overlay.tsx";
import type { EditorOverlayOptions, OverlayIssue } from "./editor-overlay.tsx";
import { GoogleDocsClient } from "./google-docs-client.ts";
import { docsIssues, mapDocsRuns, readDocsRuns } from "./google-docs-layout.ts";
import type { MeasureDocsText } from "./google-docs-layout.ts";
import { DOCS_EDITOR_SELECTOR, DOCS_IFRAME_SELECTOR, docsInput, isGoogleDocs } from "./google-docs-protocol.ts";
import type { DocsSelection, DocsSnapshot, DocsStatus } from "./google-docs-protocol.ts";

export interface GoogleDocsControllerOptions {
  document: Document;
  window: Window;
  settings: unknown;
  corpus: EditableCorpus | null;
  onNeedsCorpus(): void;
  stylesheetUrl?: string;
  measureText?: MeasureDocsText;
  overlayFactory?: (options: EditorOverlayOptions) => EditorOverlayPort;
}

export class GoogleDocsController {
  private readonly document: Document;
  private readonly window: Window;
  private settings: Settings;
  private corpus: EditableCorpus | null;
  private client: GoogleDocsClient | null = null;
  private overlay: EditorOverlayPort | null = null;
  private snapshot: DocsSnapshot | null = null;
  private saved: { version: number; selection: DocsSelection } | null = null;
  private frameDocument: Document | null = null;
  private timer: number | null = null;
  private started = false;
  private reading = false;
  private applying = false;
  private composing = false;
  private generation = 0;
  private status: DocsStatus = "initializing";
  private issues: OverlayIssue[] = [];
  private suppressed = new Map<number, string>();
  private measure: MeasureDocsText | null = null;
  private firstReadAt = 0;
  private lastInputAt = 0;
  private hoverTimer: number | null = null;
  private hoverCloseTimer: number | null = null;
  private hoveredId: string | null = null;
  private hoverPreview = false;

  constructor(private readonly options: GoogleDocsControllerOptions) {
    this.document = options.document;
    this.window = options.window;
    this.settings = normalizeSettings(options.settings);
    this.corpus = options.corpus;
  }
  start(): void {
    if (this.started || this.window.top !== this.window || !isGoogleDocs(this.document)) return;
    this.started = true;
    for (const type of ["focusin", "focusout", "click", "keydown", "pointerdown", "input", "compositionstart", "compositionend"]) {
      this.document.addEventListener(type, this.onEvent, true);
    }
    this.window.addEventListener("blur", this.onWindowBlur);
    this.window.addEventListener("focus", this.onWindowFocus);
    this.window.addEventListener("pagehide", this.onPageHide);
    this.document.addEventListener("visibilitychange", this.tick);
    this.document.addEventListener("pointermove", this.onPointerMove, true);
    this.document.addEventListener("pointerleave", this.onPointerLeave);
    this.updateTimer();
  }
  getStatus(): DocsStatus {
    if (this.document.querySelector(DOCS_IFRAME_SELECTOR) && !docsInput(this.document)) return "read-only";
    return this.status;
  }
  getOpportunities(): readonly OverlayIssue["opportunity"][] { return this.issues.map(({ opportunity }) => opportunity); }
  needsCorpus(): boolean { return !!this.client && this.shouldRun() && !this.corpus; }
  setCorpus(corpus: EditableCorpus): void { this.corpus = corpus; this.render(); }
  clearCorpus(): void { this.corpus = null; this.endSession(); }
  updateSettings(settings: unknown): void {
    const next = normalizeSettings(settings);
    const writingChanged = !settingsEqual({ ...this.settings, intensity: next.intensity }, next);
    this.settings = next;
    if (!writingChanged) return;
    if (!this.shouldRun()) this.endSession();
    this.updateTimer();
    this.render();
  }
  private shouldRun(): boolean {
    return this.settings.enabled && this.settings.writingSuggestions && this.settings.writingIntensity > 0
      && this.settings.languages.length > 0
      && !isHostExcluded(this.settings, this.document.location.hostname);
  }
  private updateTimer(): void {
    if (this.timer !== null) this.window.clearInterval(this.timer);
    this.timer = null;
    if (this.started && this.shouldRun()) {
      this.timer = this.window.setInterval(this.tick, 250);
      this.tick();
    }
  }
  private focused(): boolean {
    const active = this.document.activeElement;
    if (this.document.visibilityState === "hidden" || !this.document.hasFocus()) return false;
    return this.overlay?.containsFocus() === true || !!active?.matches(DOCS_IFRAME_SELECTOR)
      || !!active?.closest(DOCS_EDITOR_SELECTOR);
  }
  private bindFrame(): void {
    let next: Document | null = null;
    try { next = this.document.querySelector<HTMLIFrameElement>(DOCS_IFRAME_SELECTOR)?.contentDocument ?? null; } catch { /* Unavailable frame. */ }
    if (next === this.frameDocument) return;
    this.unbindFrame();
    this.frameDocument = next;
    for (const type of ["focusin", "focusout", "keydown", "input", "compositionstart", "compositionend"]) {
      next?.addEventListener(type, this.onEvent, true);
    }
  }
  private unbindFrame(): void {
    for (const type of ["focusin", "focusout", "keydown", "input", "compositionstart", "compositionend"]) {
      this.frameDocument?.removeEventListener(type, this.onEvent, true);
    }
    this.frameDocument = null;
  }
  private readonly tick = (): void => {
    if (!this.started || !this.shouldRun()) return;
    this.bindFrame();
    if (!this.focused()) { this.endSession(); return; }
    if (!this.client) {
      this.client = new GoogleDocsClient(this.document, this.window);
      this.firstReadAt = Date.now();
      this.status = "initializing";
      this.overlay = (this.options.overlayFactory ?? ((options) => new EditorOverlay(options)))({
        document: this.document, window: this.window,
        ...(this.options.stylesheetUrl === undefined ? {} : { stylesheetUrl: this.options.stylesheetUrl }),
        onChoose: (issue, candidate) => { void this.apply(issue, candidate); },
        onDismiss: (restore) => { void this.dismiss(restore && this.overlay?.isSuggestionOpen() === true); },
        onUnavailable: () => this.endSession(),
      });
      void this.read(true);
      if (!this.corpus) this.options.onNeedsCorpus();
    } else if (!this.reading && !this.applying && !this.composing && Date.now() - this.lastInputAt >= 120) {
      void this.read(false);
    }
  };
  private async read(start: boolean): Promise<void> {
    const client = this.client;
    if (!client || this.reading || this.applying || this.composing) return;
    this.reading = true;
    const generation = this.generation;
    try {
      const response = await client.request({ kind: start ? "start" : "snapshot" });
      if (generation !== this.generation || this.composing) return;
      const next = response?.snapshot ?? null;
      this.status = next?.status ?? "unavailable";
      if (this.status === "unavailable" && Date.now() - this.firstReadAt < 5000) this.status = "initializing";
      if (this.snapshot?.version !== next?.version) {
        this.clearHover();
        this.suppressed.clear();
        this.overlay?.hideSuggestion();
        this.saved = null;
      }
      this.snapshot = next;
      this.render();
    } finally { if (generation === this.generation) this.reading = false; }
  }
  private render(includeCaret = false): void {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.status !== "available" || !this.corpus || !this.shouldRun() || this.composing) {
      this.issues = [];
      this.overlay?.update({ issues: [] });
      return;
    }
    if (!this.measure) {
      const context = this.options.measureText ? null : this.document.createElement("canvas").getContext("2d");
      this.measure = this.options.measureText ?? (context ? (font, text) => {
        context.font = font;
        return context.measureText(text).width;
      } : () => 0);
    }
    const runs = mapDocsRuns(snapshot.text, readDocsRuns(this.document));
    const visible = runs.filter((run) => run.visible);
    const selection = snapshot.selection;
    const caret = !includeCaret && !this.overlay?.isSuggestionOpen() && selection?.start === selection?.end
      ? selection?.start ?? null : null;
    // Analyze complete paragraphs intersecting rendered text, so long documents
    // aren't limited to suggestions in the first 250 words of the document.
    const paragraphs = new Map<number, number>();
    for (const run of visible) {
      const start = run.start === 0 ? 0 : snapshot.text.lastIndexOf("\n", run.start - 1) + 1;
      const next = snapshot.text.indexOf("\n", run.end);
      paragraphs.set(start, next === -1 ? snapshot.text.length : next);
    }
    const opportunities = [...paragraphs].flatMap(([start, end]) => findTypoOpportunities(snapshot.text.slice(start, end), {
      corpus: this.corpus as EditableCorpus, intensity: this.settings.writingIntensity,
      seed: `docs:${start}`, caretOffset: caret !== null && caret >= start && caret <= end ? caret - start : null,
      maxCandidates: 3,
    }).map((opportunity) => ({ ...opportunity, start: opportunity.start + start, end: opportunity.end + start })))
      .filter((opportunity) => this.suppressed.get(opportunity.start) !== opportunity.original);
    this.issues = docsIssues(opportunities, runs, this.measure).slice(0, 250);
    this.overlay?.update({ issues: this.issues });
  }
  private readonly onEvent = (event: Event): void => {
    if (this.overlay?.containsEvent(event)) return;
    if (event.type === "compositionstart") {
      this.clearHover(); this.composing = true; this.overlay?.hideSuggestion(); this.render(); return;
    }
    if (event.type === "compositionend") this.composing = false;
    if (event.type === "input" || event.type === "compositionend") {
      this.clearHover(); this.lastInputAt = Date.now(); this.overlay?.hideSuggestion(); this.issues = []; this.overlay?.update({ issues: [] }); return;
    }
    if (event.type === "focusin" || event.type === "focusout") { this.window.setTimeout(this.tick, 0); return; }
    if (event.type === "pointerdown") {
      const target = event.target as Element | null;
      if (!target?.closest?.(DOCS_EDITOR_SELECTOR)) { void this.dismiss(false); this.endSession(); }
      return;
    }
    if (event.type === "keydown") {
      const keyboard = event as KeyboardEvent;
      if (keyboard.key === "Escape" && this.overlay?.isSuggestionOpen()) {
        keyboard.preventDefault(); keyboard.stopPropagation(); void this.dismiss(true); return;
      }
      if (keyboard.key !== "Enter" || !keyboard.altKey || this.composing || !this.focused()) return;
      const caret = this.snapshot?.selection;
      if (!caret || caret.start !== caret.end) return;
      this.render(true);
      const issue = this.issues.find(({ opportunity }) => opportunity.start <= caret.start && opportunity.end >= caret.start);
      if (issue) { keyboard.preventDefault(); keyboard.stopPropagation(); this.show(issue); }
    }
    if (event.type === "click") {
      const mouse = event as MouseEvent;
      if (!(event.target as Element | null)?.closest?.(DOCS_EDITOR_SELECTOR)) return;
      const issue = this.overlay?.hitTest(mouse.clientX, mouse.clientY);
      if (issue) this.show(issue);
      else void this.dismiss(false);
    }
  };
  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.overlay?.containsEvent(event) || this.overlay?.containsFocus()) {
      if (this.hoverCloseTimer !== null) this.window.clearTimeout(this.hoverCloseTimer);
      this.hoverCloseTimer = null;
      return;
    }
    if (!this.overlay || this.composing || this.applying || !this.focused()) return;
    // A clicked or keyboard-opened menu stays open until explicitly dismissed.
    if (this.overlay.isSuggestionOpen() && !this.hoverPreview) return;
    const issue = event.buttons === 0 ? this.overlay.hitTest(event.clientX, event.clientY) : null;
    if (!issue) { this.onPointerLeave(); return; }
    if (this.hoverCloseTimer !== null) this.window.clearTimeout(this.hoverCloseTimer);
    this.hoverCloseTimer = null;
    if (this.hoveredId === issue.id) return;
    if (this.hoverTimer !== null) this.window.clearTimeout(this.hoverTimer);
    this.hoveredId = issue.id;
    const version = this.snapshot?.version;
    this.hoverTimer = this.window.setTimeout(() => {
      this.hoverTimer = null;
      const current = this.issues.find((candidate) => candidate.id === issue.id);
      if (current && this.snapshot?.version === version && this.focused()) this.show(current, false);
    }, 250);
  };
  private readonly onPointerLeave = (): void => {
    if (this.hoverTimer !== null) this.window.clearTimeout(this.hoverTimer);
    this.hoverTimer = null;
    this.hoveredId = null;
    if (this.hoverPreview && this.hoverCloseTimer === null && !this.overlay?.containsFocus()) {
      // Allow the pointer to cross the small gap between the word and its menu.
      this.hoverCloseTimer = this.window.setTimeout(() => { void this.dismiss(false); }, 250);
    }
  };
  private clearHover(): void {
    if (this.hoverTimer !== null) this.window.clearTimeout(this.hoverTimer);
    if (this.hoverCloseTimer !== null) this.window.clearTimeout(this.hoverCloseTimer);
    this.hoverTimer = null; this.hoverCloseTimer = null; this.hoveredId = null; this.hoverPreview = false;
  }
  private show(issue: OverlayIssue, focus = true): void {
    if (!this.snapshot || this.composing || this.applying) return;
    if (focus) this.clearHover();
    this.hoverPreview = !focus;
    this.saved = this.snapshot.selection ? { version: this.snapshot.version, selection: this.snapshot.selection } : null;
    this.overlay?.showSuggestion(issue, undefined, focus);
  }
  private async dismiss(restore: boolean): Promise<void> {
    this.clearHover();
    const saved = this.saved;
    this.saved = null;
    this.overlay?.hideSuggestion();
    if (restore && saved && this.client) {
      await this.client.request({ kind: "select", version: saved.version, selection: saved.selection });
    }
  }
  private async apply(issue: OverlayIssue, candidate: string): Promise<void> {
    const client = this.client;
    const snapshot = this.snapshot;
    if (!client || !snapshot || !this.shouldRun() || this.applying || this.composing
      || !this.issues.includes(issue) || !issue.opportunity.candidates.includes(candidate)) return;
    this.applying = true;
    this.clearHover();
    this.overlay?.hideSuggestion();
    this.saved = null;
    const generation = this.generation;
    const { start, end, original } = issue.opportunity;
    try {
      const response = await client.request({ kind: "replace", version: snapshot.version, start, end, original, replacement: candidate });
      if (generation !== this.generation) return;
      this.snapshot = response?.snapshot ?? null;
      this.status = response?.snapshot.status ?? "unavailable";
      if (response?.applied) this.suppressed.set(start, candidate);
      this.render();
    } finally { if (generation === this.generation) this.applying = false; }
  }
  private readonly onWindowBlur = (): void => {
    // Chrome briefly focuses the outer document while moving from the input
    // iframe to a menu button. Check only after that focus transition completes.
    this.window.setTimeout(() => { if (!this.focused()) this.endSession(); }, 0);
  };
  private readonly onWindowFocus = (): void => { this.window.setTimeout(this.tick, 0); };
  private readonly onPageHide = (): void => { this.endSession(); this.unbindFrame(); };
  private endSession(): void {
    this.clearHover();
    this.generation += 1;
    this.client?.destroy(); this.client = null;
    this.overlay?.destroy(); this.overlay = null;
    this.snapshot = null; this.saved = null; this.issues = []; this.suppressed.clear();
    this.reading = false; this.applying = false; this.composing = false;
    this.measure = null;
  }
  destroy(): void {
    this.started = false;
    if (this.timer !== null) this.window.clearInterval(this.timer);
    this.timer = null;
    this.endSession(); this.unbindFrame();
    for (const type of ["focusin", "focusout", "click", "keydown", "pointerdown", "input", "compositionstart", "compositionend"]) {
      this.document.removeEventListener(type, this.onEvent, true);
    }
    this.window.removeEventListener("blur", this.onWindowBlur);
    this.window.removeEventListener("focus", this.onWindowFocus);
    this.window.removeEventListener("pagehide", this.onPageHide);
    this.document.removeEventListener("visibilitychange", this.tick);
    this.document.removeEventListener("pointermove", this.onPointerMove, true);
    this.document.removeEventListener("pointerleave", this.onPointerLeave);
  }
}
