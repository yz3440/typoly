import { findTypoOpportunities } from "../core/analyzer.ts";
import type { FindTypoOpportunitiesOptions, TypoOpportunity } from "../core/analyzer.ts";
import { canonicalizeHost, isHostExcluded, normalizeSettings, settingsEqual } from "../shared/settings.ts";
import type { CompactCorpus, CorpusIndex, LegacyCorpus, Settings } from "../shared/types.ts";
import { EditorOverlay } from "./editor-overlay.tsx";
import { DOCS_EDITOR_SELECTOR, isGoogleDocs } from "./google-docs-protocol.ts";
import type {
  EditorOverlayLayout,
  EditorOverlayOptions,
  MirrorLayout,
  OverlayIssue,
  OverlayRectangle,
} from "./editor-overlay.tsx";

export type EditableElement = HTMLInputElement | HTMLTextAreaElement | HTMLElement;
export type EditableCorpus = CompactCorpus | CorpusIndex | LegacyCorpus;
export type OpportunityFinder = (text: unknown, options: FindTypoOpportunitiesOptions) => TypoOpportunity[];

export interface EditorOverlayPort {
  readonly host: HTMLElement;
  update(layout: EditorOverlayLayout): void;
  hitTest(x: number, y: number): OverlayIssue | null;
  showSuggestion(issue: OverlayIssue, fallbackAnchor?: OverlayRectangle, focus?: boolean): void;
  hideSuggestion(): void;
  isSuggestionOpen(): boolean;
  containsEvent(event: Event): boolean;
  containsFocus(): boolean;
  destroy(): void;
}

export interface EditableControllerOptions {
  document: Document;
  window?: Window;
  hostname?: string;
  settings?: unknown;
  corpus?: EditableCorpus | null;
  debounceMs?: number;
  stylesheetUrl?: string;
  findOpportunities?: OpportunityFinder;
  onNeedsCorpus?: () => void;
  overlayFactory?: (options: EditorOverlayOptions) => EditorOverlayPort;
  MutationObserver?: typeof MutationObserver;
  ResizeObserver?: typeof ResizeObserver;
}

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

interface EditorText {
  text: string;
  segments: readonly TextSegment[];
}

interface SuppressedWord {
  start: number;
  end: number;
  text: string;
}

interface EditorWindow extends Window {
  readonly Event: typeof Event;
  readonly HTMLElement: typeof HTMLElement;
  readonly HTMLInputElement: typeof HTMLInputElement;
  readonly HTMLTextAreaElement: typeof HTMLTextAreaElement;
  readonly InputEvent: typeof InputEvent;
  readonly MutationObserver?: typeof MutationObserver;
  readonly Node: typeof Node;
  readonly ResizeObserver?: typeof ResizeObserver;
}

type SavedSelection =
  | { kind: "control"; start: number; end: number; direction: "forward" | "backward" | "none" }
  | { kind: "contenteditable"; range: Range };

const CONTROL_TYPES = new Set(["text", "search"]);
const SIMPLE_INLINE_TAGS = new Set(["b", "br", "em", "i", "s", "span", "strong", "u"]);
const COMPLEX_EDITOR_SELECTOR = [
  ".CodeMirror", ".ProseMirror", ".cm-editor", ".monaco-editor",
  "[data-lexical-editor]", "[data-slate-editor]",
].join(",");
const SENSITIVE_AUTOCOMPLETE = new Set([
  "cc-csc", "cc-exp", "cc-exp-month", "cc-exp-year", "cc-number", "current-password",
  "new-password", "one-time-code", "transaction-amount", "transaction-currency",
  "username", "webauthn",
]);
const SENSITIVE_INPUT_MODES = new Set(["decimal", "email", "numeric", "tel", "url"]);
const SENSITIVE_NAME = /(?:^|[-_\s])(card|cc|cvc|cvv|otp|pass(?:code|word)?|pin|secret|security|ssn|token)(?:$|[-_\s])/iu;
const ELIGIBILITY_ATTRIBUTES = [
  "aria-hidden", "aria-label", "autocomplete", "class", "contenteditable", "data-lexical-editor",
  "data-slate-editor", "disabled", "hidden", "id", "inert", "inputmode", "name", "readonly", "role", "spellcheck", "style", "type",
];
const DEFAULT_DEBOUNCE_MS = 120;
const MAX_RENDERED_OPPORTUNITIES = 250;

function rectangleOf(value: DOMRect | DOMRectReadOnly): OverlayRectangle {
  return { left: value.left, top: value.top, width: value.width, height: value.height };
}

function isEditableAttribute(element: Element): boolean {
  const value = element.getAttribute("contenteditable");
  return value === "" || value?.toLowerCase() === "true" || value?.toLowerCase() === "plaintext-only";
}

function isExplicitlyNonEditable(element: Element): boolean {
  return element.getAttribute("contenteditable")?.toLowerCase() === "false";
}

