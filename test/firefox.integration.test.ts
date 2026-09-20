import path from "node:path";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer";
import type { Browser, Page } from "puppeteer";
import { expect, test } from "vitest";

import { messages } from "../src/shared/types.ts";
import type { PageState, Settings } from "../src/shared/types.ts";
import { fixtureServer, originalText } from "./helpers/browser-fixtures.ts";
import { googleDocsMarkup } from "./helpers/google-docs.ts";
import { verifyLanguagePacks } from "./helpers/languages.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const uuid = "93797536-10e4-4d70-aeaa-1a01da82b109";
const popupUrl = `moz-extension://${uuid}/popup.html`;
const settings: Settings = {
  schemaVersion: 4, languages: ["en"], enabled: true, intensity: 100, writingIntensity: 100,
  writingSuggestions: true, excludedHosts: [],
};

async function capture(page: Page, name: string): Promise<void> {
  if (!process.env.TYPOLY_CAPTURE_RELEASE_MEDIA) return;
  const directory = path.join(root, "dist", "release-media");
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, `${name}.png`) });
}

async function launchFirefox(): Promise<Browser> {
  const browser = await puppeteer.launch({
    browser: "firefox", headless: true,
    // Permit test automation to inspect the popup; never used in release builds.
    args: ["--remote-allow-system-access"],
    ...(process.env.TYPOLY_FIREFOX_EXECUTABLE ? { executablePath: process.env.TYPOLY_FIREFOX_EXECUTABLE } : {}),
    extraPrefsFirefox: {
      // Only the disposable test profile uses a predictable resource UUID.
      "extensions.webextensions.uuids": JSON.stringify({ "typoly@yufengzhao.com": uuid }),
    },
  });
  try {
    expect(await browser.installExtension(path.join(root, "dist", "firefox"))).toBe("typoly@yufengzhao.com");
    return browser;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

async function navigatePopup(page: Page): Promise<void> {
  // Firefox does not emit BiDi navigation lifecycle events for extension pages.
  // Use the pinned Puppeteer BiDi context's no-wait navigation, then wait for UI.
  const frame = page.mainFrame() as unknown as {
    browsingContext: { navigate(url: string, wait: "none"): Promise<unknown> };
  };
  await frame.browsingContext.navigate(popupUrl, "none");
  await expect.poll(() => page.evaluate(() => location.protocol === "moz-extension:"
    && !!document.querySelector("#status-badge")), { timeout: 10_000 }).toBe(true);
}

async function controlPage(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await navigatePopup(page);
  return page;
}

async function saveSettings(control: Page, value: Settings): Promise<void> {
  await control.evaluate(async (next) => {
    const api = (globalThis as unknown as { browser: typeof chrome }).browser;
    await api.storage.local.set({ settings: next });
  }, value);
}

async function tabId(control: Page, page: Page): Promise<number> {
  await page.bringToFront();
  return control.evaluate(async () => {
    const api = (globalThis as unknown as { browser: typeof chrome }).browser;
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error("Missing active tab");
    return tab.id;
  });
}

async function pageMessage(control: Page, id: number, type: string): Promise<PageState> {
  return control.evaluate(async ({ id, type }) => {
    const api = (globalThis as unknown as { browser: typeof chrome }).browser;
    return api.tabs.sendMessage(id, { type }) as Promise<PageState>;
  }, { id, type });
}

async function chooseFirstSuggestion(page: Page, hover = false): Promise<string> {
  await page.waitForFunction(() => document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-issue-id]"));
  const point = await page.evaluate(() => {
    const mark = document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-issue-id]");
    const bounds = mark!.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + 1 };
  });
  if (hover) await page.mouse.move(point.x, point.y - 10);
  else await page.mouse.click(point.x, point.y);
  await page.waitForFunction(() => document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-candidate]"));
  await page.evaluate(async () => {
    const shadow = document.querySelector("[data-typoly-editor-overlay]")!.shadowRoot!;
    await Promise.all(shadow.getAnimations().map((animation) => animation.finished));
  });
  const option = await page.evaluate(() => {
    const button = document.querySelector("[data-typoly-editor-overlay]")!.shadowRoot!.querySelector<HTMLElement>("[data-typoly-candidate]")!;
    const bounds = button.getBoundingClientRect();
    return { text: button.dataset.typolyCandidate || button.textContent || "", x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  });
  await capture(page, hover ? "firefox-docs-fixture" : "firefox-writing");
  await page.mouse.move(option.x, option.y);
  await page.mouse.click(option.x, option.y);
  return option.text;
}

test("Firefox package rewrites pages, persists settings, edits fields, and answers its popup", { timeout: 120_000 }, async () => {
  const fixture = await fixtureServer();
  let browser: Browser | undefined;
  try {
    browser = await launchFirefox();
    const control = await controlPage(browser);
    await expect.poll(() => control.evaluate(async () => {
      const api = (globalThis as unknown as { browser: typeof chrome }).browser;
      return (await api.storage.local.get("settings")).settings;
    }), { timeout: 10_000 }).toMatchObject({ enabled: true, intensity: 100, writingIntensity: 100, writingSuggestions: true });
    await expect.poll(() => control.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('input[type="range"]')]
      .map((input) => {
        const track = getComputedStyle(input, "::-moz-range-track");
        const thumb = getComputedStyle(input, "::-moz-range-thumb");
        return {
          value: input.value, disabled: input.disabled,
          trackHeight: track.height, trackColor: track.backgroundColor,
          thumbWidth: thumb.width, thumbHeight: thumb.height,
          thumbColor: thumb.backgroundColor, thumbRadius: thumb.borderRadius,
        };
      })), { timeout: 10_000 }).toEqual([0, 1].map(() => ({
      value: "100", disabled: false, trackHeight: "3px", trackColor: "rgb(163, 163, 163)",
      thumbWidth: "12px", thumbHeight: "12px", thumbColor: "rgb(17, 17, 17)", thumbRadius: "0px",
    })));
    await control.evaluate(() => {
      const slider = document.querySelector<HTMLInputElement>("#writing-intensity")!;
      slider.value = "65";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect.poll(() => control.evaluate(async () => {
      const api = (globalThis as unknown as { browser: typeof chrome }).browser;
      return (await api.storage.local.get("settings")).settings;
    }), { timeout: 10_000 }).toMatchObject({ intensity: 100, writingIntensity: 65 });
    await navigatePopup(control);
    await expect.poll(() => control.evaluate(() => document.querySelector<HTMLInputElement>("#writing-intensity")?.value),
      { timeout: 10_000 }).toBe("65");
    await saveSettings(control, settings);
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(`http://127.0.0.1:${fixture.port}/first`);
    await page.waitForFunction((original) => document.querySelector("#target")?.textContent !== original, {}, originalText);
    const id = await tabId(control, page);
    expect(await pageMessage(control, id, messages.GET_PAGE_STATE)).toMatchObject({ supported: true, ready: true, status: "active" });
    // Reloading an inactive popup document exercises its actual native API adapter.
    await navigatePopup(control);
    await expect.poll(() => control.evaluate(() => document.querySelector("#status-badge")?.textContent?.trim()), { timeout: 10_000 }).toBe("Active");
    expect(await control.evaluate(() => document.querySelector("#status-badge")?.textContent)).toContain("Active");
    await capture(page, "firefox-transformed");
    await expect.poll(() => control.evaluate(async (tabId) => {
      const api = (globalThis as unknown as { browser: typeof chrome }).browser;
      return api.action.getTitle({ tabId });
    }, id)).toBe("Typoly active — open controls");
    await pageMessage(control, id, messages.RESTORE_PAGE);
    await page.waitForFunction((original) => document.querySelector("#target")?.textContent === original, {}, originalText);
    await capture(page, "firefox-restored");
    await pageMessage(control, id, messages.REAPPLY_PAGE);
    await page.waitForFunction((original) => document.querySelector("#target")?.textContent !== original, {}, originalText);
    await page.evaluate(() => {
      const node = document.createElement("p"); node.id = "dynamic"; node.textContent = "work people hello"; document.body.append(node);
    });
    await page.waitForFunction(() => document.querySelector("#dynamic")?.textContent !== "work people hello");
    const frame = page.frames().find((candidate) => candidate.url().endsWith("/frame"));
    expect(await frame?.$eval("#target", (node) => node.textContent)).toBe(originalText);
    expect(await page.$eval("#editor-password", (node) => (node as HTMLInputElement).value)).toBe("work people");
    expect(await page.$eval("#editor-sensitive", (node) => (node as HTMLInputElement).value)).toBe("work@example.com");
    await page.bringToFront();
    await page.$eval("#editor-input", (node) => {
      const input = node as HTMLInputElement; input.focus(); input.setSelectionRange(input.value.length, input.value.length);
    });
    const chosen = await chooseFirstSuggestion(page);
    await page.waitForFunction((word) => (document.querySelector("#editor-input") as HTMLInputElement).value.includes(word), {}, chosen);
    for (const selector of ["#editor-textarea", "#editor-search", "#editor-no-spellcheck", "#editor-contenteditable"]) {
      const original = await page.$eval(selector, (node) => {
        const field = node as HTMLInputElement | HTMLTextAreaElement;
        field.focus();
        if (field.matches("input, textarea")) {
          field.setSelectionRange(field.value.length, field.value.length);
          return field.value;
        }
        const selection = getSelection()!;
        selection.selectAllChildren(field); selection.collapseToEnd();
        return field.textContent ?? "";
      });
      const word = await chooseFirstSuggestion(page);
      await expect.poll(() => page.$eval(selector, (node) => node.matches("input, textarea")
        ? (node as HTMLInputElement | HTMLTextAreaElement).value : node.textContent)).toBe(word + original.slice(original.indexOf(" ")));
    }
    await page.focus("#editor-password");
    await page.waitForFunction(() => !document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-issue-id]"));
    await saveSettings(control, { ...settings, excludedHosts: ["127.0.0.1"] });
    await page.waitForFunction((original) => document.querySelector("#target")?.textContent === original, {}, originalText);
    await control.close();
    const reopened = await controlPage(browser!);
    expect(await reopened.evaluate(async () => {
      const api = (globalThis as unknown as { browser: typeof chrome }).browser;
      return ((await api.storage.local.get("settings")).settings as Settings).excludedHosts;
    })).toEqual(["127.0.0.1"]);
    await saveSettings(reopened, { ...settings, enabled: false, excludedHosts: [] });
    await page.reload();
    expect(await pageMessage(reopened, await tabId(reopened, page), messages.GET_PAGE_STATE)).toMatchObject({ status: "inactive" });
    await saveSettings(reopened, settings);
    await page.waitForFunction((original) => document.querySelector("#target")?.textContent !== original, {}, originalText);
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
    await new Promise<void>((resolve) => fixture.server.close(() => resolve()));
  }
});

test("Firefox supports simultaneous French and Spanish packs and popup persistence", { timeout: 60_000 }, async () => {
  const fixture = await fixtureServer();
  let browser: Browser | undefined;
  try {
    browser = await launchFirefox();
    const control = await controlPage(browser);
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${fixture.port}/languages`);
    await verifyLanguagePacks(page, control, () => navigatePopup(control));
  } finally {
    await browser?.close();
    await new Promise<void>((resolve) => fixture.server.close(() => resolve()));
  }
});

test("Firefox loads the Docs MAIN bridge early and preserves replacement, formatting, and undo", { timeout: 60_000 }, async () => {
  const browser = await launchFirefox();
  try {
    const control = await controlPage(browser);
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url() === "https://docs.google.com/document/d/typoly-fixture/edit") {
        void request.respond({ status: 200, contentType: "text/html", body: googleDocsMarkup() });
      } else if (/^(moz-extension:|data:|about:)/u.test(request.url())) void request.continue();
      else void request.abort();
    });
    await page.goto("https://docs.google.com/document/d/typoly-fixture/edit");
    expect(await page.evaluate(() => window.__docsFixture.marker)).toBe("hokifickgkhplphjiodbggjmoafhignh");
    expect(await page.evaluate(() => window.__docsFixture.reads)).toBe(0);
    await saveSettings(control, { ...settings, intensity: 0 });
    await page.bringToFront();
    await page.evaluate(() => window.__docsFixture.focus(window.__docsFixture.text().length));
    const chosen = await chooseFirstSuggestion(page, true);
    await expect.poll(() => page.evaluate(() => window.__docsFixture.text()), { timeout: 10_000 }).toBe(`${chosen} people hello`);
    expect(await page.evaluate(() => document.querySelector("iframe")?.contentDocument?.querySelector("b")?.textContent)).toBe(chosen);
    expect(await page.evaluate(() => document.querySelector("iframe")?.contentDocument?.execCommand("undo"))).toBe(true);
    await page.waitForFunction(() => window.__docsFixture.text() === "work people hello");
    expect(await page.evaluate(() => document.querySelector("iframe")?.contentDocument?.execCommand("redo"))).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__docsFixture.text()), { timeout: 10_000 }).toBe(`${chosen} people hello`);
    await page.evaluate(() => window.__docsFixture.focus(window.__docsFixture.text().length));
    await page.keyboard.type(" work ");
    expect(await page.evaluate(() => window.__docsFixture.text().replace(/\u00a0/gu, " "))).toBe(`${chosen} people hello work `);
  } finally {
    await browser.close();
  }
});
