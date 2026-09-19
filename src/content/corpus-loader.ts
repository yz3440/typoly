import { extensionApi } from "../shared/browser.ts";
import type { CompactCorpus, CompactCorpusRecord } from "../shared/types.ts";

const CORPUS_PATH = "assets/corpus.json.gz";

function isCompactRecord(value: unknown): value is CompactCorpusRecord {
  if (!Array.isArray(value) || value.length < 3 || value.length % 2 === 0) return false;
  if (!Number.isInteger(value[0]) || value[0] <= 0) return false;
  for (let index = 1; index < value.length; index += 2) {
    if (typeof value[index] !== "string" || !Number.isInteger(value[index + 1]) || Number(value[index + 1]) <= 0) return false;
  }
  return true;
}

export function parseCompactCorpus(value: unknown): CompactCorpus {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Typoly corpus envelope");
  const entries = Object.entries(value);
  if (entries.length === 0) throw new Error("Typoly corpus is empty");
  for (const [source, record] of entries) {
    if (!/^[a-z]+$/u.test(source) || !isCompactRecord(record)) throw new Error(`Invalid Typoly corpus entry: ${source}`);
  }
  return value as CompactCorpus;
}

export async function loadPackagedCorpus(
  url = extensionApi().runtime.getURL(CORPUS_PATH),
  fetcher: typeof fetch = fetch,
): Promise<CompactCorpus> {
  const response = await fetcher(url);
  if (!response.ok || !response.body) throw new Error(`Unable to load Typoly corpus (${response.status})`);
  const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
  return parseCompactCorpus(JSON.parse(await new Response(decompressed).text()) as unknown);
}

export { CORPUS_PATH };
