import { extensionApi } from "../shared/browser.ts";
import { LANGUAGES } from "../shared/languages.ts";
import type { Language } from "../shared/languages.ts";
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
    if (!/^(?:\p{Script=Latin}\p{M}*)+$/u.test(source) || source !== source.normalize("NFC").toLowerCase()
      || !isCompactRecord(record)) throw new Error(`Invalid Typoly corpus entry: ${source}`);
  }
  return value as CompactCorpus;
}

export async function loadPackagedCorpus(
  url?: string,
  fetcher: typeof fetch = fetch,
  language: Language = "en",
): Promise<CompactCorpus> {
  const resource = LANGUAGES.find(({ id }) => id === language)!;
  const response = await fetcher(url ?? extensionApi().runtime.getURL(resource.path));
  if (!response.ok || !response.body) throw new Error(`Unable to load Typoly corpus (${response.status})`);
  const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
  return parseCompactCorpus(JSON.parse(await new Response(decompressed).text()) as unknown);
}

export { CORPUS_PATH };

/** Keep language collisions out of the combined index instead of guessing a language. */
export function combineCorpora(corpora: readonly CompactCorpus[]): CompactCorpus {
  const combined: Record<string, CompactCorpusRecord> = Object.create(null) as Record<string, CompactCorpusRecord>;
  const ambiguous = new Set<string>();
  for (const corpus of corpora) {
    for (const [source, record] of Object.entries(corpus)) {
      if (Object.hasOwn(combined, source)) ambiguous.add(source);
      combined[source] = record;
    }
  }
  for (const source of ambiguous) delete combined[source];
  return combined;
}

export function createLanguageCorpusLoader(
  load: (language: Language) => Promise<CompactCorpus> = (language) => loadPackagedCorpus(undefined, undefined, language),
): (languages: readonly Language[]) => Promise<CompactCorpus> {
  const cache = new Map<Language, Promise<CompactCorpus>>();
  return async (languages) => combineCorpora(await Promise.all(languages.map((language) => {
    let pending = cache.get(language);
    if (!pending) {
      pending = load(language).catch((error: unknown) => { cache.delete(language); throw error; });
      cache.set(language, pending);
    }
    return pending;
  })));
}
