# Rebuilding Typoly 2.1.0

Typoly processes text locally. Neither browser build transmits page text,
settings, or browsing activity. `PERMISSIONS.md`, `PRIVACY.md`, and `CORPUS.md`
explain the permissions, data handling, and dictionary provenance.

## Reproduce the Firefox package

Use Node.js 24.20.0 and npm 11.19.0 on macOS or Ubuntu 24.04. All JavaScript
dependencies are pinned by `package-lock.json`. From the extracted source root:

```sh
PUPPETEER_SKIP_DOWNLOAD=true npm ci
npm run package:firefox
```

The resulting `dist/firefox/` contains the exact runtime files submitted to
Mozilla; `dist/typoly-2.1.0-firefox.zip` is the upload archive. Compare unzipped
files before Mozilla signing (store-generated signature files are not build
outputs). Builds do not embed timestamps, absolute paths, or downloaded code.
The dictionary input is included in `third_party/`; generation is local.

`npm run package` builds the Chrome variant. It shares all feature code, with
browser-specific manifests and JavaScript/CSS compilation targets.

The historical `archive/typoly-1.0.0.crx` is included only because the release
validator checks its integrity. It is never read by corpus generation or
included in either extension package. Its embedded dictionary is not used.

## Test the extension

```sh
npm run typecheck
npm run lint
npm run test:unit
PUPPETEER_FIREFOX_VERSION=stable_156.0 npx puppeteer browsers install firefox
PUPPETEER_FIREFOX_VERSION=stable_156.0 npm run test:firefox
```

Set `TYPOLY_FIREFOX_EXECUTABLE` to use an existing Firefox 140+ installation.
Tests use disposable profiles with `--remote-allow-system-access` solely for
automating the extension popup document, and install the unchanged Firefox package
temporarily. They open the popup document directly; actual toolbar behavior
and Google Docs' private implementation have separate manual release gates.

For manual inspection, open `about:debugging#/runtime/this-firefox`, choose
**Load Temporary Add-on**, and select `dist/firefox/manifest.json`. On an HTTP(S)
page, open Typoly's toolbar popup. Content Optimization is on by default.
Enable **Suggest Spellings** to try Writing Assist in a text field. The slider
at 100% makes eligible words easy to find, such as “work people hello”.

## Google Docs bridge

The static `google-docs-main.js` runs at document start in the page's MAIN
world on `https://docs.google.com/document/*`. It sets a known annotated-canvas
compatibility marker; it does not read document text until the user enables
Writing Assist and focuses the document. All other extension code runs in
the isolated world. The bridge has no extension APIs or network calls.
The compatibility marker is not Typoly's extension ID. See the source comments
for provenance and `RELEASE.md` for the live-document acceptance checklist.

## Expected linter warnings

`web-ext lint` reports an Android minimum-version warning for Firefox 140's
no-data-collection declaration; this submission targets desktop Firefox only.
It also flags two `innerHTML` assignments inside the bundled Preact renderer
(one in each UI bundle). These are Preact's generic `dangerouslySetInnerHTML`
branch; Typoly never supplies that property or sets HTML from page text. All
text is rendered through Preact text children. Review these warnings alongside
the original Preact sources and lockfile; linter errors remain release failures.
