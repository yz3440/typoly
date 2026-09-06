import { describe, expect, it } from "vitest";

import { findTypoOpportunities } from "../src/core/analyzer.ts";
import type { LegacyCorpus } from "../src/shared/types.ts";

const CORPUS: LegacyCorpus = [
  ["hello", 7, [["hlelo", 5], ["helo", 1], ["helllo", 1]]],
  ["work", 11, [["wrok", 1], ["wrk", 10]]],
];

describe("findTypoOpportunities", () => {
  it("shares transformer boundaries and preserves supported casing", () => {
    const text = "hello Hello HELLO hEllo hello's hello\u2019s hello2 hello_name caféhello 'hello'";
    const opportunities = findTypoOpportunities(text, { corpus: CORPUS, intensity: 100, seed: "case" });

    expect(opportunities.map(({ original }) => original)).toEqual(["hello", "Hello", "HELLO", "hello"]);
    expect(opportunities[0]?.candidates.every((candidate) => candidate === candidate.toLowerCase())).toBe(true);
    expect(opportunities[1]?.candidates.every((candidate) => /^[A-Z][a-z]+$/.test(candidate))).toBe(true);
    expect(opportunities[2]?.candidates.every((candidate) => candidate === candidate.toUpperCase())).toBe(true);
  });

  it("uses stable intensity sampling for one session seed", () => {
    const text = Array.from({ length: 30 }, () => "work").join(" ");
    const first = findTypoOpportunities(text, { corpus: CORPUS, intensity: 50, seed: "focus-1" });
    const second = findTypoOpportunities(text, { corpus: CORPUS, intensity: 50, seed: "focus-1" });

    expect(second).toEqual(first);
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThan(30);
    expect(findTypoOpportunities(text, { corpus: CORPUS, intensity: 0, seed: "focus-1" })).toEqual([]);
    expect(findTypoOpportunities(text, { corpus: CORPUS, intensity: 100, seed: "focus-1" })).toHaveLength(30);
  });

  it("selects at most three weighted candidates without replacement", () => {
    const record: LegacyCorpus = [["hello", 1003, [["heavy", 1000], ["one", 1], ["two", 1], ["three", 1]]]];
    let heavyFirst = 0;
    for (let seed = 0; seed < 100; seed += 1) {
      const result = findTypoOpportunities("hello", { corpus: record, intensity: 100, seed });
      const candidates = result[0]?.candidates ?? [];
      expect(candidates).toHaveLength(3);
      expect(new Set(candidates).size).toBe(3);
      if (candidates[0] === "heavy") heavyFirst += 1;
    }
    expect(heavyFirst).toBeGreaterThan(90);
  });

  it("suppresses the unfinished caret word until a delimiter is typed", () => {
    expect(findTypoOpportunities("hello", {
      corpus: CORPUS, intensity: 100, seed: 1, caretOffset: 5,
    })).toEqual([]);
    expect(findTypoOpportunities("hello world", {
      corpus: CORPUS, intensity: 100, seed: 1, caretOffset: 8,
    }).map(({ original }) => original)).toEqual(["hello"]);
    expect(findTypoOpportunities("hello ", {
      corpus: CORPUS, intensity: 100, seed: 1, caretOffset: 6,
    })).toHaveLength(1);
  });

  it("can cap rendered opportunities without changing candidate limits", () => {
    const result = findTypoOpportunities("hello hello hello hello", {
      corpus: CORPUS,
      intensity: 100,
      seed: "bounded",
      maxCandidates: 99,
      maxOpportunities: 2,
    });
    expect(result).toHaveLength(2);
    expect(result.every((opportunity) => opportunity.candidates.length === 3)).toBe(true);
  });
});
