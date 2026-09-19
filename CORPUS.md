# Corpus provenance

Typoly uses a spelling dictionary in reverse: a correctly spelled word points
to possible misspellings. This local mapping supplies both Writing Assist
suggestions and Content Optimization page replacements. Each suggestion comes
from the packaged dictionary; text analysis requires no language model or
remote service.

The English pack, `dist/extension/assets/corpus.json.gz`, is generated from the standalone
`typos-dict` mapping in
[`crate-ci/typos` v1.49.0](https://github.com/crate-ci/typos/releases/tag/v1.49.0).
It is not authored manually and must not be edited directly.

## English license

The upstream `typos-dict` package is offered under `MIT OR Apache-2.0` through
the repository workspace license declaration. Typoly uses the MIT option.
The unmodified upstream MIT license is stored at
`third_party/typos-dict-1.49.0/LICENSE-MIT` and reproduced in the extension's
third-party notices.

Typoly modifies the dictionary by filtering, reversing, deduplicating, sorting,
and converting it into a compressed direct-lookup data structure. The resulting mapping is
distributed under the same MIT terms. Typoly's application code remains
separate from this third-party data.

## English reproducibility

The exact upstream input is checked into
`third_party/typos-dict-1.49.0/words.csv` so generation works offline. The
generator verifies its hash before parsing it.

- Upstream release: `v1.49.0`
- Upstream release commit: `8a48f81`
- Upstream source path: `crates/typos-dict/assets/words.csv`
- Source rows: 95,610
- Source SHA-256:
  `70d79fa82ac3ae174ca05b821cb01bea8d999b0a748c3ad6938787e432525f01`
- Generated mappings: 18,443
- Generated unique pairs: 88,963
- Generated total weight: 88,963
- Safety filter: `obscenity@0.4.6` plus Typoly's exact-token denylist

The import accepts only unambiguous `typo,correction` rows whose two tokens are
distinct lowercase ASCII words. It applies the safety filter to both tokens,
reverses the surviving rows into `correction -> typo` mappings, removes
duplicates, and sorts all output deterministically.

The source is a curated dictionary, not an occurrence corpus. It provides no
empirical frequency counts, so every candidate receives weight `1`. Typoly
does not present these weights as observed human typo frequencies.

Run `npm run generate:corpus` to reproduce the ignored intermediate at
`.generated/corpus.json.gz`; `npm run build` copies those exact bytes into the
extension. Generation uses a normalized gzip timestamp and tests compare the
output byte-for-byte. The raw upstream CSV and its license remain development
provenance files and are not included in the extension ZIP.

The content controller loads this packaged resource only when page replacements
are active or an eligible focused editor, including Google Docs, needs opt-in
writing suggestions. Each feature uses its own intensity setting. The controller
decompresses the mapping locally with the browser's native `DecompressionStream`;
no corpus, page text, or focused-field text is requested from the internet.

## French and Spanish packs

The optional French (`assets/corpus-fr.json.gz`) and Spanish
(`assets/corpus-es.json.gz`) packs use the core autocorrection lists from
[LibreOffice 26.2.5.2](https://github.com/LibreOffice/core/tree/cd7284b4cbbfeb507e630c1aac019f4157393acb/extras/source/autocorr/lang).
They are distributed under **MPL-2.0**, separately from the MIT English data and
application code. Copyright belongs to LibreOffice contributors and the
upstream rightsholders; no endorsement is implied.

Full citations, original files, license texts, SHA-256 hashes, exact selection
criteria, and modification notices are in
[the French and Spanish source record](third_party/libreoffice-autocorr-26.2.5.2/SOURCE.md).
The French pack contains 93 correct words / 105 typo pairs; Spanish contains
133 correct words / 177 typo pairs. These small initial packs have less coverage
than English. They contain selected upstream errors, not generated errors.
All weights are 1, not observed frequencies.

The build verifies the pinned XML and license hashes and checks that every
selected pair occurs unambiguously in the original. It omits accent-only changes,
symbols, phrases, and known regional spelling variants. The explicit selection
and a small sensitive-token guard replace the English-only profanity classifier
for these packs. This does not constitute exhaustive native-speaker review.

The corresponding XML sources, selected CSVs, MPL license, and source record are
included directly in both browser ZIPs under `sources/libreoffice-autocorr/`.
These files are not web accessible. The source ZIP additionally includes the
generator and original upstream license declaration. Runtime dictionaries remain
separate files with their respective licenses; mixing enabled packs in memory
does not relicense them.

## Multiple selected languages

English remains selected when existing settings migrate to schema 4. French and
Spanish are opt-in checkboxes, independently selectable for both features.
Selecting no languages restores page text and disables suggestions. Only selected
packs are loaded, and successful loads are cached for the lifetime of the page.
Changing languages invalidates pending old loads, restores previous replacements,
and refreshes suggestions without rewriting the user's accepted edits.

The tokenizer recognizes Latin letters and combining marks, retains original
UTF-16 offsets for editor selections, and normalizes lookup keys to NFC.
Case and surrounding punctuation are preserved. Embedded words, apostrophe
contractions/elisions, and mixed-case identifiers remain untouched.
If a source word occurs in more than one selected dictionary, it is omitted
from the combined lookup rather than choosing a language's typo arbitrarily.
There is no automatic language detection; sparse dictionaries cannot identify
every cross-language ambiguity. Enabling a language permits its standalone
dictionary words anywhere on the page.

## Historical v1 corpus

The archived Typoly v1.0.0 CRX remains byte-for-byte unchanged. It contains a
transformed copy of the 2010 Twitter TYPO CORPUS by Eiji Aramaki, Ryoko Uno,
and Mizuki Oka, for which no explicit public license was located.

That historical data is preserved only inside `archive/typoly-1.0.0.crx`; it
is not read by the v2 generator and no part of it is included in the live v2
extension corpus. Replacing the live corpus therefore resolves the identified
unlicensed-corpus distribution blocker for v2.
