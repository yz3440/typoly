# Typoly

<img src="static/icon.svg" width="96" height="96" alt="Typoly logo">

**Spell-uncheck for typo lovers.**

Typoly is a browser extension that introduces deliberate misspellings into the
text you write and the webpages you read. As you write, it underlines correctly
spelled words and offers typos from a local dictionary. On webpages, it replaces
words in visible content with misspellings.

![Typoly replacing words on a webpage and suggesting typos as you write](website/assets/typoly-hero-demo.gif)

## Why prefer a typo?

Spelling is a choice of tone.

Writing with a language model can make even a quick message read like a
finished draft, and for a personal message, too much polish can feel like distance.
An occasional typo makes writing feel more immediate and less rehearsed.

## Features

**Writing Assist** underlines eligible words in text fields and Google Docs and
offers misspelled alternatives. Nothing changes unless you pick one. On by
default for new installations, with both intensity sliders at 80%. Website
spellcheck settings do not disable Typoly's suggestions
in text/search inputs, textareas, or simple editable content. Google Docs support
is experimental and relies on undocumented editor interfaces.

| ![Typoly suggesting a misspelling for a word in a Google Doc](website/assets/typoly-writing-suggestion-google-doc.gif) | ![Alternating between Typoly's misspelling suggestions and Google Docs' spelling corrections](website/assets/typoly-vs-google-doc.gif) |
| :-------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------------------------------: |
|                                           Choosing a typo                                           |                                             Using Typoly with Google Docs Spell Check                                             |

**Content Optimization** replaces words in the visible text of pages you read,
in your browser only, and can restore the original at any time. On by default.

<table>
  <tr>
    <td colspan="2"><img src="website/assets/typoly-nyt.png" alt="The New York Times homepage with Typoly misspellings" /></td>
  </tr>
  <tr>
    <td align="left">The New York Times</td>
    <td align="right">Captured September 15, 2026</td>
  </tr>
  <tr>
    <td colspan="2"><img src="website/assets/typoly-wikipedia.png" alt="Wikipedia main page with Typoly misspellings" /></td>
  </tr>
  <tr>
    <td align="left">Wikipedia</td>
    <td align="right">Captured September 15, 2026</td>
  </tr>
</table>

Each feature has its own intensity, and site exclusions apply to both.

**Languages:** select English, Français, Español, or any combination in the popup.
English is selected by default. The initial French and Spanish packs cover fewer
words than English. Changing the selection updates the current page and writing
suggestions; unchecking all languages restores page text. Accepted writing edits
remain yours. Shared dictionary words are skipped when their language is ambiguous.

English uses `typos-dict` under MIT; French and Spanish use selected
[LibreOffice autocorrection data](https://github.com/LibreOffice/core/tree/cd7284b4cbbfeb507e630c1aac019f4157393acb/extras/source/autocorr/lang)
under MPL-2.0. See [CORPUS.md](CORPUS.md) for citations, source hashes, selection
criteria, license notices, and reproducible generation instructions.

Everything runs locally with a packaged dictionary: no language model, account,
network requests, or analytics. Typoly stores only your settings and excluded
hostnames, and stays out of passwords, sensitive fields, code editors, and
complex rich-text editors. See [PRIVACY.md](PRIVACY.md) and
[PERMISSIONS.md](PERMISSIONS.md).

## Install locally

Requires Chrome 111+ or Firefox desktop 140+, and Node.js 24 LTS.

Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/typoly/nnnmffmjeijfaklckaaalljcafllecaj)
or [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/typoly/).

1. Run `npm ci` and `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, choose
   **Load unpacked**, and select `dist/extension/`.
3. Reload any open Google Doc.

For a local Firefox build, run `npm run build:firefox`, open
`about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and
select `dist/firefox/manifest.json`. Reload open Google Docs. Temporary installs
last until Firefox exits. Safari and mobile browsers are not currently supported.

See [CHANGELOG.md](CHANGELOG.md) for release history.

## Development

```sh
npm ci
npm run build            # Generate the corpus and build dist/extension
npm run dev              # Watch and rebuild
npm test                 # Vitest/jsdom unit and component tests
npm run test:chrome      # Real-Chrome MV3 integration tests
npm run check            # Typecheck, lint, test, build, validate, package
npm run package          # Deterministic Chrome ZIP in dist/
npm run dev:firefox      # Watch the Firefox build
npm run validate:firefox # Build and validate dist/firefox
npm run package:firefox  # Deterministic Firefox ZIP in dist/
npm run package:source   # Mozilla reviewer source archive
npm run test:firefox     # Real Firefox integration tests
```

Firefox integration tests require an installed browser:

```sh
PUPPETEER_FIREFOX_VERSION=stable_156.0 npx puppeteer browsers install firefox
PUPPETEER_FIREFOX_VERSION=stable_156.0 npm run test:firefox
```

Alternatively set `TYPOLY_FIREFOX_EXECUTABLE` to an existing Firefox executable.
Use the same environment variable when running `npm run check`. CI covers
Firefox 140.0 and 156.0. See [RELEASE.md](RELEASE.md) for publishing gates and
[REVIEWER.md](REVIEWER.md) for reproducible source builds.

Source lives in `src/`, tests in `test/`, build tools in `scripts/`, and icons
in `static/`. The pinned dictionary in `third_party/` and the original CRX in
`archive/` are inputs to reproducibility checks, not caches. `.generated/`
holds the compressed corpus; `dist/extension/` is the Chrome folder to load
unpacked, and `dist/typoly-2.1.1-chrome.zip` is the Chrome distributable, containing only
runtime assets, the corpus, and license notices. `website/` holds the landing
page, privacy policy, and README media.

Store publication copy and upload assets live in `publication/`. The
[Google Chrome Web Store listing](publication/google/listing.md) and
[Firefox Add-ons listing](publication/firefox/listing.md) contain copy-ready
fields and records of the uploaded assets.

Preact and StyleX are compiled into static files at build time. The
`background.js` service worker (Chrome) or nonpersistent background script
(Firefox) only updates the toolbar icon for a tab and
keeps no state. Node and the toolchain never run for extension users.

The [privacy policy](website/privacy.html) is served as `privacy.html` alongside
the app's homepage, with a Markdown copy in [PRIVACY.md](PRIVACY.md). Dictionary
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
