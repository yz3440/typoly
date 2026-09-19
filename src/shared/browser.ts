/** The small WebExtension API surface shared by Chrome and Firefox. */
export function extensionApi(): typeof chrome {
  const nativeBrowser = (globalThis as { browser?: typeof chrome }).browser;
  const api = nativeBrowser ?? globalThis.chrome;
  if (!api?.runtime) throw new Error("Extension APIs are unavailable");
  return api;
}

export function callbackPromise<T>(
  runtime: Pick<typeof chrome.runtime, "lastError">,
  invoke: (callback: (value: T) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    invoke((value) => {
      const error = runtime.lastError;
      if (error) reject(new Error(error.message ?? "Extension API call failed"));
      else resolve(value);
    });
  });
}

function usesPromises(): boolean {
  return Boolean((globalThis as { browser?: typeof chrome }).browser);
}

export function sendRuntimeMessage(message: unknown): Promise<unknown> {
  const api = extensionApi();
  return usesPromises() ? api.runtime.sendMessage(message)
    : callbackPromise(api.runtime, (done) => api.runtime.sendMessage(message, done));
}

export function setActionIcon(details: chrome.action.TabIconDetails): Promise<void> {
  const api = extensionApi();
  return usesPromises() ? api.action.setIcon(details)
    : callbackPromise(api.runtime, (done) => api.action.setIcon(details, done));
}

export function setActionTitle(details: chrome.action.TitleDetails): Promise<void> {
  const api = extensionApi();
  return usesPromises() ? api.action.setTitle(details)
    : callbackPromise(api.runtime, (done) => api.action.setTitle(details, done));
}

export type SettingsStorage = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

export function settingsStorage(): SettingsStorage {
  // Both Chrome 111+ and native Firefox browser APIs support these Promises.
  const local = extensionApi().storage.local;
  return { get: (key) => local.get(key), set: (items) => local.set(items) };
}
