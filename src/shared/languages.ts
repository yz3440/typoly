export const LANGUAGES = [
  { id: "en", label: "English", path: "assets/corpus.json.gz" },
  { id: "fr", label: "Français", path: "assets/corpus-fr.json.gz" },
  { id: "es", label: "Español", path: "assets/corpus-es.json.gz" },
] as const;

export type Language = typeof LANGUAGES[number]["id"];

export function normalizeLanguages(value: unknown): Language[] {
  if (!Array.isArray(value)) return ["en"];
  return LANGUAGES.filter(({ id }) => value.includes(id)).map(({ id }) => id);
}

export function languagesEqual(first: readonly Language[], second: readonly Language[]): boolean {
  return first.length === second.length && first.every((language, index) => language === second[index]);
}