function editableContent(element: HTMLElement): EditorText | null {
  let text = "";
  const segments: TextSegment[] = [];
  const visit = (parent: Node): boolean => {
    for (const child of parent.childNodes) {
      if (child.nodeType === 3) {
        const node = child as Text;
        const start = text.length;
        text += node.data;
        segments.push({ node, start, end: text.length });
      } else if (child.nodeType === 1) {
        const childElement = child as Element;
        const tag = childElement.localName.toLowerCase();
        if (!SIMPLE_INLINE_TAGS.has(tag) || childElement.hasAttribute("contenteditable")) return false;
        if (tag === "br") text += "\n";
        else if (!visit(child)) return false;
      } else return false;
    }
    return true;
  };
  if (!visit(element)) return null;
  return { text, segments };
}

function segmentFor(segments: readonly TextSegment[], start: number, end: number): TextSegment | null {
  return segments.find((segment) => start >= segment.start && end <= segment.end) ?? null;
}

function flattenedLength(node: Node): number {
  if (node.nodeType === 3) return (node as Text).data.length;
  if (node.nodeType === 1 && (node as Element).localName.toLowerCase() === "br") return 1;
  let length = 0;
  for (const child of node.childNodes) length += flattenedLength(child);
  return length;
}

function flattenedCaretOffset(editor: HTMLElement, container: Node, offset: number): number | null {
  let position = 0;
  let result: number | null = null;
  const visit = (node: Node): boolean => {
    if (node === container) {
      if (node.nodeType === 3) {
        result = position + Math.min(Math.max(0, offset), (node as Text).data.length);
      } else {
        const childLimit = Math.min(Math.max(0, offset), node.childNodes.length);
        for (let index = 0; index < childLimit; index += 1) {
          const child = node.childNodes[index];
          if (child) position += flattenedLength(child);
        }
        result = position;
      }
      return true;
    }
    if (node.nodeType === 3) {
      position += (node as Text).data.length;
      return false;
    }
    if (node.nodeType === 1 && (node as Element).localName.toLowerCase() === "br") {
      position += 1;
      return false;
    }
    for (const child of node.childNodes) {
      if (visit(child)) return true;
    }
    return false;
  };
  return visit(editor) ? result : null;
}

export class EditableController {
  private readonly document: Document;
  private readonly window: EditorWindow;
  private readonly hostname: string;
  private readonly debounceMs: number;
  private readonly stylesheetUrl: string | undefined;
  private readonly findOpportunities: OpportunityFinder;
  private readonly onNeedsCorpus: () => void;
  private readonly overlayFactory: NonNullable<EditableControllerOptions["overlayFactory"]>;
  private readonly MutationObserverClass: typeof MutationObserver | undefined;
  private readonly ResizeObserverClass: typeof ResizeObserver | undefined;
  private settings: Settings;
  private corpus: EditableCorpus | null;
  private editor: EditableElement | null = null;
  private overlay: EditorOverlayPort | null = null;
  private opportunities: TypoOpportunity[] = [];
  private issues: OverlayIssue[] = [];
  private suppressedWords: SuppressedWord[] = [];
  private analyzedText = "";
  private sessionSeed = "";
  private sessionNumber = 0;
  private generation = 0;
  private timer: number | null = null;
  private started = false;
  private composing = false;
  private applying = false;
  private savedSelection: SavedSelection | null = null;
  private editorObserver: MutationObserver | null = null;
  private documentObserver: MutationObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private geometryFrame: number | null = null;
  private editorPoll: number | null = null;
  private lastGeometrySignature = "";
  private idleWaiters = new Set<() => void>();

  constructor(options: EditableControllerOptions) {
    if (!options.document) throw new TypeError("EditableController requires a document");
    this.document = options.document;
    this.window = (options.window ?? options.document.defaultView ?? globalThis.window) as EditorWindow;
    this.hostname = canonicalizeHost(options.hostname ?? options.document.location?.hostname ?? "");
    this.settings = normalizeSettings(options.settings);
    this.corpus = options.corpus ?? null;
    this.debounceMs = Math.max(0, Math.round(options.debounceMs ?? DEFAULT_DEBOUNCE_MS));
    this.stylesheetUrl = options.stylesheetUrl;
    this.findOpportunities = options.findOpportunities ?? findTypoOpportunities;
    this.onNeedsCorpus = options.onNeedsCorpus ?? (() => undefined);
    this.overlayFactory = options.overlayFactory ?? ((overlayOptions) => new EditorOverlay(overlayOptions));
    this.MutationObserverClass = options.MutationObserver ?? this.window.MutationObserver;
    this.ResizeObserverClass = options.ResizeObserver ?? this.window.ResizeObserver;
  }

