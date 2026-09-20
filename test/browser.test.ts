import { afterEach, describe, expect, it, vi } from "vitest";

import { callbackPromise, extensionApi, sendRuntimeMessage, setActionIcon, setActionTitle, settingsStorage } from "../src/shared/browser.ts";
import { createManifest } from "../src/manifest.ts";
import { parseBrowserTarget } from "../scripts/lib/browser-target.ts";

afterEach(() => vi.unstubAllGlobals());

describe("browser API adapter", () => {
  it("prefers native browser Promises, preserving method receivers and rejections", async () => {
    const local = {
      values: { settings: { enabled: false } },
      async get(_key: string) { return this.values; },
      async set(items: Record<string, unknown>) { Object.assign(this.values, items); },
    };
    const native = {
      runtime: { sendMessage: vi.fn().mockResolvedValue({ ready: true }) },
      action: { setIcon: vi.fn().mockResolvedValue(undefined), setTitle: vi.fn().mockRejectedValue(new Error("closed tab")) },
      storage: { local },
    };
    vi.stubGlobal("browser", native);
    vi.stubGlobal("chrome", { runtime: { sendMessage: vi.fn() } });
    expect(extensionApi()).toBe(native);
    expect(await sendRuntimeMessage({ type: "state" })).toEqual({ ready: true });
    expect(native.runtime.sendMessage).toHaveBeenCalledWith({ type: "state" });
    native.runtime.sendMessage.mockRejectedValueOnce(new Error("disconnected"));
    await expect(sendRuntimeMessage("state")).rejects.toThrow("disconnected");
    await setActionIcon({ path: "icon.png", tabId: 1 });
    expect(native.action.setIcon).toHaveBeenCalledWith({ path: "icon.png", tabId: 1 });
    await expect(setActionTitle({ title: "active", tabId: 1 })).rejects.toThrow("closed tab");
    expect(await settingsStorage().get("settings")).toEqual(local.values);
    await settingsStorage().set({ settings: { enabled: true } });
    expect(local.values.settings.enabled).toBe(true);
  });

  it("normalizes Chrome callback-only messaging and toolbar calls", async () => {
    vi.stubGlobal("browser", undefined);
    const runtime = {
      lastError: undefined as { message: string } | undefined,
      sendMessage: vi.fn((_message: unknown, done: (value: unknown) => void) => done({ ready: true })),
    };
    const action = { setIcon: vi.fn((_details: unknown, done: () => void) => done()), setTitle: vi.fn((_details: unknown, done: () => void) => done()) };
    vi.stubGlobal("chrome", { runtime, action });
    expect(await sendRuntimeMessage("hello")).toEqual({ ready: true });
    await expect(setActionIcon({ path: "icon.png" })).resolves.toBeUndefined();
    await expect(setActionTitle({ title: "active" })).resolves.toBeUndefined();
    runtime.lastError = { message: "Receiving end does not exist" };
    await expect(sendRuntimeMessage("hello")).rejects.toThrow("Receiving end does not exist");
    await expect(setActionIcon({ path: "icon.png" })).rejects.toThrow("Receiving end does not exist");
  });

  it("reads lastError during the callback and rejects synchronous failures", async () => {
    let active = false;
    const runtime = { get lastError() { expect(active).toBe(true); return { message: "denied" }; } };
    await expect(callbackPromise(runtime, (done) => { active = true; done(undefined); active = false; })).rejects.toThrow("denied");
    await expect(callbackPromise({ lastError: undefined }, () => { throw new Error("context invalidated"); })).rejects.toThrow("context invalidated");
  });
});

describe("browser builds", () => {
  it("rejects unknown and repeated browser arguments rather than overwriting Chrome", () => {
    expect(parseBrowserTarget([])).toBe("chrome");
    expect(parseBrowserTarget(["--watch", "--browser=firefox"])).toBe("firefox");
    expect(() => parseBrowserTarget(["--browser=safari"])).toThrow();
    expect(() => parseBrowserTarget(["--browser=firefox", "--browser=chrome"])).toThrow();
  });

  it("keeps the Docs bridge and permissions shared while isolating platform manifest keys", () => {
    const chrome = createManifest("chrome");
    const firefox = createManifest("firefox");
    expect(chrome.content_scripts).toEqual(firefox.content_scripts);
    expect(firefox.permissions).toEqual(["storage"]);
    expect(firefox.background).toEqual({ scripts: ["background.js"] });
    expect(firefox).not.toHaveProperty("minimum_chrome_version");
    expect(firefox.web_accessible_resources[0]).not.toHaveProperty("use_dynamic_url");
    expect(chrome).not.toHaveProperty("browser_specific_settings");
    expect(firefox).toHaveProperty("browser_specific_settings.gecko.data_collection_permissions.required", ["none"]);
    expect(firefox).toHaveProperty("browser_specific_settings.gecko.strict_min_version", "140.0");
    expect(firefox).not.toHaveProperty("browser_specific_settings.gecko_android");
  });
});
