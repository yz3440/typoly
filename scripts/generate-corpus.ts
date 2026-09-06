import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { gzipSync, strToU8 } from "fflate";

import { buildCorpusFromTyposDictionary, formatCompactCorpus } from "./lib/corpus.ts";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(repositoryRoot, "third_party", "typos-dict-1.49.0", "words.csv");
const outputPath = path.join(repositoryRoot, ".generated", "corpus.json.gz");

const dictionaryBytes = await readFile(sourcePath);
const { entries, sourceRows, stats } = buildCorpusFromTyposDictionary(dictionaryBytes);
const output = gzipSync(strToU8(formatCompactCorpus(entries)), { level: 9, mtime: 0 });
await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, output);
process.stdout.write(`Generated ${path.relative(repositoryRoot, outputPath)} from ${sourceRows} pinned dictionary rows: `
  + `${stats.mappings} mappings, ${stats.uniquePairs} unique pairs, total weight ${stats.totalWeight}\n`);