  start(): void {
    if (this.started || !this.isTopLevelDocument()) return;
    this.started = true;
    this.document.addEventListener("focusin", this.handleFocusIn, true);
    this.document.addEventListener("focusout", this.handleFocusOut, true);
    this.document.addEventListener("input", this.handleInput, true);
    this.document.addEventListener("compositionstart", this.handleCompositionStart, true);
    this.document.addEventListener("compositionend", this.handleCompositionEnd, true);
    this.document.addEventListener("keydown", this.handleKeyDown, true);
    this.document.addEventListener("click", this.handleClick, true);
    this.document.addEventListener("pointerdown", this.handlePointerDown, true);
    this.document.addEventListener("selectionchange", this.handleSelectionChange, true);
    this.document.addEventListener("scroll", this.handleGeometryChange, true);
    this.window.addEventListener("resize", this.handleGeometryChange);
    this.window.addEventListener("pagehide", this.handlePageHide);
    this.window.addEventListener("pageshow", this.handlePageShow);
    const active = this.document.activeElement;
    if (this.shouldRun() && active instanceof this.window.HTMLElement && this.isEligibleEditor(active)) {
      this.beginSession(active);
    }
  }

  setCorpus(corpus: EditableCorpus): void {
    this.corpus = corpus;
    if (this.editor && this.shouldRun()) this.analyzeNow();
  }

  clearCorpus(): void {
    this.corpus = null;
    this.clearAnalysis();
    if (this.editor && this.shouldRun()) this.onNeedsCorpus();
  }

  needsCorpus(): boolean {
    return this.started && Boolean(this.editor) && this.shouldRun() && !this.corpus;
  }

  updateSettings(value: unknown): void {
    const next = normalizeSettings(value);
    const writingChanged = !settingsEqual({ ...this.settings, intensity: next.intensity }, next);
    this.settings = next;
    if (!writingChanged) return;
    if (!this.shouldRun()) {
      this.endSession();
      return;
    }
    const active = this.document.activeElement;
    if (!this.editor && active instanceof this.window.HTMLElement && this.isEligibleEditor(active)) {
      this.beginSession(active);
    } else if (this.editor) {
      if (this.corpus) this.analyzeNow();
      else this.onNeedsCorpus();
    }
  }

  getActiveEditor(): EditableElement | null {
    return this.editor;
  }

  getOpportunities(): readonly TypoOpportunity[] {
    return this.opportunities;
  }

