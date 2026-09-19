import { transformText } from "../core/transformer.ts";
import { languagesEqual } from "../shared/languages.ts";
import { canonicalizeHost, isHostExcluded, normalizeSettings, settingsEqual } from "../shared/settings.ts";
import type { CompactCorpus, CorpusIndex, LegacyCorpus, PageState, Settings } from "../shared/types.ts";
import { DOCS_EDITOR_SELECTOR, isGoogleDocs } from "./google-docs-protocol.ts";

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const SHOW_TEXT = 4;
const MAX_NODES_PER_SLICE = 250;
const MAX_MILLISECONDS_PER_SLICE = 8;
const BLOCKED_TAGS = new Set([
  "button", "code", "form", "iframe", "input", "kbd", "noscript", "option", "pre",
  "samp", "script", "select", "style", "template", "textarea", "title",
]);
const OBSERVED_ATTRIBUTES = ["aria-hidden", "class", "contenteditable", "hidden", "inert", "role", "style"];

export type RuntimeCorpus = CompactCorpus | CorpusIndex | LegacyCorpus;
export type MutationScheduler = (callback: () => void) => void;
export interface ScanDeadline { timeRemaining(): number; didTimeout: boolean }
export type ScanScheduler = (callback: (deadline: ScanDeadline) => void) => () => void;

export interface DomControllerOptions {
  document: Document;
  window?: Window;
  hostname?: string;
  settings?: unknown;
  corpus?: RuntimeCorpus | null;
  rng?: () => number;
  schedule?: MutationScheduler;
  scanScheduler?: ScanScheduler;
  MutationObserver?: typeof MutationObserver;
}

interface OwnedText { original: string; rendered: string; replacementCount: number }
interface ScanJob { root: Node; reconcile: boolean; initialized: boolean; directText?: Text; walker?: TreeWalker }

const defaultMutationSchedule: MutationScheduler = (callback) => queueMicrotask(callback);

export class DomController {
  readonly ownedNodes = new Map<Text, OwnedText>();
  private readonly document: Document;
  private readonly window: Window;
  private readonly hostname: string;
  private readonly rng: () => number;
  private readonly scheduleMutation: MutationScheduler;
  private readonly scheduleScan: ScanScheduler;
  private readonly MutationObserverClass: typeof MutationObserver;
  private settings: Settings;
  private corpus: RuntimeCorpus | null;
  private pendingRoots = new Map<Node, boolean>();
  private observer: MutationObserver | null = null;
  private observerAttached = false;
  private flushScheduled = false;
  private scanScheduled = false;
  private cancelScheduledScan: (() => void) | null = null;
  private generation = 0;
  private scanJobs: ScanJob[] = [];
  private started = false;
  private manualPaused = false;
  private initializing = false;
  private corpusError: string | undefined;
  private eligibilityCache: WeakMap<Element, boolean> | null = null;
  private selfMutations = new WeakSet<Text>();
  private idleWaiters = new Set<() => void>();

  constructor(options: DomControllerOptions) {
    if (!options.document) throw new TypeError("DomController requires a document");
    this.document = options.document;
    this.window = options.window ?? options.document.defaultView ?? globalThis.window;
    this.hostname = canonicalizeHost(options.hostname ?? options.document.location?.hostname ?? "");
    this.settings = normalizeSettings(options.settings);
    this.corpus = options.corpus ?? null;
    this.rng = options.rng ?? Math.random;
    this.scheduleMutation = options.schedule ?? defaultMutationSchedule;
    this.scheduleScan = options.scanScheduler ?? this.defaultScanScheduler();
    this.MutationObserverClass = options.MutationObserver ?? globalThis.MutationObserver;
  }

