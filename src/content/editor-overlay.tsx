import { extensionApi } from "../shared/browser.ts";
import * as stylex from "@stylexjs/stylex";
import { render } from "preact";

import type { TypoOpportunity } from "../core/analyzer.ts";

export interface OverlayRectangle {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OverlaySize {
  width: number;
  height: number;
}

export interface OverlayIssue {
  id: string;
  opportunity: TypoOpportunity;
  rects: readonly OverlayRectangle[];
}

export interface MirrorLayout {
  style: preact.JSX.CSSProperties;
  contentStyle: preact.JSX.CSSProperties;
  text: string;
}

export interface EditorOverlayLayout {
  issues: readonly OverlayIssue[];
  mirror?: MirrorLayout;
}

export interface EditorOverlayOptions {
  document: Document;
  window?: Window;
  stylesheetUrl?: string;
  onChoose(issue: OverlayIssue, candidate: string): void;
  onDismiss(restoreSelection: boolean): void;
  onUnavailable?(): void;
}

const revealCard = stylex.keyframes({
  from: { opacity: 0, transform: "translateY(1px)" },
  to: { opacity: 1, transform: "translateY(0)" },
});

const styles = stylex.create({
  layer: {
    position: "fixed",
    inset: 0,
    zIndex: 2147483647,
    pointerEvents: "none",
    fontFamily: "Arial, Helvetica, sans-serif",
  },
  mirror: {
    position: "fixed",
    overflow: "hidden",
    pointerEvents: "none",
    backgroundColor: "transparent",
    color: "transparent",
    forcedColorAdjust: "none",
  },
  mirrorContent: {
    minWidth: "100%",
    minHeight: "100%",
    color: "transparent",
    forcedColorAdjust: "none",
  },
  opportunityText: {
    color: "transparent",
    textDecorationLine: "underline",
    textDecorationStyle: "wavy",
    textDecorationColor: {
      default: "#111",
      "@media (forced-colors: active)": "CanvasText",
    },
    textDecorationThickness: "1.5px",
    textUnderlineOffset: "3px",
    forcedColorAdjust: "none",
  },
  opportunityRect: {
    position: "fixed",
    height: "3px",
    backgroundImage: {
      default: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='6' height='3' viewBox='0 0 6 3'%3E%3Cpath d='M0 2 Q1.5 0 3 2 T6 2' fill='none' stroke='%23111' stroke-width='1.25'/%3E%3C/svg%3E\")",
      "@media (forced-colors: active)": "none",
    },
    backgroundPosition: "left bottom",
    backgroundRepeat: "repeat-x",
    backgroundSize: "6px 3px",
    borderBottomWidth: {
      default: 0,
      "@media (forced-colors: active)": "2px",
    },
    borderBottomStyle: "solid",
    borderBottomColor: "CanvasText",
    boxSizing: "border-box",
    pointerEvents: "none",
  },
  card: {
    position: "fixed",
    width: "max-content",
    maxWidth: "calc(100vw - 16px)",
    maxHeight: "calc(100vh - 16px)",
    boxSizing: "border-box",
    padding: 0,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "#111",
    borderRadius: "2px",
    backgroundColor: {
      default: "#fff",
      "@media (forced-colors: active)": "Canvas",
    },
    color: {
      default: "#111",
      "@media (forced-colors: active)": "CanvasText",
    },
    boxShadow: {
      default: "0 4px 14px rgba(0, 0, 0, 0.16)",
      "@media (forced-colors: active)": "none",
    },
    overflowY: "auto",
    pointerEvents: "auto",
    fontFamily: "Arial, Helvetica, sans-serif",
    fontSize: "13px",
    lineHeight: 1,
    forcedColorAdjust: "auto",
    animationName: {
      default: revealCard,
      "@media (prefers-reduced-motion: reduce)": "none",
    },
    animationDuration: "90ms",
    animationTimingFunction: "ease-out",
    animationIterationCount: 1,
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    height: "32px",
    minWidth: 0,
    paddingLeft: "10px",
    paddingRight: "4px",
    boxSizing: "border-box",
  },
  original: {
    flexGrow: 1,
    minWidth: 0,
    margin: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontWeight: 700,
  },
  close: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: "24px",
    height: "24px",
    marginLeft: "6px",
    padding: 0,
    borderWidth: 0,
    borderRadius: "2px",
    backgroundColor: {
      default: "transparent",
      ":hover": "#f1f1f1",
      ":focus-visible": "#f1f1f1",
      ":active": "#e5e5e5",
    },
    color: {
      default: "#666",
      ":hover": "#111",
      ":focus-visible": "#111",
      ":active": "#111",
    },
    font: "inherit",
    fontSize: "17px",
    lineHeight: 1,
    cursor: "pointer",
    outlineWidth: {
      default: 0,
      ":focus-visible": "2px",
    },
    outlineStyle: "solid",
    outlineColor: "CanvasText",
    outlineOffset: "-2px",
    transitionProperty: "background-color, color",
    transitionDuration: {
      default: "90ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
    forcedColorAdjust: "auto",
  },
  candidates: {
    display: "block",
  },
  candidate: {
    display: "block",
    width: "100%",
    height: "32px",
    boxSizing: "border-box",
    paddingLeft: "10px",
    paddingRight: "10px",
    borderTopWidth: "1px",
    borderRightWidth: 0,
    borderBottomWidth: 0,
    borderLeftWidth: 0,
    borderTopStyle: "solid",
    borderTopColor: "#dedede",
    borderRadius: 0,
    backgroundColor: {
      default: "#fff",
      ":hover": "#f3f3f3",
      ":focus-visible": "#f3f3f3",
      ":active": "#111",
    },
    color: {
      default: "#111",
      ":active": "#fff",
    },
    font: "inherit",
    textAlign: "left",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    cursor: "pointer",
    outlineWidth: {
      default: 0,
      ":focus-visible": "2px",
    },
    outlineStyle: "solid",
    outlineColor: "CanvasText",
    outlineOffset: "-2px",
    transitionProperty: "background-color, color",
    transitionDuration: {
      default: "90ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
    forcedColorAdjust: "auto",
  },
  visuallyHidden: {
    position: "absolute",
    width: "1px",
    height: "1px",
    margin: "-1px",
    padding: 0,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    borderWidth: 0,
  },
});

const CARD_WIDTH = 208;
const CARD_HEADER_HEIGHT = 32;
const CANDIDATE_HEIGHT = 32;
const CARD_GAP = 6;
const VIEWPORT_GUTTER = 8;
const TITLE_ID = "typoly-suggestion-title";
const INSTRUCTIONS_ID = "typoly-suggestion-instructions";

function defaultStylesheetUrl(): string {
  try {
    return extensionApi().runtime.getURL("assets/editor.css") ?? "";
  } catch {
    return "";
  }
}

function finiteRectangle(rectangle: OverlayRectangle): boolean {
  return Number.isFinite(rectangle.left) && Number.isFinite(rectangle.top)
    && Number.isFinite(rectangle.width) && Number.isFinite(rectangle.height)
    && rectangle.width >= 0 && rectangle.height >= 0;
}

function containsPoint(rectangle: OverlayRectangle, x: number, y: number): boolean {
  const tolerance = 4;
  return x >= rectangle.left - tolerance && x <= rectangle.left + rectangle.width + tolerance
    && y >= rectangle.top - tolerance && y <= rectangle.top + rectangle.height + tolerance;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum));
}

