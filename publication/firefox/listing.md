# Firefox Add-ons publication

Upload package: `dist/typoly-2.1.1-firefox.zip` (`npm run package:firefox`).
Reviewer source: `dist/typoly-2.1.1-source.zip` (`npm run package:source`).
Review notes: [REVIEWER.md](../../REVIEWER.md).

Fields below use the supplied Firefox submission screenshots and the approved
summary and description. The screenshot's description was blank; the text here
is prepared for the next update. Editing this file does not update the live listing.
Live listing: <https://addons.mozilla.org/en-US/firefox/addon/typoly/>.

## Name

```text
Typoly
```

## Add-on URL slug

```text
typoly
```

## Locale

```text
English (US)
```

## Summary

```text
Spell-uncheck for typo lovers. Get typo suggestions as you write and browse the web slightly misspelled.
```

Keep this field consistent with `src/manifest.ts` when updating the submission.

## Description

```text
As you write, Typoly underlines correctly spelled words and lets you choose a typo. On webpages, it automatically replaces words in visible content with misspellings. Supports English, French, and Spanish.
```

## Submission selections

| Field | Value shown |
| --- | --- |
| Experimental | Unchecked |
| Requires Payment | Unchecked |
| Categories | Games & Entertainment; Language Support |

Target desktop Firefox 140 or newer. Do not select Android distribution.
Google Docs support remains experimental, as documented in the repository.

## Website

```text
https://typoly.yufeng.place
```

## License

```text
MIT License
```

Select **MIT License** in the Firefox submission form. See [LICENSE](../../LICENSE)
for the repository's license text.

## Privacy policy

Adapted from [PRIVACY.md](../../PRIVACY.md) for the Firefox privacy-policy field.
Keep this text consistent with that policy when data handling changes.

```text
Typoly privacy policy
Effective September 19, 2026

Typoly introduces deliberate misspellings into the text you write and the webpages you read. It processes text locally in your browser using packaged English, French, and Spanish dictionaries. No language model or remote writing service receives your text.

Writing Assist is enabled by default and can be turned off with Suggest Spellings. While enabled, it analyzes the currently focused eligible text field or Google document and temporarily calculates word offsets and screen geometry for its underlines. It changes your writing only when you choose a suggestion. Automatic webpage transformations skip forms and editable areas.

Page and focused-field text stay in the page's browser context. Typoly does not transmit, log, sell, or persist that text. The active editor's text, offsets, and geometry are held temporarily in memory and cleared on blur, disablement, site exclusion, detachment, or navigation.

Typoly saves only its settings in the browser profile's local extension storage: whether Typoly is enabled, the intensity of each feature, whether Writing Assist is enabled, selected dictionary languages, and exact hostnames where you have disabled Typoly. The current hostname is used locally for the "This site" control and is stored only when you exclude that site. No browsing history, original or transformed page text, account information, or personal identifiers are stored.

Typoly has no analytics, advertising, telemetry, remote code, or external network service. It does not sell or share user data with third parties. Dictionaries and the editor stylesheet are loaded from files inside the extension; these local requests do not send text, hostnames, or settings to a server.

The Firefox background component updates the toolbar icon using internal active, inactive, or neutral status messages. These messages contain no page text, focused-field text, hostname, or settings. The background component reads only the extension ID, top-frame ID, and numeric tab ID from browser-provided sender metadata. It does not read URL or origin fields, store status reports, or make network requests.

Google Docs support uses a packaged script in the document's page context to read the focused document's text and selection and apply a chosen replacement. The early script sets a compatibility marker even when suggestions are disabled, but reads no document text until an enabled, focused writing session starts. Document text remains in the page context and is never sent to the background component. Passwords, sensitive fields, other complex rich-text and code editors, hidden or inert fields, general iframes, shadow-root editors, and internal or restricted browser pages are excluded.

Settings remain in your browser profile and are subject to the browser's profile and device-management behavior. You can remove them by clearing Typoly's extension data or uninstalling the extension.

Questions about Typoly can be directed through Yufeng Zhao's website: https://www.yufengzhao.com/.
```

## Notes to Reviewer

Paste the following into the reviewer-notes field and attach the matching source
ZIP. [Mozilla requires source and reproducible build instructions](https://extensionworkshop.com/documentation/publish/source-code-submission/)
for bundled or minified extensions. The source ZIP includes `REVIEWER.md` with
build instructions and further implementation details.

```text
Typoly 2.1.1 targets Firefox desktop 140+. It suggests deliberate misspellings and transforms webpage text in English, French, and Spanish. No Typoly account or payment is required. Google Docs testing needs your own Google account and a disposable document.

REPRODUCIBLE BUILD

Attach typoly-2.1.1-source.zip. It includes TypeScript/Preact source, StyleX/Vite build scripts, dictionary inputs, licenses, tests, and package-lock.json.

1. Use macOS or Ubuntu 24.04 with Node.js 24.20.0 and npm 11.19.0. Installation guidance and previous releases: https://nodejs.org/en/download. Verify versions with node --version and npm --version.
2. Extract the source ZIP and open a terminal in its root directory, containing package.json.
3. Install locked dependencies:
   PUPPETEER_SKIP_DOWNLOAD=true npm ci
4. Build, validate, and package:
   npm run package:firefox
5. Output: dist/firefox/ and dist/typoly-2.1.1-firefox.zip. Compare these with the unsigned submission; Mozilla-generated signatures are not build outputs. No test browser installation is needed to build.

REVIEW DETAILS

All text processing is local. The storage permission saves settings and site exclusions. HTTP(S) content scripts provide writing suggestions and page transformations. No analytics, external service requests, or runtime code downloads occur. See PRIVACY.md and PERMISSIONS.md.

Both features start enabled at 80% intensity. On an ordinary HTTP(S) page, type "work people hello" in a text field and choose an underlined suggestion. Writing changes require that selection. The popup controls intensity, languages, and site exclusions. Disabling Content Optimization restores page text; accepted writing edits remain.

Google Docs support is experimental. Reload documents after installation. A packaged MAIN-world script sets an early compatibility marker and reads document text only during an enabled, focused writing session. It exposes no extension APIs and sends no text to the background component. Automated fixtures do not establish full live Docs compatibility.

scripts/lib/preact-no-raw-html.ts disables Preact's unused raw-HTML renderer by replacing its dynamic innerHTML assignment with an error and its empty-string clearing assignment with replaceChildren(). The transformation and tests are included.

One Android minimum-version warning remains for data_collection_permissions. This submission is desktop-only: gecko_android is omitted, Firefox 140 remains supported, and required data collection is none.

The historical archive/typoly-1.0.0.crx is used only for an integrity check; its code and dictionary are not packaged. See REVIEWER.md and CORPUS.md for further details.
```

## Images

Keep exact uploaded files in [assets/](assets/) and record their names here.

| Field | Local file / status |
| --- | --- |
| Add-on icon | [assets/icon-128.png](assets/icon-128.png), copied from the extension icon |
| Screenshots | Wikipedia image shown in the submission; exact uploaded file not yet saved here |

## Validation

The supplied September 20, 2026 report had no errors and three warnings.
The updated build disables the unused Preact raw HTML assignments responsible
for two warnings. The Android minimum-version warning remains for this
desktop-only submission; [REVIEWER.md](../../REVIEWER.md) explains why.
