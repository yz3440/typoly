# typos-dict v1.49.0

This directory vendors the standalone typo mapping from the immutable
[`crate-ci/typos` v1.49.0 release](https://github.com/crate-ci/typos/releases/tag/v1.49.0).

Typoly reverses the filtered mapping to suggest deliberate misspellings in
Writing Assist and to replace words through Content Optimization. Both features
use entries from the packaged dictionary. See
[corpus provenance](../../CORPUS.md) for the transformation and build process.

- Upstream path: `crates/typos-dict/assets/words.csv`
- Upstream release commit: `8a48f81`
- Downloaded: September 1, 2026
- `words.csv` SHA-256:
  `70d79fa82ac3ae174ca05b821cb01bea8d999b0a748c3ad6938787e432525f01`
- `LICENSE-MIT` SHA-256:
  `6efb0476a1cc085077ed49357026d8c173bf33017278ef440f222fb9cbcb66e6`

The upstream `typos-dict` package declares `MIT OR Apache-2.0`. Typoly uses
the MIT option and includes its unmodified license text in this directory.

Only `words.csv` is used. The repository's separate `codespell-dict`,
`misspell-dict`, and `wikipedia-dict` comparison crates are not imported.