/**
 * Places the measured menu against the line nearest its chosen side. The
 * function stays DOM-free so edge collision behavior can be tested exactly.
 */
export function positionSuggestionCard(
  rectangles: readonly OverlayRectangle[],
  fallbackAnchor: OverlayRectangle | null,
  card: OverlaySize,
  viewport: OverlaySize,
): { left: number; top: number } | null {
  const valid = rectangles.filter(finiteRectangle).sort((left, right) =>
    left.top - right.top || left.left - right.left);
  if (valid.length === 0 && fallbackAnchor && finiteRectangle(fallbackAnchor)) valid.push(fallbackAnchor);
  const first = valid[0];
  const last = valid[valid.length - 1];
  if (!first || !last) return null;

  const width = Number.isFinite(card.width) && card.width >= 0 ? card.width : 0;
  const height = Number.isFinite(card.height) && card.height >= 0 ? card.height : 0;
  const viewportWidth = Number.isFinite(viewport.width) && viewport.width >= 0 ? viewport.width : 0;
  const viewportHeight = Number.isFinite(viewport.height) && viewport.height >= 0 ? viewport.height : 0;
  const below = last.top + last.height + CARD_GAP;
  const above = first.top - height - CARD_GAP;
  const fitsBelow = below + height <= viewportHeight - VIEWPORT_GUTTER;
  const rawTop = fitsBelow ? below : above;
  const rawLeft = fitsBelow ? last.left : first.left;

  return {
    left: clamp(rawLeft, VIEWPORT_GUTTER, viewportWidth - width - VIEWPORT_GUTTER),
    top: clamp(rawTop, VIEWPORT_GUTTER, viewportHeight - height - VIEWPORT_GUTTER),
  };
}

