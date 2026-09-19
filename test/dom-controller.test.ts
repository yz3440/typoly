import { describe, expect, it } from "vitest";

import { DomController } from "../src/content/dom-controller.ts";
import type { LegacyCorpus, Settings } from "../src/shared/types.ts";
import { createDom, settleMutations } from "./helpers/dom.ts";

const CORPUS: LegacyCorpus = [
  ["people", 1, [["poeple", 1]]],
  ["work", 2, [["wrok", 1], ["wrk", 1]]],
];
const enabled = (overrides: Partial<Settings> = {}): Settings => ({
  schemaVersion: 4, languages: ["en"], enabled: true, intensity: 100, writingIntensity: 100, excludedHosts: [], writingSuggestions: false, ...overrides,
});

function controller(html: string, extra: Partial<ConstructorParameters<typeof DomController>[0]> = {}) {
  const dom = createDom(html);
  const instance = new DomController({
    document: dom.window.document,
    window: dom.window as unknown as Window,
    settings: enabled(),
    corpus: CORPUS,
    rng: () => 0,
    MutationObserver: dom.window.MutationObserver,
    ...extra,
  });
  return { dom, instance };
}

describe("DomController", () => {
  it("limits scan slices and cancels stale work on restore/reapply", async () => {
    const callbacks: Array<(deadline: { didTimeout: boolean; timeRemaining(): number }) => void> = [];
    const cancelled = new Set<number>();
    const html = `<main>${Array.from({ length: 1_000 }, () => "<span>work</span>").join("")}</main>`;
    const { dom, instance } = controller(html, {
      scanScheduler(callback) {
        const index = callbacks.push(callback) - 1;
        return () => cancelled.add(index);
      },
    });
    instance.start();
    expect(instance.getPageState()).toMatchObject({ status: "initializing", ready: false });
    callbacks.shift()?.({ didTimeout: true, timeRemaining: () => 8 });
    expect(instance.ownedNodes.size).toBeGreaterThan(0);
    expect(instance.ownedNodes.size).toBeLessThanOrEqual(250);
    instance.restore();
    expect(instance.ownedNodes.size).toBe(0);
    expect(instance.getPageState().status).toBe("restored");
    expect(cancelled.size).toBeGreaterThan(0);

    callbacks.length = 0;
    instance.reapply();
    while (callbacks.length > 0) callbacks.shift()?.({ didTimeout: true, timeRemaining: () => 8 });
    await instance.whenIdle();
    expect(instance.ownedNodes.size).toBe(1_000);
    expect(instance.getPageState()).toMatchObject({ status: "active", ready: true, replacementCount: 1_000 });
    instance.destroy();
    dom.window.close();
  });

  it("transforms only eligible top-level body text", async () => {
    const { dom, instance } = controller(`<!doctype html><html><head><title>work</title><style>
      .hidden { display:none }.transparent { opacity:0 }.preformatted { white-space:pre-wrap }
      </style></head><body><p id="visible">work</p><p id="hidden" class="hidden">work</p>
      <div aria-hidden="true">work</div><div class="transparent">work</div><div class="preformatted">work</div>
      <form>work</form><div contenteditable>work</div><div role="textbox">work</div><code>work</code><pre>work</pre>
      <button>work</button><textarea>work</textarea><template>work</template><div id="shadow"></div></body></html>`);
    const shadow = dom.window.document.querySelector("#shadow")?.attachShadow({ mode: "open" });
    if (shadow) shadow.textContent = "work";
    instance.start();
    await instance.whenIdle();
    expect(dom.window.document.querySelector("#visible")?.textContent).toBe("wrok");
    expect(dom.window.document.querySelector("#hidden")?.textContent).toBe("work");
    expect(dom.window.document.title).toBe("work");
    expect(shadow?.textContent).toBe("work");
    expect(dom.window.document.body.textContent).toContain("wrok");
    instance.restore();
    expect(dom.window.document.querySelector("#visible")?.textContent).toBe("work");
    expect(instance.getPageState().status).toBe("restored");
    dom.window.close();
  });

  it("preserves host edits and restores only owned renderings", async () => {
    const { dom, instance } = controller("<p id='target'>work</p>");
    const text = dom.window.document.querySelector("#target")?.firstChild as Text;
    instance.start();
    await instance.whenIdle();
    expect(text.data).toBe("wrok");
    text.data = "author work";
    await settleMutations();
    await instance.whenIdle();
    expect(text.data).toBe("author wrok");
    instance.restore();
    expect(text.data).toBe("author work");
    instance.reapply();
    await instance.whenIdle();
    text.data = "page replaced this node";
    instance.restore();
    expect(text.data).toBe("page replaced this node");
    dom.window.close();
  });

  it("batches SPA additions and suppresses observer feedback", async () => {
    const scheduled: Array<() => void> = [];
    const { dom, instance } = controller("<main id='app'></main>", { schedule: (callback) => scheduled.push(callback) });
    instance.start();
    await instance.whenIdle();
    const app = dom.window.document.querySelector("#app") as HTMLElement;
    for (let index = 0; index < 25; index += 1) {
      const paragraph = dom.window.document.createElement("p");
      paragraph.textContent = "work people";
      app.append(paragraph);
    }
    await Promise.resolve();
    expect(scheduled).toHaveLength(1);
    scheduled.shift()?.();
    await instance.whenIdle();
    expect(app.firstElementChild?.textContent).toBe("wrok poeple");
    await settleMutations();
    expect(scheduled).toHaveLength(0);
    const removed = app.firstElementChild as HTMLElement;
    removed.remove();
    await Promise.resolve();
    scheduled.shift()?.();
    await instance.whenIdle();
    expect(removed.textContent).toBe("work people");
    instance.destroy();
    dom.window.close();
  });

  it("responds to exclusion, disable, zero intensity, restore, and reapply", async () => {
    const { dom, instance } = controller("<section id='region'><p>work</p></section>");
    const region = dom.window.document.querySelector("#region") as HTMLElement;
    instance.start();
    await instance.whenIdle();
    region.setAttribute("aria-hidden", "true");
    await settleMutations();
    await instance.whenIdle();
    expect(region.textContent).toBe("work");
    region.removeAttribute("aria-hidden");
    await settleMutations();
    await instance.whenIdle();
    expect(region.textContent).toBe("wrok");
    instance.updateSettings(enabled({ enabled: false }));
    expect(instance.getPageState().reason).toBe("disabled");
    instance.updateSettings(enabled({ excludedHosts: ["example.com"] }));
    expect(instance.getPageState().reason).toBe("excluded-host");
    instance.updateSettings(enabled({ intensity: 0 }));
    expect(instance.getPageState().reason).toBe("zero-intensity");
    instance.updateSettings(enabled({ intensity: 100 }));
    expect(instance.getPageState().status).toBe("initializing");
    await instance.whenIdle();
    expect(instance.getPageState().status).toBe("active");
    instance.destroy();
    dom.window.close();
  });

  it("does not restart page transformations when only writing suggestions change", async () => {
    const { dom, instance } = controller("<p>work</p>");
    instance.start();
    await instance.whenIdle();
    instance.restore();

    instance.updateSettings(enabled({ writingSuggestions: true }));
    instance.updateSettings(enabled({ writingSuggestions: true, writingIntensity: 0 }));

    expect(instance.getPageState()).toMatchObject({ status: "restored", reason: "manual-restore" });
    expect(dom.window.document.body.textContent).toBe("work");
    instance.destroy();
    dom.window.close();
  });
});
