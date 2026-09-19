// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PopupApp } from "../src/popup/popup-app.tsx";
import type { PopupApi } from "../src/popup/popup-app.tsx";
import {
  ACTION_INDICATOR_COLORS,
  MONOCHROME_ICON_COLORS,
  STATUS_COLORS,
} from "../src/shared/palette.ts";
import type { PageState, Settings } from "../src/shared/types.ts";

const SETTINGS: Settings = {
  schemaVersion: 4, languages: ["en"],
  enabled: true,
  intensity: 50,
  writingIntensity: 50,
  excludedHosts: [],
  writingSuggestions: false,
};
const ACTIVE: PageState = {
  supported: true, hostname: "example.com", status: "active", ready: true, replacementCount: 1,
};

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function makeApi(overrides: Partial<PopupApi> = {}): PopupApi {
  let currentSettings = SETTINGS;
  let page = ACTIVE;
  return {
    loadSettings: vi.fn(async () => currentSettings),
    saveSettings: vi.fn(async (next) => { currentSettings = next; return next; }),
    queryActiveTabId: vi.fn(async () => 42),
    sendPageMessage: vi.fn(async (_tabId, type) => {
      if (type === "typoly:restore-page") page = { ...page, status: "restored", replacementCount: 0 };
      if (type === "typoly:reapply-page") page = { ...page, status: "active", replacementCount: 1 };
      return page;
    }),
    onSettingsChanged: vi.fn(() => () => undefined),
    ...overrides,
  };
}

afterEach(cleanup);

