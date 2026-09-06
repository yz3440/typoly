import { prepareLegacyCorpus } from "./transformer.ts";
import { applyWordCase, findEligibleWords } from "./words.ts";
import type {
  CompactCorpus,
  CompactCorpusRecord,
  CorpusIndex,
  CorpusRecord,
  LegacyCorpus,
  WeightedCandidate,
} from "../shared/types.ts";

export interface TypoOpportunity {
  start: number;
  end: number;
  original: string;
  candidates: readonly string[];
}

export interface FindTypoOpportunitiesOptions {
  corpus: CompactCorpus | CorpusIndex | LegacyCorpus;
  intensity?: number;
  caretOffset?: number | null;
  seed?: string | number;
  maxCandidates?: number;
  maxOpportunities?: number;
}

type Corpus = CompactCorpus | CorpusIndex;

function isLegacyCorpus(corpus: FindTypoOpportunitiesOptions["corpus"]): corpus is LegacyCorpus {
  return Array.isArray(corpus);
}

function isCompactRecord(record: CompactCorpusRecord | CorpusRecord): record is CompactCorpusRecord {
  return Array.isArray(record);
}

function candidatePairs(record: CompactCorpusRecord | CorpusRecord): WeightedCandidate[] {
  const weights = new Map<string, number>();
  if (isCompactRecord(record)) {
    for (let index = 1; index < record.length; index += 2) {
      const candidate = record[index];
      const weight = record[index + 1];
      if (typeof candidate === "string" && typeof weight === "number" && Number.isInteger(weight) && weight > 0) {
        weights.set(candidate, (weights.get(candidate) ?? 0) + weight);
      }
    }
  } else {
    for (const [candidate, weight] of record.candidates) {
      if (candidate && Number.isInteger(weight) && weight > 0) {
        weights.set(candidate, (weights.get(candidate) ?? 0) + weight);
      }
    }
  }
  return [...weights].map(([candidate, weight]) => [candidate, weight] as const);
}

function hash(value: string): number {
  let result = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 0x01000193);
  }
  return result >>> 0;
}

function deterministicRandom(seed: string): () => number {
  let state = hash(seed) || 0x6d2b79f5;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function chooseWithoutReplacement(
  pairs: readonly WeightedCandidate[],
  count: number,
  random: () => number,
): string[] {
  const remaining = pairs.map(([candidate, weight]) => ({ candidate, weight }));
  const chosen: string[] = [];
  while (chosen.length < count && remaining.length > 0) {
    const totalWeight = remaining.reduce((total, pair) => total + pair.weight, 0);
    let target = random() * totalWeight;
    let selectedIndex = remaining.length - 1;
    for (let index = 0; index < remaining.length; index += 1) {
      const pair = remaining[index];
      if (!pair) continue;
      target -= pair.weight;
      if (target < 0) {
        selectedIndex = index;
        break;
      }
    }
    const selected = remaining.splice(selectedIndex, 1)[0];
    if (selected) chosen.push(selected.candidate);
  }
  return chosen;
}

function normalizedSeed(seed: string | number | undefined): string {
  if (typeof seed === "string") return seed;
  if (typeof seed === "number" && Number.isFinite(seed)) return String(seed);
  return "0";
}

export function findTypoOpportunities(
  value: unknown,
  options: FindTypoOpportunitiesOptions,
): TypoOpportunity[] {
  const text = typeof value === "string" ? value : String(value ?? "");
  const intensity = typeof options.intensity === "number" && Number.isFinite(options.intensity)
    ? Math.min(100, Math.max(0, options.intensity))
    : 50;
  if (!text || intensity <= 0 || !options.corpus) return [];

  const corpus: Corpus = isLegacyCorpus(options.corpus)
    ? prepareLegacyCorpus(options.corpus)
    : options.corpus;
  const maxCandidates = typeof options.maxCandidates === "number" && Number.isFinite(options.maxCandidates)
    ? Math.min(3, Math.max(0, Math.floor(options.maxCandidates)))
    : 3;
  if (maxCandidates === 0) return [];
  const maxOpportunities = typeof options.maxOpportunities === "number" && Number.isFinite(options.maxOpportunities)
    ? Math.max(0, Math.floor(options.maxOpportunities))
    : Number.POSITIVE_INFINITY;
  if (maxOpportunities === 0) return [];

  const caret = typeof options.caretOffset === "number" && Number.isFinite(options.caretOffset)
    ? Math.max(0, Math.floor(options.caretOffset))
    : null;
  const sessionSeed = normalizedSeed(options.seed);
  const opportunities: TypoOpportunity[] = [];

  for (const word of findEligibleWords(text)) {
    if (caret !== null && word.start < caret && caret <= word.end) continue;
    const record = corpus[word.source];
    if (!record) continue;
    const random = deterministicRandom(`${sessionSeed}\u0000${word.start}\u0000${word.source}`);
    if (intensity < 100 && random() >= intensity / 100) continue;
    const candidates = chooseWithoutReplacement(candidatePairs(record), maxCandidates, random)
      .map((candidate) => applyWordCase(candidate, word.caseStyle))
      .filter((candidate) => candidate !== word.original);
    if (candidates.length === 0) continue;
    opportunities.push({
      start: word.start,
      end: word.end,
      original: word.original,
      candidates,
    });
    if (opportunities.length >= maxOpportunities) break;
  }
  return opportunities;
}