  whenIdle(): Promise<void> {
    if (this.timer === null) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.add(resolve));
  }

  destroy(): void {
    if (!this.started) return;
    this.started = false;
    this.document.removeEventListener("focusin", this.handleFocusIn, true);
    this.document.removeEventListener("focusout", this.handleFocusOut, true);
    this.document.removeEventListener("input", this.handleInput, true);
    this.document.removeEventListener("compositionstart", this.handleCompositionStart, true);
    this.document.removeEventListener("compositionend", this.handleCompositionEnd, true);
    this.document.removeEventListener("keydown", this.handleKeyDown, true);
    this.document.removeEventListener("click", this.handleClick, true);
    this.document.removeEventListener("pointerdown", this.handlePointerDown, true);
    this.document.removeEventListener("selectionchange", this.handleSelectionChange, true);
    this.document.removeEventListener("scroll", this.handleGeometryChange, true);
    this.window.removeEventListener("resize", this.handleGeometryChange);
    this.window.removeEventListener("pagehide", this.handlePageHide);
    this.window.removeEventListener("pageshow", this.handlePageShow);
    this.endSession();
  }

  private readonly handleFocusIn = (event: FocusEvent): void => {
    if (this.overlay?.containsEvent(event)) return;
    const target = event.target;
    if (target instanceof this.window.HTMLElement && this.isEligibleEditor(target) && this.shouldRun()) {
      this.beginSession(target);
    } else this.endSession();
  };

  private readonly handleFocusOut = (): void => {
    const generation = this.generation;
    this.window.setTimeout(() => {
      if (generation !== this.generation || !this.editor) return;
      const active = this.document.activeElement;
      if (active === this.editor || (active instanceof this.window.Node && this.editor.contains(active))
        || this.overlay?.containsFocus()) return;
      this.endSession();
    }, 0);
  };

  private readonly handleInput = (event: Event): void => {
    if (this.applying || !this.eventBelongsToEditor(event)) return;
    this.scheduleAnalysis();
  };

  private readonly handleCompositionStart = (event: CompositionEvent): void => {
    if (!this.eventBelongsToEditor(event)) return;
    this.composing = true;
    this.cancelAnalysis();
    this.clearAnalysis(true);
  };

  private readonly handleCompositionEnd = (event: CompositionEvent): void => {
    if (!this.eventBelongsToEditor(event)) return;
    this.composing = false;
    this.scheduleAnalysis();
  };

  private readonly handleSelectionChange = (): void => {
    if (!this.editor || this.composing || this.overlay?.isSuggestionOpen()) return;
    this.scheduleAnalysis();
  };

  private readonly handleGeometryChange = (): void => {
    if (!this.editor || this.composing) return;
    this.scheduleGeometryRefresh();
  };

  private readonly handlePageHide = (): void => {
    this.endSession();
  };

  private readonly handlePageShow = (): void => {
    if (!this.started || !this.shouldRun()) return;
    const active = this.document.activeElement;
    if (active instanceof this.window.HTMLElement && this.isEligibleEditor(active)) this.beginSession(active);
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this.overlay?.isSuggestionOpen() || this.overlay.containsEvent(event) || this.eventBelongsToEditor(event)) return;
    this.dismissSuggestion(false);
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.editor || !this.overlay || this.overlay.containsEvent(event) || !this.eventBelongsToEditor(event)) return;
    const issue = this.overlay.hitTest(event.clientX, event.clientY);
    if (!issue) {
      this.dismissSuggestion(false);
      return;
    }
    this.cancelAnalysis();
    this.savedSelection = this.captureSelection();
    this.overlay.showSuggestion(issue, rectangleOf(this.editor.getBoundingClientRect()));
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.editor || !this.overlay) return;
    if (event.key === "Escape" && this.overlay.isSuggestionOpen()) {
      if (this.overlay.containsEvent(event)) return;
      event.preventDefault();
      event.stopPropagation();
      this.dismissSuggestion(true);
      return;
    }
    if (event.key !== "Enter" || !event.altKey || !this.eventBelongsToEditor(event)) return;
    const issue = this.issueAtCaret(true);
    if (!issue) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancelAnalysis();
    this.savedSelection = this.captureSelection();
    this.overlay.showSuggestion(issue, rectangleOf(this.editor.getBoundingClientRect()));
  };

  private beginSession(editor: EditableElement): void {
    if (this.editor === editor) {
      this.refreshLayout();
      return;
    }
    this.endSession();
    this.editor = editor;
    this.sessionNumber += 1;
    this.sessionSeed = `${this.hostname || "page"}:editor:${this.sessionNumber}`;
    this.overlay = this.overlayFactory({
      document: this.document,
      window: this.window,
      ...(this.stylesheetUrl === undefined ? {} : { stylesheetUrl: this.stylesheetUrl }),
      onChoose: (issue, candidate) => this.applySuggestion(issue, candidate),
      onDismiss: (restoreSelection) => this.dismissSuggestion(restoreSelection),
      onUnavailable: () => this.endSession(),
    });
    if (this.isContentEditable(editor) && this.MutationObserverClass) {
      this.editorObserver = new this.MutationObserverClass(() => {
        if (!this.applying) this.scheduleAnalysis();
      });
      this.editorObserver.observe(editor, { characterData: true, childList: true, subtree: true });
    }
    if (this.MutationObserverClass && this.document.body) {
      this.documentObserver = new this.MutationObserverClass(() => {
        if (this.editor && (!this.editor.isConnected || !this.shouldRun() || !this.isEligibleEditor(this.editor))) {
          this.endSession();
        } else this.scheduleGeometryRefresh();
      });
      this.documentObserver.observe(this.document.documentElement, {
        attributes: true,
        attributeFilter: ELIGIBILITY_ATTRIBUTES,
        childList: true,
        subtree: true,
      });
    }
    if (this.ResizeObserverClass) {
      this.resizeObserver = new this.ResizeObserverClass(() => this.scheduleGeometryRefresh());
      this.resizeObserver.observe(editor);
    }
    this.lastGeometrySignature = this.geometrySignature(editor);
    this.editorPoll = this.window.setInterval(this.pollActiveEditor, 250);
    if (this.corpus) this.analyzeNow();
    else this.onNeedsCorpus();
  }

  private endSession(): void {
    this.generation += 1;
    this.cancelAnalysis();
    this.editorObserver?.disconnect();
    this.documentObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.editorObserver = null;
    this.documentObserver = null;
    this.resizeObserver = null;
    if (this.geometryFrame !== null) this.window.cancelAnimationFrame(this.geometryFrame);
    if (this.editorPoll !== null) this.window.clearInterval(this.editorPoll);
    this.geometryFrame = null;
    this.editorPoll = null;
    this.lastGeometrySignature = "";
    this.overlay?.destroy();
    this.overlay = null;
    this.editor = null;
    this.opportunities = [];
    this.issues = [];
    this.suppressedWords = [];
    this.analyzedText = "";
    this.savedSelection = null;
    this.composing = false;
    this.resolveIdleWaiters();
  }

  private scheduleAnalysis(): void {
    if (!this.editor || this.composing) return;
    this.cancelAnalysis();
    const generation = this.generation;
    this.timer = this.window.setTimeout(() => {
      this.timer = null;
      if (generation === this.generation) this.analyzeNow();
      this.resolveIdleWaiters();
    }, this.debounceMs);
  }

  private cancelAnalysis(): void {
    if (this.timer !== null) this.window.clearTimeout(this.timer);
    this.timer = null;
  }

  private analyzeNow(caretOffset: number | null = this.caretOffset()): void {
    const editor = this.editor;
    if (!editor || !this.corpus || !this.shouldRun() || !this.isEligibleEditor(editor)) {
      this.clearAnalysis();
      return;
    }
    const content = this.editorText(editor);
    if (!content) {
      this.endSession();
      return;
    }
    this.reconcileSuppressedWords(content.text);
    this.analyzedText = content.text;
    this.opportunities = this.filterOpportunities(editor, content, this.findOpportunities(content.text, {
      corpus: this.corpus,
      intensity: this.settings.writingIntensity,
      caretOffset,
      seed: this.sessionSeed,
      maxCandidates: 3,
      maxOpportunities: MAX_RENDERED_OPPORTUNITIES,
    }));
    this.issues = this.layoutIssues(editor, content, this.opportunities);
    this.overlay?.update(this.layout(editor, content.text, this.issues));
    this.lastGeometrySignature = this.geometrySignature(editor);
  }

  private clearAnalysis(preserveAnalyzedText = false): void {
    this.opportunities = [];
    this.issues = [];
    if (!preserveAnalyzedText) this.analyzedText = "";
    if (this.overlay?.isSuggestionOpen()) this.dismissSuggestion(true);
    else this.savedSelection = null;
    this.overlay?.update({ issues: [] });
  }

  private refreshLayout(): void {
    const editor = this.editor;
    if (!editor || !editor.isConnected || !this.isEligibleEditor(editor)) {
      this.endSession();
      return;
    }
    const content = this.editorText(editor);
    if (!content || content.text !== this.analyzedText) {
      this.scheduleAnalysis();
      return;
    }
    this.issues = this.layoutIssues(editor, content, this.opportunities);
    this.overlay?.update(this.layout(editor, content.text, this.issues));
    this.lastGeometrySignature = this.geometrySignature(editor);
  }

  private scheduleGeometryRefresh(): void {
    if (!this.editor || this.geometryFrame !== null) return;
    const generation = this.generation;
    this.geometryFrame = this.window.requestAnimationFrame(() => {
      this.geometryFrame = null;
      if (generation === this.generation) this.refreshLayout();
    });
  }

  private readonly pollActiveEditor = (): void => {
    const editor = this.editor;
    if (!editor || !editor.isConnected || !this.shouldRun() || !this.isEligibleEditor(editor)) {
      this.endSession();
      return;
    }
    const content = this.editorText(editor);
    if (!content) {
      this.endSession();
      return;
    }
    if (this.corpus && content.text !== this.analyzedText && this.timer === null && !this.composing) {
      this.scheduleAnalysis();
    }
    if (this.geometrySignature(editor) !== this.lastGeometrySignature) this.scheduleGeometryRefresh();
  };

  private geometrySignature(editor: EditableElement): string {
    const bounds = editor.getBoundingClientRect();
    return [bounds.left, bounds.top, bounds.width, bounds.height, editor.scrollLeft, editor.scrollTop]
      .map((value) => Number.isFinite(value) ? value.toFixed(2) : "0")
      .join(":");
  }

  private layout(editor: EditableElement, text: string, issues: readonly OverlayIssue[]): EditorOverlayLayout {
    if (this.isControl(editor)) return { issues, mirror: this.controlMirror(editor, text) };
    return { issues };
  }

  private layoutIssues(
    editor: EditableElement,
    content: EditorText,
    opportunities: readonly TypoOpportunity[],
  ): OverlayIssue[] {
    return opportunities.map((opportunity) => ({
      id: `issue-${opportunity.start}-${opportunity.end}`,
      opportunity,
      rects: this.isControl(editor) ? [] : this.rangeRectangles(content, opportunity),
    }));
  }

  private controlMirror(editor: HTMLInputElement | HTMLTextAreaElement, text: string): MirrorLayout {
    const computed = this.window.getComputedStyle(editor);
    const bounds = editor.getBoundingClientRect();
    const isInput = editor instanceof this.window.HTMLInputElement;
    const style: preact.JSX.CSSProperties = {
      left: `${bounds.left}px`,
      top: `${bounds.top}px`,
      width: `${bounds.width}px`,
      height: `${bounds.height}px`,
      boxSizing: "border-box",
      paddingTop: computed.paddingTop,
      paddingRight: computed.paddingRight,
      paddingBottom: computed.paddingBottom,
      paddingLeft: computed.paddingLeft,
      borderTopWidth: computed.borderTopWidth,
      borderRightWidth: computed.borderRightWidth,
      borderBottomWidth: computed.borderBottomWidth,
      borderLeftWidth: computed.borderLeftWidth,
      borderStyle: "solid",
      borderColor: "transparent",
      fontFamily: computed.fontFamily,
      fontSize: computed.fontSize,
      fontStyle: computed.fontStyle,
      fontWeight: computed.fontWeight,
      lineHeight: computed.lineHeight,
      letterSpacing: computed.letterSpacing,
      wordSpacing: computed.wordSpacing,
      textAlign: computed.textAlign,
      textIndent: computed.textIndent,
      textTransform: computed.textTransform,
      direction: computed.direction,
      writingMode: computed.writingMode,
      tabSize: computed.tabSize,
      whiteSpace: isInput ? "pre" : (computed.whiteSpace || "pre-wrap"),
      overflowWrap: computed.overflowWrap,
      wordBreak: computed.wordBreak,
    };
    const contentStyle: preact.JSX.CSSProperties = {
      width: isInput ? "max-content" : "100%",
      transform: `translate(${-editor.scrollLeft}px, ${-editor.scrollTop}px)`,
      transformOrigin: "top left",
    };
    return { style, contentStyle, text };
  }

  private rangeRectangles(content: EditorText, opportunity: TypoOpportunity): OverlayRectangle[] {
    const segment = segmentFor(content.segments, opportunity.start, opportunity.end);
    if (!segment) return [];
    const range = this.document.createRange();
    try {
      range.setStart(segment.node, opportunity.start - segment.start);
      range.setEnd(segment.node, opportunity.end - segment.start);
      return typeof range.getClientRects === "function"
        ? [...range.getClientRects()].map(rectangleOf).filter((rectangle) => rectangle.width > 0 && rectangle.height > 0)
        : [];
    } catch {
      return [];
    } finally {
      range.detach();
    }
  }

  private issueAtCaret(includeSuppressed: boolean): OverlayIssue | null {
    const editor = this.editor;
    const corpus = this.corpus;
    if (!editor || !corpus) return null;
    const offset = this.caretOffset();
    if (offset === null) return null;
    let issue = this.issues.find((candidate) => candidate.opportunity.start <= offset
      && offset <= candidate.opportunity.end) ?? null;
    if (issue || !includeSuppressed) return issue;
    const content = this.editorText(editor);
    if (!content) return null;
    const analyzed = this.filterOpportunities(editor, content, this.findOpportunities(content.text, {
      corpus,
      intensity: this.settings.writingIntensity,
      caretOffset: null,
      seed: this.sessionSeed,
      maxCandidates: 3,
    }));
    const selected = analyzed.find((candidate) => candidate.start <= offset && offset <= candidate.end);
    if (!selected) return null;
    const opportunities = analyzed.slice(0, MAX_RENDERED_OPPORTUNITIES);
    if (!opportunities.includes(selected)) {
      if (opportunities.length === MAX_RENDERED_OPPORTUNITIES) opportunities.pop();
      opportunities.push(selected);
      opportunities.sort((left, right) => left.start - right.start);
    }
    this.analyzedText = content.text;
    this.opportunities = opportunities;
    this.issues = this.layoutIssues(editor, content, opportunities);
    this.overlay?.update(this.layout(editor, content.text, this.issues));
    issue = this.issues.find((candidate) => candidate.opportunity === selected) ?? null;
    return issue;
  }

  private applySuggestion(issue: OverlayIssue, candidate: string): void {
    const editor = this.editor;
    if (!editor || !editor.isConnected || !this.shouldRun() || !this.isEligibleEditor(editor)) {
      this.endSession();
      return;
    }
    if (!issue.opportunity.candidates.includes(candidate)) return;
    const content = this.editorText(editor);
    if (!content || content.text !== this.analyzedText) {
      this.scheduleAnalysis();
      return;
    }
    this.overlay?.hideSuggestion();
    this.applying = true;
    let applied = false;
    try {
      applied = this.isControl(editor)
        ? this.replaceControl(editor, issue.opportunity, candidate)
        : this.replaceContentEditable(editor, content, issue.opportunity, candidate);
    } finally {
      this.applying = false;
      this.savedSelection = null;
    }
    if (applied) {
      const updated = this.editorText(editor);
      const start = issue.opportunity.start;
      const end = start + candidate.length;
      if (updated?.text.slice(start, end) === candidate) {
        this.analyzedText = updated.text;
        this.suppressedWords = this.suppressedWords.filter((word) => word.end <= start || word.start >= end);
        this.suppressedWords.push({ start, end, text: candidate });
      }
    }
    this.scheduleAnalysis();
  }

  private replaceControl(
    editor: HTMLInputElement | HTMLTextAreaElement,
    opportunity: TypoOpportunity,
    candidate: string,
  ): boolean {
    try {
      editor.focus({ preventScroll: true });
      if (this.editor !== editor || !editor.isConnected || !this.shouldRun() || !this.isEligibleEditor(editor)) {
        this.endSession();
        return false;
      }
      if (editor.value !== this.analyzedText
        || editor.value.slice(opportunity.start, opportunity.end) !== opportunity.original) return false;
      editor.setRangeText(candidate, opportunity.start, opportunity.end, "end");
      editor.dispatchEvent(this.inputEvent("input", candidate, false));
      return true;
    } catch {
      return false;
    }
  }

  private replaceContentEditable(
    editor: HTMLElement,
    content: EditorText,
    opportunity: TypoOpportunity,
    candidate: string,
  ): boolean {
    editor.focus({ preventScroll: true });
    if (this.editor !== editor || !editor.isConnected || !this.shouldRun() || !this.isEligibleEditor(editor)) {
      this.endSession();
      return false;
    }
    if (!editor.dispatchEvent(this.inputEvent("beforeinput", candidate, true))) return false;
    if (this.editor !== editor || !editor.isConnected || !this.shouldRun() || !this.isEligibleEditor(editor)) {
      this.endSession();
      return false;
    }
    const freshContent = editableContent(editor);
    const segment = freshContent?.text === content.text
      ? segmentFor(freshContent.segments, opportunity.start, opportunity.end)
      : null;
    if (!segment || !segment.node.isConnected) return false;
    try {
      const range = this.document.createRange();
      range.setStart(segment.node, opportunity.start - segment.start);
      range.setEnd(segment.node, opportunity.end - segment.start);
      range.deleteContents();
      const replacement = this.document.createTextNode(candidate);
      range.insertNode(replacement);
      const caret = this.document.createRange();
      caret.setStartAfter(replacement);
      caret.collapse(true);
      const selection = this.window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(caret);
      editor.dispatchEvent(this.inputEvent("input", candidate, false));
      return true;
    } catch {
      return false;
    }
  }

  private inputEvent(type: "beforeinput" | "input", data: string, cancelable: boolean): Event {
    try {
      return new this.window.InputEvent(type, {
        bubbles: true,
        cancelable,
        composed: true,
        data,
        inputType: "insertReplacementText",
      });
    } catch {
      return new this.window.Event(type, { bubbles: true, cancelable, composed: true });
    }
  }

  private dismissSuggestion(restoreSelection: boolean): void {
    this.overlay?.hideSuggestion();
    if (restoreSelection) this.restoreSelection();
    else this.savedSelection = null;
  }

  private captureSelection(): SavedSelection | null {
    const editor = this.editor;
    if (!editor) return null;
    if (this.isControl(editor)) {
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      if (start === null || end === null) return null;
      return { kind: "control", start, end, direction: editor.selectionDirection ?? "none" };
    }
    const selection = this.window.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    return editor.contains(range.commonAncestorContainer)
      ? { kind: "contenteditable", range: range.cloneRange() }
      : null;
  }

  private restoreSelection(): void {
    const editor = this.editor;
    const saved = this.savedSelection;
    this.savedSelection = null;
    if (!editor || !saved || !editor.isConnected) return;
    editor.focus({ preventScroll: true });
    try {
      if (saved.kind === "control" && this.isControl(editor)) {
        editor.setSelectionRange(saved.start, saved.end, saved.direction);
      } else if (saved.kind === "contenteditable" && !this.isControl(editor)) {
        const selection = this.window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(saved.range);
      }
    } catch {
      // The host may replace an editor selection while the suggestion is open.
    }
  }

  private caretOffset(): number | null {
    const editor = this.editor;
    if (!editor) return null;
    if (this.isControl(editor)) {
      return editor.selectionStart !== null && editor.selectionStart === editor.selectionEnd ? editor.selectionStart : null;
    }
    const content = editableContent(editor);
    const selection = this.window.getSelection();
    if (!content || !selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer) && range.startContainer !== editor) return null;
    return flattenedCaretOffset(editor, range.startContainer, range.startOffset);
  }

  private editorText(editor: EditableElement): EditorText | null {
    if (this.isControl(editor)) return { text: editor.value, segments: [] };
    return editableContent(editor);
  }

  private eventBelongsToEditor(event: Event): boolean {
    const editor = this.editor;
    if (!editor) return false;
    const path = event.composedPath();
    return path.includes(editor) || event.target === editor;
  }

  private isEligibleEditor(element: HTMLElement): element is EditableElement {
    if (isGoogleDocs(this.document) && element.closest(DOCS_EDITOR_SELECTOR)) return false;
    if (element.ownerDocument !== this.document || element.getRootNode() !== this.document) return false;
    if (!this.isTopLevelDocument() || this.isHiddenOrInert(element)
      || (this.hasSpellcheckDisabled(element) && !this.isSearchControl(element))
      || this.isSensitive(element)) return false;
    if (element.matches(COMPLEX_EDITOR_SELECTOR) || element.closest(COMPLEX_EDITOR_SELECTOR)) return false;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (isEditableAttribute(parent)) return false;
    }
    if (element instanceof this.window.HTMLInputElement) {
      return CONTROL_TYPES.has(element.type.toLowerCase()) && !element.disabled && !element.readOnly;
    }
    if (element instanceof this.window.HTMLTextAreaElement) return !element.disabled && !element.readOnly;
    if (!isEditableAttribute(element) || isExplicitlyNonEditable(element)) return false;
    if (element.querySelector(COMPLEX_EDITOR_SELECTOR)) return false;
    return editableContent(element) !== null;
  }

  private isControl(element: EditableElement): element is HTMLInputElement | HTMLTextAreaElement {
    return element instanceof this.window.HTMLInputElement || element instanceof this.window.HTMLTextAreaElement;
  }

  private isContentEditable(element: EditableElement): element is HTMLElement {
    return !this.isControl(element);
  }

  private isHiddenOrInert(element: HTMLElement): boolean {
    for (let current: HTMLElement | null = element; current; current = current.parentElement) {
      if (current.hidden || current.hasAttribute("inert")
        || current.getAttribute("aria-hidden")?.trim().toLowerCase() === "true") return true;
      try {
        const style = this.window.getComputedStyle(current);
        if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse"
          || style.contentVisibility === "hidden" || Number.parseFloat(style.opacity) === 0) return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  private hasSpellcheckDisabled(element: HTMLElement): boolean {
    for (let current: HTMLElement | null = element; current; current = current.parentElement) {
      if (current.getAttribute("spellcheck")?.trim().toLowerCase() === "false") return true;
    }
    return false;
  }

  private isSearchControl(element: HTMLElement): boolean {
    // Search sites disable native spellchecking to provide their own suggestions.
    // Allow opt-in Writing Assist in these controls, subject to all other exclusions.
    if (!this.isControl(element)) return false;
    return (element instanceof this.window.HTMLInputElement && element.type === "search")
      || element.matches('[role~="searchbox"]')
      || element.closest('search, [role~="search"]') !== null;
  }

  private isSensitive(element: HTMLElement): boolean {
    const autocomplete = (element.getAttribute("autocomplete") ?? "").trim().toLowerCase().split(/\s+/u);
    if (autocomplete.some((token) => SENSITIVE_AUTOCOMPLETE.has(token))) return true;
    const inputMode = (element.getAttribute("inputmode") ?? "").trim().toLowerCase();
    if (SENSITIVE_INPUT_MODES.has(inputMode)) return true;
    const identity = [element.id, element.getAttribute("name"), element.getAttribute("aria-label")]
      .filter((value): value is string => Boolean(value)).join(" ").toLowerCase();
    return SENSITIVE_NAME.test(identity);
  }

  private shouldRun(): boolean {
    return this.settings.enabled && this.settings.writingSuggestions && this.settings.writingIntensity > 0
      && this.settings.languages.length > 0
      && !isHostExcluded(this.settings, this.hostname);
  }

  private filterOpportunities(
    editor: EditableElement,
    content: EditorText,
    opportunities: readonly TypoOpportunity[],
  ): TypoOpportunity[] {
    const unsuppressed = opportunities.filter((opportunity) => !this.suppressedWords.some((word) =>
      word.start === opportunity.start && word.end === opportunity.end && word.text === opportunity.original));
    if (this.isControl(editor)) return unsuppressed;
    return unsuppressed.filter((opportunity) => content.segments.some((segment) =>
      opportunity.start >= segment.start && opportunity.end <= segment.end));
  }

  private reconcileSuppressedWords(nextText: string): void {
    const previousText = this.analyzedText;
    if (this.suppressedWords.length === 0 || previousText === nextText) return;
    if (!previousText) {
      this.suppressedWords = this.suppressedWords.filter((word) => nextText.slice(word.start, word.end) === word.text);
      return;
    }

    let prefix = 0;
    const sharedLimit = Math.min(previousText.length, nextText.length);
    while (prefix < sharedLimit && previousText[prefix] === nextText[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < sharedLimit - prefix
      && previousText[previousText.length - suffix - 1] === nextText[nextText.length - suffix - 1]) suffix += 1;
    const previousChangeEnd = previousText.length - suffix;
    const shift = nextText.length - previousText.length;

    this.suppressedWords = this.suppressedWords.flatMap((word) => {
      let adjusted = word;
      if (word.end <= prefix) adjusted = word;
      else if (word.start >= previousChangeEnd) {
        adjusted = { ...word, start: word.start + shift, end: word.end + shift };
      } else return [];
      return nextText.slice(adjusted.start, adjusted.end) === adjusted.text ? [adjusted] : [];
    });
  }

  private isTopLevelDocument(): boolean {
    try {
      return this.window.top === this.window;
    } catch {
      return false;
    }
  }

  private resolveIdleWaiters(): void {
    if (this.timer !== null) return;
    for (const resolve of this.idleWaiters) resolve();
    this.idleWaiters.clear();
  }
}
