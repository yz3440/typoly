import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer";
import type { Browser, Extension, Page } from "puppeteer";
import { expect, test } from "vitest";
import { googleDocsMarkup } from "./helpers/google-docs.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionRoot = path.join(root, "dist", "extension");
const originalText = "work people hello";
const inputText = "work people hello";
const textareaText = "hello work people";
const contenteditableText = "people hello work";
const activeActionTitle = "Typoly active — open controls";
const inactiveActionTitle = "Typoly inactive — open controls";
const neutralActionTitle = "Typoly unavailable on this page";

declare global {
  interface Window {
    __docsFixture: { marker: string; reads: number; selections: number;
      focus(offset: number): void; text(): string; paint(): void };
  }
}

function editorMarkup(): string {
  return `<style>
    section { all: unset !important; background: rgb(255 0 255) !important; color: rgb(0 128 0) !important; }
    button { all: unset !important; background: rgb(255 0 255) !important; color: rgb(0 128 0) !important; font-size: 48px !important; }
  </style>
  <input id="editor-input" type="text" value="${inputText}">
  <textarea id="editor-textarea">${textareaText}</textarea>
  <div id="editor-contenteditable" contenteditable="true">${contenteditableText}</div>
  <input id="editor-password" type="password" value="work people">
  <input id="editor-sensitive" type="email" value="work@example.com">
  <input id="editor-no-spellcheck" type="text" spellcheck="false" value="work people">
  <div id="editor-complex" class="ProseMirror" contenteditable="true">work people</div>
  <div id="editor-shadow-host"></div>
  <script>
    document.querySelector("#editor-shadow-host").attachShadow({ mode: "open" }).innerHTML =
      '<input id="editor-shadow" type="text" value="work people">';
  </script>`;
}

function markup(frame = false, editors = false): string {
  return `<!doctype html><html><head><title>fixture</title></head><body><p id="target">${originalText}</p>${editors ? editorMarkup() : ""}${frame ? '<iframe src="/frame"></iframe>' : ""}</body></html>`;
}

function frameMarkup(): string {
  return `<!doctype html><html><body><p id="target">${originalText}</p><input id="frame-editor" type="text" value="work people"></body></html>`;
}

function largeMarkup(): string {
  const nodes = Array.from({ length: 10_000 }, (_, index) => `<span class="seed" data-index="${index}">work</span>`).join("");
  return `<!doctype html><html><body><main id="app">${nodes}</main></body></html>`;
}

async function fixtureServer(): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    if (request.url === "/large") response.end(largeMarkup());
    else if (request.url === "/frame") response.end(frameMarkup());
    else if (request.url === "/first") response.end(markup(true, true));
    else response.end(markup(true));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "0.0.0.0", resolve);
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  return { server, port: address.port };
}

