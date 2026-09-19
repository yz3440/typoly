import { gzipSync, strToU8 } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { combineCorpora, createLanguageCorpusLoader, loadPackagedCorpus, parseCompactCorpus } from "../src/content/corpus-loader.ts";
import type { Language } from "../src/shared/languages.ts";

describe("packaged corpus loader", () => {
  it("loads only selected languages, shares cached loads, and skips ambiguous words", async () => {
    const packs = {
      en: { work: [1, "wrok", 1], excellent: [1, "excelent", 1] },
      fr: { bibliothèque: [1, "bibliotèque", 1], excellent: [1, "exelent", 1] },
      es: { aplicación: [1, "aplicacoin", 1] },
    } as const;
    const read = vi.fn(async (language: Language) => packs[language]);
    const load = createLanguageCorpusLoader(read);
    expect(await load([])).toEqual({});
    expect(read).not.toHaveBeenCalled();
    const both = await load(["fr", "es"]);
    expect(both).toHaveProperty("bibliothèque");
    expect(both).toHaveProperty("aplicación");
    expect(both).not.toHaveProperty("work");
    expect(await load(["en", "fr"])).not.toHaveProperty("excellent");
    expect(read).toHaveBeenCalledTimes(3);
    expect(await load(["en"])).toHaveProperty("excellent");
    expect(read).toHaveBeenCalledTimes(3);
    expect(combineCorpora([packs.en, packs.fr])).toEqual(combineCorpora([packs.fr, packs.en]));
  });

  it("retries a failed pack without refetching successful packs", async () => {
    const read = vi.fn<() => Promise<{ work: readonly [1, "wrok", 1] }>>()
      .mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue({ work: [1, "wrok", 1] });
    const load = createLanguageCorpusLoader(read);
    await expect(load(["fr"])).rejects.toThrow("unavailable");
    await expect(load(["fr"])).resolves.toHaveProperty("work");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("validates and decompresses the compact direct-lookup format", async () => {
    const value = { work: [3, "wrok", 1, "wrk", 2] };
    expect(parseCompactCorpus(value)).toEqual(value);
    const compressed = gzipSync(strToU8(JSON.stringify(value)), { mtime: 0 });
    const fetcher = async () => new Response(compressed, { status: 200 });
    await expect(loadPackagedCorpus("chrome-extension://test/assets/corpus.json.gz", fetcher as typeof fetch))
      .resolves.toEqual(value);
  });

  it("rejects malformed or unavailable packaged data", async () => {
    expect(() => parseCompactCorpus({ work: [1, "wrok"] })).toThrow(/Invalid Typoly corpus entry/u);
    await expect(loadPackagedCorpus("chrome-extension://test/missing", async () => new Response(null, { status: 404 })))
      .rejects.toThrow(/Unable to load Typoly corpus/u);
  });
});
