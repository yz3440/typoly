# Typoly

Typoly is a Chrome extension that playfully replaces eligible words on webpages
with realistic-looking typos. Typoly 2.0 also offers opt-in writing suggestions
that let you choose intentionally misspelled alternatives in a focused editor,
plus a live toolbar icon showing Typoly's state for the current page.
It is a Manifest V3 extension written in TypeScript. Vite, Preact, and StyleX
produce the toolbar popup and isolated in-page suggestion interface; the text
analysis and page controllers remain readable, framework-independent modules.

Everything happens locally in the browser. Typoly does not transmit or retain
page or focused-field text, load remote code, or use analytics.

The live typo mapping is generated from the MIT-licensed `typos-dict` dataset
in `crate-ci/typos` v1.49.0. See [CORPUS.md](CORPUS.md) for its pinned source,
hash, filtering rules, and license details.

Version 2.0.0 is being prepared for launch. See [CHANGELOG.md](CHANGELOG.md)
for what's new since the original 1.0.0 release.

## Features

- Always-on transformations for visible text on top-level HTTP(S) pages.
- A compact 288px toolbar popup with Content Optimization and Writing Assist
  sections, centered wordmark/status alignment, and small separate page actions.
- Optional writing suggestions for the focused text/search input, textarea, or
  simple contenteditable field. Typoly underlines opportunities and offers up to
  three playful alternatives in a compact keyboard-accessible command menu,
  without changing typed text automatically.
- Exact restoration without overwriting text that a webpage changed afterward.
- Fresh variants on reapply and automatic handling of single-page app updates.
- Separate safety boundaries: automatic page transformations continue to skip
  all forms and editable content, while suggestions handle only eligible focused
  editors. Passwords, sensitive fields, complex editors, iframes, shadow DOM,
  hidden regions, and code contexts remain excluded.
- Incremental page scans and a lazily loaded compressed corpus, so opening the
  popup does not wait for a large page to finish processing.
- A live per-tab toolbar icon that keeps the core mark monochrome: a small
  bottom-right green square marks active pages, a red square marks
  inactive pages, and unsupported or unknown pages use the unbadged mark.
  Chrome's static installation and management icons use the unbadged full
  Typoly mark at 128px and 48px; the toolbar keeps the compact `p` mark.
- One local `storage` permission and no external requests. A minimal event-driven
  service worker updates only the per-tab icon and accessible action title.

## Install locally

1. Install Node.js 24 and run `npm ci && npm run build`.
2. Open `chrome://extensions` in Chrome 95 or newer.
3. Turn on **Developer mode** and choose **Load unpacked**.
4. Select this repository's generated `dist/extension/` directory.

The extension starts enabled at 50% intensity. Use the toolbar icon to restore
the current page, reapply fresh variants, or exclude the exact current host.
Writing suggestions are off by default. Enable **Suggest Spellings** under
**Writing Assist** in the popup, focus an
eligible editor, then click an underline or press `Alt+Enter` while the caret is
inside an underlined word. Choosing a candidate changes only that word.

## Development

Use Node.js 24 LTS:

```sh
npm ci
npm run build
npm run check
```

Useful commands:

```sh
npm run generate:corpus  # Rebuild the mapping from the pinned typos-dict source
npm run dev              # Watch source and rebuild dist/extension
npm test                 # Run the Vitest/jsdom component and unit tests
npm run test:chrome      # Run real-Chrome MV3 integration tests
npm run package          # Create the versioned ZIP in dist/ deterministically
```

Node, npm, TypeScript, Vite, and the test libraries are development tools. They
are not installed or executed by extension users. Chrome receives only static
HTML, CSS, JavaScript, images, notices, and the packaged corpus generated under
`dist/extension/`. Authored source and the lockfile are version-controlled;
generated extension files, ZIPs, dependencies, and coverage are ignored.

The repository keeps authored code in `src/`, checks in `test/`, build tools in
`scripts/`, and final SVG sources and PNG icons in `static/`. Configuration,
CI, documentation, the pinned dictionary under `third_party/`, and the original
CRX under `archive/` are also version-controlled. The dictionary and CRX are
inputs to reproducibility and historical-integrity checks, not disposable caches.

`.generated/` holds the reproducible compressed corpus. `dist/extension/` is the
only folder to load unpacked in Chrome, and `dist/typoly-2.0.0.zip` is the
distributable.
The ZIP contains only runtime assets, the generated corpus, and license notices.

StyleX compiles popup and editor-overlay component styles into separate static
`assets/popup.css` and `assets/editor.css` files. Preact and the small StyleX
helper output are bundled into the corresponding static JavaScript; neither
requires Node or downloads code at runtime.

The build also emits a small classic-IIFE `background.js` service worker. It
wakes only for extension events, receives a three-value visual state with
Chrome's numeric tab ID, updates that tab's toolbar icon/title, and retains no
state. It reads no URL/title metadata and does not inspect page text, hostnames,
or settings.

The canonical [Typoly privacy policy](https://www.yufengzhao.com/projects/typoly#privacy-policy)
is published on the project website; [PRIVACY.md](PRIVACY.md) keeps a
version-controlled copy. See [PERMISSIONS.md](PERMISSIONS.md) for permission
justifications and [CHANGELOG.md](CHANGELOG.md) for release history.

## License

Typoly's authored code and documentation are licensed under the [MIT License](LICENSE),
copyright 2026 Yufeng Zhao. The grant excludes the Typoly name, logo, wordmark,
and icon artwork (including embedded artwork), the historical CRX, and
third-party material. No trademark rights are granted. Third-party data and
libraries retain their own licenses; see [CORPUS.md](CORPUS.md) and the
[third-party notices](static/THIRD_PARTY_NOTICES.txt).

The extension ZIP includes the same `LICENSE` and third-party notices.

## Corpus provenance

Version 2 uses only the standalone `typos-dict` mapping from `crate-ci/typos`
v1.49.0 under its MIT option. The pinned upstream CSV and license are stored in
`third_party/`; deterministic generation verifies the CSV hash, keeps only
unambiguous safe word pairs, assigns unit weights because the source does not
contain occurrence frequencies, and emits a compressed direct-lookup resource.

The v1 archive embeds a transformed copy of the unlicensed 2010 Twitter TYPO
CORPUS. That data remains preserved inside the archived CRX for historical
integrity but is not read, copied, or packaged by the v2 build.

## Historical v1.0.0 archive

Typoly v1.0.0 was originally created on March 16, 2019.

The original project was not tracked in Git. This repository was reconstructed
from the archived Chrome Web Store CRX, and the `v1.0.0` tag preserves that
historical package without modifying its contents. The Git commit and tag dates
record when the archive was reconstructed; they are not backdated to 2019.

- Chrome Web Store ID: `nnnmffmjeijfaklckaaalljcafllecaj`
- Archived CRX: `archive/typoly-1.0.0.crx`
- CRX SHA-256: `71f1ad018aaf9d83ec04ebd135d1c05735057ddd4e74f8d6af910eafb0a452e5`
- Original package version: `1.0`
- Original manifest format: Manifest V2
- Container format: CRX3

CRX3 describes the signed package container; Manifest V2 describes the APIs
used by the extension inside it. They are independent version numbers.

Any future GitHub release notes for `v1.0.0` must open with:

> Typoly v1.0.0 was originally created on March 16, 2019. The original Git
> history was not recorded; this release is an archival reconstruction from the
> original Chrome Web Store CRX.