  private defaultScanScheduler(): ScanScheduler {
    const idleWindow = this.window as Window & {
      requestIdleCallback?: (callback: (deadline: ScanDeadline) => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (identifier: number) => void;
    };
    if (idleWindow.requestIdleCallback && idleWindow.cancelIdleCallback) {
      return (callback) => {
        let finished = false;
        const run = (deadline: ScanDeadline): void => {
          if (finished) return;
          finished = true;
          idleWindow.cancelIdleCallback?.(idleIdentifier);
          this.window.clearTimeout(timerIdentifier);
          callback(deadline);
        };
        const idleIdentifier = idleWindow.requestIdleCallback?.(run, { timeout: 50 }) ?? 0;
        const timerIdentifier = this.window.setTimeout(() => run({
          didTimeout: true,
          timeRemaining: () => MAX_MILLISECONDS_PER_SLICE,
        }), 50);
        return () => {
          finished = true;
          idleWindow.cancelIdleCallback?.(idleIdentifier);
          this.window.clearTimeout(timerIdentifier);
        };
      };
    }
    return (callback) => {
      const identifier = this.window.setTimeout(() => callback({ didTimeout: true, timeRemaining: () => MAX_MILLISECONDS_PER_SLICE }), 0);
      return () => this.window.clearTimeout(identifier);
    };
  }

  start(): PageState {
    if (this.started) return this.getPageState();
    this.started = true;
    if (this.shouldRun()) this.startOrAwaitCorpus();
    return this.getPageState();
  }

  setCorpus(corpus: RuntimeCorpus): PageState {
    this.corpus = corpus;
    this.corpusError = undefined;
    if (this.started && this.shouldRun()) this.beginFullScan();
    return this.getPageState();
  }

  clearCorpus(): void {
    this.stopAndRestore();
    this.corpus = null;
    this.corpusError = undefined;
    if (this.started && this.shouldRun()) this.startOrAwaitCorpus();
  }

  markCorpusUnavailable(): PageState {
    this.cancelScan();
    this.corpusError = "corpus-unavailable";
    this.initializing = false;
    return this.getPageState();
  }

  needsCorpus(): boolean {
    return this.started && this.shouldRun() && !this.corpus && !this.corpusError;
  }

  updateSettings(value: unknown): PageState {
    const next = normalizeSettings(value);
    if (settingsEqual(this.settings, next)) return this.getPageState();
    const transformSettingsChanged = this.settings.enabled !== next.enabled
      || !languagesEqual(this.settings.languages, next.languages)
      || this.settings.intensity !== next.intensity
      || this.settings.excludedHosts.length !== next.excludedHosts.length
      || this.settings.excludedHosts.some((host, index) => host !== next.excludedHosts[index]);
    this.settings = next;
    if (!transformSettingsChanged) return this.getPageState();
    this.manualPaused = false;
    this.corpusError = undefined;
    this.stopAndRestore();
    if (this.shouldRun()) this.startOrAwaitCorpus();
    return this.getPageState();
  }

  restore(): PageState {
    this.manualPaused = true;
    this.stopAndRestore();
    return this.getPageState();
  }

  reapply(): PageState {
    this.manualPaused = false;
    this.corpusError = undefined;
    this.stopAndRestore();
    if (this.shouldRun()) this.startOrAwaitCorpus();
    return this.getPageState();
  }

  destroy(): void {
    this.manualPaused = false;
    this.started = false;
    this.stopAndRestore();
  }

  shouldRun(): boolean {
    return this.settings.enabled
      && this.settings.languages.length > 0
      && this.settings.intensity > 0
      && !isHostExcluded(this.settings, this.hostname)
      && !this.manualPaused;
  }

  whenIdle(): Promise<void> {
    if (!this.scanScheduled && this.scanJobs.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.add(resolve));
  }

  getPageState(): PageState {
    let status: PageState["status"] = "inactive";
    if (this.manualPaused) status = "restored";
    else if (this.started && this.shouldRun()) status = this.initializing ? "initializing" : this.corpusError ? "inactive" : "active";
    let replacementCount = 0;
    for (const record of this.ownedNodes.values()) replacementCount += record.replacementCount;
    const reason = this.inactiveReason();
    return {
      supported: true,
      hostname: this.hostname,
      status,
      ready: status !== "initializing",
      replacementCount,
      ...(reason ? { reason } : {}),
    };
  }

  private inactiveReason(): string | undefined {
    if (this.manualPaused) return "manual-restore";
    if (!this.settings.enabled) return "disabled";
    if (this.settings.languages.length === 0) return "no-languages";
    if (this.settings.intensity <= 0) return "zero-intensity";
    if (isHostExcluded(this.settings, this.hostname)) return "excluded-host";
    return this.corpusError;
  }

  private startOrAwaitCorpus(): void {
    if (!this.corpus) {
      this.initializing = true;
      return;
    }
    this.beginFullScan();
  }

  private beginFullScan(): void {
    const body = this.document.body;
    if (!body || !this.shouldRun() || !this.corpus) return;
    this.cancelScan();
    this.initializing = true;
    this.attachObserver();
    this.scanJobs.push({ root: body, reconcile: false, initialized: false });
    this.requestScanSlice();
  }

  private stopAndRestore(): void {
    this.detachObserver();
    this.cancelScan();
    this.restoreOwnedNodes();
    this.initializing = false;
  }

  private cancelScan(): void {
    this.generation += 1;
    this.cancelScheduledScan?.();
    this.cancelScheduledScan = null;
    this.scanScheduled = false;
    this.scanJobs = [];
    this.flushScheduled = false;
    this.pendingRoots.clear();
    this.resolveIdleWaiters();
  }

  private restoreOwnedNodes(): void {
    for (const [node, record] of this.ownedNodes) {
      if (node.data === record.rendered) node.data = record.original;
    }
    this.ownedNodes.clear();
  }

  private attachObserver(): void {
    if (this.observerAttached || !this.shouldRun() || !this.document.body || !this.MutationObserverClass) return;
    this.observer ??= new this.MutationObserverClass((mutations) => this.handleMutations(mutations));
    this.observer.observe(this.document.body, {
      attributes: true, attributeFilter: OBSERVED_ATTRIBUTES, characterData: true, childList: true, subtree: true,
    });
    this.observerAttached = true;
  }

  private detachObserver(): void {
    this.observer?.disconnect();
    this.observerAttached = false;
  }

  private handleMutations(mutations: MutationRecord[]): void {
    if (!this.observerAttached || !this.shouldRun()) return;
    let needsCleanup = false;
    for (const mutation of mutations) {
      if (mutation.type === "characterData") {
        const target = mutation.target as Text;
        if (this.selfMutations.has(target)) this.selfMutations.delete(target);
        else this.queueRoot(target, false);
      } else if (mutation.type === "attributes") this.queueRoot(mutation.target, true);
      else if (mutation.type === "childList") {
        if (mutation.removedNodes.length > 0) needsCleanup = true;
        for (const node of mutation.addedNodes) this.queueRoot(node, false);
      }
    }
    if (needsCleanup || this.pendingRoots.size > 0) this.scheduleMutationFlush();
  }

  private queueRoot(node: Node, reconcile: boolean): void {
    this.pendingRoots.set(node, reconcile || this.pendingRoots.get(node) || false);
  }

  private scheduleMutationFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    const generation = this.generation;
    this.scheduleMutation(() => {
      if (generation !== this.generation) return;
      this.flushScheduled = false;
      this.flushMutations();
    });
  }

