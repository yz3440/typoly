import { gzipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";

import { loadPackagedCorpus, parseCompactCorpus } from "../src/content/corpus-loader.ts";

describe("packaged corpus loader", () => {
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
