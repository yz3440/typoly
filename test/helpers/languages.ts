import type { Page } from "puppeteer";
import { expect } from "vitest";

import type { Language } from "../../src/shared/languages.ts";

/** Exercise the same packaged dictionaries and actual popup controls in both browsers. */
export async function verifyLanguagePacks(page: Page, popup: Page, reopen: () => Promise<void>): Promise<void> {
  const waitForPage = (predicate: () => boolean | undefined) => page.waitForFunction(predicate, { polling: 50 });
  // Direct evaluations also work under Firefox 140's privileged-page CSP;
  // Puppeteer's injected waitForFunction poller uses Function() there.
  await expect.poll(() => popup.evaluate(() => !!document.querySelector("#language-en:not([disabled])"))).toBe(true);
  await popup.evaluate(async () => {
    const api = (globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome;
    const stored = (await api.storage.local.get("settings")).settings as Record<string, unknown>;
    await api.storage.local.set({ settings: { ...stored, enabled: true, excludedHosts: [], languages: ["en"], intensity: 100,
      writingIntensity: 100, writingSuggestions: true } });
  });
  const select = async (language: Language, checked: boolean): Promise<void> => {
    await expect.poll(() => popup.evaluate((id) => {
      const input = document.querySelector<HTMLInputElement>(`#language-${id}`);
      return !!input && !input.disabled;
    }, language)).toBe(true);
    await popup.evaluate(({ id, selected }) => {
      const input = document.querySelector<HTMLInputElement>(`#language-${id}`)!;
      if (input.checked !== selected) input.click();
    }, { id: language, selected: checked });
    await expect.poll(() => popup.evaluate(async (id) => {
      const api = (globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome;
      const settings = (await api.storage.local.get("settings")).settings as { languages: string[] };
      return settings.languages.includes(id);
    }, language)).toBe(checked);
    await expect.poll(() => popup.evaluate(({ id, selected }) => {
      const input = document.querySelector<HTMLInputElement>(`#language-${id}`);
      return input?.checked === selected && !input.disabled;
    }, { id: language, selected: checked })).toBe(true);
  };
  await page.bringToFront();
  await waitForPage(() => document.querySelector("#english")?.textContent !== "work");
  expect(await page.$eval("#french", (node) => node.textContent)).toBe("Bibliothèque");
  expect(await page.$eval("#spanish", (node) => node.textContent)).toBe("APLICACIÓN");
  await select("en", false);
  await select("fr", true);
  await select("es", true);
  await waitForPage(() => document.querySelector("#french")?.textContent === "Bibliotèque"
    && document.querySelector("#spanish")?.textContent !== "APLICACIÓN"
    && document.querySelector("#english")?.textContent === "work");
  expect(["APLICACOIN", "APLICACÓIN"]).toContain(await page.$eval("#spanish", (node) => node.textContent));

  await reopen();
  if (popup.url().startsWith("chrome-extension:")) await popup.bringToFront();
  await expect.poll(() => popup.evaluate(async () => {
    const api = (globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome;
    const settings = (await api.storage.local.get("settings")).settings as { languages: string[] };
    return { stored: settings.languages, checked: ["en", "fr", "es"].filter((id) =>
      document.querySelector<HTMLInputElement>(`#language-${id}`)?.checked) };
  }), { timeout: 10_000 }).toEqual({ stored: ["fr", "es"], checked: ["fr", "es"] });
  expect(await popup.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await popup.evaluate(() => document.querySelector("main")!.getBoundingClientRect().height)).toBeLessThanOrEqual(600);
  // Space activates a real checkbox and its visible row receives keyboard focus.
  await popup.evaluate(() => document.querySelector<HTMLInputElement>("#language-fr")!.focus());
  expect(await popup.evaluate(() => document.activeElement?.id)).toBe("language-fr");
  // BiDi cannot synthesize keyboard input in Firefox's privileged popup context.
  if (popup.url().startsWith("chrome-extension:")) await popup.keyboard.press(" ");
  else await select("fr", false);
  await waitForPage(() => document.querySelector("#french")?.textContent === "Bibliothèque");
  await select("fr", true);

  await page.bringToFront();
  await page.$eval("#editor-input", (node) => {
    const input = node as HTMLInputElement; input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  });
  await waitForPage(() => {
    const shadow = document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot;
    return shadow?.querySelectorAll("[data-typoly-issue-id]").length === 2;
  });
  const point = await page.evaluate(() => {
    const mark = document.querySelector("[data-typoly-editor-overlay]")!.shadowRoot!.querySelector("[data-typoly-issue-id]")!;
    const rect = mark.getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + 1 };
  });
  await page.mouse.click(point.x, point.y);
  await waitForPage(() => !!document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector('[data-typoly-candidate="bibliotèque"]'));
  await page.evaluate(async () => {
    const shadow = document.querySelector("[data-typoly-editor-overlay]")!.shadowRoot!;
    await Promise.all(shadow.getAnimations().map((animation) => animation.finished));
  });
  const choice = await page.evaluate(() => {
    const button = document.querySelector("[data-typoly-editor-overlay]")!.shadowRoot!.querySelector('[data-typoly-candidate="bibliotèque"]')!;
    const rect = button.getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  await page.mouse.click(choice.x, choice.y);
  await waitForPage(() => (document.querySelector("#editor-input") as HTMLInputElement).value === "bibliotèque aplicación ");
  expect(await page.$eval("#editor-password", (node) => (node as HTMLInputElement).value)).toBe("bibliothèque aplicación");
  await select("fr", false);
  await select("es", false);
  await waitForPage(() => document.querySelector("#french")?.textContent === "Bibliothèque"
    && document.querySelector("#spanish")?.textContent === "APLICACIÓN"
    && !document.querySelector("[data-typoly-editor-overlay]")?.shadowRoot?.querySelector("[data-typoly-issue-id]"));
  // Removing dictionaries never reverses edits the writer already accepted.
  expect(await page.$eval("#editor-input", (node) => (node as HTMLInputElement).value)).toBe("bibliotèque aplicación ");
}
