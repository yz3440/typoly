import { extensionApi } from "../shared/browser.ts";
import { LANGUAGES } from "../shared/languages.ts";
import * as stylex from "@stylexjs/stylex";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";

import {
  DEFAULT_SETTINGS,
  isHostExcluded,
  isRelevantSettingsChange,
  loadSettings,
  saveSettings,
} from "../shared/settings.ts";
import { messages, pageStateToActionVisualState } from "../shared/types.ts";
import type { PageState, Settings } from "../shared/types.ts";

export interface PopupApi {
  loadSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<Settings>;
  queryActiveTabId(): Promise<number | null>;
  sendPageMessage(tabId: number, type: string): Promise<PageState>;
  onSettingsChanged(listener: () => void): () => void;
}

function browserApi(): PopupApi {
  return {
    loadSettings,
    saveSettings,
    async queryActiveTabId() {
      const tabs = await extensionApi().tabs.query({ active: true, currentWindow: true });
      return Number.isInteger(tabs[0]?.id) ? tabs[0]?.id ?? null : null;
    },
    async sendPageMessage(tabId, type) {
      return extensionApi().tabs.sendMessage(tabId, { type }) as Promise<PageState>;
    },
    onSettingsChanged(listener) {
      const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
        if (isRelevantSettingsChange(changes, areaName)) listener();
      };
      extensionApi().storage.onChanged.addListener(handler);
      return () => extensionApi().storage.onChanged.removeListener(handler);
    },
  };
}

const loadingState: PageState = {
  supported: true,
  hostname: null,
  status: "initializing",
  ready: false,
  replacementCount: 0,
};