function renderMirrorText(text: string, issues: readonly OverlayIssue[]): preact.ComponentChildren {
  const children: preact.ComponentChildren[] = [];
  let cursor = 0;
  const sorted = [...issues].sort((left, right) => left.opportunity.start - right.opportunity.start);
  for (const issue of sorted) {
    const { start, end } = issue.opportunity;
    if (start < cursor || end <= start || end > text.length) continue;
    if (start > cursor) children.push(text.slice(cursor, start));
    children.push(<span key={issue.id} data-typoly-issue-id={issue.id}
      {...stylex.props(styles.opportunityText)}>{text.slice(start, end)}</span>);
    cursor = end;
  }
  if (cursor < text.length) children.push(text.slice(cursor));
  // A terminal marker preserves the final empty line and trailing spaces in mirrors.
  children.push(<span key="terminal">&#8203;</span>);
  return children;
}

interface OverlayViewProps {
  layout: EditorOverlayLayout;
  activeIssue: OverlayIssue | null;
  cardPosition: { left: number; top: number } | null;
  onChoose(issue: OverlayIssue, candidate: string): void;
  onDismiss(): void;
}

function candidateButtons(card: HTMLElement): HTMLButtonElement[] {
  return [...card.querySelectorAll<HTMLButtonElement>("[data-typoly-candidate]")];
}

function handleCardKeyDown(event: preact.JSX.TargetedKeyboardEvent<HTMLElement>, onDismiss: () => void): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    onDismiss();
    return;
  }
  if (event.key === "Tab") return;

  const card = event.currentTarget;
  const candidates = candidateButtons(card);
  if (candidates.length === 0) return;
  const target = event.target as HTMLElement | null;
  const isControl = target && typeof target.matches === "function" && target.matches("[data-typoly-menu-control]");
  const currentIndex = isControl ? candidates.indexOf(target as HTMLButtonElement) : -1;
  if (event.key === "Enter" && isControl) {
    event.preventDefault();
    target.click();
    return;
  }
  if (currentIndex < 0) return;

  let next: HTMLButtonElement | undefined;
  if (event.key === "ArrowDown") next = candidates[(currentIndex + 1 + candidates.length) % candidates.length];
  else if (event.key === "ArrowUp") {
    next = candidates[(currentIndex - 1 + candidates.length) % candidates.length];
  } else if (event.key === "Home") next = candidates[0];
  else if (event.key === "End") next = candidates[candidates.length - 1];
  else return;

  event.preventDefault();
  next?.focus({ preventScroll: true });
}