async function waitForExtension(browser: Browser): Promise<Extension> {
  for (let index = 0; index < 200; index += 1) {
    const extension = [...(await browser.extensions()).values()].find((candidate) => candidate.name === "Typoly");
    if (extension) return extension;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Typoly did not register");
}

async function waitForServiceWorker(extension: Extension): Promise<void> {
  for (let index = 0; index < 100; index += 1) {
    const workers = await extension.workers();
    if (workers.some((worker) => worker.url().endsWith("/background.js"))) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Typoly service worker did not start");
}

async function openPopup(browser: Browser, extension: Extension, page: Page): Promise<{ popup: Page; renderMs: number }> {
  await page.bringToFront();
  const targetPromise = browser.waitForTarget((target) => target.type() === "page"
    && target.url().includes(extension.id) && target.url().endsWith("/popup.html"), { timeout: 10_000 });
  await extension.triggerAction(page);
  const target = await targetPromise;
  const started = performance.now();
  const popup = await target.asPage();
  assert(popup);
  const session = await popup.createCDPSession();
  await session.send("Emulation.setEmulatedMedia", {
    features: [{ name: "forced-colors", value: "none" }],
  });
  await session.detach();
  await popup.waitForSelector("[data-testid=popup-root]");
  return { popup, renderMs: performance.now() - started };
}

async function waitForActionTitle(popup: Page, expectedTitle: string): Promise<void> {
  await popup.waitForFunction(async (expected) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (typeof tab?.id !== "number") return false;
    return new Promise<boolean>((resolve) => {
      chrome.action.getTitle({ tabId: tab.id as number }, (title) => resolve(title === expected));
    });
  }, { timeout: 10_000, polling: 50 }, expectedTitle);
}

async function popupHeaderAlignmentOffset(popup: Page): Promise<number> {
  return popup.evaluate(() => {
    const wordmark = document.querySelector("#popup-title")?.getBoundingClientRect();
    const status = document.querySelector("#status-badge")?.getBoundingClientRect();
    if (!wordmark || !status) throw new Error("Popup header is missing");
    return Math.abs((wordmark.top + wordmark.bottom - status.top - status.bottom) / 2);
  });
}

async function popupStatusAppearance(popup: Page): Promise<{
  label: string;
  labelColor: string;
  indicatorColor: string;
  state: string | null;
  visualState: string | null;
}> {
  return popup.$eval("#status-badge", (node) => {
    const badge = node as HTMLElement;
    const indicator = badge.querySelector<HTMLElement>("[data-typoly-status-indicator]");
    return {
      label: badge.textContent?.trim() ?? "",
      labelColor: getComputedStyle(badge).color,
      indicatorColor: indicator ? getComputedStyle(indicator).backgroundColor : "",
      state: badge.dataset.state ?? null,
      visualState: badge.dataset.visualState ?? null,
    };
  });
}

async function waitForPopupStatusAppearance(
  popup: Page,
  label: string,
  color: string,
): Promise<Awaited<ReturnType<typeof popupStatusAppearance>>> {
  await popup.waitForFunction(({ expectedColor, expectedLabel }) => {
    const badge = document.querySelector<HTMLElement>("#status-badge");
    const indicator = badge?.querySelector<HTMLElement>("[data-typoly-status-indicator]");
    return badge?.textContent?.trim() === expectedLabel
      && getComputedStyle(badge).color === expectedColor
      && Boolean(indicator && getComputedStyle(indicator).backgroundColor === expectedColor);
  }, { timeout: 10_000, polling: 20 }, { expectedColor: color, expectedLabel: label });
  return popupStatusAppearance(popup);
}

async function waitForChanged(page: Page, changed: boolean): Promise<void> {
  await page.waitForFunction(({ text, shouldChange }) => {
    const value = document.querySelector("#target")?.textContent;
    return shouldChange ? value !== text : value === text;
  }, { timeout: 20_000, polling: 100 }, { text: originalText, shouldChange: changed });
}

async function runtimeStats(page: Page, extensionId: string): Promise<{ ownedNodes: number; replacementCount: number }> {
  for (const realm of page.extensionRealms()) {
    if ((await realm.extension())?.id === extensionId) {
      return realm.evaluate(async () => {
        const runtime = await globalThis.Typoly?.runtimePromise;
        await runtime?.controller?.whenIdle();
        return {
          ownedNodes: runtime?.controller?.ownedNodes.size ?? 0,
          replacementCount: runtime?.getPageState().replacementCount ?? 0,
        };
      });
    }
  }
  throw new Error("Typoly isolated realm was not found");
}

interface EditableStats {
  activeId: string | null;
  opportunities: Array<{ start: number; end: number; original: string; candidates: string[] }>;
}

async function editableStats(page: Page, extensionId: string): Promise<EditableStats> {
  for (const realm of page.extensionRealms()) {
    if ((await realm.extension())?.id === extensionId) {
      return realm.evaluate(async () => {
        const runtime = await globalThis.Typoly?.runtimePromise;
        await runtime?.editableController?.whenIdle();
        const active = runtime?.editableController?.getActiveEditor();
        return {
          activeId: active?.id ?? null,
          opportunities: (runtime?.editableController?.getOpportunities() ?? []).map((opportunity) => ({
            start: opportunity.start,
            end: opportunity.end,
            original: opportunity.original,
            candidates: [...opportunity.candidates],
          })),
        };
      });
    }
  }
  throw new Error("Typoly isolated realm was not found");
}

async function waitForEditableState(
  page: Page,
  extensionId: string,
  activeId: string | null,
  minimumOpportunities: number,
): Promise<EditableStats> {
  const deadline = Date.now() + 10_000;
  let latest: EditableStats = { activeId: null, opportunities: [] };
  do {
    latest = await editableStats(page, extensionId);
    if (latest.activeId === activeId && latest.opportunities.length >= minimumOpportunities) return latest;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for editor ${activeId ?? "none"}; last state was ${JSON.stringify(latest)}`);
}

async function overlayIssueCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
    if (!shadow) return 0;
    return new Set([...shadow.querySelectorAll<HTMLElement>("[data-typoly-issue-id]")]
      .map((node) => node.dataset.typolyIssueId)).size;
  });
}

async function focusNativeEditor(page: Page, selector: string, caret = 0): Promise<void> {
  await page.$eval(selector, (node, offset) => {
    const editor = node as HTMLInputElement | HTMLTextAreaElement;
    editor.focus();
    editor.setSelectionRange(offset, offset);
    document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  }, caret);
}

test("real Chrome loads MV3 and keeps popup, tabs, frames, and mutations controlled", { timeout: 120_000 }, async () => {
  const fixture = await fixtureServer();
  const observedRequests: string[] = [];
  const extensionHttpRequests: string[] = [];
  let browser: Browser | undefined;
  try {
    browser = await puppeteer.launch({
      args: ["--host-resolver-rules=MAP typoly-a.test 127.0.0.1, MAP typoly-b.test 127.0.0.1", "--no-proxy-server"],
      enableExtensions: [extensionRoot],
      headless: true,
    });
    const extension = await waitForExtension(browser);
    expect(extension.version).toBe("2.0.0");
    const observeRequests = (page: Page): void => {
      page.on("request", (request) => {
        const requestUrl = request.url();
        observedRequests.push(requestUrl);
        if (/^https?:/u.test(requestUrl)
          && JSON.stringify(request.initiator() ?? {}).includes(`chrome-extension://${extension.id}/`)) {
          extensionHttpRequests.push(requestUrl);
        }
      });
    };

    const first = await browser.newPage();
    observeRequests(first);
    await first.goto(`http://typoly-a.test:${fixture.port}/first`, { waitUntil: "domcontentloaded" });
    let opened = await openPopup(browser, extension, first);
    await waitForServiceWorker(extension);
    await waitForActionTitle(opened.popup, activeActionTitle);
    await opened.popup.waitForSelector("#intensity:not([disabled])");
    await opened.popup.waitForSelector("#status-badge[data-state=active][data-visual-state=active]");
    await opened.popup.waitForFunction(() => {
      const indicators = [...document.querySelectorAll<HTMLElement>("[data-typoly-switch-indicator]")];
      return indicators.length === 3
        && indicators.every((indicator) => getComputedStyle(indicator).backgroundColor === "rgb(255, 255, 255)"
          && getComputedStyle(indicator).borderColor === "rgb(17, 17, 17)")
        && Boolean(indicators[0]?.querySelector("[data-typoly-switch-mark]"))
        && Boolean(indicators[1]?.querySelector("[data-typoly-switch-mark]"))
        && !indicators[2]?.querySelector("[data-typoly-switch-mark]");
    });
    expect(opened.renderMs).toBeLessThan(500);
    const popupGeometry = await opened.popup.evaluate(() => {
      const root = document.querySelector<HTMLElement>("[data-testid=popup-root]");
      const header = document.querySelector<HTMLElement>("header");
      const globalGroup = document.querySelector<HTMLElement>("[role=group][aria-label='Global settings']");
      const rows = [...document.querySelectorAll<HTMLElement>("[data-testid=setting-row]")];
      const orderedControls = [...document.querySelectorAll<HTMLElement>(
        "[data-testid=setting-row], [aria-label='Page actions']",
      )].map((node) => node.dataset.testid === "setting-row"
        ? node.querySelector<HTMLInputElement>("input")?.id ?? ""
        : "page-actions");
      const switches = [...document.querySelectorAll<HTMLElement>("[data-typoly-switch-indicator]")];
      const restore = document.querySelector("#restore-page")?.getBoundingClientRect();
      const reapply = document.querySelector("#reapply-page")?.getBoundingClientRect();
      return {
        rootWidth: root?.getBoundingClientRect().width ?? 0,
        documentHeight: document.documentElement.scrollHeight,
        headerBorderBottomWidth: header ? getComputedStyle(header).borderBottomWidth : "",
        globalGroupBorderTopWidth: globalGroup ? getComputedStyle(globalGroup).borderTopWidth : "",
        rowHeights: rows.map((row) => row.getBoundingClientRect().height),
        rowLabels: rows.map((row) => row.querySelector("span")?.textContent?.trim() ?? ""),
        sectionHeadings: [...document.querySelectorAll("h2")].map((heading) => heading.textContent),
        buttonHeights: [restore?.height, reapply?.height],
        buttonGap: restore && reapply ? reapply.left - restore.right : 0,
        actionWidth: restore && reapply ? reapply.right - restore.left : 0,
        orderedControls,
        switchStates: switches.map((indicator) => ({
          state: indicator.dataset.state,
          background: getComputedStyle(indicator).backgroundColor,
          borderColor: getComputedStyle(indicator).borderColor,
          hasCross: Boolean(indicator.querySelector("[data-typoly-switch-mark]")),
        })),
        switchChecked: [...document.querySelectorAll<HTMLInputElement>("[role=switch]")]
          .map((input) => input.checked),
      };
    });
    expect(popupGeometry.rootWidth).toBe(288);
    expect(popupGeometry.documentHeight).toBeLessThanOrEqual(356);
    expect(popupGeometry.headerBorderBottomWidth).toBe("0px");
    expect(popupGeometry.globalGroupBorderTopWidth).toBe("1px");
    expect(popupGeometry.rowHeights).toEqual([36, 36, 36, 36, 36]);
    expect(popupGeometry.rowLabels).toEqual(["Everywhere", "Intensity", "This site", "Suggest Spellings", "Intensity"]);
    expect(popupGeometry.sectionHeadings).toEqual(["Content Optimization", "Writing Assist"]);
    expect(popupGeometry.buttonHeights).toEqual([26, 26]);
    expect(popupGeometry.buttonGap).toBe(6);
    expect(popupGeometry.actionWidth).toBeLessThan(200);
    expect(await popupHeaderAlignmentOffset(opened.popup)).toBeLessThanOrEqual(0.5);
    expect(popupGeometry.orderedControls).toEqual([
      "global-enabled",
      "intensity",
      "site-enabled",
      "page-actions",
      "writing-suggestions",
      "writing-intensity",
    ]);
    expect(popupGeometry.switchChecked).toEqual([true, true, false]);
    expect(popupGeometry.switchStates).toEqual([
      { state: "on", background: "rgb(255, 255, 255)", borderColor: "rgb(17, 17, 17)", hasCross: true },
      { state: "on", background: "rgb(255, 255, 255)", borderColor: "rgb(17, 17, 17)", hasCross: true },
      { state: "off", background: "rgb(255, 255, 255)", borderColor: "rgb(17, 17, 17)", hasCross: false },
    ]);
    expect(await waitForPopupStatusAppearance(opened.popup, "Active", "rgb(0, 130, 59)")).toEqual({
      label: "Active",
      labelColor: "rgb(0, 130, 59)",
      indicatorColor: "rgb(0, 130, 59)",
      state: "active",
      visualState: "active",
    });
    await opened.popup.$eval("#intensity", (node) => {
      const input = node as HTMLInputElement;
      input.value = "100";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await waitForChanged(first, true);
    await opened.popup.waitForSelector("#writing-intensity:not([disabled])");
    expect(await opened.popup.$eval("#writing-intensity", (node) => (node as HTMLInputElement).value)).toBe("50");
    await opened.popup.$eval("#writing-intensity", (node) => {
      const input = node as HTMLInputElement;
      input.value = "100";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await opened.popup.waitForSelector("#writing-suggestions:not([disabled])");
    await opened.popup.$eval("#writing-suggestions", (node) => (node as HTMLInputElement).click());
    await opened.popup.waitForFunction(() =>
      document.querySelector<HTMLInputElement>("#writing-suggestions")?.checked === true);
    await opened.popup.close();

    await focusNativeEditor(first, "#editor-input", inputText.length);
    await first.type("#editor-input", " world");
    const typedInputText = `${inputText} world`;
    await waitForEditableState(first, extension.id, "editor-input", 1);
    expect(await first.$eval("#editor-input", (node) => (node as HTMLInputElement).value)).toBe(typedInputText);
    expect(await overlayIssueCount(first)).toBeGreaterThan(0);

    const overlayResource = await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      const link = shadow?.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
      return {
        hasLayer: Boolean(shadow?.querySelector("[data-typoly-overlay-layer]")),
        stylesheet: link?.href ?? null,
      };
    });
    expect(overlayResource.hasLayer).toBe(true);
    expect(new URL(overlayResource.stylesheet as string).pathname).toBe("/assets/editor.css");

    let inputState = await editableStats(first, extension.id);
    const chosenOpportunity = inputState.opportunities[0];
    assert(chosenOpportunity);
    await focusNativeEditor(first, "#editor-input", chosenOpportunity.start);
    inputState = await waitForEditableState(first, extension.id, "editor-input", 1);
    expect(inputState.opportunities.some((opportunity) => opportunity.start === chosenOpportunity.start)).toBe(true);

    const underlineGeometry = await first.evaluate((issueId) => {
      const editor = document.querySelector<HTMLInputElement>("#editor-input");
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      const issue = shadow?.querySelector<HTMLElement>(`[data-typoly-issue-id="${issueId}"]`);
      if (!editor || !issue) return null;
      const editorRect = editor.getBoundingClientRect();
      const issueRect = issue.getBoundingClientRect();
      return {
        x: issueRect.left + issueRect.width / 2,
        y: issueRect.top + issueRect.height / 2,
        issue: { left: issueRect.left, top: issueRect.top, right: issueRect.right, bottom: issueRect.bottom },
        editor: { left: editorRect.left, top: editorRect.top, right: editorRect.right, bottom: editorRect.bottom },
      };
    }, `issue-${chosenOpportunity.start}-${chosenOpportunity.end}`);
    assert(underlineGeometry);
    expect(underlineGeometry.issue.right).toBeGreaterThan(underlineGeometry.issue.left);
    expect(underlineGeometry.issue.bottom).toBeGreaterThan(underlineGeometry.issue.top);
    expect(underlineGeometry.issue.left).toBeGreaterThanOrEqual(underlineGeometry.editor.left);
    expect(underlineGeometry.issue.right).toBeLessThanOrEqual(underlineGeometry.editor.right);
    expect(underlineGeometry.issue.top).toBeGreaterThanOrEqual(underlineGeometry.editor.top);
    expect(underlineGeometry.issue.bottom).toBeLessThanOrEqual(underlineGeometry.editor.bottom);
    await first.mouse.click(underlineGeometry.x, underlineGeometry.y);
    await first.waitForFunction(() => Boolean(document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")
      ?.shadowRoot?.querySelector("[data-typoly-suggestion-card]")));
    expect(await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      return shadow?.activeElement?.getAttribute("data-typoly-candidate") ?? null;
    })).toBeTruthy();
    await first.keyboard.press("Tab");
    expect(await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      const candidates = [...(shadow?.querySelectorAll<HTMLElement>("[data-typoly-candidate]") ?? [])];
      return shadow?.activeElement === candidates[1];
    })).toBe(true);
    await first.keyboard.down("Shift");
    await first.keyboard.press("Tab");
    await first.keyboard.up("Shift");
    expect(await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      return shadow?.activeElement === shadow?.querySelector("[data-typoly-candidate]");
    })).toBe(true);
    await first.keyboard.press("End");
    const lastCandidate = await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      const candidates = [...(shadow?.querySelectorAll<HTMLElement>("[data-typoly-candidate]") ?? [])];
      return {
        active: shadow?.activeElement?.getAttribute("data-typoly-candidate") ?? null,
        last: candidates.at(-1)?.dataset.typolyCandidate ?? null,
      };
    });
    expect(lastCandidate.active).toBe(lastCandidate.last);
    await first.keyboard.press("ArrowDown");
    expect(await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      return shadow?.activeElement === shadow?.querySelector("[data-typoly-candidate]");
    })).toBe(true);
    await first.keyboard.press("Escape");
    await first.waitForFunction(() => !document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")
      ?.shadowRoot?.querySelector("[data-typoly-suggestion-card]"));
    await focusNativeEditor(first, "#editor-input", chosenOpportunity.start);
    await first.keyboard.down("Alt");
    await first.keyboard.press("Enter");
    await first.keyboard.up("Alt");
    await first.waitForFunction(() => Boolean(document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")
      ?.shadowRoot?.querySelector("[data-typoly-suggestion-card]")));

    const suggestionCard = await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      const card = shadow?.querySelector<HTMLElement>("[data-typoly-suggestion-card]");
      const candidate = shadow?.querySelector<HTMLButtonElement>("[data-typoly-candidate]");
      if (!card || !candidate) return null;
      const candidates = shadow?.querySelectorAll("[data-typoly-candidate]") ?? [];
      const cardStyle = getComputedStyle(card);
      const candidateStyle = getComputedStyle(candidate);
      const focusedStyle = shadow?.activeElement instanceof HTMLElement
        ? getComputedStyle(shadow.activeElement)
        : null;
      return {
        candidate: candidate.dataset.typolyCandidate ?? "",
        candidateCount: candidates.length,
        cardBackground: cardStyle.backgroundColor,
        cardColor: cardStyle.color,
        cardFontSize: cardStyle.fontSize,
        cardWidth: cardStyle.width,
        labelsFit: [...card.querySelectorAll<HTMLElement>("h2, [data-typoly-candidate]")]
          .every((label) => label.scrollWidth <= label.clientWidth),
        cardRect: {
          left: card.getBoundingClientRect().left,
          top: card.getBoundingClientRect().top,
          right: card.getBoundingClientRect().right,
          bottom: card.getBoundingClientRect().bottom,
          height: card.getBoundingClientRect().height,
        },
        candidateCenter: {
          x: candidate.getBoundingClientRect().left + candidate.getBoundingClientRect().width / 2,
          y: candidate.getBoundingClientRect().top + candidate.getBoundingClientRect().height / 2,
        },
        viewport: { width: innerWidth, height: innerHeight },
        candidateBackground: candidateStyle.backgroundColor,
        candidateColor: candidateStyle.color,
        focusedOutlineWidth: focusedStyle?.outlineWidth ?? "",
      };
    });
    assert(suggestionCard?.candidate);
    expect(suggestionCard.candidateCount).toBe(3);
    expect(suggestionCard).toMatchObject({
      cardBackground: "rgb(255, 255, 255)",
      cardColor: "rgb(17, 17, 17)",
      cardFontSize: "13px",
      labelsFit: true,
      candidateBackground: "rgb(255, 255, 255)",
      candidateColor: "rgb(17, 17, 17)",
      focusedOutlineWidth: "2px",
    });
    expect(Number.parseFloat(suggestionCard.cardWidth)).toBeGreaterThan(0);
    expect(Number.parseFloat(suggestionCard.cardWidth)).toBeLessThan(208);
    expect(suggestionCard.cardRect.height).toBeLessThanOrEqual(140);
    expect(suggestionCard.cardRect.left).toBeGreaterThanOrEqual(8);
    expect(suggestionCard.cardRect.top).toBeGreaterThanOrEqual(8);
    expect(suggestionCard.cardRect.right).toBeLessThanOrEqual(suggestionCard.viewport.width - 8);
    expect(suggestionCard.cardRect.bottom).toBeLessThanOrEqual(suggestionCard.viewport.height - 8);
    await first.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    expect(await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      const card = shadow?.querySelector<HTMLElement>("[data-typoly-suggestion-card]");
      const candidate = shadow?.querySelector<HTMLElement>("[data-typoly-candidate]");
      return {
        animationName: card ? getComputedStyle(card).animationName : "",
        transitionDuration: candidate ? getComputedStyle(candidate).transitionDuration : "",
      };
    })).toEqual({ animationName: "none", transitionDuration: "0s" });
    await first.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);

    await first.evaluate(() => {
      const events: Array<{ bubbles: boolean; inputType: string | null; targetId: string; value: string }> = [];
      (globalThis as typeof globalThis & { __typolyInputEvents?: typeof events }).__typolyInputEvents = events;
      document.body.addEventListener("input", (event) => {
        const target = event.target as HTMLInputElement;
        events.push({
          bubbles: event.bubbles,
          inputType: event instanceof InputEvent ? event.inputType : null,
          targetId: target.id,
          value: target.value,
        });
      }, { once: true });
    });
    await first.mouse.click(suggestionCard.candidateCenter.x, suggestionCard.candidateCenter.y);
    const chosenInputText = typedInputText.slice(0, chosenOpportunity.start)
      + suggestionCard.candidate
      + typedInputText.slice(chosenOpportunity.end);
    await first.waitForFunction((expected) => {
      const editor = document.querySelector<HTMLInputElement>("#editor-input");
      return editor?.value === expected && document.activeElement === editor;
    }, {}, chosenInputText);
    const replacementState = await first.evaluate(() => {
      const editor = document.querySelector<HTMLInputElement>("#editor-input");
      const events = (globalThis as typeof globalThis & {
        __typolyInputEvents?: Array<{ bubbles: boolean; inputType: string | null; targetId: string; value: string }>;
      }).__typolyInputEvents ?? [];
      return {
        activeId: document.activeElement?.id,
        selectionStart: editor?.selectionStart,
        selectionEnd: editor?.selectionEnd,
        value: editor?.value,
        events,
      };
    });
    expect(replacementState).toMatchObject({
      activeId: "editor-input",
      selectionStart: chosenOpportunity.start + suggestionCard.candidate.length,
      selectionEnd: chosenOpportunity.start + suggestionCard.candidate.length,
      value: chosenInputText,
      events: [{
        bubbles: true,
        inputType: "insertReplacementText",
        targetId: "editor-input",
        value: chosenInputText,
      }],
    });
    inputState = await waitForEditableState(first, extension.id, "editor-input", 0);
    expect(inputState.opportunities.some((opportunity) => opportunity.start === chosenOpportunity.start)).toBe(false);

    await focusNativeEditor(first, "#editor-textarea");
    const textareaState = await waitForEditableState(first, extension.id, "editor-textarea", 1);
    expect(await first.$eval("#editor-textarea", (node) => (node as HTMLTextAreaElement).value)).toBe(textareaText);
    expect(await overlayIssueCount(first)).toBeGreaterThan(0);
    expect(await first.evaluate(() => document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")
      ?.shadowRoot?.querySelector("[data-typoly-mirror]")?.textContent?.includes("hello work people"))).toBe(true);
    const keyboardOpportunity = textareaState.opportunities.find(({ start, end }) => start <= 0 && end >= 0);
    assert(keyboardOpportunity);
    await first.keyboard.down("Alt");
    await first.keyboard.press("Enter");
    await first.keyboard.up("Alt");
    await first.waitForFunction(() => Boolean(document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")
      ?.shadowRoot?.querySelector("[data-typoly-suggestion-card]")));
    const keyboardCandidate = await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      return shadow?.activeElement?.getAttribute("data-typoly-candidate") ?? null;
    });
    assert(keyboardCandidate);
    await first.keyboard.press("Enter");
    const keyboardTextareaText = textareaText.slice(0, keyboardOpportunity.start)
      + keyboardCandidate
      + textareaText.slice(keyboardOpportunity.end);
    await first.waitForFunction((expected) => {
      const editor = document.querySelector<HTMLTextAreaElement>("#editor-textarea");
      return editor?.value === expected && document.activeElement === editor;
    }, {}, keyboardTextareaText);

    await first.focus("#editor-contenteditable");
    await waitForEditableState(first, extension.id, "editor-contenteditable", 1);
    expect(await first.$eval("#editor-contenteditable", (node) => node.textContent)).toBe(contenteditableText);
    expect(await overlayIssueCount(first)).toBeGreaterThan(0);
    expect(await first.evaluate(() => Boolean(document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")
      ?.shadowRoot?.querySelector("[data-typoly-mirror]")))).toBe(false);

    await first.evaluate(() => {
      const editor = document.createElement("input");
      editor.id = "editor-dynamic";
      editor.type = "text";
      editor.value = "work hello";
      document.body.append(editor);
      editor.focus();
      editor.setSelectionRange(0, 0);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await waitForEditableState(first, extension.id, "editor-dynamic", 1);
    expect(await first.$eval("#editor-dynamic", (node) => (node as HTMLInputElement).value)).toBe("work hello");
    expect(await overlayIssueCount(first)).toBeGreaterThan(0);

    await first.evaluate(() => {
      const editor = document.createElement("input");
      editor.id = "editor-edge";
      editor.type = "text";
      editor.value = "work ";
      editor.style.cssText = "position:fixed;right:0;bottom:0;width:120px;height:24px";
      document.body.append(editor);
      editor.focus();
      editor.setSelectionRange(2, 2);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await waitForEditableState(first, extension.id, "editor-edge", 0);
    await first.keyboard.down("Alt");
    await first.keyboard.press("Enter");
    await first.keyboard.up("Alt");
    await first.waitForFunction(() => Boolean(document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")
      ?.shadowRoot?.querySelector("[data-typoly-suggestion-card]")));
    const edgeCard = await first.evaluate(() => {
      const shadow = document.querySelector<HTMLElement>("[data-typoly-editor-overlay]")?.shadowRoot;
      const card = shadow?.querySelector<HTMLElement>("[data-typoly-suggestion-card]");
      const issue = shadow?.querySelector<HTMLElement>("[data-typoly-issue-id]");
      if (!card || !issue) return null;
      const cardRect = card.getBoundingClientRect();
      const issueRect = issue.getBoundingClientRect();
      return {
        card: { left: cardRect.left, top: cardRect.top, right: cardRect.right, bottom: cardRect.bottom },
        issue: { top: issueRect.top },
        viewport: { width: innerWidth, height: innerHeight },
      };
    });
    assert(edgeCard);
    expect(edgeCard.card.left).toBeGreaterThanOrEqual(8);
    expect(edgeCard.card.top).toBeGreaterThanOrEqual(8);
    expect(edgeCard.card.right).toBeLessThanOrEqual(edgeCard.viewport.width - 8);
    expect(edgeCard.card.bottom).toBeLessThanOrEqual(edgeCard.viewport.height - 8);
    // Browser text metrics can round opposite edges by one device pixel; the
    // pure placement tests retain the exact 6px contract.
    expect(edgeCard.card.bottom).toBeLessThanOrEqual(edgeCard.issue.top - 5);
    await first.keyboard.press("Escape");

    const longFieldStarted = performance.now();
    await first.evaluate(() => {
      const editor = document.createElement("textarea");
      editor.id = "editor-long";
      editor.value = `${"work ".repeat(10_000)}`;
      document.body.append(editor);
      editor.focus();
      editor.setSelectionRange(editor.value.length, editor.value.length);
    });
    const longFieldState = await waitForEditableState(first, extension.id, "editor-long", 250);
    expect(longFieldState.opportunities).toHaveLength(250);
    expect(performance.now() - longFieldStarted).toBeLessThan(3_000);
    expect(await first.$eval("#editor-long", (node) => (node as HTMLTextAreaElement).value.length)).toBe(50_000);

    for (const selector of ["#editor-password", "#editor-sensitive", "#editor-no-spellcheck", "#editor-complex"]) {
      await first.focus(selector);
      await waitForEditableState(first, extension.id, null, 0);
      expect(await overlayIssueCount(first)).toBe(0);
    }
    expect(await first.$eval("#editor-password", (node) => (node as HTMLInputElement).value)).toBe("work people");
    expect(await first.$eval("#editor-sensitive", (node) => (node as HTMLInputElement).value)).toBe("work@example.com");
    expect(await first.$eval("#editor-no-spellcheck", (node) => (node as HTMLInputElement).value)).toBe("work people");
    expect(await first.$eval("#editor-complex", (node) => node.textContent)).toBe("work people");

    await first.evaluate(() => document.querySelector<HTMLElement>("#editor-shadow-host")
      ?.shadowRoot?.querySelector<HTMLInputElement>("#editor-shadow")?.focus());
    await waitForEditableState(first, extension.id, null, 0);
    expect(await overlayIssueCount(first)).toBe(0);
    expect(await first.evaluate(() => document.querySelector<HTMLElement>("#editor-shadow-host")
      ?.shadowRoot?.querySelector<HTMLInputElement>("#editor-shadow")?.value)).toBe("work people");

    const editorFrame = await first.waitForFrame((candidate) => candidate.url().endsWith("/frame"));
    await editorFrame.focus("#frame-editor");
    await waitForEditableState(first, extension.id, null, 0);
    expect(await overlayIssueCount(first)).toBe(0);
    expect(await editorFrame.$eval("#frame-editor", (node) => (node as HTMLInputElement).value)).toBe("work people");
    expect(await editorFrame.$("[data-typoly-editor-overlay]")).toBeNull();

    opened = await openPopup(browser, extension, first);
    await opened.popup.waitForSelector("#global-enabled:not([disabled])");
    await opened.popup.waitForFunction(() => document.querySelector("#status-badge")?.textContent === "Active");
    await opened.popup.click("#restore-page");
    await waitForChanged(first, false);
    await waitForActionTitle(opened.popup, inactiveActionTitle);
    await opened.popup.waitForFunction(() => document.querySelector("#status-badge")?.textContent?.trim() === "Restored");
    expect(await waitForPopupStatusAppearance(opened.popup, "Restored", "rgb(210, 31, 43)")).toEqual({
      label: "Restored",
      labelColor: "rgb(210, 31, 43)",
      indicatorColor: "rgb(210, 31, 43)",
      state: "restored",
      visualState: "inactive",
    });
    expect(await first.$eval("#editor-input", (node) => (node as HTMLInputElement).value)).toBe(chosenInputText);
    await opened.popup.click("#reapply-page");
    await waitForChanged(first, true);
    await waitForActionTitle(opened.popup, activeActionTitle);
    await opened.popup.waitForFunction(() => document.querySelector("#status-badge")?.textContent?.trim() === "Active");
    expect((await waitForPopupStatusAppearance(opened.popup, "Active", "rgb(0, 130, 59)")).labelColor)
      .toBe("rgb(0, 130, 59)");
    expect(await first.$eval("#editor-input", (node) => (node as HTMLInputElement).value)).toBe(chosenInputText);
    await opened.popup.close();

    const second = await browser.newPage();
    observeRequests(second);
    await second.goto(`http://typoly-b.test:${fixture.port}/second`, { waitUntil: "domcontentloaded" });
    await waitForChanged(second, true);
    const frame = await second.waitForFrame((candidate) => candidate.url().endsWith("/frame"));
    expect(await frame.$eval("#target", (node) => node.textContent)).toBe(originalText);

    opened = await openPopup(browser, extension, first);
    await opened.popup.waitForSelector("#global-enabled:not([disabled])");
    await opened.popup.$eval("#global-enabled", (node) => (node as HTMLInputElement).click());
    await opened.popup.waitForFunction(() => {
      const input = document.querySelector<HTMLInputElement>("#global-enabled");
      return input?.checked === false && input.disabled === false;
    });
    await waitForChanged(first, false);
    await waitForChanged(second, false);
    await waitForActionTitle(opened.popup, inactiveActionTitle);
    await opened.popup.waitForFunction(() => document.querySelector("#status-badge")?.textContent?.trim() === "Inactive");
    expect(await waitForPopupStatusAppearance(opened.popup, "Inactive", "rgb(210, 31, 43)")).toEqual({
      label: "Inactive",
      labelColor: "rgb(210, 31, 43)",
      indicatorColor: "rgb(210, 31, 43)",
      state: "inactive",
      visualState: "inactive",
    });
    await opened.popup.close();

    opened = await openPopup(browser, extension, second);
    await waitForActionTitle(opened.popup, inactiveActionTitle);
    await opened.popup.waitForSelector("#global-enabled:not([disabled])");
    await opened.popup.$eval("#global-enabled", (node) => (node as HTMLInputElement).click());
    await opened.popup.waitForFunction(() => {
      const input = document.querySelector<HTMLInputElement>("#global-enabled");
      return input?.checked === true && input.disabled === false;
    });
    await waitForChanged(second, true);
    await waitForChanged(first, true);
    await waitForActionTitle(opened.popup, activeActionTitle);
    await opened.popup.close();

    opened = await openPopup(browser, extension, first);
    await opened.popup.waitForSelector("#site-enabled:not([disabled])");
    await opened.popup.$eval("#site-enabled", (node) => (node as HTMLInputElement).click());
    await waitForChanged(first, false);
    await waitForChanged(second, true);
    await waitForActionTitle(opened.popup, inactiveActionTitle);
    await opened.popup.close();

    opened = await openPopup(browser, extension, second);
    await waitForActionTitle(opened.popup, activeActionTitle);
    await opened.popup.close();

    opened = await openPopup(browser, extension, first);
    await waitForActionTitle(opened.popup, inactiveActionTitle);
    await opened.popup.waitForSelector("#site-enabled:not([disabled])");
    expect(await opened.popup.$eval("#site-enabled", (node) => (node as HTMLInputElement).checked)).toBe(false);
    await opened.popup.$eval("#site-enabled", (node) => (node as HTMLInputElement).click());
    await waitForChanged(first, true);
    await waitForActionTitle(opened.popup, activeActionTitle);
    await opened.popup.close();

    const large = await browser.newPage();
    observeRequests(large);
    await large.goto(`http://typoly-b.test:${fixture.port}/large`, { waitUntil: "domcontentloaded" });
    const early = await openPopup(browser, extension, large);
    expect(early.renderMs).toBeLessThan(500);
    await early.popup.waitForSelector("#status-badge[data-state=initializing][data-visual-state=active]");
    expect(await waitForPopupStatusAppearance(early.popup, "Initializing", "rgb(0, 130, 59)")).toEqual({
      label: "Initializing",
      labelColor: "rgb(0, 130, 59)",
      indicatorColor: "rgb(0, 130, 59)",
      state: "initializing",
      visualState: "active",
    });
    const earlyState = await early.popup.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const started = performance.now();
      const state = await chrome.tabs.sendMessage(tab?.id as number, { type: "typoly:get-page-state" });
      return { state, elapsed: performance.now() - started };
    });
    expect(earlyState.elapsed).toBeLessThan(500);
    expect(earlyState.state.status).toBe("initializing");
    await early.popup.close();
    await large.waitForFunction(() => {
      const nodes = document.querySelectorAll(".seed");
      return nodes.length === 10_000 && [...nodes].every((node) => node.textContent !== "work");
    }, { timeout: 30_000 });
    await large.evaluate(() => {
      const app = document.querySelector("#app");
      for (let index = 0; index < 1_000; index += 1) {
        const node = document.createElement("span");
        node.className = "mutation";
        node.textContent = "work";
        app?.append(node);
      }
    });
    await large.waitForFunction(() => [...document.querySelectorAll(".mutation")].every((node) => node.textContent !== "work"),
      { timeout: 30_000 });
    const before = await large.$$eval(".mutation", (nodes) => nodes.map((node) => node.textContent));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(await large.$$eval(".mutation", (nodes) => nodes.map((node) => node.textContent))).toEqual(before);
    expect(await runtimeStats(large, extension.id)).toEqual({ ownedNodes: 11_000, replacementCount: 11_000 });

    const warm: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      const result = await openPopup(browser, extension, second);
      warm.push(result.renderMs);
      await result.popup.close();
    }
    warm.sort((a, b) => a - b);
    expect(warm[2]).toBeLessThan(150);

    const unsupported = await browser.newPage();
    await unsupported.goto("about:blank");
    opened = await openPopup(browser, extension, unsupported);
    await waitForActionTitle(opened.popup, neutralActionTitle);
    await opened.popup.waitForFunction(() => document.querySelector("#status-badge")?.textContent?.trim() === "Unsupported");
    expect(await popupHeaderAlignmentOffset(opened.popup)).toBeLessThanOrEqual(0.5);
    expect(await waitForPopupStatusAppearance(opened.popup, "Unsupported", "rgb(115, 115, 115)")).toEqual({
      label: "Unsupported",
      labelColor: "rgb(115, 115, 115)",
      indicatorColor: "rgb(115, 115, 115)",
      state: "unsupported",
      visualState: "neutral",
    });
    await opened.popup.close();

    const workerBeforeSuspend = (await extension.workers())
      .find((worker) => worker.url().endsWith("/background.js"));
    assert(workerBeforeSuspend, "Typoly service worker must be active before the suspension check");
    await workerBeforeSuspend.close();
    await second.reload({ waitUntil: "domcontentloaded" });
    await waitForChanged(second, true);
    opened = await openPopup(browser, extension, second);
    await waitForServiceWorker(extension);
    await waitForActionTitle(opened.popup, activeActionTitle);
    await opened.popup.close();

    expect(observedRequests.some((url) => url.startsWith("chrome-extension:") && url.endsWith("/assets/corpus.json.gz"))).toBe(true);
    const lazyExtensionResources = [...new Set(observedRequests
      .filter((url) => url.startsWith("chrome-extension:"))
      .map((url) => new URL(url).pathname))].sort();
    expect(lazyExtensionResources).toEqual(["/assets/corpus.json.gz", "/assets/editor.css"]);
    expect(extensionHttpRequests).toEqual([]);
    for (const requestUrl of observedRequests) {
      const url = new URL(requestUrl);
      expect(url.protocol === "chrome-extension:"
        || url.protocol === "data:"
        || (url.protocol === "http:" && /^typoly-[ab]\.test$/u.test(url.hostname)), requestUrl).toBe(true);
    }
  } finally {
    await browser?.close();
    await new Promise<void>((resolve, reject) => fixture.server.close((error) => error ? reject(error) : resolve()));
  }
});

