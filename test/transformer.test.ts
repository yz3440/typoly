import { describe, expect, it } from "vitest";

import { transformText } from "../src/core/transformer.ts";
import { findTypoOpportunities } from "../src/core/analyzer.ts";
import type { LegacyCorpus } from "../src/shared/types.ts";

const CORPUS: LegacyCorpus = [
  ["hello", 1, [["hlelo", 1]]],
  ["work", 3, [["wrok", 1], ["wrk", 2]]],
];
const sequence = (values: number[]): (() => number) => {
  let index = 0;
  return () => values[index++] ?? 0;
};

describe("transformText", () => {
  it("matches accented and decomposed Latin words while keeping exact editor offsets", () => {
    const corpus = { bibliothèque: [1, "bibliotèque", 1], aplicación: [1, "aplicacoin", 1] } as const;
    const text = "🙂 Bibliothe\u0300que, APLICACIÓN! bibliothèque2 x_bibliothèque l’bibliothèque";
    expect(transformText(text, { corpus, intensity: 100, rng: () => 0 }).text)
      .toBe("🙂 Bibliotèque, APLICACOIN! bibliothèque2 x_bibliothèque l’bibliothèque");
    const issues = findTypoOpportunities(text, { corpus, intensity: 100 });
    expect(issues).toHaveLength(2);
    for (const issue of issues) expect(text.slice(issue.start, issue.end)).toBe(issue.original);
    expect(issues[0]).toMatchObject({ start: 3, original: "Bibliothe\u0300que", candidates: ["Bibliotèque"] });
  });

  it("honors probability boundaries and explicit weights", () => {
    let calls = 0;
    expect(transformText("work", { corpus: CORPUS, intensity: 0, rng: () => { calls += 1; return 0; } }))
      .toEqual({ text: "work", replacementCount: 0 });
    expect(calls).toBe(0);
    expect(transformText("work", { corpus: CORPUS, intensity: 100, rng: sequence([1, 0]) }).text).toBe("wrok");
    expect(transformText("work", { corpus: CORPUS, intensity: 100, rng: sequence([0, 0.34]) }).text).toBe("wrk");
    expect(transformText("work work", { corpus: CORPUS, intensity: 50, rng: sequence([0.5, 0.49, 0.99]) }))
      .toEqual({ text: "work wrk", replacementCount: 1 });
  });

  it("preserves punctuation, whitespace, and supported casing", () => {
    expect(transformText("work,\tWork!  WORK?\nwOrk hello.", { corpus: CORPUS, intensity: 100, rng: () => 0 }))
      .toEqual({ text: "wrok,\tWrok!  WROK?\nwOrk hlelo.", replacementCount: 4 });
  });

  it("skips fragments in Unicode words, numbers, underscores, and contractions", () => {
    const input = "work's work\u2019s work2 work_name caf\u00e9work work\u00e9 \ud801\udc00work 'work' (work)";
    expect(transformText(input, { corpus: CORPUS, intensity: 100, rng: () => 0 }))
      .toEqual({
        text: "work's work\u2019s work2 work_name caf\u00e9work work\u00e9 \ud801\udc00work 'wrok' (wrok)",
        replacementCount: 2,
      });
  });
});
