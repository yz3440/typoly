import { describe, expect, it, vi } from "vitest";

import {
  ACTION_ICON_PATHS,
  ACTION_TITLES,
  installActionController,
  setTabActionState,
} from "../src/background/action-controller.ts";
import { messages, pageStateToActionVisualState } from "../src/shared/types.ts";
import type { ActionVisualState, PageStatus } from "../src/shared/types.ts";

function eventChannel<T>() {
  const listeners = new Set<T>();
  return {
    listeners,
    addListener(listener: T) { listeners.add(listener); },
    removeListener(listener: T) { listeners.delete(listener); },
  };
}

function createChromeMock() {
  type RuntimeListener = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ) => void;
  type UpdatedListener = (tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => void;
  type ReplacedListener = (addedTabId: number, removedTabId: number) => void;
  const onMessage = eventChannel<RuntimeListener>();
  const onUpdated = eventChannel<UpdatedListener>();
  const onReplaced = eventChannel<ReplacedListener>();
  const setIcon = vi.fn(async (_details: chrome.action.TabIconDetails) => undefined);
  const setTitle = vi.fn(async (_details: chrome.action.TitleDetails) => undefined);
  const runtime = {
    id: "typoly-extension-id",
    onMessage,
  };
  const api = { runtime, action: { setIcon, setTitle }, tabs: { onUpdated, onReplaced } };
  return {
    api,
    onMessage,
    onUpdated,
    onReplaced,
    setIcon,
    setTitle,
  };
}

function sender(tabId: number, overrides: Partial<chrome.runtime.MessageSender> = {}): chrome.runtime.MessageSender {
  return {
    id: "typoly-extension-id",
    frameId: 0,
    tab: { id: tabId } as chrome.tabs.Tab,
    ...overrides,
  };
}

function dispatchMessage(
  mock: ReturnType<typeof createChromeMock>,
  message: unknown,
  messageSender: chrome.runtime.MessageSender,
): void {
  const listener = [...mock.onMessage.listeners][0];
  if (!listener) throw new Error("Missing runtime message listener");
  listener(message, messageSender, () => undefined);
}

describe("action state classification", () => {
  it.each<[PageStatus, ActionVisualState]>([
    ["initializing", "active"],
    ["active", "active"],
    ["inactive", "inactive"],
    ["restored", "inactive"],
    ["unsupported", "neutral"],
  ])("maps %s pages to the %s icon", (status, expected) => {
    expect(pageStateToActionVisualState({ status })).toBe(expected);
  });
});