test("Google Docs bridge loads early and preserves native editing, formatting, and undo in Chrome", { timeout: 60_000 }, async () => {
  const browser = await puppeteer.launch({ enableExtensions: [extensionRoot], headless: true });
  try {
    const extension = await waitForExtension(browser);
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url() === "https://docs.google.com/document/d/typoly-fixture/edit") {
        void request.respond({ status: 200, contentType: "text/html", body: googleDocsMarkup() });
      } else if (request.url().startsWith("chrome-extension:") || request.url().startsWith("data:")) {
        void request.continue();
      } else void request.abort();
    });
    await page.goto("https://docs.google.com/document/d/typoly-fixture/edit", { waitUntil: "load" });
    expect(await page.evaluate(() => window.__docsFixture.marker)).toBe("hokifickgkhplphjiodbggjmoafhignh");
    expect(await page.evaluate(() => window.__docsFixture.reads)).toBe(0);
    let opened = await openPopup(browser, extension, page);
    await opened.popup.evaluate(async () => {
      await chrome.storage.local.set({ settings: { schemaVersion: 3, enabled: true, intensity: 0, writingIntensity: 100,
        excludedHosts: [], writingSuggestions: true } });
    });
    await opened.popup.close();
    await page.bringToFront();
    await page.evaluate(() => window.__docsFixture.focus(window.__docsFixture.text().length));
    const waitForDocsIssues = () => page.waitForFunction(() =>
      !!document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-issue-id]"),
    { timeout: 10_000 });
    await waitForDocsIssues();
    expect(await page.evaluate(() => window.__docsFixture.text())).toBe("work people hello");
    expect(await page.evaluate(() => window.__docsFixture.selections)).toBe(1);
    const firstUnderline = await page.evaluate(() => {
      const mark = document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-issue-id]");
      const rect = mark?.getBoundingClientRect();
      if (!rect) throw new Error("Missing underline");
      return { x: rect.left + rect.width / 2, y: rect.top + 1 };
    });
    await page.mouse.move(firstUnderline.x, firstUnderline.y - 10);
    await page.waitForFunction(() => !!document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-candidate]"));
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("IFRAME");
    expect(await page.evaluate(() => window.__docsFixture.selections)).toBe(1);
    const option = await page.evaluate(() => {
      const button = document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector<HTMLButtonElement>("[data-typoly-candidate]");
      if (!button) throw new Error("Missing candidate");
      const candidate = button.dataset.typolyCandidate ?? button.textContent ?? "";
      const bounds = button.getBoundingClientRect();
      return { candidate, x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    });
    await page.mouse.move(option.x, option.y);
    await page.mouse.click(option.x, option.y);
    const chosen = option.candidate;
    await page.waitForFunction(() => window.__docsFixture.text() !== "work people hello");
    const changed = await page.evaluate(() => window.__docsFixture.text());
    expect(changed).toBe(`${chosen} people hello`);
    expect(await page.evaluate(() => document.querySelector<HTMLIFrameElement>("iframe")?.contentDocument?.querySelector("b")?.textContent)).toBe(chosen);
    // These are actual browser undo/redo operations against the editing iframe.
    expect(await page.evaluate(() => document.querySelector<HTMLIFrameElement>("iframe")?.contentDocument?.execCommand("undo"))).toBe(true);
    await page.waitForFunction(() => window.__docsFixture.text() === "work people hello");
    expect(await page.evaluate(() => document.querySelector<HTMLIFrameElement>("iframe")?.contentDocument?.execCommand("redo"))).toBe(true);
    await page.waitForFunction((expected) => window.__docsFixture.text() === expected, {}, changed);

    // Newly typed words are analyzed through the iframe and annotations update.
    await page.evaluate(() => window.__docsFixture.focus(window.__docsFixture.text().length));
    await page.keyboard.type(" work ");
    expect(await page.evaluate(() => window.__docsFixture.text().replace(/\u00a0/gu, " "))).toBe(`${changed} work `);
    await waitForDocsIssues();
    const readsBeforeSelection = await page.evaluate(() => {
      window.__docsFixture.focus(window.__docsFixture.text().length - 3);
      return window.__docsFixture.reads;
    });
    // Let the selection snapshot reach the content controller before Alt+Enter.
    for (const realm of page.extensionRealms()) {
      if ((await realm.extension())?.id === extension.id) {
        await realm.evaluate(async () => {
          const runtime = await globalThis.Typoly?.runtimePromise;
          if (!runtime?.googleDocsController) throw new Error("Missing Docs controller");
        });
      }
    }
    await page.waitForFunction((reads) => window.__docsFixture.reads > reads + 1, {}, readsBeforeSelection);
    await page.keyboard.down("Alt"); await page.keyboard.press("Enter"); await page.keyboard.up("Alt");
    await page.waitForFunction(() => !!document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-suggestion-card]"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-suggestion-card]"));
    await page.click("#outside");
    await page.waitForFunction(() => !document.querySelector("[data-typoly-editor-overlay]"));
    const pausedReads = await page.evaluate(() => window.__docsFixture.reads);
    opened = await openPopup(browser, extension, page);
    await opened.popup.evaluate(async () => {
      await chrome.storage.local.set({ settings: { schemaVersion: 3, enabled: true, intensity: 0, writingIntensity: 100,
        excludedHosts: [], writingSuggestions: false } });
    });
    await opened.popup.close();
    await page.bringToFront();
    await page.evaluate(() => window.__docsFixture.focus(0));
    expect(await page.evaluate(() => window.__docsFixture.reads)).toBe(pausedReads);
    expect(await overlayIssueCount(page)).toBe(0);
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
});