function OverlayView({ layout, activeIssue, cardPosition, onChoose, onDismiss }: OverlayViewProps): preact.JSX.Element {
  return <div {...stylex.props(styles.layer)} data-typoly-overlay-layer>
    {layout.mirror ? <div {...stylex.props(styles.mirror)} style={layout.mirror.style}
      data-typoly-mirror aria-hidden="true">
      <div {...stylex.props(styles.mirrorContent)} style={layout.mirror.contentStyle}>
        {renderMirrorText(layout.mirror.text, layout.issues)}
      </div>
    </div> : layout.issues.flatMap((issue) => issue.rects.map((rectangle, index) =>
      <span key={`${issue.id}:${index}`} data-typoly-issue-id={issue.id}
        {...stylex.props(styles.opportunityRect)} style={{
          left: `${rectangle.left}px`, top: `${rectangle.top + rectangle.height - 3}px`,
          width: `${rectangle.width}px`,
        }} />))}
    {activeIssue ? <section role="dialog" aria-labelledby={TITLE_ID} aria-describedby={INSTRUCTIONS_ID}
      data-typoly-suggestion-card {...stylex.props(styles.card)}
      style={{
        left: `${cardPosition?.left ?? VIEWPORT_GUTTER}px`,
        top: `${cardPosition?.top ?? VIEWPORT_GUTTER}px`,
        visibility: cardPosition ? "visible" : "hidden",
      }} onKeyDown={(event) => handleCardKeyDown(event, onDismiss)}>
      <header {...stylex.props(styles.cardHeader)}>
        <h2 id={TITLE_ID} aria-label={`Typoly suggestions for ${activeIssue.opportunity.original}`}
          title={activeIssue.opportunity.original} {...stylex.props(styles.original)}>
          {activeIssue.opportunity.original}
        </h2>
        <button type="button" data-typoly-menu-control data-typoly-close
          aria-label="Dismiss suggestions"
          {...stylex.props(styles.close)} onClick={onDismiss}>
          <span aria-hidden="true">&#215;</span>
        </button>
      </header>
      <p id={INSTRUCTIONS_ID} {...stylex.props(styles.visuallyHidden)}>
        Choose a typo replacement for {activeIssue.opportunity.original}. Use Up and Down Arrow,
        Home, or End to move between suggestions. Press Tab to move through controls, Enter to apply,
        or Escape to close.
      </p>
      <div role="group" aria-label={`Typo replacements for ${activeIssue.opportunity.original}`}
        {...stylex.props(styles.candidates)}>
        {activeIssue.opportunity.candidates.map((candidate, index) => <button
          key={candidate} type="button" data-typoly-menu-control data-typoly-candidate={candidate}
          data-typoly-autofocus={index === 0 ? "true" : undefined}
          aria-label={`Replace ${activeIssue.opportunity.original} with ${candidate}`}
          title={candidate}
          {...stylex.props(styles.candidate)} onClick={() => onChoose(activeIssue, candidate)}>
          {candidate}
        </button>)}
      </div>
    </section> : null}
  </div>;
}

export class EditorOverlay {
  readonly host: HTMLElement;
  readonly shadowRoot: ShadowRoot;
  private readonly document: Document;
  private readonly window: Window;
  private readonly mountPoint: HTMLElement;
  private readonly onChoose: EditorOverlayOptions["onChoose"];
  private readonly onDismiss: EditorOverlayOptions["onDismiss"];
  private readonly onUnavailable: NonNullable<EditorOverlayOptions["onUnavailable"]>;
  private layout: EditorOverlayLayout = { issues: [] };
  private activeIssueId: string | null = null;
  private fallbackAnchor: OverlayRectangle | null = null;
  private cardPlacement: { left: number; top: number } | null = null;
  private stylesheetTimer: number | null = null;
  private destroyed = false;

  constructor(options: EditorOverlayOptions) {
    this.document = options.document;
    this.window = options.window ?? options.document.defaultView ?? globalThis.window;
    this.onChoose = options.onChoose;
    this.onDismiss = options.onDismiss;
    this.onUnavailable = options.onUnavailable ?? (() => undefined);
    this.host = this.document.createElement("div");
    this.host.dataset.typolyEditorOverlay = "";
    this.host.style.setProperty("all", "initial", "important");
    this.host.style.setProperty("position", "fixed", "important");
    this.host.style.setProperty("inset", "0", "important");
    this.host.style.setProperty("z-index", "2147483647", "important");
    this.host.style.setProperty("pointer-events", "none", "important");
    this.shadowRoot = this.host.attachShadow({ mode: "open" });
    this.mountPoint = this.document.createElement("div");
    const stylesheetUrl = options.stylesheetUrl ?? defaultStylesheetUrl();
    if (stylesheetUrl) {
      this.mountPoint.style.setProperty("visibility", "hidden", "important");
      this.attachStylesheet(stylesheetUrl, 0);
    }
    this.shadowRoot.append(this.mountPoint);
    (this.document.documentElement ?? this.document.body).append(this.host);
    this.render();
  }

  update(layout: EditorOverlayLayout): void {
    this.layout = layout;
    if (this.activeIssueId && !layout.issues.some((issue) => issue.id === this.activeIssueId)) {
      this.activeIssueId = null;
      this.fallbackAnchor = null;
      this.cardPlacement = null;
      this.render();
      this.onDismiss(true);
      return;
    }
    this.render();
  }

  hitTest(x: number, y: number): OverlayIssue | null {
    for (const issue of this.layout.issues) {
      if (this.rectanglesFor(issue).some((rectangle) => containsPoint(rectangle, x, y))) return issue;
    }
    return null;
  }

