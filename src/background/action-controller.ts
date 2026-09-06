import { isActionStateReport } from "../shared/types.ts";
import type { ActionVisualState } from "../shared/types.ts";

type RuntimeMessageListener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => void;
type TabUpdatedListener = (
  tabId: number,
  changeInfo: chrome.tabs.OnUpdatedInfo,
  tab: chrome.tabs.Tab,
) => void;
type TabReplacedListener = (addedTabId: number, removedTabId: number) => void;

interface ChromeEvent<Listener> {
  addListener(listener: Listener): void;
  removeListener(listener: Listener): void;
}

export interface ActionControllerChromeApi {
  runtime: {
    id: string;
    readonly lastError: { message?: string } | undefined;
    onMessage: ChromeEvent<RuntimeMessageListener>;
  };
  action: {
    setIcon(details: chrome.action.TabIconDetails, callback: () => void): void;
    setTitle(details: chrome.action.TitleDetails, callback: () => void): void;
  };
  tabs: {
    onUpdated: ChromeEvent<TabUpdatedListener>;
    onReplaced: ChromeEvent<TabReplacedListener>;
  };
}

export const ACTION_ICON_PATHS: Readonly<Record<ActionVisualState, Readonly<Record<string, string>>>> = Object.freeze({
  active: Object.freeze({
    "16": "action-icon-active-16.png",
    "24": "action-icon-active-24.png",
    "32": "action-icon-active-32.png",
  }),
  inactive: Object.freeze({
    "16": "action-icon-inactive-16.png",
    "24": "action-icon-inactive-24.png",
    "32": "action-icon-inactive-32.png",
  }),
  neutral: Object.freeze({
    "16": "action-icon-neutral-16.png",
    "24": "action-icon-neutral-24.png",
    "32": "action-icon-neutral-32.png",
  }),
});

export const ACTION_TITLES: Readonly<Record<ActionVisualState, string>> = Object.freeze({
  active: "Typoly active — open controls",
  inactive: "Typoly inactive — open controls",
  neutral: "Typoly unavailable on this page",
});

function isValidTabId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function consumeLastError(runtime: ActionControllerChromeApi["runtime"]): void {
  // Reading lastError inside the callback prevents Chrome from logging an
  // unchecked error when a tab disappears between an event and the update.
  void runtime.lastError?.message;
}

export function setTabActionState(
  chromeApi: ActionControllerChromeApi,
  tabId: number,
  state: ActionVisualState,
): void {
  if (!isValidTabId(tabId)) return;
  try {
    chromeApi.action.setIcon({ tabId, path: ACTION_ICON_PATHS[state] }, () => consumeLastError(chromeApi.runtime));
  } catch {
    // A disappearing tab is an expected race and needs no retry or stored state.
  }
  try {
    chromeApi.action.setTitle({ tabId, title: ACTION_TITLES[state] }, () => consumeLastError(chromeApi.runtime));
  } catch {
    // Keep icon and title updates independent when Chrome rejects one call.
  }
}

export function installActionController(
  chromeApi: ActionControllerChromeApi = globalThis.chrome as ActionControllerChromeApi,
): () => void {
  const messageListener: RuntimeMessageListener = (message, sender) => {
    if (!isActionStateReport(message)
      || sender.id !== chromeApi.runtime.id
      || sender.frameId !== 0
      || !isValidTabId(sender.tab?.id)) return;
    setTabActionState(chromeApi, sender.tab.id, message.state);
  };
  const tabUpdatedListener: TabUpdatedListener = (tabId, changeInfo) => {
    if (changeInfo.status === "loading") setTabActionState(chromeApi, tabId, "neutral");
  };
  const tabReplacedListener: TabReplacedListener = (addedTabId, _removedTabId) => {
    setTabActionState(chromeApi, addedTabId, "neutral");
  };

  chromeApi.runtime.onMessage.addListener(messageListener);
  chromeApi.tabs.onUpdated.addListener(tabUpdatedListener);
  chromeApi.tabs.onReplaced.addListener(tabReplacedListener);

  return () => {
    chromeApi.runtime.onMessage.removeListener(messageListener);
    chromeApi.tabs.onUpdated.removeListener(tabUpdatedListener);
    chromeApi.tabs.onReplaced.removeListener(tabReplacedListener);
  };
}
