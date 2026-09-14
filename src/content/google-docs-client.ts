import {
  DOCS_PROTOCOL, DOCS_REQUEST_EVENT, DOCS_REQUEST_TIMEOUT, DOCS_RESPONSE_EVENT, parseDocsResponse,
} from "./google-docs-protocol.ts";
import type { DocsRequest, DocsResponseMessage } from "./google-docs-protocol.ts";

export class GoogleDocsClient {
  private readonly session: string;
  private id = 0;
  private pending = new Map<number, { timer: number; resolve: (response: DocsResponseMessage | null) => void }>();
  private stopped = false;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly document: Document, private readonly window: Window) {
    this.session = window.crypto.randomUUID();
    document.addEventListener(DOCS_RESPONSE_EVENT, this.onResponse);
  }
  request(request: DocsRequest): Promise<DocsResponseMessage | null> {
    const response = this.queue.then(() => this.perform(request));
    this.queue = response;
    return response;
  }
  private perform(request: DocsRequest): Promise<DocsResponseMessage | null> {
    if (this.stopped) return Promise.resolve(null);
    const id = ++this.id;
    return new Promise((resolve) => {
      const timer = this.window.setTimeout(() => { this.pending.delete(id); resolve(null); }, DOCS_REQUEST_TIMEOUT);
      this.pending.set(id, { timer, resolve });
      this.send(id, request);
    });
  }
  private send(id: number, request: DocsRequest): void {
    const event = this.document.createEvent("CustomEvent");
    event.initCustomEvent(DOCS_REQUEST_EVENT, false, false, JSON.stringify({ protocol: DOCS_PROTOCOL,
      session: this.session, id, expires: Date.now() + DOCS_REQUEST_TIMEOUT, request }));
    this.document.dispatchEvent(event);
  }
  private readonly onResponse = (event: Event): void => {
    const message = parseDocsResponse((event as CustomEvent<unknown>).detail);
    if (!message || message.session !== this.session) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    this.window.clearTimeout(pending.timer);
    pending.resolve(message);
  };
  destroy(): void {
    if (this.stopped) return;
    this.send(++this.id, { kind: "stop" });
    this.stopped = true;
    this.document.removeEventListener(DOCS_RESPONSE_EVENT, this.onResponse);
    for (const { timer, resolve } of this.pending.values()) { this.window.clearTimeout(timer); resolve(null); }
    this.pending.clear();
  }
}
