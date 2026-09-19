import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { gzipSync, strToU8 } from "fflate";

import { buildCorpusFromTyposDictionary, formatCompactCorpus } from "./lib/corpus.ts";
import { verifySha256 } from "./lib/corpus.ts";
import { buildLibreOfficeCorpus, LIBREOFFICE_DIRECTORY } from "./lib/language-corpus.ts";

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

const libreOffice = path.join(repositoryRoot, LIBREOFFICE_DIRECTORY);
verifySha256(await readFile(path.join(libreOffice, "LICENSE-MPL-2.0")),
  "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5", "LibreOffice MPL license");
for (const language of ["fr", "es"] as const) {
  const corpus = buildLibreOfficeCorpus(language, await readFile(path.join(libreOffice, `${language}.xml`)),
    await readFile(path.join(libreOffice, `selected-${language}.csv`), "utf8"));
  await writeFile(path.join(repositoryRoot, ".generated", `corpus-${language}.json.gz`),
    gzipSync(strToU8(formatCompactCorpus(corpus.entries)), { level: 9, mtime: 0 }));
  process.stdout.write(`Generated ${language}: ${corpus.stats.mappings} mappings, ${corpus.stats.uniquePairs} unique pairs\n`);
}
