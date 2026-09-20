import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EditableController } from "../src/content/editable-controller.ts";
import type { CompactCorpus, Settings } from "../src/shared/types.ts";

const CORPUS: CompactCorpus = {
  people: [1, "poeple", 1],
  work: [2, "wrok", 1, "wrk", 1],
};
const SETTINGS: Settings = {
  schemaVersion: 4, languages: ["en"],
  enabled: true,
  intensity: 100,
  writingIntensity: 100,
  excludedHosts: [],
  writingSuggestions: true,
};

function setup(html: string, options: Partial<ConstructorParameters<typeof EditableController>[0]> = {}) {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
    pretendToBeVisual: true,
    url: "https://example.com/editor",
  });
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("window", dom.window);
  const controller = new EditableController({
    document: dom.window.document,
    window: dom.window as unknown as Window,
    hostname: "example.com",
    settings: SETTINGS,
    corpus: CORPUS,
    debounceMs: 0,
    stylesheetUrl: "data:text/css,",
    MutationObserver: dom.window.MutationObserver,
    ...options,
  });
  controller.start();
  return { dom, controller };
}

function overlay(document: Document): ShadowRoot {
  const host = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]");
  if (!host?.shadowRoot) throw new Error("Expected Typoly editor overlay");
  return host.shadowRoot;
}