  private flushMutations(): void {
    if (!this.shouldRun() || !this.document.body || !this.corpus) {
      this.pendingRoots.clear();
      return;
    }
    const roots = [...this.pendingRoots.entries()];
    this.pendingRoots.clear();
    this.restoreAndForgetDisconnectedNodes();
    for (const [root, reconcile] of roots) {
      if (this.isInBody(root)) this.scanJobs.push({ root, reconcile, initialized: false });
    }
    if (this.scanJobs.length > 0) this.requestScanSlice();
  }

  private requestScanSlice(): void {
    if (this.scanScheduled || this.scanJobs.length === 0) return;
    this.scanScheduled = true;
    const generation = this.generation;
    this.cancelScheduledScan = this.scheduleScan((deadline) => {
      if (generation !== this.generation) return;
      this.scanScheduled = false;
      this.cancelScheduledScan = null;
      this.processScanSlice(deadline, generation);
    });
  }

  private processScanSlice(deadline: ScanDeadline, generation: number): void {
    if (generation !== this.generation || !this.shouldRun() || !this.corpus) return;
    const startedAt = this.now();
    let processed = 0;
    this.withFreshEligibilityCache(() => {
      while (this.scanJobs.length > 0) {
        const job = this.scanJobs[0];
        if (!job) break;
        const node = this.nextTextNode(job);
        if (!node) {
          this.scanJobs.shift();
          continue;
        }
        this.transformNode(node);
        processed += 1;
        if (processed >= MAX_NODES_PER_SLICE
          || this.now() - startedAt >= MAX_MILLISECONDS_PER_SLICE
          || (processed > 0 && !deadline.didTimeout && deadline.timeRemaining() < 1)) break;
      }
    });
    if (this.scanJobs.length > 0) this.requestScanSlice();
    else {
      this.initializing = false;
      this.resolveIdleWaiters();
    }
  }

