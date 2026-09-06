import type { CompactCorpus, CompactCorpusRecord, CorpusIndex, CorpusRecord, LegacyCorpus } from "../shared/types.ts";
import { applyWordCase, findEligibleWords } from "./words.ts";

const corpusCache = new WeakMap<LegacyCorpus, CorpusIndex>();

export interface TransformOptions {
  intensity?: number;
  rng?: () => number;
  corpus?: CompactCorpus | CorpusIndex | LegacyCorpus;
}

export interface TransformResult {
  text: string;
  replacementCount: number;
}

export function prepareLegacyCorpus(corpus: LegacyCorpus): CorpusIndex {
  const cached = corpusCache.get(corpus);
  if (cached) return cached;
  const index: Record<string, CorpusIndex[string]> = Object.create(null) as Record<string, CorpusIndex[string]>;
  for (const [sourceValue, , pairs] of corpus) {
    const source = sourceValue.toLowerCase();
    const candidates = pairs.filter((pair) => typeof pair[0] === "string" && Number.isInteger(pair[1]) && pair[1] > 0);
    const totalWeight = candidates.reduce((total, pair) => total + pair[1], 0);
    if (source && candidates.length > 0 && totalWeight > 0) index[source] = { totalWeight, candidates };
  }
  corpusCache.set(corpus, index);
  return index;
}

function randomUnit(rng: () => number): number {
  const value = Number(rng());
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1 - Number.EPSILON;
  return value;
}

function isCompactRecord(record: CompactCorpusRecord | CorpusRecord): record is CompactCorpusRecord {
  return Array.isArray(record);
}

function chooseWeighted(record: CompactCorpusRecord | CorpusRecord, rng: () => number): string {
  if (isCompactRecord(record)) {
    const totalWeight = typeof record[0] === "number" ? record[0] : 0;
    const target = randomUnit(rng) * totalWeight;
    let cumulative = 0;
    for (let index = 1; index < record.length; index += 2) {
      const candidate = record[index];
      const weight = record[index + 1];
      if (typeof candidate !== "string" || typeof weight !== "number") continue;
      cumulative += weight;
      if (target < cumulative) return candidate;
    }
    const fallback = record.at(-2);
    return typeof fallback === "string" ? fallback : "";
  }
  const target = randomUnit(rng) * record.totalWeight;
  let cumulative = 0;
  for (const [candidate, weight] of record.candidates) {
    cumulative += weight;
    if (target < cumulative) return candidate;
  }
  return record.candidates.at(-1)?.[0] ?? "";
}

function isLegacyCorpus(corpus: CompactCorpus | CorpusIndex | LegacyCorpus): corpus is LegacyCorpus {
  return Array.isArray(corpus);
}

export function transformText(value: unknown, options: TransformOptions = {}): TransformResult {
  const text = typeof value === "string" ? value : String(value ?? "");
  const intensity = Math.min(100, Math.max(0,
    typeof options.intensity === "number" && Number.isFinite(options.intensity) ? options.intensity : 50));
  const rng = typeof options.rng === "function" ? options.rng : Math.random;
  const corpus = options.corpus;
  const index = corpus ? (isLegacyCorpus(corpus) ? prepareLegacyCorpus(corpus) : corpus) : {};

  if (!text || intensity <= 0 || !corpus) {
    return { text, replacementCount: 0 };
  }

  let replacementCount = 0;
  let cursor = 0;
  let transformed = "";
  for (const word of findEligibleWords(text)) {
    transformed += text.slice(cursor, word.start);
    const record = index[word.source];
    if (!record) {
      transformed += word.original;
      cursor = word.end;
      continue;
    }
    const probabilityRoll = randomUnit(rng);
    if (intensity < 100 && probabilityRoll >= intensity / 100) {
      transformed += word.original;
      cursor = word.end;
      continue;
    }
    const replacement = applyWordCase(chooseWeighted(record, rng), word.caseStyle);
    transformed += replacement || word.original;
    if (replacement && replacement !== word.original) replacementCount += 1;
    cursor = word.end;
  }
  transformed += text.slice(cursor);

  return { text: transformed, replacementCount };
}
