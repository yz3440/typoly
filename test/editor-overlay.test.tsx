import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EditorOverlay, positionSuggestionCard } from "../src/content/editor-overlay.tsx";
import type { OverlayIssue } from "../src/content/editor-overlay.tsx";

const ISSUE: OverlayIssue = {
  id: "issue-0-4",
  opportunity: {
    start: 0,
    end: 4,
    original: "work",
    candidates: ["wrok", "wrk", "workk"],
  },
  rects: [{ left: 40, top: 40, width: 32, height: 16 }],
};

function rectangle(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function key(window: JSDOM["window"], target: Element, value: string, shiftKey = false): KeyboardEvent {
  const event = new window.KeyboardEvent("keydown", {
    key: value,
    shiftKey,
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("positionSuggestionCard", () => {
  it.each([
    {
      name: "places below the last visual line",
      anchors: [
        { left: 40, top: 40, width: 32, height: 16 },
        { left: 60, top: 60, width: 28, height: 16 },
      ],
      card: { width: 208, height: 130 },
      viewport: { width: 800, height: 600 },
      expected: { left: 60, top: 82 },
    },
    {
      name: "flips above the first line using the measured height",
      anchors: [{ left: 330, top: 270, width: 20, height: 16 }],
      card: { width: 208, height: 120 },
      viewport: { width: 360, height: 320 },
      expected: { left: 144, top: 144 },
    },
    {
      name: "clamps both axes to the viewport gutter",
      anchors: [{ left: -20, top: 2, width: 12, height: 8 }],
      card: { width: 208, height: 164 },
      viewport: { width: 224, height: 180 },
      expected: { left: 8, top: 8 },
    },
  ])("$name", ({ anchors, card, viewport, expected }) => {
    expect(positionSuggestionCard(anchors, null, card, viewport)).toEqual(expected);
  });

  it("uses a valid fallback and rejects a missing anchor", () => {
    const fallback = { left: 20, top: 20, width: 100, height: 20 };
    expect(positionSuggestionCard([], fallback, { width: 208, height: 98 }, { width: 500, height: 400 }))
      .toEqual({ left: 20, top: 46 });
    expect(positionSuggestionCard([], null, { width: 208, height: 98 }, { width: 500, height: 400 }))
      .toBeNull();
  });
});

describe("EditorOverlay command menu", () => {
  function setup(issue: OverlayIssue = ISSUE) {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", {
      pretendToBeVisual: true,
      url: "https://example.com/editor",
    });
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("window", dom.window);
    Object.defineProperty(dom.window, "innerWidth", { configurable: true, value: 360 });
    Object.defineProperty(dom.window, "innerHeight", { configurable: true, value: 320 });
    const choose = vi.fn();
    const dismiss = vi.fn();
    const overlay = new EditorOverlay({
      document: dom.window.document,
      window: dom.window as unknown as Window,
      stylesheetUrl: "",
      onChoose: choose,
      onDismiss: dismiss,
    });
    overlay.update({ issues: [issue] });
    return { dom, overlay, choose, dismiss };
  }

  it("positions from the card's actual dimensions and recalculates after layout updates", () => {
    const issue = { ...ISSUE, rects: [{ left: 330, top: 270, width: 20, height: 16 }] };
    const { dom, overlay } = setup(issue);
    const original = dom.window.HTMLElement.prototype.getBoundingClientRect;
    dom.window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
      return this.hasAttribute("data-typoly-suggestion-card")
        ? rectangle(0, 0, 208, 120)
        : original.call(this);
    };

    overlay.showSuggestion(issue);
    let card = overlay.shadowRoot.querySelector<HTMLElement>("[data-typoly-suggestion-card]");
    expect(card?.style.left).toBe("144px");
    expect(card?.style.top).toBe("144px");
    expect(card?.style.visibility).toBe("visible");

    const moved = { ...issue, rects: [{ left: 40, top: 40, width: 20, height: 16 }] };
    overlay.update({ issues: [moved] });
    card = overlay.shadowRoot.querySelector<HTMLElement>("[data-typoly-suggestion-card]");
    expect(card?.style.left).toBe("40px");
    expect(card?.style.top).toBe("62px");
    overlay.destroy();
    dom.window.close();
  });

  it("previews a suggestion without stealing editor focus", async () => {
    const { dom, overlay } = setup();
    const input = dom.window.document.createElement("input");
    dom.window.document.body.append(input);
    input.value = "work people";
    input.focus();
    input.setSelectionRange(7, 7);
    overlay.showSuggestion(ISSUE, undefined, false);
    await Promise.resolve();
    expect(overlay.isSuggestionOpen()).toBe(true);
    expect(dom.window.document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(7);
    overlay.hideSuggestion();
    expect(dom.window.document.activeElement).toBe(input);
    overlay.destroy();
    dom.window.close();
  });

  it("exposes complete instructions and supports command-menu keyboard behavior", async () => {
    const { dom, overlay, choose, dismiss } = setup();
    overlay.showSuggestion(ISSUE);
    await Promise.resolve();

    const card = overlay.shadowRoot.querySelector<HTMLElement>("[data-typoly-suggestion-card]");
    const candidates = [...overlay.shadowRoot.querySelectorAll<HTMLButtonElement>("[data-typoly-candidate]")];
    const close = overlay.shadowRoot.querySelector<HTMLButtonElement>("[data-typoly-close]");
    expect(card?.getAttribute("role")).toBe("dialog");
    expect(card?.textContent).toContain("Choose a typo replacement for work");
    expect(close?.getAttribute("aria-label")).toBe("Dismiss suggestions");
    expect(overlay.shadowRoot.activeElement).toBe(candidates[0]);

    expect(key(dom.window, candidates[0] as Element, "ArrowUp").defaultPrevented).toBe(true);
    expect(overlay.shadowRoot.activeElement).toBe(candidates[2]);
    expect(key(dom.window, candidates[2] as Element, "ArrowDown").defaultPrevented).toBe(true);
    expect(overlay.shadowRoot.activeElement).toBe(candidates[0]);
    expect(key(dom.window, candidates[0] as Element, "End").defaultPrevented).toBe(true);
    expect(overlay.shadowRoot.activeElement).toBe(candidates[2]);
    expect(key(dom.window, candidates[2] as Element, "Home").defaultPrevented).toBe(true);
    expect(overlay.shadowRoot.activeElement).toBe(candidates[0]);

    expect(key(dom.window, candidates[0] as Element, "Tab").defaultPrevented).toBe(false);
    expect(key(dom.window, candidates[0] as Element, "Tab", true).defaultPrevented).toBe(false);
    close?.focus();
    expect(key(dom.window, close as Element, "ArrowDown").defaultPrevented).toBe(false);
    expect(overlay.shadowRoot.activeElement).toBe(close);
    candidates[0]?.focus();
    key(dom.window, candidates[0] as Element, "Enter");
    expect(choose).toHaveBeenCalledWith(ISSUE, "wrok");
    key(dom.window, candidates[0] as Element, "Escape");
    expect(dismiss).toHaveBeenCalled();
    overlay.destroy();
    dom.window.close();
  });

  it("renders the inactive state before reporting an issue that disappeared", () => {
    const { dom, overlay, dismiss } = setup();
    overlay.showSuggestion(ISSUE);
    expect(overlay.isSuggestionOpen()).toBe(true);

    overlay.update({ issues: [] });

    expect(overlay.isSuggestionOpen()).toBe(false);
    expect(overlay.shadowRoot.querySelector("[data-typoly-suggestion-card]")).toBeNull();
    expect(dismiss).toHaveBeenCalledWith(true);
    overlay.destroy();
    dom.window.close();
  });

  it("preserves complete accessible text when visible labels need truncation", () => {
    const original = "extraordinarilylongoriginalword";
    const candidate = "extraordinarilylongcandidateword";
    const issue: OverlayIssue = {
      ...ISSUE,
      opportunity: { ...ISSUE.opportunity, original, candidates: [candidate] },
    };
    const { dom, overlay } = setup(issue);
    overlay.showSuggestion(issue);

    const heading = overlay.shadowRoot.querySelector<HTMLElement>("#typoly-suggestion-title");
    const command = overlay.shadowRoot.querySelector<HTMLButtonElement>("[data-typoly-candidate]");
    expect(heading?.title).toBe(original);
    expect(heading?.getAttribute("aria-label")).toContain(original);
    expect(heading?.textContent).toBe(original);
    expect(command?.title).toBe(candidate);
    expect(command?.getAttribute("aria-label")).toBe(`Replace ${original} with ${candidate}`);
    expect(command?.textContent).toBe(candidate);

    overlay.destroy();
    dom.window.close();
  });
});
