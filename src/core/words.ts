const LATIN_WORD = /(?:\p{Script=Latin}\p{M}*)+/gu;
const WORD_PART = /[\p{L}\p{M}\p{N}\p{Pc}]/u;
const APOSTROPHES = new Set(["'", "\u2019"]);

export type WordCase = "lower" | "upper" | "title";

export interface EligibleWord {
  start: number;
  end: number;
  original: string;
  source: string;
  caseStyle: WordCase;
}

function codePointBefore(text: string, index: number): string {
  if (index <= 0) return "";
  let start = index - 1;
  const last = text.charCodeAt(start);
  if (last >= 0xdc00 && last <= 0xdfff && start > 0) {
    const first = text.charCodeAt(start - 1);
    if (first >= 0xd800 && first <= 0xdbff) start -= 1;
  }
  return text.slice(start, index);
}

function codePointAfter(text: string, index: number): string {
  if (index >= text.length) return "";
  const codePoint = text.codePointAt(index);
  return codePoint === undefined ? "" : String.fromCodePoint(codePoint);
}

function isWordPart(character: string): boolean {
  return Boolean(character) && WORD_PART.test(character);
}

function isInsideLargerToken(text: string, start: number, end: number): boolean {
  const before = codePointBefore(text, start);
  const after = codePointAfter(text, end);
  if (isWordPart(before) || isWordPart(after)) return true;
  if (APOSTROPHES.has(before) && isWordPart(codePointBefore(text, start - before.length))) return true;
  return APOSTROPHES.has(after) && isWordPart(codePointAfter(text, end + after.length));
}

function detectCase(word: string): WordCase | null {
  if (word === word.toLowerCase()) return "lower";
  if (word === word.toUpperCase()) return "upper";
  if (/^\p{Lu}\p{M}*(?:\p{Ll}\p{M}*)+$/u.test(word)) return "title";
  return null;
}

export function applyWordCase(candidate: string, style: WordCase): string {
  if (style === "upper") return candidate.toUpperCase();
  if (style === "title") return candidate.charAt(0).toUpperCase() + candidate.slice(1).toLowerCase();
  return candidate.toLowerCase();
}

export function* findEligibleWords(text: string): Generator<EligibleWord, void> {
  for (const match of text.matchAll(LATIN_WORD)) {
    const original = match[0];
    const start = match.index;
    const end = start + original.length;
    if (isInsideLargerToken(text, start, end)) continue;
    const caseStyle = detectCase(original);
    if (!caseStyle) continue;
    yield { start, end, original, source: original.normalize("NFC").toLowerCase(), caseStyle };
  }
}
