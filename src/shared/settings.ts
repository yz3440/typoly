import { settingsStorage } from "./browser.ts";
import type { SettingsStorage } from "./browser.ts";
import type { Settings } from "./types.ts";
import { languagesEqual, normalizeLanguages } from "./languages.ts";

export const SETTINGS_KEY = "settings";

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  schemaVersion: 4,
  languages: Object.freeze(["en"]) as unknown as Settings["languages"],
  enabled: true,
  intensity: 100,
  writingIntensity: 100,
  excludedHosts: Object.freeze([]) as unknown as string[],
  writingSuggestions: true,
});

type UnknownRecord = Record<string, unknown>;
type StorageArea = SettingsStorage;

export function canonicalizeHost(value: unknown): string {
  if (typeof value !== "string") return "";
  const input = value.trim();
  if (!input) return "";

  let hostname = input;
  try {
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(input)) {
      hostname = new URL(input).hostname;
    } else if (input.startsWith("//")) {
      hostname = new URL(`http:${input}`).hostname;
    } else if (input.startsWith("[")) {
      const ipv6 = input.match(/^(\[[0-9a-f:.]+\])(?::\d+)?$/i);
      if (!ipv6) return "";
      hostname = ipv6[1] ?? "";
    } else {
      const bareHost = input.match(/^([^\s/:?#@]+)(?::\d+)?$/);
      if (!bareHost) return "";
      hostname = bareHost[1] ?? "";
    }
  } catch {
    return "";
  }

  hostname = hostname.trim().toLowerCase();
  return hostname.endsWith(".") ? hostname.slice(0, -1) : hostname;
}

export function normalizeSettings(value: unknown): Settings {
  const input: UnknownRecord = value && typeof value === "object" && !Array.isArray(value)
    ? value as UnknownRecord
    : {};
  const enabled = typeof input.enabled === "boolean" ? input.enabled : DEFAULT_SETTINGS.enabled;
  const writingSuggestions = typeof input.writingSuggestions === "boolean"
    ? input.writingSuggestions
    : DEFAULT_SETTINGS.writingSuggestions;
  const intensity = typeof input.intensity === "number" && Number.isFinite(input.intensity)
    ? Math.min(100, Math.max(0, Math.round(input.intensity)))
    : DEFAULT_SETTINGS.intensity;
  // Copy the old shared value once on migration; current settings stay independent.
  const writingDefault = input.writingIntensity === undefined && input.schemaVersion !== 3 && input.schemaVersion !== 4
    ? intensity : DEFAULT_SETTINGS.writingIntensity;
  const writingIntensity = typeof input.writingIntensity === "number" && Number.isFinite(input.writingIntensity)
    ? Math.min(100, Math.max(0, Math.round(input.writingIntensity)))
    : writingDefault;
  const hosts = Array.isArray(input.excludedHosts)
    ? input.excludedHosts.map(canonicalizeHost).filter(Boolean)
    : [];

  return {
    schemaVersion: 4,
    languages: normalizeLanguages(input.languages),
    enabled,
    intensity,
    writingIntensity,
    excludedHosts: [...new Set(hosts)].sort(),
    writingSuggestions,
  };
}

export function settingsEqual(first: unknown, second: unknown): boolean {
  const a = normalizeSettings(first);
  const b = normalizeSettings(second);
  return a.enabled === b.enabled
    && languagesEqual(a.languages, b.languages)
    && a.intensity === b.intensity
    && a.writingIntensity === b.writingIntensity
    && a.writingSuggestions === b.writingSuggestions
    && a.excludedHosts.length === b.excludedHosts.length
    && a.excludedHosts.every((host, index) => host === b.excludedHosts[index]);
}

function isExactStoredShape(value: unknown, normalized: Settings): value is Settings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as UnknownRecord;
  const keys = Object.keys(input).sort();
  const expected = ["enabled", "excludedHosts", "intensity", "languages", "schemaVersion", "writingIntensity", "writingSuggestions"];
  return keys.length === expected.length
    && keys.every((key, index) => key === expected[index])
    && input.schemaVersion === normalized.schemaVersion
    && Array.isArray(input.languages)
    && input.languages.length === normalized.languages.length
    && input.languages.every((language, index) => language === normalized.languages[index])
    && input.enabled === normalized.enabled
    && input.intensity === normalized.intensity
    && input.writingIntensity === normalized.writingIntensity
    && input.writingSuggestions === normalized.writingSuggestions
    && Array.isArray(input.excludedHosts)
    && input.excludedHosts.length === normalized.excludedHosts.length
    && input.excludedHosts.every((host, index) => host === normalized.excludedHosts[index]);
}

function storageArea(area?: StorageArea): StorageArea {
  if (area) return area;
  return settingsStorage();
}

export async function loadSettings(area?: StorageArea): Promise<Settings> {
  const stored = await storageArea(area).get(SETTINGS_KEY);
  const normalized = normalizeSettings(stored[SETTINGS_KEY]);
  if (!isExactStoredShape(stored[SETTINGS_KEY], normalized)) {
    await storageArea(area).set({ [SETTINGS_KEY]: normalized });
  }
  return normalized;
}

export async function saveSettings(value: unknown, area?: StorageArea): Promise<Settings> {
  const normalized = normalizeSettings(value);
  await storageArea(area).set({ [SETTINGS_KEY]: normalized });
  return normalized;
}

export function isHostExcluded(settings: unknown, host: unknown): boolean {
  const canonicalHost = canonicalizeHost(host);
  return Boolean(canonicalHost) && normalizeSettings(settings).excludedHosts.includes(canonicalHost);
}

export function isRelevantSettingsChange(
  changes: Record<string, chrome.storage.StorageChange> | undefined,
  areaName: string,
): boolean {
  if (areaName !== "local" || !changes || !Object.hasOwn(changes, SETTINGS_KEY)) return false;
  const change = changes[SETTINGS_KEY];
  return !settingsEqual(change?.oldValue, change?.newValue);
}
