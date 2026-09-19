import assert from "node:assert/strict";

import { JSDOM } from "jsdom";

import type { LegacyCorpusEntry } from "../../src/shared/types.ts";
import { parseTyposDictionary, summarizeCorpus, verifySha256 } from "./corpus.ts";

export const LIBREOFFICE_DIRECTORY = "third_party/libreoffice-autocorr-26.2.5.2";
export const LIBREOFFICE_COMMIT = "cd7284b4cbbfeb507e630c1aac019f4157393acb";
export const LANGUAGE_SOURCES = {
  fr: { hash: "5f71fd88244e39ebe9dad02c02288de88c344236c8b6fb7b75c58d0b028cbd1c", mappings: 93, pairs: 105 },
  es: { hash: "0aea1c71bf13392bbc2cd08174c12e57f94e9977132775accf688b1a816896fb", mappings: 133, pairs: 177 },
} as const;
export const LANGUAGE_SOURCE_FILES = [
  "fr.xml", "es.xml", "selected-fr.csv", "selected-es.csv", "LICENSE-MPL-2.0", "SOURCE.md",
] as const;

const latinWord = /^(?:\p{Script=Latin}\p{M}*)+$/u;
const stripAccents = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "");
// Additional guardrails for edits to the explicit selection; not a general-purpose
// profanity classifier. New pairs still need individual linguistic review.
const sensitiveTokens = new Set(`con conne cons connes cul culs merde putain pute putes salope salopes
ano anos coño coños mierda puta putas puto putos joder coger cojer follar polla poya`.split(/\s+/u));

export function buildLibreOfficeCorpus(language: keyof typeof LANGUAGE_SOURCES, xml: Uint8Array, selected: string) {
  const expected = LANGUAGE_SOURCES[language];
  verifySha256(xml, expected.hash, `LibreOffice ${language} source`);
  const source = new TextDecoder("utf-8", { fatal: true }).decode(xml);
  assert(!/<!DOCTYPE|<!ENTITY/iu.test(source), "External XML declarations are not allowed");
  const dom = new JSDOM(source, { contentType: "application/xml" });
  const upstream = new Map<string, Set<string>>();
  const namespace = "http://openoffice.org/2001/block-list";
  try {
    for (const element of dom.window.document.getElementsByTagNameNS(namespace, "block")) {
      const typo = element.getAttributeNS(namespace, "abbreviated-name");
      const correction = element.getAttributeNS(namespace, "name");
      assert(typo !== null && correction !== null, "Incomplete upstream correction");
      const corrections = upstream.get(typo) ?? new Set<string>();
      corrections.add(correction);
      upstream.set(typo, corrections);
    }
  } finally { dom.window.close(); }
  const reversed = new Map<string, Set<string>>();
  for (const [rawTypo, corrections] of parseTyposDictionary(selected)) {
    const rawCorrection = corrections[0]!;
    assert(corrections.length === 1 && upstream.get(rawTypo)?.size === 1
      && upstream.get(rawTypo)?.has(rawCorrection), `Selected pair is not unambiguous upstream data: ${rawTypo}`);
    const typo = rawTypo.normalize("NFC").toLowerCase();
    const correction = rawCorrection.normalize("NFC").toLowerCase();
    assert(latinWord.test(typo) && latinWord.test(correction), "Only standalone Latin words are supported");
    assert(stripAccents(typo) !== stripAccents(correction), `Accent-only substitution excluded: ${rawTypo}`);
    assert(!sensitiveTokens.has(typo) && !sensitiveTokens.has(correction), `Sensitive pair excluded: ${rawTypo}`);
    const candidates = reversed.get(correction) ?? new Set<string>();
    assert(!candidates.has(typo), `Duplicate selected pair: ${rawTypo}`);
    candidates.add(typo);
    reversed.set(correction, candidates);
  }
  const entries: LegacyCorpusEntry[] = [...reversed].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([word, candidates]) => [word, candidates.size, [...candidates].sort().map((typo) => [typo, 1] as const)]);
  const stats = summarizeCorpus(entries);
  assert.deepEqual(stats, { mappings: expected.mappings, uniquePairs: expected.pairs, totalWeight: expected.pairs });
  return { entries, stats };
}