const styles = stylex.create({
  root: {
    width: "288px",
    padding: "12px",
    backgroundColor: {
      default: "#fff",
      "@media (forced-colors: active)": "Canvas",
    },
    color: {
      default: "#0a0a0a",
      "@media (forced-colors: active)": "CanvasText",
    },
    fontSize: "12px",
    lineHeight: 1.3,
  },
  header: {
    marginBottom: "8px",
  },
  headerLine: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  wordmark: {
    display: "flex",
    margin: 0,
    fontSize: "20px",
    fontWeight: 700,
    lineHeight: 1,
  },
  wordmarkLetters: {
    display: "inline-flex",
    alignItems: "baseline",
    letterSpacing: "-0.07em",
  },
  wordmarkSelection: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "0.98em",
    height: "1.32em",
    marginTop: "-0.14em",
    marginRight: "0.02em",
    marginBottom: "-0.1em",
    marginLeft: "0.12em",
    paddingTop: 0,
    paddingRight: "0.06em",
    paddingBottom: "0.1em",
    paddingLeft: "0.09em",
    color: "#fff",
    backgroundColor: "#111",
    fontSize: "0.86em",
    letterSpacing: 0,
    transform: "rotate(7deg)",
    transformOrigin: "50% 50%",
  },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    color: {
      default: "#737373",
      "@media (forced-colors: active)": "CanvasText",
    },
    fontSize: "11px",
    transitionProperty: "color",
    transitionDuration: {
      default: "90ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  badgeActive: {
    color: {
      default: "#00823B",
      "@media (forced-colors: active)": "CanvasText",
    },
  },
  badgeInactive: {
    color: {
      default: "#D21F2B",
      "@media (forced-colors: active)": "CanvasText",
    },
  },
  statusIndicator: {
    width: "6px",
    height: "6px",
    flexShrink: 0,
    backgroundColor: "#737373",
    transitionProperty: "background-color",
    transitionDuration: {
      default: "90ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  statusIndicatorActive: {
    backgroundColor: {
      default: "#00823B",
      "@media (forced-colors: active)": "Highlight",
    },
  },
  statusIndicatorInactive: {
    backgroundColor: {
      default: "#D21F2B",
      "@media (forced-colors: active)": "Highlight",
    },
  },
  context: {
    marginTop: "4px",
    marginBottom: 0,
    overflow: "hidden",
    color: "#525252",
    fontSize: "11px",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  settingsGroup: {
    borderTopWidth: "1px",
    borderTopStyle: "solid",
    borderTopColor: {
      default: "#d4d4d4",
      "@media (forced-colors: active)": "CanvasText",
    },
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: {
      default: "#d4d4d4",
      "@media (forced-colors: active)": "CanvasText",
    },
  },
  spacedSettingsGroup: {
    marginTop: "8px",
  },
  sectionHeading: {
    margin: 0,
    paddingTop: "6px",
    paddingRight: "4px",
    paddingBottom: "2px",
    paddingLeft: "4px",
    fontSize: "11px",
    fontWeight: 700,
    lineHeight: "14px",
  },
  pageSettingsGroup: {
    marginTop: "8px",
    borderTopWidth: "1px",
    borderTopStyle: "solid",
    borderTopColor: {
      default: "#d4d4d4",
      "@media (forced-colors: active)": "CanvasText",
    },
  },
  settingRow: {
    position: "relative",
    display: "flex",
    height: "36px",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    paddingRight: "4px",
    paddingLeft: "4px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: {
      default: "#e5e5e5",
      "@media (forced-colors: active)": "CanvasText",
    },
    outlineWidth: "2px",
    outlineStyle: "solid",
    outlineColor: {
      default: "transparent",
      ":focus-within": "#111",
      "@media (forced-colors: active)": "transparent",
    },
    outlineOffset: "-2px",
    transitionProperty: "background-color, color, opacity",
    transitionDuration: {
      default: "90ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  interactiveRow: {
    backgroundColor: {
      default: "transparent",
      ":hover": "#f5f5f5",
    },
    cursor: "pointer",
  },
  disabledRow: {
    color: {
      default: "#737373",
      "@media (forced-colors: active)": "GrayText",
    },
    cursor: "default",
  },
  lastRow: {
    borderBottomWidth: 0,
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
  switchBox: {
    display: "inline-flex",
    width: "16px",
    height: "16px",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: {
      default: "#111",
      "@media (forced-colors: active)": "ButtonText",
    },
    backgroundColor: {
      default: "#fff",
      "@media (forced-colors: active)": "Canvas",
    },
    color: {
      default: "#111",
      "@media (forced-colors: active)": "ButtonText",
    },
    forcedColorAdjust: "none",
    transitionProperty: "border-color, color",
    transitionDuration: {
      default: "90ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  switchMark: {
    display: "block",
    width: "14px",
    height: "14px",
    flexShrink: 0,
    pointerEvents: "none",
  },
  switchBoxDisabled: {
    borderColor: {
      default: "#737373",
      "@media (forced-colors: active)": "GrayText",
    },
    color: {
      default: "#737373",
      "@media (forced-colors: active)": "GrayText",
    },
  },
  inlineControl: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  slider: {
    width: "104px",
    height: "16px",
    margin: 0,
    appearance: "none",
    backgroundColor: "transparent",
    accentColor: "#000",
    "::-webkit-slider-runnable-track": {
      height: "3px",
      backgroundColor: {
        default: "#a3a3a3",
        "@media (forced-colors: active)": "ButtonText",
      },
    },
    "::-moz-range-track": {
      height: "3px",
      borderWidth: 0,
      borderRadius: 0,
      backgroundColor: {
        default: "#a3a3a3",
        "@media (forced-colors: active)": "ButtonText",
      },
    },
    "::-webkit-slider-thumb": {
      width: "12px",
      height: "12px",
      marginTop: "-4.5px",
      appearance: "none",
      borderWidth: 0,
      borderRadius: 0,
      backgroundColor: {
        default: "#111",
        "@media (forced-colors: active)": "Highlight",
      },
    },
    "::-moz-range-thumb": {
      width: "12px",
      height: "12px",
      borderWidth: 0,
      borderRadius: 0,
      backgroundColor: {
        default: "#111",
        "@media (forced-colors: active)": "Highlight",
      },
    },
  },
  sliderDisabled: {
    accentColor: "#737373",
    "::-webkit-slider-thumb": {
      backgroundColor: {
        default: "#737373",
        "@media (forced-colors: active)": "GrayText",
      },
    },
    "::-moz-range-thumb": {
      backgroundColor: {
        default: "#737373",
        "@media (forced-colors: active)": "GrayText",
      },
    },
  },
  intensityValue: {
    width: "30px",
    color: "#737373",
    fontSize: "11px",
    textAlign: "right",
  },
  actions: {
    display: "flex",
    gap: "6px",
    paddingRight: "4px",
    paddingLeft: "4px",
  },
  button: {
    height: "26px",
    paddingRight: "8px",
    paddingLeft: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: {
      default: "#111",
      ":disabled": "#d4d4d4",
      "@media (forced-colors: active)": "ButtonText",
    },
    backgroundColor: {
      default: "#fff",
      ":hover": "#f5f5f5",
      ":disabled": "#fff",
      "@media (forced-colors: active)": "ButtonFace",
    },
    color: {
      default: "#111",
      ":disabled": "#737373",
      "@media (forced-colors: active)": "ButtonText",
    },
    fontSize: "11px",
    textAlign: "center",
    cursor: {
      default: "pointer",
      ":disabled": "default",
    },
    outlineWidth: "2px",
    outlineStyle: "solid",
    outlineColor: {
      default: "transparent",
      ":focus-visible": "#111",
      "@media (forced-colors: active)": "transparent",
    },
    outlineOffset: "-2px",
    transitionProperty: "background-color, color",
    transitionDuration: {
      default: "90ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  primaryButton: {
    backgroundColor: {
      default: "#111",
      ":hover": "#2b2b2b",
      ":disabled": "#e5e5e5",
      "@media (forced-colors: active)": "ButtonFace",
    },
    color: {
      default: "#fff",
      ":disabled": "#737373",
      "@media (forced-colors: active)": "ButtonText",
    },
  },
});

function unsupported(reason: string): PageState {
  return { supported: false, hostname: null, status: "unsupported", ready: true, replacementCount: 0, reason };
}

function statusCopy(state: PageState, settings: Settings): { label: string; detail: string } {
  if (state.status === "unsupported") return { label: "Unsupported", detail: state.reason ?? "Typoly cannot run on this page." };
  if (state.status === "initializing") return {
    label: "Initializing",
    detail: state.hostname ? `Scanning ${state.hostname} in the background.` : "Checking this page in the background.",
  };
  if (state.status === "restored") return { label: "Restored", detail: "The page is showing its original text." };
  if (state.status === "inactive") {
    if (!settings.enabled) return { label: "Inactive", detail: "Typoly is turned off everywhere." };
    if (settings.languages.length === 0) return { label: "Inactive", detail: "Select a language to enable typos." };
    if (settings.intensity === 0) return { label: "Inactive", detail: "Page replacement intensity is zero." };
    if (isHostExcluded(settings, state.hostname)) return { label: "Inactive", detail: `Typoly is turned off for ${state.hostname}.` };
    return { label: "Inactive", detail: "Typoly is not changing this page." };
  }
  return { label: "Active", detail: state.hostname ? `Running on ${state.hostname}.` : "Running on this page." };
}

function contextCopy(state: PageState, settings: Settings, detail: string): string {
  if (state.status === "unsupported") return detail;
  if (state.status === "initializing") return state.hostname ?? "Checking this page";
  if (state.status === "inactive") {
    if (!settings.enabled) return "Off everywhere";
    if (settings.languages.length === 0) return "No languages selected";
    if (settings.intensity === 0) return "Page intensity is 0%";
    if (isHostExcluded(settings, state.hostname)) return state.hostname ? `Off on ${state.hostname}` : "Off on this site";
    return "Inactive on this page";
  }
  if (state.status === "restored") return state.hostname ?? "Original text restored";
  return state.hostname ?? "This page";
}

function SwitchMark(): preact.JSX.Element {
  return <svg viewBox="0 0 14 14" aria-hidden="true" focusable="false"
    data-typoly-switch-mark {...stylex.props(styles.switchMark)}>
    <path d="M0.5 0.5 13.5 13.5 M13.5 0.5 0.5 13.5" fill="none" stroke="currentColor"
      strokeWidth="1" strokeLinecap="square" />
  </svg>;
}

export function PopupApp({ api: providedApi }: { api?: PopupApi }): preact.JSX.Element {
  const [api] = useState<PopupApi>(() => providedApi ?? browserApi());
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS, excludedHosts: [] });
  const [settingsReady, setSettingsReady] = useState(false);
  const [tabId, setTabId] = useState<number | null>(null);
  const [page, setPage] = useState<PageState>(loadingState);
  const [pageResolved, setPageResolved] = useState(false);
  const [pending, setPending] = useState(false);
  const [sliderValue, setSliderValue] = useState(DEFAULT_SETTINGS.intensity);
  const [writingSliderValue, setWritingSliderValue] = useState(DEFAULT_SETTINGS.writingIntensity);
  const tabIdRef = useRef<number | null>(null);
  const pollIndexRef = useRef(0);
  const connectionAttemptsRef = useRef(0);

  const refreshPage = useCallback(async (id: number | null = tabIdRef.current): Promise<void> => {
    if (!Number.isInteger(id)) return;
    try {
      const response = await api.sendPageMessage(id as number, messages.GET_PAGE_STATE);
      connectionAttemptsRef.current = 0;
      setPage(response);
      setPageResolved(true);
    } catch {
      connectionAttemptsRef.current += 1;
      const unavailable = connectionAttemptsRef.current >= 4;
      setPage(unavailable
        ? unsupported("Typoly cannot run on this kind of browser page.")
        : { ...loadingState });
      setPageResolved(unavailable);
    }
  }, [api]);

  useEffect(() => {
    let live = true;
    void api.loadSettings().then((stored) => {
      if (live) {
        setSettings(stored);
        setSliderValue(stored.intensity);
        setWritingSliderValue(stored.writingIntensity);
      }
    }).catch(() => undefined).finally(() => {
      if (live) setSettingsReady(true);
    });
    void api.queryActiveTabId().then((activeTab) => {
      if (!live) return;
      if (Number.isInteger(activeTab)) {
        tabIdRef.current = activeTab;
        setTabId(activeTab);
        void refreshPage(activeTab);
      } else {
        setPage(unsupported("No supported active browser tab is available."));
        setPageResolved(true);
      }
    }).catch(() => {
      if (live) {
        setPage(unsupported("No supported active browser tab is available."));
        setPageResolved(true);
      }
    });
    const unsubscribe = api.onSettingsChanged(() => {
      void api.loadSettings().then((stored) => {
        if (!live) return;
        setSettings(stored);
        setSliderValue(stored.intensity);
        setWritingSliderValue(stored.writingIntensity);
        void refreshPage();
      }).catch(() => undefined);
    });
    return () => {
      live = false;
      tabIdRef.current = null;
      unsubscribe();
    };
  }, [api, refreshPage]);

  useEffect(() => {
    if (page.status !== "initializing" || !Number.isInteger(tabId)) {
      pollIndexRef.current = 0;
      return;
    }
    const delays = [100, 250, 500];
    const delay = delays[Math.min(pollIndexRef.current, delays.length - 1)] ?? 500;
    const timer = window.setTimeout(() => {
      pollIndexRef.current += 1;
      void refreshPage();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [page, refreshPage, tabId]);

  const persist = async (next: Settings): Promise<void> => {
    setPending(true);
    try {
      const saved = await api.saveSettings(next);
      setSettings(saved);
      setSliderValue(saved.intensity);
      setWritingSliderValue(saved.writingIntensity);
      await refreshPage();
    } finally {
      setPending(false);
    }
  };

  const pageAction = async (type: string): Promise<void> => {
    if (!Number.isInteger(tabId)) return;
    setPending(true);
    try {
      setPage(await api.sendPageMessage(tabId as number, type));
      setPageResolved(true);
    } catch {
      setPage(unsupported("This page is no longer available to Typoly."));
      setPageResolved(true);
    } finally {
      setPending(false);
    }
  };

  const siteExcluded = isHostExcluded(settings, page.hostname);
  const siteEnabled = page.supported && Boolean(page.hostname) && !siteExcluded;
  const canRun = settings.enabled && settings.languages.length > 0 && settings.intensity > 0 && !siteExcluded;
  const writingCanRun = settings.enabled && settings.languages.length > 0
    && settings.writingSuggestions && settings.writingIntensity > 0 && !siteExcluded;
  const copy = statusCopy(page, settings);
  const context = contextCopy(page, settings, copy.detail);
  const globalDisabled = !settingsReady || pending;
  const siteDisabled = !settingsReady || pending || !page.supported || !page.hostname;
  const suggestionsDisabled = !settingsReady || pending;
  const intensityDisabled = !settingsReady || pending;
  const busy = !settingsReady || pending || page.status === "initializing";
  const pageVisualState = pageResolved ? pageStateToActionVisualState(page) : "neutral";

  return <main {...stylex.props(styles.root)} aria-labelledby="popup-title" aria-busy={busy}
    data-testid="popup-root">
    <header {...stylex.props(styles.header)}>
      <div {...stylex.props(styles.headerLine)}>
        <h1 id="popup-title" {...stylex.props(styles.wordmark)} aria-label="Typoly">
          <span aria-hidden="true" {...stylex.props(styles.wordmarkLetters)}>
            <span>ty</span><span data-testid="wordmark-selection" {...stylex.props(styles.wordmarkSelection)}>p</span><span>oly</span>
          </span>
        </h1>
        <span id="status-badge" data-state={page.status} data-visual-state={pageVisualState}
          {...stylex.props(styles.badge,
            pageVisualState === "active" && styles.badgeActive,
            pageVisualState === "inactive" && styles.badgeInactive)}>
          <span aria-hidden="true" data-typoly-status-indicator data-visual-state={pageVisualState}
            {...stylex.props(styles.statusIndicator,
              pageVisualState === "active" && styles.statusIndicatorActive,
              pageVisualState === "inactive" && styles.statusIndicatorInactive)} />
          {copy.label}
        </span>
      </div>
      <p id="status-detail" role="status" aria-live="polite" title={context} {...stylex.props(styles.context)}>
        <span {...stylex.props(styles.visuallyHidden)}>{copy.label}. {copy.detail}</span>
        <span aria-hidden="true">{context}</span>
      </p>
    </header>

    <section aria-labelledby="content-optimization-title">
      <div role="group" aria-label="Global settings" {...stylex.props(styles.settingsGroup)}>
        <h2 id="content-optimization-title" {...stylex.props(styles.sectionHeading)}>Content Optimization</h2>
        <label {...stylex.props(styles.settingRow, globalDisabled ? styles.disabledRow : styles.interactiveRow)}
          for="global-enabled" data-testid="setting-row">
          <span id="global-enabled-label">Everywhere</span>
          <span id="global-enabled-description" {...stylex.props(styles.visuallyHidden)}>Transform eligible page text.</span>
          <input id="global-enabled" type="checkbox" role="switch" checked={settings.enabled}
            aria-labelledby="global-enabled-label" aria-describedby="global-enabled-description"
            {...stylex.props(styles.visuallyHidden)} disabled={globalDisabled}
            onChange={(event) => void persist({ ...settings, enabled: event.currentTarget.checked })} />
          <span aria-hidden="true" data-typoly-switch-indicator data-state={settings.enabled ? "on" : "off"}
            {...stylex.props(styles.switchBox, globalDisabled && styles.switchBoxDisabled)}>
            {settings.enabled && <SwitchMark />}
          </span>
        </label>

        <label {...stylex.props(styles.settingRow, styles.lastRow,
          intensityDisabled ? styles.disabledRow : styles.interactiveRow)} for="intensity" data-testid="setting-row">
          <span id="intensity-label">Intensity</span>
          <span id="intensity-description" {...stylex.props(styles.visuallyHidden)}>
            Chance that each eligible word changes.
          </span>
          <span {...stylex.props(styles.inlineControl)}>
            <input id="intensity" data-typoly-intensity
              {...stylex.props(styles.slider, intensityDisabled && styles.sliderDisabled)}
              type="range" min="0" max="100" step="5"
              value={sliderValue} aria-labelledby="content-optimization-title intensity-label" aria-describedby="intensity-description"
              disabled={intensityDisabled}
              onInput={(event) => setSliderValue(Number(event.currentTarget.value))}
              onChange={(event) => void persist({ ...settings, intensity: Number(event.currentTarget.value) })} />
            <output id="intensity-value" for="intensity" {...stylex.props(styles.intensityValue)}>{sliderValue}%</output>
          </span>
        </label>
      </div>

      <div role="group" aria-label="Current page" {...stylex.props(styles.pageSettingsGroup)}>
        <label {...stylex.props(styles.settingRow, styles.lastRow,
          siteDisabled ? styles.disabledRow : styles.interactiveRow)}
          for="site-enabled" data-testid="setting-row">
          <span id="site-enabled-label">This site</span>
          <span id="site-description" {...stylex.props(styles.visuallyHidden)}>
            {page.hostname ? `Toggle Typoly for ${page.hostname}.` : "Unavailable on this page."}
          </span>
          <input id="site-enabled" type="checkbox" role="switch" checked={siteEnabled}
            aria-labelledby="site-enabled-label" aria-describedby="site-description"
            {...stylex.props(styles.visuallyHidden)} disabled={siteDisabled}
            onChange={(event) => {
              const hosts = new Set(settings.excludedHosts);
              if (page.hostname) event.currentTarget.checked ? hosts.delete(page.hostname) : hosts.add(page.hostname);
              void persist({ ...settings, excludedHosts: [...hosts].sort() });
            }} />
          <span aria-hidden="true" data-typoly-switch-indicator data-state={siteEnabled ? "on" : "off"}
            {...stylex.props(styles.switchBox, siteDisabled && styles.switchBoxDisabled)}>
            {siteEnabled && <SwitchMark />}
          </span>
        </label>

        <div {...stylex.props(styles.actions)} aria-label="Page actions">
          <button id="restore-page" type="button" {...stylex.props(styles.button)}
            disabled={pending || !page.supported || page.status === "restored" || page.status === "inactive"}
            onClick={() => void pageAction(messages.RESTORE_PAGE)}>Restore page</button>
          <button id="reapply-page" type="button" {...stylex.props(styles.button, styles.primaryButton)}
            disabled={pending || !page.supported || !canRun || page.status === "active"}
            onClick={() => void pageAction(messages.REAPPLY_PAGE)}>Reapply</button>
        </div>
      </div>
    </section>

    <section aria-labelledby="writing-assist-title" {...stylex.props(styles.settingsGroup, styles.spacedSettingsGroup)}>
      <h2 id="writing-assist-title" {...stylex.props(styles.sectionHeading)}>Writing Assist</h2>
      <label {...stylex.props(styles.settingRow,
        suggestionsDisabled ? styles.disabledRow : styles.interactiveRow)}
        for="writing-suggestions" data-testid="setting-row">
        <span id="writing-suggestions-label">Suggest Spellings</span>
        <span id="writing-suggestions-description" {...stylex.props(styles.visuallyHidden)}>
          Suggest deliberate misspellings as you write.
        </span>
        <input id="writing-suggestions" type="checkbox" role="switch" checked={settings.writingSuggestions}
          aria-labelledby="writing-suggestions-label" aria-describedby="writing-suggestions-description"
          {...stylex.props(styles.visuallyHidden)} disabled={suggestionsDisabled}
          onChange={(event) => void persist({ ...settings, writingSuggestions: event.currentTarget.checked })} />
        <span aria-hidden="true" data-typoly-switch-indicator data-state={settings.writingSuggestions ? "on" : "off"}
          {...stylex.props(styles.switchBox, suggestionsDisabled && styles.switchBoxDisabled)}>
          {settings.writingSuggestions && <SwitchMark />}
        </span>
      </label>
      <label {...stylex.props(styles.settingRow, styles.lastRow,
        intensityDisabled ? styles.disabledRow : styles.interactiveRow)} for="writing-intensity" data-testid="setting-row">
        <span id="writing-intensity-label">Intensity</span>
        <span id="writing-intensity-description" {...stylex.props(styles.visuallyHidden)}>
          Chance that each eligible word gets a writing suggestion.
        </span>
        <span {...stylex.props(styles.inlineControl)}>
          <input id="writing-intensity" data-typoly-writing-intensity
            {...stylex.props(styles.slider, intensityDisabled && styles.sliderDisabled)}
            type="range" min="0" max="100" step="5"
            value={writingSliderValue} aria-labelledby="writing-assist-title writing-intensity-label"
            aria-describedby="writing-intensity-description" disabled={intensityDisabled}
            onInput={(event) => setWritingSliderValue(Number(event.currentTarget.value))}
            onChange={(event) => void persist({ ...settings, writingIntensity: Number(event.currentTarget.value) })} />
          <output id="writing-intensity-value" for="writing-intensity" {...stylex.props(styles.intensityValue)}>
            {writingSliderValue}%
          </output>
        </span>
      </label>
      {writingCanRun && page.writingSupport && page.writingSupport !== "available" &&
        <p role="status" data-testid="writing-support" {...stylex.props(styles.context)}>
          {page.writingSupport === "read-only" ? "Open this document in editing mode for suggestions."
            : page.writingSupport === "unavailable" ? "Google Docs suggestions are unavailable. Reload the document to retry."
              : "Click in the document to check writing suggestions."}
        </p>}
    </section>

    <section aria-labelledby="languages-title" {...stylex.props(styles.settingsGroup, styles.spacedSettingsGroup)}>
      <h2 id="languages-title" {...stylex.props(styles.sectionHeading)}>Languages</h2>
      <p id="languages-description" {...stylex.props(styles.context)}>Choose any for reading and writing.</p>
      {LANGUAGES.map(({ id, label }, index) => <label key={id} for={`language-${id}`}
        {...stylex.props(styles.settingRow, index === LANGUAGES.length - 1 && styles.lastRow,
          globalDisabled ? styles.disabledRow : styles.interactiveRow)}>
        <span lang={id}>{label}</span>
        <input id={`language-${id}`} type="checkbox" checked={settings.languages.includes(id)}
          aria-describedby="languages-description" disabled={globalDisabled}
          {...stylex.props(styles.visuallyHidden)}
          onChange={(event) => void persist({ ...settings, languages: event.currentTarget.checked
            ? [...settings.languages, id] : settings.languages.filter((language) => language !== id) })} />
        <span aria-hidden="true" {...stylex.props(styles.switchBox, globalDisabled && styles.switchBoxDisabled)}>
          {settings.languages.includes(id) && <SwitchMark />}
        </span>
      </label>)}
    </section>
  </main>;
}
