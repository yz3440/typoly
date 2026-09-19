import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { gzipSync, gunzipSync, strFromU8, strToU8 } from "fflate";
import { buildLibreOfficeCorpus, LIBREOFFICE_DIRECTORY } from "../scripts/lib/language-corpus.ts";

import {
  buildCorpusFromTyposDictionary,
  CORPUS_GOLDEN_STATS,
  createUnsafeTokenPredicate,
  EXACT_TOKEN_DENYLIST,
  formatCompactCorpus,
  parseTyposDictionary,
  reverseAndFilterDictionary,
  sha256,
  TYPOS_DICT_WORDS_SHA256,
  verifySha256,
} from "../scripts/lib/corpus.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dictionaryPath = path.join(root, "third_party", "typos-dict-1.49.0", "words.csv");

describe("corpus generation", () => {
  it.each(["fr", "es"] as const)("rebuilds the %s pack from pinned, attributed source data", async (language) => {
    const directory = path.join(root, LIBREOFFICE_DIRECTORY);
    const xml = await readFile(path.join(directory, `${language}.xml`));
    const selected = await readFile(path.join(directory, `selected-${language}.csv`), "utf8");
    const generated = buildLibreOfficeCorpus(language, xml, selected);
    expect(await readFile(path.join(root, ".generated", `corpus-${language}.json.gz`)))
      .toEqual(Buffer.from(gzipSync(strToU8(formatCompactCorpus(generated.entries)), { level: 9, mtime: 0 })));
    expect(() => buildLibreOfficeCorpus(language, xml, selected + "invented,example\n")).toThrow(/upstream data/u);
    expect(() => buildLibreOfficeCorpus(language, Uint8Array.of(0), selected)).toThrow(/SHA-256/u);
    const words = generated.entries.flatMap(([source, , pairs]) => [source, ...pairs.map(([typo]) => typo)]);
    for (const rejected of ["charriot", "atrapper", "cojer", "garage", "ano"]) expect(words).not.toContain(rejected);
  });

  it("verifies the pinned source hash", async () => {
    const bytes = await readFile(dictionaryPath);
    expect(sha256(bytes)).toBe(TYPOS_DICT_WORDS_SHA256);
    expect(verifySha256(bytes, TYPOS_DICT_WORDS_SHA256, "Pinned dictionary")).toBe(TYPOS_DICT_WORDS_SHA256);
    expect(() => verifySha256(Uint8Array.of(1), "0".repeat(64), "Fixture")).toThrow(/Fixture SHA-256 mismatch/u);
  });

  it("parses rows without executing source data", () => {
    expect(parseTyposDictionary("wrod,word\nteh,the,tech\n")).toEqual([
      ["wrod", ["word"]], ["teh", ["the", "tech"]],
    ]);
    expect(() => parseTyposDictionary("wrod,word")).toThrow(/must end with a newline/u);
    expect(() => parseTyposDictionary("missing-correction,\n")).toThrow(/Invalid dictionary row 1/u);
  });

  it("filters unsafe, ambiguous, and unsupported pairs deterministically", () => {
    expect(EXACT_TOKEN_DENYLIST).toEqual(`bong crap damn dong drug drunk fcuk fcukin fcuking fook fux hell hoes
hore ifukkin isht naked nude puta sext shiz shota sht shts shtt shyt
suck sucks wang willy wtf`.split(/\s+/u));
    const unsafe = createUnsafeTokenPredicate();
    expect(unsafe("bong")).toBe(true);
    expect(unsafe("bongo")).toBe(false);
    expect(reverseAndFilterDictionary([
      ["wrod", ["word"]], ["wrod", ["word"]], ["wird", ["word"]],
      ["amb", ["one", "two"]], ["café", ["cafe"]], ["same", ["same"]], ["damn", ["safe"]],
    ])).toEqual([["word", 2, [["wird", 1], ["wrod", 1]]]]);
  });

  it("matches golden counts and generated compressed bytes", async () => {
    const generated = buildCorpusFromTyposDictionary(await readFile(dictionaryPath));
    const output = await readFile(path.join(root, ".generated", "corpus.json.gz"));
    expect(generated.sourceRows).toBe(95_610);
    expect(generated.stats).toEqual(CORPUS_GOLDEN_STATS);
    const compact = formatCompactCorpus(generated.entries);
    expect(strFromU8(gunzipSync(output))).toBe(compact);
    expect(output).toEqual(Buffer.from(gzipSync(strToU8(compact), { level: 9, mtime: 0 })));
    expect(output.byteLength).toBeLessThanOrEqual(450 * 1024);
  }, 30_000);
});