  private nextTextNode(job: ScanJob): Text | null {
    if (!job.initialized) {
      job.initialized = true;
      if (!this.isInBody(job.root)) return null;
      if (job.reconcile) this.restoreIneligibleOwnedNodes(job.root);
      if (job.root.nodeType === TEXT_NODE) job.directText = job.root as Text;
      else {
        if (job.root.nodeType === ELEMENT_NODE && !this.isEligibleElement(job.root as Element)) return null;
        job.walker = this.document.createTreeWalker(job.root, SHOW_TEXT);
      }
    }
    if (job.directText) {
      const result = job.directText;
      delete job.directText;
      return result;
    }
    return job.walker?.nextNode() as Text | null ?? null;
  }

  private transformNode(node: Text): void {
    const existing = this.ownedNodes.get(node);
    if (existing) {
      if (node.data === existing.rendered) return;
      this.ownedNodes.delete(node);
    }
    if (!node.data || !this.isEligibleTextNode(node) || !this.corpus) return;
    const original = node.data;
    const result = transformText(original, { corpus: this.corpus, intensity: this.settings.intensity, rng: this.rng });
    if (result.replacementCount > 0 && result.text !== original) {
      this.selfMutations.add(node);
      node.data = result.text;
      this.ownedNodes.set(node, { original, rendered: result.text, replacementCount: result.replacementCount });
    }
  }

  private restoreAndForgetDisconnectedNodes(): void {
    const body = this.document.body;
    for (const [node, record] of this.ownedNodes) {
      if (!body.contains(node)) {
        if (node.data === record.rendered) node.data = record.original;
        this.ownedNodes.delete(node);
      }
    }
  }

  private restoreIneligibleOwnedNodes(root: Node): void {
    for (const [node, record] of this.ownedNodes) {
      if (this.rootContains(root, node) && !this.isEligibleTextNode(node)) {
        if (node.data === record.rendered) node.data = record.original;
        this.ownedNodes.delete(node);
      }
    }
  }

  private rootContains(root: Node, node: Node): boolean {
    return root === node || ("contains" in root && typeof root.contains === "function" && root.contains(node));
  }

  private isInBody(node: Node): boolean {
    const body = this.document.body;
    return Boolean(body) && (node === body || body.contains(node));
  }

  private withFreshEligibilityCache<T>(callback: () => T): T {
    this.eligibilityCache = new WeakMap();
    try { return callback(); } finally { this.eligibilityCache = null; }
  }

  private isEligibleTextNode(node: Node): boolean {
    return node.nodeType === TEXT_NODE && this.isInBody(node)
      && Boolean(node.parentElement) && this.isEligibleElement(node.parentElement as Element);
  }

  private isEligibleElement(element: Element): boolean {
    if (element.nodeType !== ELEMENT_NODE || !this.isInBody(element)) return false;
    const cached = this.eligibilityCache?.get(element);
    if (cached !== undefined) return cached;
    const body = this.document.body;
    const parentIsEligible = element === body || Boolean(element.parentElement && this.isEligibleElement(element.parentElement));
    const eligible = parentIsEligible && !this.isExcludedElement(element as HTMLElement);
    this.eligibilityCache?.set(element, eligible);
    return eligible;
  }

  private isExcludedElement(element: HTMLElement): boolean {
    if (isGoogleDocs(this.document) && element.matches(`${DOCS_EDITOR_SELECTOR}, .kix-appview-editor-container, #docs-editor`)) return true;
    const tagName = element.localName?.toLowerCase() ?? "";
    if (BLOCKED_TAGS.has(tagName) || element.hidden || element.hasAttribute("inert")) return true;
    if (element.getAttribute("aria-hidden")?.trim().toLowerCase() === "true") return true;
    const editable = element.getAttribute("contenteditable");
    if (element.isContentEditable || editable === "" || Boolean(editable && editable.toLowerCase() !== "false")) return true;
    const role = (element.getAttribute("role") ?? "").trim().toLowerCase();
    if (role.split(/\s+/).some((value) => value === "textbox" || value === "searchbox")) return true;
    try {
      const style = this.window.getComputedStyle(element);
      return style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse"
        || style.contentVisibility === "hidden" || style.opacity === "0" || style.whiteSpace.startsWith("pre")
        || style.whiteSpace === "break-spaces";
    } catch { return false; }
  }

  private now(): number {
    return this.window.performance?.now() ?? Date.now();
  }

  private resolveIdleWaiters(): void {
    for (const resolve of this.idleWaiters) resolve();
    this.idleWaiters.clear();
  }
}