describe("popup", () => {
  it("persists independent language checkboxes including an empty selection", async () => {
    const user = userEvent.setup();
    const api = makeApi();
    render(<PopupApp api={api} />);
    const english = screen.getByRole("checkbox", { name: "English" }) as HTMLInputElement;
    await waitFor(() => expect(english.disabled).toBe(false));
    expect(english.checked).toBe(true);
    await user.click(screen.getByRole("checkbox", { name: "Français" }));
    await waitFor(() => expect(api.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ languages: ["en", "fr"] })));
    await user.click(screen.getByRole("checkbox", { name: "Español" }));
    await waitFor(() => expect(api.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ languages: ["en", "fr", "es"] })));
    for (const name of ["English", "Français", "Español"]) {
      const checkbox = screen.getByRole("checkbox", { name }) as HTMLInputElement;
      await waitFor(() => expect(checkbox.disabled).toBe(false));
      await user.click(checkbox);
    }
    await waitFor(() => expect(api.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ languages: [] })));
  });

  it("keeps toolbar indicator colors separate from the monochrome icon and popup signal", () => {
    expect(ACTION_INDICATOR_COLORS).toEqual({
      active: "#00823B",
      inactive: "#D21F2B",
    });
    expect(MONOCHROME_ICON_COLORS).toEqual({
      gradient: ["#444", "#181818", "#080808"],
      selection: "#FFF",
      letter: "#111",
    });
    expect(STATUS_COLORS).toEqual({
      active: "#00823B",
      inactive: "#D21F2B",
      neutral: "#737373",
    });
    expect(Object.values(ACTION_INDICATOR_COLORS)).not.toContain(STATUS_COLORS.neutral);
  });

  it("keeps the popup logotype independent from page-state color", async () => {
    const user = userEvent.setup();
    render(<PopupApp api={makeApi()} />);
    await waitFor(() => expect(screen.getByText("Active")).toBeTruthy());
    const wordmark = screen.getByRole("heading", { name: "Typoly" });
    const selection = screen.getByTestId("wordmark-selection");
    const initialClasses = [wordmark.className, selection.className];

    await user.click(screen.getByRole("button", { name: "Restore page" }));
    await waitFor(() => expect(screen.getByText("Restored")).toBeTruthy());

    expect([wordmark.className, selection.className]).toEqual(initialClasses);
    expect(wordmark.hasAttribute("data-visual-state")).toBe(false);
    expect(selection.hasAttribute("data-visual-state")).toBe(false);
  });

  it("renders its accessible shell before settings and page promises settle", () => {
    const stored = deferred<Settings>();
    const tab = deferred<number | null>();
    render(<PopupApp api={makeApi({ loadSettings: () => stored.promise, queryActiveTabId: () => tab.promise })} />);
    expect(screen.getByTestId("popup-root")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Typoly" })).toBeTruthy();
    expect(screen.getByTestId("wordmark-selection").textContent).toBe("p");
    expect(screen.getByText("Checking this page")).toBeTruthy();
    expect(screen.queryByText("Local only · nothing sent or saved")).toBeNull();
    expect(screen.getByTestId("popup-root").getAttribute("aria-busy")).toBe("true");
    expect(screen.getAllByTestId("setting-row")).toHaveLength(5);
    const suggestions = screen.getByRole("switch", { name: "Suggest Spellings" }) as HTMLInputElement;
    expect(suggestions.checked).toBe(false);
    expect(suggestions.disabled).toBe(true);
    expect(screen.getByText("Initializing").closest("[data-visual-state]")?.getAttribute("data-visual-state"))
      .toBe("neutral");
    expect(Array.from(document.querySelectorAll("[data-typoly-switch-indicator]"),
      (node) => node.hasAttribute("data-visual-state"))).toEqual([false, false, false]);
  });

  it("hydrates settings and gets the exact hostname from the content script", async () => {
    const api = makeApi({
      loadSettings: async () => ({ ...SETTINGS, enabled: false, intensity: 75, excludedHosts: ["sub.example.com"] }),
      sendPageMessage: async () => ({ ...ACTIVE, hostname: "sub.example.com", status: "inactive" }),
    });
    render(<PopupApp api={api} />);
    await waitFor(() => expect(screen.getByText("Inactive")).toBeTruthy());
    expect((screen.getByRole("switch", { name: "Everywhere" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("switch", { name: "Suggest Spellings" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement).value).toBe("75");
    expect(screen.getByText("Off everywhere")).toBeTruthy();
    expect(screen.getByText("Inactive").closest("[data-visual-state]")?.getAttribute("data-visual-state"))
      .toBe("inactive");
  });

  it("loads page state even when storage never resolves", async () => {
    const stored = deferred<Settings>();
    const api = makeApi({ loadSettings: () => stored.promise });
    render(<PopupApp api={api} />);

    await waitFor(() => expect(screen.getByText("Active")).toBeTruthy());
    expect(screen.getByText("example.com")).toBeTruthy();
    expect((screen.getByRole("switch", { name: "Everywhere" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("makes settings usable even when the active-tab query never resolves", async () => {
    const tab = deferred<number | null>();
    const api = makeApi({
      loadSettings: async () => ({ ...SETTINGS, enabled: false, intensity: 75 }),
      queryActiveTabId: () => tab.promise,
    });
    render(<PopupApp api={api} />);

    const globalSwitch = screen.getByRole("switch", { name: "Everywhere" }) as HTMLInputElement;
    await waitFor(() => expect(globalSwitch.disabled).toBe(false));
    expect(globalSwitch.checked).toBe(false);
    expect((screen.getByRole("switch", { name: "Suggest Spellings" }) as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement).value).toBe("75");
    expect(screen.getByText("Initializing")).toBeTruthy();
  });

  it("initializes and subscribes exactly once on a normal open", async () => {
    const api = makeApi();
    render(<PopupApp api={api} />);

    await waitFor(() => expect(screen.getByText("Active")).toBeTruthy());
    await waitFor(() => expect(
      (screen.getByRole("switch", { name: "Everywhere" }) as HTMLInputElement).disabled,
    ).toBe(false));
    expect(api.loadSettings).toHaveBeenCalledTimes(1);
    expect(api.queryActiveTabId).toHaveBeenCalledTimes(1);
    expect(api.onSettingsChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("popup-root").getAttribute("aria-busy")).toBe("false");
  });

  it("groups content optimization and writing assist with custom switch state", async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<PopupApp api={api} />);

    await waitFor(() => expect(screen.getByText("Active")).toBeTruthy());
    const rows = screen.getAllByTestId("setting-row");
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.textContent?.trim())).toEqual([
      "EverywhereTransform eligible page text.",
      "IntensityChance that each eligible word changes.50%",
      "This siteToggle Typoly for example.com.",
      "Suggest SpellingsSuggest deliberate misspellings as you write.",
      "IntensityChance that each eligible word gets a writing suggestion.50%",
    ]);
    const siteRow = screen.getByRole("switch", { name: "This site" }).closest("[data-testid=setting-row]");
    const writingRow = screen.getByRole("switch", { name: "Suggest Spellings" }).closest("[data-testid=setting-row]");
    const actions = screen.getByRole("button", { name: "Restore page" }).parentElement;
    const contentSection = screen.getByRole("region", { name: "Content Optimization" });
    const writingSection = screen.getByRole("region", { name: "Writing Assist" });
    expect(contentSection.contains(screen.getByRole("heading", { name: "Content Optimization", level: 2 }))).toBe(true);
    expect(writingSection.contains(screen.getByRole("heading", { name: "Writing Assist", level: 2 }))).toBe(true);
    expect(contentSection.contains(siteRow)).toBe(true);
    expect(contentSection.contains(actions)).toBe(true);
    expect(writingSection.contains(writingRow)).toBe(true);
    expect(siteRow && actions && Boolean(siteRow.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING))
      .toBe(true);
    expect(actions && writingRow && Boolean(actions.compareDocumentPosition(writingRow) & Node.DOCUMENT_POSITION_FOLLOWING))
      .toBe(true);
    const switchIndicators = Array.from(document.querySelectorAll("[data-typoly-switch-indicator]"));
    expect(switchIndicators).toHaveLength(3);
    expect(switchIndicators.map((node) => node.getAttribute("data-state"))).toEqual(["on", "on", "off"]);
    expect(switchIndicators.map((node) => Boolean(node.querySelector("[data-typoly-switch-mark]"))))
      .toEqual([true, true, false]);
    expect(switchIndicators[0]?.className).toBe(switchIndicators[2]?.className);
    const checkedMark = switchIndicators[0]?.querySelector("[data-typoly-switch-mark]");
    expect(checkedMark?.getAttribute("viewBox")).toBe("0 0 14 14");
    expect(checkedMark?.querySelector("path")?.getAttribute("strokeWidth")).toBe("1");
    expect(checkedMark?.querySelector("path")?.getAttribute("d"))
      .toBe("M0.5 0.5 13.5 13.5 M13.5 0.5 0.5 13.5");

    await user.click(screen.getByText("Suggest Spellings"));
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith({ ...SETTINGS, writingSuggestions: true }));
    const writingIndicator = document.querySelectorAll("[data-typoly-switch-indicator]")[2];
    expect(writingIndicator?.getAttribute("data-state")).toBe("on");
    expect(writingIndicator?.querySelector("[data-typoly-switch-mark]")).toBeTruthy();
    expect(writingIndicator?.className).toBe(switchIndicators[0]?.className);
  });

  it("marks persistence busy and subdues controls until storage settles", async () => {
    const saving = deferred<Settings>();
    const api = makeApi({ saveSettings: vi.fn(() => saving.promise) });
    const user = userEvent.setup();
    render(<PopupApp api={api} />);

    const suggestions = await screen.findByRole("switch", { name: "Suggest Spellings" }) as HTMLInputElement;
    await waitFor(() => expect(suggestions.disabled).toBe(false));
    await user.click(screen.getByText("Suggest Spellings"));

    expect(screen.getByTestId("popup-root").getAttribute("aria-busy")).toBe("true");
    expect(suggestions.disabled).toBe(true);
    expect((screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("slider", { name: "Writing Assist Intensity" }) as HTMLInputElement).disabled).toBe(true);

    saving.resolve({ ...SETTINGS, writingSuggestions: true });
    await waitFor(() => expect(screen.getByTestId("popup-root").getAttribute("aria-busy")).toBe("false"));
    expect(suggestions.disabled).toBe(false);
  });

  it("persists writing suggestions without changing other controls", async () => {
    const api = makeApi({
      loadSettings: async () => ({
        ...SETTINGS,
        intensity: 75,
        excludedHosts: ["other.example.com"],
      }),
    });
    const user = userEvent.setup();
    render(<PopupApp api={api} />);

    const suggestions = await screen.findByRole("switch", { name: "Suggest Spellings" }) as HTMLInputElement;
    await waitFor(() => expect(suggestions.disabled).toBe(false));
    await user.click(suggestions);

    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith({
      ...SETTINGS,
      intensity: 75,
      excludedHosts: ["other.example.com"],
      writingSuggestions: true,
    }));
    expect((screen.getByRole("switch", { name: "Everywhere" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("switch", { name: "This site" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement).value).toBe("75");
  });

  it("renders the persisted writing-suggestions state when reopened", async () => {
    render(<PopupApp api={makeApi({
      loadSettings: async () => ({ ...SETTINGS, writingSuggestions: true }),
    })} />);

    await waitFor(() => expect(
      (screen.getByRole("switch", { name: "Suggest Spellings" }) as HTMLInputElement).checked,
    ).toBe(true));
  });

  it("saves each intensity independently and restores both when reopened", async () => {
    const api = makeApi();
    const popup = render(<PopupApp api={api} />);
    const pageSlider = screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement;
    const writingSlider = screen.getByRole("slider", { name: "Writing Assist Intensity" }) as HTMLInputElement;
    await waitFor(() => expect(writingSlider.disabled).toBe(false));
    fireEvent.input(writingSlider, { target: { value: "100" } });
    fireEvent.change(writingSlider, { target: { value: "100" } });
    await waitFor(() => expect(api.saveSettings).toHaveBeenLastCalledWith({ ...SETTINGS, writingIntensity: 100 }));
    await waitFor(() => expect(pageSlider.disabled).toBe(false));
    expect(pageSlider.value).toBe("50");
    fireEvent.input(pageSlider, { target: { value: "0" } });
    fireEvent.change(pageSlider, { target: { value: "0" } });
    await waitFor(() => expect(api.saveSettings).toHaveBeenLastCalledWith({ ...SETTINGS, intensity: 0, writingIntensity: 100 }));
    expect(writingSlider.value).toBe("100");
    await waitFor(() => expect(pageSlider.disabled).toBe(false));
    popup.unmount();
    render(<PopupApp api={api} />);
    await waitFor(() => expect((screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement).value).toBe("0"));
    expect((screen.getByRole("slider", { name: "Writing Assist Intensity" }) as HTMLInputElement).value).toBe("100");
  });

  it("shows Docs support status with page replacements at zero", async () => {
    render(<PopupApp api={makeApi({
      loadSettings: async () => ({ ...SETTINGS, intensity: 0, writingIntensity: 100, writingSuggestions: true }),
      sendPageMessage: async () => ({ ...ACTIVE, status: "inactive", writingSupport: "read-only" }),
    })} />);
    expect(await screen.findByTestId("writing-support")).toHaveProperty("textContent", "Open this document in editing mode for suggestions.");
    expect(screen.getByText("Page intensity is 0%")).toBeTruthy();
  });

  it("restores, reapplies, and persists settings", async () => {
    const api = makeApi();
    const user = userEvent.setup();
    render(<PopupApp api={api} />);
    await waitFor(() => expect(screen.getByText("Active")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Restore page" }));
    await waitFor(() => expect(screen.getByText("Restored")).toBeTruthy());
    expect(screen.getByText("Restored").closest("[data-visual-state]")?.getAttribute("data-visual-state"))
      .toBe("inactive");
    await user.click(screen.getByRole("button", { name: "Reapply" }));
    await waitFor(() => expect(screen.getByText("Active")).toBeTruthy());
    expect(screen.getByText("Active").closest("[data-visual-state]")?.getAttribute("data-visual-state"))
      .toBe("active");
    const slider = screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement;
    fireEvent.input(slider, { target: { value: "65" } });
    fireEvent.change(slider, { target: { value: "65" } });
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ intensity: 65 })));
  });

  it("keeps global settings available on unsupported pages", async () => {
    const api = makeApi({ sendPageMessage: async () => { throw new Error("no receiver"); } });
    render(<PopupApp api={api} />);
    await waitFor(() => expect(screen.getByText("Unsupported")).toBeTruthy(), { timeout: 2_000 });
    expect((screen.getByRole("switch", { name: "Everywhere" }) as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByRole("switch", { name: "This site" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("switch", { name: "Suggest Spellings" }) as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByRole("slider", { name: "Content Optimization Intensity" }) as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByText("Unsupported").closest("[data-visual-state]")?.getAttribute("data-visual-state"))
      .toBe("neutral");
  });

  it("polls initializing page state without blocking controls", async () => {
    const send = vi.fn()
      .mockResolvedValueOnce({ ...ACTIVE, status: "initializing", ready: false })
      .mockResolvedValue({ ...ACTIVE, status: "active", ready: true });
    render(<PopupApp api={makeApi({ sendPageMessage: send })} />);
    await waitFor(() => expect((screen.getByRole("switch", { name: "Everywhere" }) as HTMLInputElement).disabled).toBe(false));
    expect(screen.getByText("Initializing")).toBeTruthy();
    expect(screen.getByText("Initializing").closest("[data-visual-state]")?.getAttribute("data-visual-state"))
      .toBe("active");
    await waitFor(() => expect(screen.getByText("Active")).toBeTruthy());
  });
});