  showSuggestion(issue: OverlayIssue, fallbackAnchor?: OverlayRectangle, focus = true): void {
    if (!this.layout.issues.some((candidate) => candidate.id === issue.id)) return;
    this.activeIssueId = issue.id;
    this.fallbackAnchor = fallbackAnchor ?? null;
    this.cardPlacement = null;
    this.render();
    if (!focus) return;
    queueMicrotask(() => {
      this.shadowRoot.querySelector<HTMLElement>("[data-typoly-autofocus=true]")?.focus({ preventScroll: true });
    });
  }

  hideSuggestion(): void {
    if (!this.activeIssueId) return;
    this.activeIssueId = null;
    this.fallbackAnchor = null;
    this.cardPlacement = null;
    this.render();
  }

  isSuggestionOpen(): boolean {
    return this.activeIssueId !== null;
  }

  containsEvent(event: Event): boolean {
    return event.composedPath().includes(this.host);
  }

  containsFocus(): boolean {
    return this.document.activeElement === this.host && this.shadowRoot.activeElement !== null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.stylesheetTimer !== null) this.window.clearTimeout(this.stylesheetTimer);
    this.stylesheetTimer = null;
    render(null, this.mountPoint);
    this.host.remove();
    this.layout = { issues: [] };
    this.activeIssueId = null;
    this.cardPlacement = null;
  }

  private activeIssue(): OverlayIssue | null {
    return this.layout.issues.find((issue) => issue.id === this.activeIssueId) ?? null;
  }

  private attachStylesheet(url: string, attempt: number): void {
    const link = this.document.createElement("link");
    link.rel = "stylesheet";
    link.href = url;
    let settled = false;
    const finish = (loaded: boolean): void => {
      if (settled || this.destroyed) return;
      settled = true;
      if (this.stylesheetTimer !== null) this.window.clearTimeout(this.stylesheetTimer);
      this.stylesheetTimer = null;
      if (loaded) {
        this.mountPoint.style.removeProperty("visibility");
        this.render();
        return;
      }
      link.remove();
      if (attempt === 0) {
        const separator = url.includes("?") ? "&" : "?";
        this.attachStylesheet(`${url}${separator}typoly-style-retry=1`, 1);
      } else this.onUnavailable();
    };
    link.addEventListener("load", () => finish(true), { once: true });
    link.addEventListener("error", () => finish(false), { once: true });
    this.shadowRoot.prepend(link);
    this.stylesheetTimer = this.window.setTimeout(() => finish(false), 3_000);
  }

  private rectanglesFor(issue: OverlayIssue): OverlayRectangle[] {
    const provided = issue.rects.filter(finiteRectangle);
    if (provided.length > 0) return provided;
    const nodes = [...this.shadowRoot.querySelectorAll<HTMLElement>("[data-typoly-issue-id]")]
      .filter((node) => node.dataset.typolyIssueId === issue.id);
    const measured = [...nodes].flatMap((node) => [...node.getClientRects()].map((rectangle) => ({
      left: rectangle.left, top: rectangle.top, width: rectangle.width, height: rectangle.height,
    }))).filter(finiteRectangle);
    return measured;
  }

  private positionCard(issue: OverlayIssue): void {
    const card = this.shadowRoot.querySelector<HTMLElement>("[data-typoly-suggestion-card]");
    if (!card) return;
    const measured = card.getBoundingClientRect();
    const maximumWidth = Math.max(0, this.window.innerWidth - VIEWPORT_GUTTER * 2);
    const fallbackHeight = CARD_HEADER_HEIGHT + CANDIDATE_HEIGHT * issue.opportunity.candidates.length + 2;
    const size = {
      width: measured.width > 0 ? measured.width : Math.min(CARD_WIDTH, maximumWidth),
      height: measured.height > 0 ? measured.height : fallbackHeight,
    };
    const placement = positionSuggestionCard(
      this.rectanglesFor(issue),
      this.fallbackAnchor,
      size,
      { width: this.window.innerWidth, height: this.window.innerHeight },
    );
    this.cardPlacement = placement;
    if (!placement) return;
    card.style.left = `${placement.left}px`;
    card.style.top = `${placement.top}px`;
    card.style.visibility = "visible";
  }

  private render(): void {
    const activeIssue = this.activeIssue();
    render(<OverlayView layout={this.layout} activeIssue={activeIssue}
      cardPosition={this.cardPlacement} onChoose={this.onChoose}
      onDismiss={() => this.onDismiss(true)} />, this.mountPoint);
    if (activeIssue) this.positionCard(activeIssue);
  }
}