function focusAtEnd(control: HTMLInputElement | HTMLTextAreaElement): void {
  control.focus();
  control.setSelectionRange(control.value.length, control.value.length);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("EditableController", () => {
  it("discovers dynamic controls, loads lazily, and applies a clicked suggestion", async () => {
    const needed = vi.fn();
    const { dom, controller } = setup("<main id='app'></main>", { corpus: null, onNeedsCorpus: needed });
    const input = dom.window.document.createElement("input");
    input.type = "text";
    input.value = "work ";
    dom.window.document.querySelector("#app")?.append(input);
    focusAtEnd(input);

    expect(controller.getActiveEditor()).toBe(input);
    expect(controller.needsCorpus()).toBe(true);
    expect(needed).toHaveBeenCalledOnce();
    controller.setCorpus(CORPUS);
    expect(controller.getOpportunities()).toMatchObject([{ start: 0, end: 4, original: "work" }]);

    const elementPrototype = dom.window.HTMLElement.prototype;
    const originalRects = elementPrototype.getClientRects;
    elementPrototype.getClientRects = function getClientRects() {
      if (this.hasAttribute("data-typoly-issue-id")) {
        return [{ left: 10, right: 50, top: 10, bottom: 26, width: 40, height: 16,
          x: 10, y: 10, toJSON: () => ({}) }] as unknown as DOMRectList;
      }
      return originalRects.call(this);
    };
    let inputs = 0;
    input.addEventListener("input", () => { inputs += 1; });
    input.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, clientX: 20, clientY: 18 }));
    const shadow = overlay(dom.window.document);
    const card = shadow.querySelector("[data-typoly-suggestion-card]");
    expect(card?.getAttribute("role")).toBe("dialog");
    const candidate = shadow.querySelector<HTMLButtonElement>("[data-typoly-candidate]");
    expect(candidate?.getAttribute("aria-label")).toContain("Replace work with");
    candidate?.click();

    expect(["wrok ", "wrk "]).toContain(input.value);
    expect(input.selectionStart).toBe(input.value.length - 1);
    expect(inputs).toBe(1);
    controller.destroy();
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).toBeNull();
    dom.window.close();
  });

  it("debounces edits, suppresses work during IME composition, and resumes afterward", async () => {
    vi.useFakeTimers();
    const finder = vi.fn(() => []);
    const { dom, controller } = setup("<textarea>work </textarea>", {
      debounceMs: 40,
      findOpportunities: finder,
    });
    const textarea = dom.window.document.querySelector("textarea") as HTMLTextAreaElement;
    focusAtEnd(textarea);
    expect(finder).toHaveBeenCalledOnce();

    textarea.dispatchEvent(new dom.window.CompositionEvent("compositionstart", { bubbles: true }));
    textarea.value = "work people ";
    textarea.dispatchEvent(new dom.window.InputEvent("input", { bubbles: true, data: "people " }));
    await vi.advanceTimersByTimeAsync(100);
    expect(finder).toHaveBeenCalledOnce();
    expect(controller.getOpportunities()).toHaveLength(0);

    textarea.dispatchEvent(new dom.window.CompositionEvent("compositionend", { bubbles: true }));
    const idle = controller.whenIdle();
    await vi.advanceTimersByTimeAsync(40);
    await idle;
    expect(finder).toHaveBeenCalledTimes(2);
    controller.destroy();
    dom.window.close();
  });

  it("supports simple contenteditable replacement with beforeinput and input", async () => {
    const { dom, controller } = setup("<div id='editor' contenteditable='plaintext-only' tabindex='0'>work </div>");
    const editor = dom.window.document.querySelector("#editor") as HTMLElement;
    editor.focus();
    const text = editor.firstChild as Text;
    const caret = dom.window.document.createRange();
    caret.setStart(text, text.data.length);
    caret.collapse(true);
    dom.window.getSelection()?.removeAllRanges();
    dom.window.getSelection()?.addRange(caret);
    dom.window.document.dispatchEvent(new dom.window.Event("selectionchange"));
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    expect(controller.getOpportunities()).toHaveLength(1);

    let beforeInputs = 0;
    let inputs = 0;
    editor.addEventListener("beforeinput", (event) => {
      beforeInputs += 1;
      expect((event as InputEvent).inputType).toBe("insertReplacementText");
    });
    editor.addEventListener("input", () => { inputs += 1; });
    const wordCaret = dom.window.document.createRange();
    wordCaret.setStart(text, 2);
    wordCaret.collapse(true);
    dom.window.getSelection()?.removeAllRanges();
    dom.window.getSelection()?.addRange(wordCaret);
    editor.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    const candidate = overlay(dom.window.document).querySelector<HTMLButtonElement>("[data-typoly-candidate]");
    expect(candidate).not.toBeNull();
    candidate?.click();
    expect(["wrok ", "wrk "]).toContain(editor.textContent);
    expect(beforeInputs).toBe(1);
    expect(inputs).toBe(1);
    expect(dom.window.document.activeElement).toBe(editor);
    controller.destroy();
    dom.window.close();
  });

  it("keeps contenteditable unchanged when beforeinput cancels an available candidate", async () => {
    const { dom, controller } = setup("<div id='editor' contenteditable tabindex='0'>work </div>");
    const editor = dom.window.document.querySelector("#editor") as HTMLElement;
    editor.focus();
    const text = editor.firstChild as Text;
    const range = dom.window.document.createRange();
    range.setStart(text, 2);
    range.collapse(true);
    dom.window.getSelection()?.removeAllRanges();
    dom.window.getSelection()?.addRange(range);
    let beforeInputs = 0;
    let inputs = 0;
    editor.addEventListener("beforeinput", (event) => {
      beforeInputs += 1;
      event.preventDefault();
    });
    editor.addEventListener("input", () => { inputs += 1; });
    editor.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    const shadow = overlay(dom.window.document);
    const candidate = shadow.querySelector<HTMLButtonElement>("[data-typoly-candidate]");
    expect(candidate).not.toBeNull();
    candidate?.click();

    const idle = controller.whenIdle();
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    await idle;
    expect(editor.textContent).toBe("work ");
    expect(beforeInputs).toBe(1);
    expect(inputs).toBe(0);
    expect(controller.getActiveEditor()).toBe(editor);
    expect(shadow.querySelector("[data-typoly-suggestion-card]")).toBeNull();
    controller.destroy();
    dom.window.close();
  });

  it("stops if a host changes eligibility during focus or beforeinput", async () => {
    const native = setup("<input value='work '>");
    const input = native.dom.window.document.querySelector("input") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new native.dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    await Promise.resolve();
    const nativeCandidate = overlay(native.dom.window.document)
      .querySelector<HTMLButtonElement>("[data-typoly-candidate]");
    input.addEventListener("focus", () => { input.type = "password"; }, { once: true });
    nativeCandidate?.click();
    expect(input.value).toBe("work ");
    expect(native.controller.getActiveEditor()).toBeNull();
    native.controller.destroy();
    native.dom.window.close();

    const rich = setup("<div contenteditable tabindex='0'>work </div>");
    const editor = rich.dom.window.document.querySelector("div") as HTMLElement;
    editor.focus();
    const text = editor.firstChild as Text;
    const range = rich.dom.window.document.createRange();
    range.setStart(text, 2);
    range.collapse(true);
    rich.dom.window.getSelection()?.removeAllRanges();
    rich.dom.window.getSelection()?.addRange(range);
    editor.dispatchEvent(new rich.dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    editor.addEventListener("beforeinput", () => editor.setAttribute("contenteditable", "false"), { once: true });
    overlay(rich.dom.window.document).querySelector<HTMLButtonElement>("[data-typoly-candidate]")?.click();
    expect(editor.textContent).toBe("work ");
    expect(rich.controller.getActiveEditor()).toBeNull();
    rich.controller.destroy();
    rich.dom.window.close();
  });

  it.each([
    ["plain text input", "<input id='target' spellcheck='false' value='work people '>"],
    ["plain textarea", "<textarea id='target' spellcheck='false'>work people </textarea>"],
    ["non-search combobox", "<input id='target' role='combobox' spellcheck='false' value='work people '>"],
    ["inherited spellcheck preference", "<div spellcheck='false'><input id='target' value='work people '></div>"],
    ["simple contenteditable", "<div id='target' contenteditable spellcheck='false'>work people </div>"],
    ["contenteditable with inherited preference", "<div spellcheck='false'><div id='target' contenteditable>work people </div></div>"],
    ["native search input", "<input id='target' type='search' spellcheck='false' value='work people '>"],
    ["Google-style search textarea", "<form role='search'><textarea id='target' name='q' role='combobox' autocomplete='off' aria-autocomplete='both' spellcheck='false'>work people </textarea></form>"],
    ["searchbox role", "<input id='target' role='searchbox' spellcheck='false' value='work people '>"],
    ["search landmark", "<search spellcheck='false'><input id='target' value='work people '></search>"],
  ])("offers enabled suggestions for %s with native spellchecking disabled", (_label, html) => {
    const { dom, controller } = setup(html);
    const field = dom.window.document.querySelector<HTMLElement>("#target")!;
    const control = field instanceof dom.window.HTMLInputElement || field instanceof dom.window.HTMLTextAreaElement
      ? field : null;
    const focusAt = (end: boolean) => {
      field.focus();
      if (control) {
        const offset = end ? control.value.length : 0;
        control.setSelectionRange(offset, offset);
      } else {
        const selection = dom.window.getSelection()!;
        selection.selectAllChildren(field);
        if (end) selection.collapseToEnd();
        else selection.collapseToStart();
      }
    };
    focusAt(true);
    expect(controller.getActiveEditor()).toBe(field);
    expect(controller.getOpportunities().map(({ original }) => original)).toEqual(["work", "people"]);
    expect(control?.value ?? field.textContent).toBe("work people ");

    const onInput = vi.fn();
    field.addEventListener("input", onInput);
    focusAt(false);
    field.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true }));
    const candidate = overlay(dom.window.document).querySelector<HTMLButtonElement>("[data-typoly-candidate]")!;
    candidate.click();
    expect(["wrok people ", "wrk people "]).toContain(control?.value ?? field.textContent);
    expect(onInput).toHaveBeenCalledOnce();
    expect(field.closest("[spellcheck]")?.getAttribute("spellcheck")).toBe("false");
    controller.destroy();
    dom.window.close();
  });

  it("keeps Writing Assist controlled by its setting and independent of native spellcheck and search roles", async () => {
    const { dom, controller } = setup(
      "<form role='search'><textarea spellcheck='false'>work people </textarea></form>",
      { settings: { ...SETTINGS, writingSuggestions: false } },
    );
    const field = dom.window.document.querySelector("textarea")!;
    focusAtEnd(field);
    expect(controller.getActiveEditor()).toBeNull();
    controller.updateSettings(SETTINGS);
    expect(controller.getActiveEditor()).toBe(field);

    dom.window.document.querySelector("form")!.removeAttribute("role");
    field.setAttribute("spellcheck", "true");
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    field.setAttribute("spellcheck", "false");
    field.dispatchEvent(new dom.window.InputEvent("input", { bubbles: true }));
    await controller.whenIdle();
    expect(controller.getActiveEditor()).toBe(field);
    expect(controller.getOpportunities()).toHaveLength(2);

    controller.updateSettings({ ...SETTINGS, writingSuggestions: false });
    expect(controller.getActiveEditor()).toBeNull();
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).toBeNull();
    expect(field.value).toBe("work people ");
    controller.destroy();
    dom.window.close();
  });

  it.each([
    ["password input", "<input id='target' type='password' spellcheck='false' value='work'>", "#target"],
    ["email input", "<input id='target' type='email' value='work'>", "#target"],
    ["readonly input", "<input id='target' readonly value='work'>", "#target"],
    ["disabled textarea", "<textarea id='target' disabled>work</textarea>", "#target"],
    ["password in search landmark", "<form role='search'><input id='target' type='password' spellcheck='false' value='work'></form>", "#target"],
    ["sensitive search control", "<input id='target' type='search' autocomplete='one-time-code' spellcheck='false' value='work'>", "#target"],
    ["readonly search textarea", "<form role='search'><textarea id='target' readonly spellcheck='false'>work</textarea></form>", "#target"],
    ["inert ancestor", "<div inert><textarea id='target'>work</textarea></div>", "#target"],
    ["hidden ancestor", "<div hidden><textarea id='target'>work</textarea></div>", "#target"],
    ["sensitive autocomplete", "<input id='target' autocomplete='one-time-code' value='work'>", "#target"],
    ["account autocomplete", "<input id='target' autocomplete='username' value='work'>", "#target"],
    ["sensitive input mode", "<input id='target' inputmode='numeric' value='work'>", "#target"],
    ["sensitive name", "<input id='target' name='api-token' spellcheck='false' value='work'>", "#target"],
    ["complex contenteditable", "<div id='target' contenteditable tabindex='0'><p>work</p></div>", "#target"],
    ["nested contenteditable", "<div contenteditable><div id='target' contenteditable tabindex='0'>work</div></div>", "#target"],
    ["ProseMirror", "<div id='target' class='ProseMirror' contenteditable tabindex='0'>work</div>", "#target"],
    ["CodeMirror", "<div class='cm-editor'><div id='target' contenteditable tabindex='0'>work</div></div>", "#target"],
    ["Monaco", "<div class='monaco-editor'><div id='target' contenteditable tabindex='0'>work</div></div>", "#target"],
    ["Slate", "<div id='target' contenteditable data-slate-editor='true' tabindex='0'>work</div>", "#target"],
    ["Lexical", "<div id='target' contenteditable data-lexical-editor='true' tabindex='0'>work</div>", "#target"],
  ])("excludes %s", (_label, html, selector) => {
    const { dom, controller } = setup(html);
    const target = dom.window.document.querySelector<HTMLElement>(selector);
    target?.focus();
    expect(controller.getActiveEditor()).toBeNull();
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).toBeNull();
    controller.destroy();
    dom.window.close();
  });

  it("excludes controls in shadow roots and ends the ephemeral session on outside focus", async () => {
    const { dom, controller } = setup("<input id='first' value='work '><div id='shadow'></div><button>Outside</button>");
    const shadow = dom.window.document.querySelector("#shadow")?.attachShadow({ mode: "open" });
    const shadowInput = dom.window.document.createElement("input");
    shadowInput.value = "work";
    shadow?.append(shadowInput);
    shadowInput.focus();
    expect(controller.getActiveEditor()).toBeNull();

    const first = dom.window.document.querySelector("#first") as HTMLInputElement;
    focusAtEnd(first);
    expect(controller.getActiveEditor()).toBe(first);
    expect(overlay(dom.window.document).querySelector("link")?.href).toBe("data:text/css,");
    (dom.window.document.querySelector("button") as HTMLButtonElement).focus();
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    expect(controller.getActiveEditor()).toBeNull();
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).toBeNull();
    controller.destroy();
    dom.window.close();
  });

  it("retries a failed editor stylesheet once and reveals the overlay after recovery", async () => {
    vi.useFakeTimers();
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    focusAtEnd(input);
    const shadow = overlay(dom.window.document);
    const mountPoint = shadow.querySelector("link")?.nextElementSibling as HTMLElement | null;
    const firstLink = shadow.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
    expect(firstLink?.href).toBe("data:text/css,");
    expect(mountPoint?.style.visibility).toBe("hidden");

    firstLink?.dispatchEvent(new dom.window.Event("error"));
    const retryLink = shadow.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
    expect(shadow.querySelectorAll('link[rel="stylesheet"]')).toHaveLength(1);
    expect(retryLink?.href).toBe("data:text/css,?typoly-style-retry=1");
    expect(controller.getActiveEditor()).toBe(input);
    expect(mountPoint?.style.visibility).toBe("hidden");

    retryLink?.dispatchEvent(new dom.window.Event("load"));
    expect(mountPoint?.style.visibility).toBe("");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(controller.getActiveEditor()).toBe(input);
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).not.toBeNull();
    controller.destroy();
    dom.window.close();
  });

  it("ends the editor session after both stylesheet attempts time out", async () => {
    vi.useFakeTimers();
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    focusAtEnd(input);
    expect(controller.getActiveEditor()).toBe(input);
    expect(overlay(dom.window.document).querySelectorAll('link[rel="stylesheet"]')).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(overlay(dom.window.document).querySelector<HTMLLinkElement>('link[rel="stylesheet"]')?.href)
      .toBe("data:text/css,?typoly-style-retry=1");
    expect(controller.getActiveEditor()).toBe(input);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(controller.getActiveEditor()).toBeNull();
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).toBeNull();
    controller.destroy();
    dom.window.close();
  });

  it("opens with Alt+Enter and restores focus and caret on Escape", async () => {
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    const shadow = overlay(dom.window.document);
    expect(shadow.querySelector("[data-typoly-suggestion-card]")).not.toBeNull();
    const firstCandidate = shadow.querySelector<HTMLElement>("[data-typoly-autofocus=true]");
    expect(firstCandidate).not.toBeNull();
    await Promise.resolve();
    expect(shadow.activeElement).toBe(firstCandidate);
    expect(dom.window.document.activeElement).toBe(shadow.host);
    firstCandidate?.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, composed: true, key: "Escape" }));
    expect(shadow.querySelector("[data-typoly-suggestion-card]")).toBeNull();
    expect(dom.window.document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
    controller.destroy();
    dom.window.close();
  });

  it("restores focus and selection when the close command dismisses suggestions", async () => {
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    await Promise.resolve();

    const shadow = overlay(dom.window.document);
    shadow.querySelector<HTMLButtonElement>("[data-typoly-close]")?.click();

    expect(shadow.querySelector("[data-typoly-suggestion-card]")).toBeNull();
    expect(dom.window.document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(2);
    controller.destroy();
    dom.window.close();
  });

  it("dismisses on an outside pointer without stealing the clicked target's focus", () => {
    const { dom, controller } = setup("<input value='work '><button id='outside'>Outside</button>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    const outside = dom.window.document.querySelector("#outside") as HTMLButtonElement;
    input.focus();
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    const shadow = overlay(dom.window.document);

    outside.dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true, composed: true }));
    expect(shadow.querySelector("[data-typoly-suggestion-card]")).toBeNull();
    outside.focus();
    expect(dom.window.document.activeElement).toBe(outside);

    controller.destroy();
    dom.window.close();
  });

  it("restores the editor when an open issue disappears during analysis", async () => {
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    await Promise.resolve();
    const shadow = overlay(dom.window.document);
    expect(shadow.querySelector("[data-typoly-suggestion-card]")).not.toBeNull();

    input.value = "plain ";
    input.dispatchEvent(new dom.window.InputEvent("input", { bubbles: true, data: "plain " }));
    const idle = controller.whenIdle();
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    await idle;

    expect(controller.getOpportunities()).toEqual([]);
    expect(shadow.querySelector("[data-typoly-suggestion-card]")).toBeNull();
    expect(dom.window.document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(2);
    controller.destroy();
    dom.window.close();
  });

  it("allows simple inline markup but skips words split across text nodes", () => {
    const { dom, controller } = setup(
      "<div id='editor' contenteditable tabindex='0'><span>wo</span><strong>rk</strong> people </div>",
    );
    const editor = dom.window.document.querySelector("#editor") as HTMLElement;
    editor.focus();
    expect(controller.getActiveEditor()).toBe(editor);
    expect(controller.getOpportunities().map((opportunity) => opportunity.original)).toEqual(["people"]);
    controller.destroy();
    dom.window.close();
  });

  it("suppresses only the applied typo and tracks it through later edits", async () => {
    const chainedCorpus: CompactCorpus = {
      people: [1, "poeple", 1],
      work: [1, "people", 1],
    };
    const { dom, controller } = setup("<input value='work people '>", { corpus: chainedCorpus });
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    overlay(dom.window.document).querySelector<HTMLButtonElement>("[data-typoly-candidate='people']")?.click();
    const idle = controller.whenIdle();
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    await idle;
    expect(input.value).toBe("people people ");
    expect(controller.getOpportunities().map(({ start, original }) => ({ start, original })))
      .toEqual([{ start: 7, original: "people" }]);

    input.value = `x ${input.value}`;
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new dom.window.InputEvent("input", { bubbles: true, data: "x " }));
    const shiftedIdle = controller.whenIdle();
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    await shiftedIdle;
    expect(controller.getOpportunities().map(({ start, original }) => ({ start, original })))
      .toEqual([{ start: 9, original: "people" }]);
    controller.destroy();
    dom.window.close();
  });

  it("revalidates the editor before applying an open suggestion", async () => {
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 2);
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { bubbles: true, altKey: true, key: "Enter" }));
    const candidate = overlay(dom.window.document).querySelector<HTMLButtonElement>("[data-typoly-candidate]");
    expect(candidate).not.toBeNull();

    input.type = "password";
    candidate?.click();

    expect(input.value).toBe("work ");
    expect(controller.getActiveEditor()).toBeNull();
    await Promise.resolve();
    controller.destroy();
    dom.window.close();
  });

  it("cleans up on detachment and resumes after a BFCache page restore", async () => {
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    focusAtEnd(input);
    input.remove();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getActiveEditor()).toBeNull();
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).toBeNull();

    const next = dom.window.document.createElement("textarea");
    next.value = "work ";
    dom.window.document.body.append(next);
    focusAtEnd(next);
    expect(controller.getActiveEditor()).toBe(next);
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pagehide"));
    expect(controller.getActiveEditor()).toBeNull();
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pageshow", { persisted: true }));
    expect(controller.getActiveEditor()).toBe(next);
    controller.destroy();
    dom.window.close();
  });

  it("gates active editors on writing, global, host, and intensity settings", () => {
    const disabledSuggestions = { ...SETTINGS, writingSuggestions: false };
    const { dom, controller } = setup("<input value='work '>", { settings: disabledSuggestions });
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    focusAtEnd(input);
    expect(controller.getActiveEditor()).toBeNull();

    controller.updateSettings(SETTINGS);
    expect(controller.getActiveEditor()).toBe(input);
    controller.updateSettings({ ...SETTINGS, excludedHosts: ["example.com"] });
    expect(controller.getActiveEditor()).toBeNull();
    controller.updateSettings(SETTINGS);
    expect(controller.getActiveEditor()).toBe(input);
    controller.updateSettings({ ...SETTINGS, writingIntensity: 0 });
    expect(controller.getActiveEditor()).toBeNull();
    controller.updateSettings({ ...SETTINGS, enabled: false });
    expect(controller.getActiveEditor()).toBeNull();

    controller.destroy();
    dom.window.close();
  });

  it("keeps writing suggestions independent of page intensity", () => {
    const { dom, controller } = setup("<input value='work '>", { settings: { ...SETTINGS, intensity: 0 } });
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    focusAtEnd(input);
    expect(controller.getOpportunities()).toMatchObject([{ original: "work" }]);
    const issues = controller.getOpportunities();
    controller.updateSettings({ ...SETTINGS, intensity: 75 });
    expect(controller.getOpportunities()).toBe(issues);
    controller.updateSettings({ ...SETTINGS, writingIntensity: 0 });
    expect(controller.getActiveEditor()).toBeNull();
    expect(controller.getOpportunities()).toHaveLength(0);
    controller.updateSettings({ ...SETTINGS, intensity: 0 });
    expect(controller.getOpportunities()).toMatchObject([{ original: "work" }]);
    controller.destroy();
    dom.window.close();
  });

  it("clears an active session when eligibility changes", async () => {
    const { dom, controller } = setup("<input value='work '>");
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    focusAtEnd(input);
    expect(controller.getActiveEditor()).toBe(input);

    input.readOnly = true;
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.getActiveEditor()).toBeNull();
    expect(dom.window.document.querySelector("[data-typoly-editor-overlay]")).toBeNull();
    controller.destroy();
    dom.window.close();
  });

  it("maps contenteditable caret boundaries to recursively flattened text", async () => {
    const { dom, controller } = setup(
      "<div id='editor' contenteditable tabindex='0'><span>work</span><span> people</span></div>",
    );
    const editor = dom.window.document.querySelector("#editor") as HTMLElement;
    editor.focus();
    const selection = dom.window.getSelection();
    const range = dom.window.document.createRange();
    range.setStart(editor, 2);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
    dom.window.document.dispatchEvent(new dom.window.Event("selectionchange"));
    const idle = controller.whenIdle();
    await new Promise((resolve) => dom.window.setTimeout(resolve, 0));
    await idle;

    expect(controller.getOpportunities().map(({ original }) => original)).toEqual(["work"]);
    controller.destroy();
    dom.window.close();
  });

  it("mirrors native typography, wrapping, scrolling, and updated geometry", async () => {
    const { dom, controller } = setup(
      "<textarea style='font: 18px/24px Arial; padding: 7px; white-space: pre-wrap'>work people </textarea>",
    );
    const textarea = dom.window.document.querySelector("textarea") as HTMLTextAreaElement;
    let bounds = { left: 12, top: 24, width: 180, height: 72 };
    textarea.getBoundingClientRect = () => ({
      ...bounds,
      right: bounds.left + bounds.width,
      bottom: bounds.top + bounds.height,
      x: bounds.left,
      y: bounds.top,
      toJSON: () => ({}),
    } as DOMRect);
    textarea.scrollLeft = 9;
    textarea.scrollTop = 15;
    focusAtEnd(textarea);

    let mirror = overlay(dom.window.document).querySelector<HTMLElement>("[data-typoly-mirror]");
    const stylesheet = overlay(dom.window.document).querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
    const mountPoint = stylesheet?.nextElementSibling as HTMLElement | null;
    expect(mountPoint?.style.visibility).toBe("hidden");
    stylesheet?.dispatchEvent(new dom.window.Event("load"));
    expect(mountPoint?.style.visibility).toBe("");
    expect(mirror?.getAttribute("aria-hidden")).toBe("true");
    let content = mirror?.firstElementChild as HTMLElement | null;
    expect(mirror?.style.left).toBe("12px");
    expect(mirror?.style.top).toBe("24px");
    expect(mirror?.style.width).toBe("180px");
    expect(mirror?.style.height).toBe("72px");
    expect(mirror?.style.fontSize).toBe("18px");
    expect(mirror?.style.whiteSpace).toBe("pre-wrap");
    expect(content?.style.transform).toBe("translate(-9px, -15px)");

    bounds = { ...bounds, top: 40 };
    textarea.dispatchEvent(new dom.window.Event("scroll"));
    await new Promise((resolve) => dom.window.requestAnimationFrame(() => resolve(undefined)));
    mirror = overlay(dom.window.document).querySelector<HTMLElement>("[data-typoly-mirror]");
    content = mirror?.firstElementChild as HTMLElement | null;
    expect(mirror?.style.top).toBe("40px");
    expect(content?.style.width).toBe("100%");

    bounds = { ...bounds, top: 64 };
    dom.window.document.body.prepend(dom.window.document.createElement("div"));
    await Promise.resolve();
    await new Promise((resolve) => dom.window.requestAnimationFrame(() => resolve(undefined)));
    mirror = overlay(dom.window.document).querySelector<HTMLElement>("[data-typoly-mirror]");
    expect(mirror?.style.top).toBe("64px");
    controller.destroy();
    dom.window.close();
  });

  it("bounds overlay work for long focused fields", () => {
    const text = Array.from({ length: 10_000 }, () => "work").join(" ") + " ";
    const { dom, controller } = setup("<textarea></textarea>");
    const textarea = dom.window.document.querySelector("textarea") as HTMLTextAreaElement;
    textarea.value = text;
    focusAtEnd(textarea);

    expect(controller.getOpportunities()).toHaveLength(250);
    expect(new Set([...overlay(dom.window.document).querySelectorAll<HTMLElement>("[data-typoly-issue-id]")]
      .map((node) => node.dataset.typolyIssueId)).size).toBe(250);
    expect(textarea.value).toBe(text);
    controller.destroy();
    dom.window.close();
  });

  it("detects controlled value updates that omit an input event", async () => {
    vi.useFakeTimers();
    const { dom, controller } = setup("<input value='work '>", { debounceMs: 0 });
    const input = dom.window.document.querySelector("input") as HTMLInputElement;
    focusAtEnd(input);
    expect(controller.getOpportunities().map(({ original }) => original)).toEqual(["work"]);

    input.value = "people ";
    const idle = controller.whenIdle();
    await vi.advanceTimersByTimeAsync(250);
    await vi.runOnlyPendingTimersAsync();
    await idle;

    expect(controller.getOpportunities().map(({ original }) => original)).toEqual(["people"]);
    controller.destroy();
    dom.window.close();
  });
});
