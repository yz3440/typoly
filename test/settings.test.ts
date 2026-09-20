import { describe, expect, it } from "vitest";

import {
  canonicalizeHost,
  isHostExcluded,
  isRelevantSettingsChange,
  loadSettings,
  normalizeSettings,
  saveSettings,
} from "../src/shared/settings.ts";

describe("settings", () => {
  it("starts new installs with both features enabled at full intensity and preserves saved preferences", async () => {
    let stored: Record<string, unknown> = {};
    const area = {
      async get() { return stored; },
      async set(value: Record<string, unknown>) { stored = value; },
    };
    const initial = await loadSettings(area);
    expect(initial).toEqual({ schemaVersion: 4, languages: ["en"], enabled: true,
      intensity: 100, writingIntensity: 100, writingSuggestions: true, excludedHosts: [] });
    expect(stored).toEqual({ settings: initial });

    const saved = { ...initial, intensity: 55, writingIntensity: 25, writingSuggestions: false };
    await saveSettings(saved, area);
    expect(await loadSettings(area)).toEqual(saved);
    expect(await loadSettings(area)).toEqual(saved);
  });

  it("migrates schema 3 to English without changing either intensity", () => {
    expect(normalizeSettings({ schemaVersion: 3, intensity: 25, writingIntensity: 80 }))
      .toMatchObject({ schemaVersion: 4, languages: ["en"], intensity: 25, writingIntensity: 80 });
    expect(normalizeSettings({ languages: ["es", "fr", "es", "unknown", 5] }).languages).toEqual(["fr", "es"]);
    expect(normalizeSettings({ languages: [] }).languages).toEqual([]);
    expect(normalizeSettings({ languages: "fr" }).languages).toEqual(["en"]);
    const previous = normalizeSettings({ languages: ["en", "fr"] });
    expect(isRelevantSettingsChange({ settings: { oldValue: previous,
      newValue: { ...previous, languages: ["fr", "en"] } } }, "local")).toBe(false);
    expect(isRelevantSettingsChange({ settings: { oldValue: previous,
      newValue: { ...previous, languages: ["es"] } } }, "local")).toBe(true);
  });

  it("normalizes corrupt values without coercing strings", () => {
    expect(normalizeSettings({
      schemaVersion: 99,
      enabled: "false",
      intensity: 101.6,
      excludedHosts: ["Example.COM.", "https://example.com:8443/a", "sub.example.com", "foo..", 42],
      writingSuggestions: "true",
    })).toEqual({
      schemaVersion: 4, languages: ["en"],
      enabled: true,
      intensity: 100,
      writingIntensity: 100,
      excludedHosts: ["example.com", "foo.", "sub.example.com"],
      writingSuggestions: true,
    });
    expect(normalizeSettings({ intensity: "80" }).intensity).toBe(100);
    expect(normalizeSettings({ intensity: 49.6 }).intensity).toBe(50);
    expect(normalizeSettings({ intensity: -4 }).intensity).toBe(0);
  });

  it("uses canonical exact-host exclusions", () => {
    const value = normalizeSettings({ excludedHosts: ["Example.COM.:443"] });
    expect(canonicalizeHost("HTTPS://EXAMPLE.COM:8443/path")).toBe("example.com");
    expect(isHostExcluded(value, "example.com")).toBe(true);
    expect(isHostExcluded(value, "https://example.com:123/path")).toBe(true);
    expect(isHostExcluded(value, "www.example.com")).toBe(false);
    expect(isHostExcluded(value, "ample.com")).toBe(false);
  });

  it("normalizes the two intensities independently", () => {
    expect(normalizeSettings({ intensity: 0, writingIntensity: 101.6 })).toMatchObject({ intensity: 0, writingIntensity: 100 });
    expect(normalizeSettings({ intensity: 100, writingIntensity: -4 })).toMatchObject({ intensity: 100, writingIntensity: 0 });
    expect(normalizeSettings({ intensity: 75, writingIntensity: 24.6 }).writingIntensity).toBe(25);
    for (const writingIntensity of ["80", NaN, Infinity, null]) {
      expect(normalizeSettings({ intensity: 75, writingIntensity }).writingIntensity).toBe(100);
    }
    expect(normalizeSettings({ schemaVersion: 3, intensity: 75 }).writingIntensity).toBe(100);
  });

  it.each([0, 35, 100])("migrates the shared slider at %i%% once, then preserves independent values", async (intensity) => {
    let stored: Record<string, unknown> = { settings: {
      schemaVersion: 2, enabled: true, intensity, excludedHosts: ["example.com"], writingSuggestions: true,
    } };
    const writes: Record<string, unknown>[] = [];
    const area = {
      async get() { return stored; },
      async set(value: Record<string, unknown>) { writes.push(value); stored = value; },
    } as unknown as Pick<chrome.storage.StorageArea, "get" | "set">;
    const migrated = await loadSettings(area);
    expect(migrated).toEqual({ schemaVersion: 4, languages: ["en"], enabled: true, intensity, writingIntensity: intensity,
      excludedHosts: ["example.com"], writingSuggestions: true });
    await loadSettings(area);
    expect(writes).toHaveLength(1);
    await saveSettings({ ...migrated, intensity: 75 }, area);
    expect(await loadSettings(area)).toMatchObject({ intensity: 75, writingIntensity: intensity });
    expect(writes).toHaveLength(2);
  });

  it("repairs storage to the exact schema and saves normalized values", async () => {
    let stored: Record<string, unknown> = { settings: {
      schemaVersion: 1,
      enabled: false, intensity: 33.7, excludedHosts: ["B.example.", "a.example", "A.EXAMPLE"], extra: true,
    } };
    const writes: Record<string, unknown>[] = [];
    const area = {
      async get() { return stored; },
      async set(value: Record<string, unknown>) { writes.push(value); stored = value; },
    } as unknown as Pick<chrome.storage.StorageArea, "get" | "set">;
    await expect(loadSettings(area)).resolves.toEqual({
      schemaVersion: 4, languages: ["en"],
      enabled: false,
      intensity: 34,
      writingIntensity: 34,
      excludedHosts: ["a.example", "b.example"],
      writingSuggestions: true,
    });
    expect(writes).toHaveLength(1);
    await loadSettings(area);
    expect(writes).toHaveLength(1);
    await saveSettings({
      enabled: true,
      intensity: 72.8,
      excludedHosts: ["Z.example", "z.example"],
      writingSuggestions: true,
    }, area);
    expect(stored).toEqual({ settings: {
      schemaVersion: 4, languages: ["en"],
      enabled: true,
      intensity: 73,
      writingIntensity: 73,
      excludedHosts: ["z.example"],
      writingSuggestions: true,
    } });
  });

  it("migrates schema 1 records without losing existing values", async () => {
    let stored: Record<string, unknown> = { settings: {
      schemaVersion: 1,
      enabled: false,
      intensity: 65,
      excludedHosts: ["Example.com"],
    } };
    const area = {
      async get() { return stored; },
      async set(value: Record<string, unknown>) { stored = value; },
    } as unknown as Pick<chrome.storage.StorageArea, "get" | "set">;

    await expect(loadSettings(area)).resolves.toEqual({
      schemaVersion: 4, languages: ["en"],
      enabled: false,
      intensity: 65,
      writingIntensity: 65,
      excludedHosts: ["example.com"],
      writingSuggestions: true,
    });
    expect(stored).toEqual({ settings: {
      schemaVersion: 4, languages: ["en"],
      enabled: false,
      intensity: 65,
      writingIntensity: 65,
      excludedHosts: ["example.com"],
      writingSuggestions: true,
    } });
  });

  it("ignores unrelated and equivalent storage changes", () => {
    const value = normalizeSettings({ intensity: 75 });
    expect(isRelevantSettingsChange({ other: { newValue: 1 } }, "local")).toBe(false);
    expect(isRelevantSettingsChange({ settings: { oldValue: value, newValue: value } }, "sync")).toBe(false);
    expect(isRelevantSettingsChange({ settings: { oldValue: value, newValue: { ...value, intensity: 80 } } }, "local")).toBe(true);
    expect(isRelevantSettingsChange({ settings: { oldValue: value, newValue: { ...value, writingIntensity: 20 } } }, "local")).toBe(true);
    expect(isRelevantSettingsChange({ settings: { oldValue: value, newValue: { ...value, excludedHosts: ["Z.EXAMPLE."] } } }, "local")).toBe(true);
    expect(isRelevantSettingsChange({ settings: {
      oldValue: value,
      newValue: { ...value, writingSuggestions: false },
    } }, "local")).toBe(true);
  });
});
