# Typoly

<img src="static/icon.svg" width="96" height="96" alt="Typoly logo">

**Spell check for people who prefer typos.**

Typoly is a Chrome extension that introduces deliberate misspellings into the
text you write and the webpages you read. As you write, it underlines correctly
spelled words and offers typos from a local dictionary. On webpages, it replaces
words in visible content with misspellings.

## Why prefer a typo?

Spelling is a choice of tone.

Writing with a language model can make even a quick message read like a
finished draft, and for a personal message, too much polish can feel like distance.
An occasional typo makes writing feel more immediate and less rehearsed.

## Features

**Writing Assist** underlines eligible words in text fields and Google Docs and
offers misspelled alternatives. Nothing changes unless you pick one. Off by
default. Google Docs support is experimental and relies on undocumented editor
interfaces.

| ![Typoly suggesting a misspelling for a word in a Google Doc](website/assets/typoly-writing-suggestion.gif) | ![Alternating between Typoly's misspelling suggestions and Google Docs' spelling corrections](website/assets/typoly-vs-google-doc.gif) |
| :-------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------------------------------: |
|                                           Choosing a typo                                           |                                             Typoly and Google Docs, back and forth                                             |

**Content Optimization** replaces words in the visible text of pages you read,
in your browser only, and can restore the original at any time. On by default.

| ![The New York Times homepage with Typoly misspellings](website/assets/typoly-nyt.png) | ![Wikipedia main page with Typoly misspellings](website/assets/typoly-wikipedia.png) |
| :----------------------------------------------------------------------------: | :--------------------------------------------------------------------------: |
|                               The New York Times                               |                                  Wikipedia                                   |

Each feature has its own intensity, and site exclusions apply to both.

Everything runs locally with a packaged dictionary: no language model, account,
network requests, or analytics. Typoly stores only your settings and excluded
hostnames, and stays out of passwords, sensitive fields, code editors, and
complex rich-text editors. See [PRIVACY.md](PRIVACY.md) and
[PERMISSIONS.md](PERMISSIONS.md).

## Install locally

Requires Chrome 111+ and Node.js 24 LTS.

1. Run `npm ci` and `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, choose
   **Load unpacked**, and select `dist/extension/`.
3. Reload any open Google Doc.

See [CHANGELOG.md](CHANGELOG.md) for release history.

## Development

```sh
npm ci
npm run build            # Generate the corpus and build dist/extension
npm run dev              # Watch and rebuild
npm test                 # Vitest/jsdom unit and component tests
npm run test:chrome      # Real-Chrome MV3 integration tests
npm run check            # Typecheck, lint, test, build, validate, package
npm run package          # Deterministic versioned ZIP in dist/
```

Source lives in `src/`, tests in `test/`, build tools in `scripts/`, and icons
in `static/`. The pinned dictionary in `third_party/` and the original CRX in
`archive/` are inputs to reproducibility checks, not caches. `.generated/`
holds the compressed corpus; `dist/extension/` is the only folder to load
unpacked, and `dist/typoly-2.0.0.zip` is the distributable, containing only
runtime assets, the corpus, and license notices. `website/` holds the landing
page and the README media.

Preact and StyleX are compiled into static files at build time. The
`background.js` service worker only updates the toolbar icon for a tab and
keeps no state. Node and the toolchain never run for extension users.

The canonical [privacy policy](https://www.yufengzhao.com/projects/typoly#privacy-policy)
is on the project website, with a copy in [PRIVACY.md](PRIVACY.md). Dictionary
provenance and generation are documented in [CORPUS.md](CORPUS.md).

## License

Authored code and documentation are under the [MIT License](LICENSE), copyright
2026 Yufeng Zhao. The grant excludes the Typoly name, logo, wordmark, and icon
artwork, the historical CRX, and third-party material. No trademark rights are
granted. Third-party licenses are listed in [CORPUS.md](CORPUS.md) and the
[third-party notices](static/THIRD_PARTY_NOTICES.txt).

## Historical v1.0.0 archive

Typoly v1.0.0 was created on March 16, 2019 and was not tracked in Git. This
repository was reconstructed from the archived Chrome Web Store CRX; the
`v1.0.0` tag preserves that package unmodified, and its commit dates record the
reconstruction, not 2019.

- Chrome Web Store ID: `nnnmffmjeijfaklckaaalljcafllecaj`
- Archived CRX: `archive/typoly-1.0.0.crx` (CRX3 container, Manifest V2)
- CRX SHA-256: `71f1ad018aaf9d83ec04ebd135d1c05735057ddd4e74f8d6af910eafb0a452e5`

The v1 package embeds the unlicensed 2010 Twitter TYPO CORPUS. It is preserved
in the CRX for historical integrity but is not read or packaged by the v2 build.

Any GitHub release notes for `v1.0.0` must open with:

> Typoly v1.0.0 was originally created on March 16, 2019. The original Git history was not recorded; this release is an archival reconstruction from the original Chrome Web Store CRX.
