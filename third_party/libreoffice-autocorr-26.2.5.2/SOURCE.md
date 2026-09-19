# French and Spanish autocorrection data

Source: [LibreOffice 26.2.5.2](https://github.com/LibreOffice/core/tree/cd7284b4cbbfeb507e630c1aac019f4157393acb),
tag `libreoffice-26.2.5.2`, commit `cd7284b4cbbfeb507e630c1aac019f4157393acb`.
Retrieved September 19, 2026.

Copyright © 2000–2026 LibreOffice contributors. Portions copyright © 2000–2011
Oracle and/or its affiliates. The Document Foundation maintains LibreOffice.
No endorsement of Typoly is implied.

These data files, including Typoly's selected subsets and the derived compressed
dictionaries, are governed by the **Mozilla Public License, v. 2.0**. See the
unmodified `LICENSE-MPL-2.0` in this directory, or <https://mozilla.org/MPL/2.0/>.
Typoly's separate application code remains MIT-licensed.

The upstream product's license declaration is preserved in `upstream-license.xml`
from `readlicense_oo/license/license.xml`. It declares MPL-2.0 and lists third-party
exceptions. The imported files are the core autocorrection lists under
`extras/source/autocorr/lang/`, not the separately licensed Hunspell spelling
dictionaries, thesauri, or hyphenation dictionaries mentioned in that declaration.
See also <https://www.libreoffice.org/licenses/>.

| Local file | Upstream path | SHA-256 |
| --- | --- | --- |
| fr.xml | extras/source/autocorr/lang/fr/DocumentList.xml | 5f71fd88244e39ebe9dad02c02288de88c344236c8b6fb7b75c58d0b028cbd1c |
| es.xml | extras/source/autocorr/lang/es/DocumentList.xml | 0aea1c71bf13392bbc2cd08174c12e57f94e9977132775accf688b1a816896fb |
| LICENSE-MPL-2.0 | COPYING.MPL | 1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5 |
| upstream-license.xml | readlicense_oo/license/license.xml | 56fed7b93538da5d04a193ffd1dcf815c97a1efc4ce516eb2534a2f1f03b59a9 |

## Typoly modifications

Modified September 19, 2026 by the Typoly project: selected single-word spelling
errors, normalized to Unicode NFC and lowercase, reversed correction pairs,
deduplicated, sorted, assigned uniform weights, and compressed to deterministic
JSON/gzip. No invented or synthetic errors are added.

`selected-fr.csv` and `selected-es.csv` are the editable, explicit selection of
upstream `typo,correction` pairs. Each pair is checked against the pinned XML.
Do not add an entry based only on similarity or a dictionary's absence of a word.
Changes to these selections require individual review and updated golden counts.

| Selection | Pairs | Correct-word mappings | SHA-256 |
| --- | ---: | ---: | --- |
| selected-fr.csv | 105 | 93 | 45673d5c77a27096a8b45857ed31b4d95379532bf5fbc4cdcae78f001eb82a6e |
| selected-es.csv | 177 | 133 | 42ef669b667e7d89852b5c33d38df1f2a9154ed90b7bbf787758f6de9b734588 |

Selection favors clear omissions, repetitions, substitutions, and transpositions.
It omits symbols, abbreviations, phrases, proper names, accent-only changes,
ligature substitutions, sensitive terms, and known valid spelling variants.
Examples deliberately omitted include French `charriot/chariot` and
`imbécilité/imbécillité`, English words such as `language` and `license` in the
French list, Spanish `garage/garaje`, and regional-sensitive `cojer/coger`.
Upstream questionable corrections such as `atrapper/attrapper` and
`rapeller/rappeller` are also excluded. This is an initial selection, not a claim
of exhaustive linguistic or independent native-speaker review. Corrections to
the selection are welcome with an explanation and source.

These are curated correction lists, not frequency measurements; every candidate
has weight 1. No user messages or document contents were collected. Original
lists remain intact here for provenance; only the explicit selections enter the
runtime dictionaries.

Run `npm ci` and `npm run generate:corpus` in Typoly's source archive to reproduce
the derived data offline after dependency installation. The conversion is in
`scripts/lib/language-corpus.ts` and `scripts/generate-corpus.ts`. Each extension
ZIP includes this notice, both original XML lists, both selections, and the MPL
license under `sources/libreoffice-autocorr/`, so recipients have the corresponding
data source directly. The full rebuildable source archive also includes the
generator and upstream product license declaration.