describe("background action controller", () => {
  it("installs and cleans up without Firefox's unsupported onReplaced event", () => {
    const mock = createChromeMock();
    const api = { ...mock.api, tabs: { onUpdated: mock.onUpdated } };
    const uninstall = installActionController(api);
    dispatchMessage(mock, { type: messages.REPORT_ACTION_STATE, state: "active" }, sender(7));
    expect(mock.setIcon).toHaveBeenCalledWith({ tabId: 7, path: ACTION_ICON_PATHS.active });
    uninstall();
    expect(mock.onMessage.listeners.size).toBe(0);
    expect(mock.onUpdated.listeners.size).toBe(0);
  });

  it("contains rejected action Promises when a tab disappears", async () => {
    const mock = createChromeMock();
    mock.setIcon.mockRejectedValueOnce(new Error("closed tab"));
    mock.setTitle.mockRejectedValueOnce(new Error("closed tab"));
    setTabActionState(mock.api, 7, "active");
    await Promise.resolve();
    expect(mock.setTitle).toHaveBeenCalledOnce();
  });

  it("updates the icon and accessible title for the reporting tab", () => {
    const mock = createChromeMock();
    const uninstall = installActionController(mock.api);

    dispatchMessage(mock, { type: messages.REPORT_ACTION_STATE, state: "active" }, sender(7));

    expect(mock.setIcon).toHaveBeenCalledWith({ tabId: 7, path: ACTION_ICON_PATHS.active });
    expect(mock.setTitle).toHaveBeenCalledWith({ tabId: 7, title: ACTION_TITLES.active });
    uninstall();
  });

  it("keeps action updates isolated by sender tab", () => {
    const mock = createChromeMock();
    installActionController(mock.api);

    dispatchMessage(mock, { type: messages.REPORT_ACTION_STATE, state: "active" }, sender(3));
    dispatchMessage(mock, { type: messages.REPORT_ACTION_STATE, state: "inactive" }, sender(11));

    expect(mock.setIcon.mock.calls.map(([details]) => details)).toEqual([
      { tabId: 3, path: ACTION_ICON_PATHS.active },
      { tabId: 11, path: ACTION_ICON_PATHS.inactive },
    ]);
    expect(mock.setTitle.mock.calls.map(([details]) => details)).toEqual([
      { tabId: 3, title: ACTION_TITLES.active },
      { tabId: 11, title: ACTION_TITLES.inactive },
    ]);
  });

  it("strictly rejects malformed reports and untrusted senders", () => {
    const mock = createChromeMock();
    installActionController(mock.api);
    const invalidCases: Array<[unknown, chrome.runtime.MessageSender]> = [
      [null, sender(1)],
      [{ type: messages.REPORT_ACTION_STATE, state: "enabled" }, sender(1)],
      [{ type: messages.REPORT_ACTION_STATE, state: "active", extra: true }, sender(1)],
      [{ type: messages.GET_PAGE_STATE }, sender(1)],
      [{ type: messages.REPORT_ACTION_STATE, state: "active" }, sender(1, { id: "another-extension" })],
      [{ type: messages.REPORT_ACTION_STATE, state: "active" }, sender(1, { frameId: 1 })],
      [{ type: messages.REPORT_ACTION_STATE, state: "active" }, sender(-1)],
      [{ type: messages.REPORT_ACTION_STATE, state: "active" }, sender(1.5)],
      [{ type: messages.REPORT_ACTION_STATE, state: "active" }, { id: "typoly-extension-id", frameId: 0 }],
    ];

    for (const [message, messageSender] of invalidCases) dispatchMessage(mock, message, messageSender);

    expect(mock.setIcon).not.toHaveBeenCalled();
    expect(mock.setTitle).not.toHaveBeenCalled();
  });

  it("resets a loading or replaced tab to neutral", () => {
    const mock = createChromeMock();
    installActionController(mock.api);
    const updated = [...mock.onUpdated.listeners][0];
    const replaced = [...mock.onReplaced.listeners][0];
    if (!updated || !replaced) throw new Error("Missing tab listeners");

    updated(4, { status: "complete" }, { id: 4 } as chrome.tabs.Tab);
    expect(mock.setIcon).not.toHaveBeenCalled();
    updated(4, { status: "loading" }, { id: 4 } as chrome.tabs.Tab);
    replaced(9, 4);

    expect(mock.setIcon.mock.calls.map(([details]) => details)).toEqual([
      { tabId: 4, path: ACTION_ICON_PATHS.neutral },
      { tabId: 9, path: ACTION_ICON_PATHS.neutral },
    ]);
    expect(mock.setTitle.mock.calls.map(([details]) => details)).toEqual([
      { tabId: 4, title: ACTION_TITLES.neutral },
      { tabId: 9, title: ACTION_TITLES.neutral },
    ]);
  });

  it("isolates synchronous action failures", () => {
    const mock = createChromeMock();
    expect(() => setTabActionState(mock.api, 8, "inactive")).not.toThrow();
    mock.setIcon.mockImplementationOnce(() => { throw new Error("closed tab"); });
    expect(() => setTabActionState(mock.api, 8, "neutral")).not.toThrow();
    expect(mock.setTitle).toHaveBeenCalledTimes(2);
  });

  it("removes all event listeners when uninstalled", () => {
    const mock = createChromeMock();
    const uninstall = installActionController(mock.api);
    uninstall();
    expect(mock.onMessage.listeners.size).toBe(0);
    expect(mock.onUpdated.listeners.size).toBe(0);
    expect(mock.onReplaced.listeners.size).toBe(0);
  });
});
