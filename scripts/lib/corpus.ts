import { createHash } from "node:crypto";

import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from "obscenity";

import type { LegacyCorpus, LegacyCorpusEntry, WeightedCandidate } from "../../src/shared/types.ts";

export const TYPOS_DICT_VERSION = "1.49.0";
export const TYPOS_DICT_WORDS_SHA256 = "70d79fa82ac3ae174ca05b821cb01bea8d999b0a748c3ad6938787e432525f01";
export const CORPUS_GOLDEN_STATS = Object.freeze({ mappings: 18_443, totalWeight: 88_963, uniquePairs: 88_963 });
export const EXACT_TOKEN_DENYLIST = Object.freeze(`bong crap damn dong drug drunk fcuk fcukin fcuking fook fux hell hoes
hore ifukkin isht naked nude puta sext shiz shota sht shts shtt shyt
suck sucks wang willy wtf`.split(/\s+/u));

const ELIGIBLE_TOKEN = /^[a-z]+$/u;
const textDecoder = new TextDecoder("utf-8", { fatal: true });

export interface CorpusStats {
  mappings: number;
  totalWeight: number;
  uniquePairs: number;
}

export type DictionaryRow = readonly [typo: string, corrections: readonly string[]];

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function verifySha256(bytes: Uint8Array, expectedHash: string, label: string): string {
  const actualHash = sha256(bytes);
  if (actualHash !== expectedHash) {
    throw new Error(`${label} SHA-256 mismatch: expected ${expectedHash}, received ${actualHash}`);
  }
  return actualHash;
}

export function parseTyposDictionary(source: string): DictionaryRow[] {
  if (typeof source !== "string") throw new TypeError("Dictionary source must be a string");
  if (!source.endsWith("\n")) throw new Error("Dictionary source must end with a newline");
  return source.slice(0, -1).split("\n").map((line, index) => {
    const fields = line.split(",");
    const typo = fields[0];
    const corrections = fields.slice(1);
    if (!typo || corrections.length === 0 || corrections.some((field) => !field)) {
      throw new Error(`Invalid dictionary row ${index + 1}`);
    }
    return [typo, corrections] as const;
  });
}

export function createUnsafeTokenPredicate(): (token: string) => boolean {
  const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
  const exactTokens = new Set(EXACT_TOKEN_DENYLIST);
  return (token) => !token || exactTokens.has(token.toLowerCase()) || matcher.hasMatch(token);
}

export function reverseAndFilterDictionary(
  rows: readonly DictionaryRow[],
  { isUnsafeToken = createUnsafeTokenPredicate() }: { isUnsafeToken?: (token: string) => boolean } = {},
): LegacyCorpusEntry[] {
  const reversed = new Map<string, Set<string>>();
  for (const [typo, corrections] of rows) {
    if (corrections.length !== 1) continue;
    const correction = corrections[0];
    if (!correction
      || !ELIGIBLE_TOKEN.test(typo)
      || !ELIGIBLE_TOKEN.test(correction)
      || typo === correction
      || isUnsafeToken(typo)
      || isUnsafeToken(correction)) continue;
    const candidates = reversed.get(correction) ?? new Set<string>();
    candidates.add(typo);
    reversed.set(correction, candidates);
  }
  return [...reversed.entries()]
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([correction, typos]) => {
      const candidates = [...typos]
        .sort((left, right) => left < right ? -1 : left > right ? 1 : 0)
        .map((typo): WeightedCandidate => [typo, 1]);
      return [correction, candidates.length, candidates] as const;
    });
}

export function summarizeCorpus(entries: LegacyCorpus): CorpusStats {
  return entries.reduce<CorpusStats>((summary, [, totalWeight, candidates]) => ({
    mappings: summary.mappings + 1,
    totalWeight: summary.totalWeight + totalWeight,
    uniquePairs: summary.uniquePairs + candidates.length,
  }), { mappings: 0, totalWeight: 0, uniquePairs: 0 });
}

export function assertGoldenStats(stats: CorpusStats): void {
  for (const [name, expected] of Object.entries(CORPUS_GOLDEN_STATS) as [keyof CorpusStats, number][]) {
    if (stats[name] !== expected) {
      throw new Error(`Filtered corpus ${name} mismatch: expected ${expected}, received ${stats[name]}`);
    }
  }
}

export function formatCompactCorpus(entries: LegacyCorpus): string {
  const index: Record<string, Array<string | number>> = Object.create(null) as Record<string, Array<string | number>>;
  for (const [source, totalWeight, candidates] of entries) {
    index[source] = [totalWeight, ...candidates.flatMap(([candidate, weight]) => [candidate, weight])];
  }
  return `${JSON.stringify(index)}\n`;
}

export function buildCorpusFromTyposDictionary(dictionaryBytes: Uint8Array): {
  entries: LegacyCorpusEntry[];
  sourceHash: string;
  sourceRows: number;
  stats: CorpusStats;
} {
  const sourceHash = verifySha256(dictionaryBytes, TYPOS_DICT_WORDS_SHA256,
    `typos-dict v${TYPOS_DICT_VERSION} words.csv`);
  const rows = parseTyposDictionary(textDecoder.decode(dictionaryBytes));
  const entries = reverseAndFilterDictionary(rows);
  const stats = summarizeCorpus(entries);
  assertGoldenStats(stats);
  return { entries, sourceHash, sourceRows: rows.length, stats };
}
