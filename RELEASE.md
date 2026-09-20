# Typoly 2.1.1 release

Targets: Chrome 111+ and Firefox desktop 140+. Safari and mobile are not part
of this release. Version 2.1.1 is prepared for Mozilla resubmission because
version 2.1.0 was previously uploaded and deleted, and Mozilla rejected its reuse.
Store approval, the public listing URL, and complete live Google Docs acceptance
remain pending. Keep the Firefox install link disabled until approval, a working
public listing, and the remaining release gates are verified. Automated fixtures
do not establish live Docs parity.

## Previous GitHub release

[Typoly v2.1.0](https://github.com/yz3440/typoly/releases/tag/v2.1.0) packages the
Chrome build, unsigned Firefox build, reviewer source archive, and SHA-256
checksums. The release is accessible to users with repository access. Firefox
store approval and the remaining manual acceptance checks are separate from
this GitHub release. Version 2.1.1 has not been published to GitHub.
Google Docs support remains experimental.

## Build artifacts

Use Node 24.20.0 and npm 11.19.0. Install dependencies with `npm ci`. Install the
test browser using `PUPPETEER_FIREFOX_VERSION=stable_156.0 npx puppeteer browsers install firefox`.
Run `PUPPETEER_FIREFOX_VERSION=stable_156.0 npm run check`.

- `dist/typoly-2.1.1-chrome.zip`: Chrome Web Store upload.
- `dist/typoly-2.1.1-firefox.zip`: Mozilla Add-ons upload.
- `dist/typoly-2.1.1-source.zip`: private Mozilla reviewer source submission.

CI tests Firefox 140.0 and pinned stable 156.0. Upgrade the stable pin deliberately.
Rebuild and attach matching source for every Firefox version. Retain the three
artifacts and their SHA-256 checksums with each release; no credentials belong
in archives or the repository. `REVIEWER.md` contains exact rebuild instructions.

## Release gates and evidence

Record date, OS, browser version, extension build hash, result, and reproduction
notes for each gate. Use a disposable document owned by the tester.

- [x] All type, lint, unit, Chrome integration, Firefox 140/current integration,
  manifest, privacy, size, archive, and Mozilla `web-ext lint` checks pass.
- [x] A fresh extraction of the reviewer archive rebuilds byte-identical Firefox
  runtime files and ZIP using the documented toolchain.
- [ ] Firefox: real toolbar popup opens, controls work, active/inactive titles
  track tab navigation, and multiple tabs keep independent states.
- [ ] Firefox: install permission text matches `PERMISSIONS.md`; allow/deny site
  access behaves correctly; browser-internal pages and the Add-ons store remain
  unsupported without errors or edits.
- [ ] Firefox: settings and site exclusions survive a browser restart with the
  signed extension installed. Temporary development installs do not survive
  restart and cannot establish this gate.
- [ ] Real Google Docs in Chrome and Firefox: reload a document after installation;
  confirm suggestions appear only while Writing Assist is enabled, underlines follow selection,
  a chosen typo replaces the correct range, formatting remains intact, and
  native undo/redo work.
- [ ] Real Google Docs: typing, caret moves, stale suggestions, IME composition,
  blur/refocus, disabling suggestions, exclusions, and document reload behave
  equivalently in both browsers. Record any Google Docs compatibility failure;
  it blocks Firefox publication rather than removing Docs support silently.
- [ ] French and Spanish: a fluent speaker reviews the selected pairs for valid
  regional spellings and inappropriate outputs. In a real Google Doc, verify
  accented words, combining marks, language changes, formatting, and undo/redo.
- [ ] Website: desktop and 375px layout, keyboard focus, both local logos, and
  disabled Firefox control are correct. No Safari control appears.

### Automated versus manual coverage

The Firefox suite uses the actual package and native extension APIs for corpus
loading, rewriting/restoration, mutations, exclusions, settings persistence
across popup reopen, text-field suggestions, and a controlled Docs bridge.
The Docs fixture is not Google's implementation. Live Docs, native toolbar
interaction, store installation, and restart persistence require manual evidence.

Development screenshots can be captured with `TYPOLY_CAPTURE_RELEASE_MEDIA=1`
when running the Firefox suite. These show controlled fixtures, not live Google
Docs. Firefox BiDi cannot capture privileged extension popup pages, so capture
the actual toolbar popup manually for the store listing.

## Local verification — September 19, 2026

Verified on macOS with Node 24.20.0 and npm 11.19.0:

- All `npm run check` stages pass: TypeScript, ESLint, 165 unit/component tests,
  browser integrations, both release validators, and deterministic packaging.
  Set `TYPOLY_FIREFOX_EXECUTABLE` to the installed pinned Firefox executable;
  Puppeteer's default Firefox executable is not installed in the local cache.
- Three Chrome integration tests pass against the packaged Chrome extension.
- Three Firefox integration tests pass on Firefox 140.0 and 156.0, including
  input, textarea, Google-style search field, contenteditable, toolbar title,
  popup, and Docs fixture checks.
- Fresh-install checks confirm Writing Assist starts enabled and both sliders
  start at 80%. Firefox popup checks cover track/thumb styles and saved slider
  values. A rendered popup DOM snapshot was visually checked in Firefox 156;
  its native range controls also passed arrow, Home, and End key checks.
- Cross-browser editor checks cover enabled writing suggestions with native spellcheck
  disabled on text inputs, textareas, and a parent of simple editable content.
  Sensitive and complex fields remain excluded with the same setting.
- Live Google Search verified in a temporary Chrome profile: underlines, a
  clicked suggestion, and replacement work with Google's `spellcheck="false"`
  textarea. Its native spellcheck setting is preserved; no search was submitted.
- Both release validators pass. Mozilla web-ext 10.6.0 reported zero errors and
  three reviewed warnings at this verification point; see the warning cleanup below.
- A fresh extraction plus `npm ci --offline` and `npm run package:firefox`
  reproduces all 32 Firefox package files and its ZIP byte-for-byte.
- Language checks cover simultaneous French/Spanish selection, popup persistence,
  page restoration, accented text, accepted writing edits, and protected fields.
  Chrome's actual toolbar popup was visually inspected at 288px wide. Firefox
  BiDi cannot synthesize keyboard input in the privileged popup; native keyboard
  operation remains part of the manual toolbar check.
- Website verified at 1024px and 375px: both local logos, Chrome link, disabled
  Firefox control, keyboard focus, and no horizontal overflow.
- Development screenshots are in `dist/release-media/`; package checksums are
  in `dist/SHA256SUMS`. [GitHub CI](https://github.com/yz3440/typoly/actions/runs/35478146483)
  passed for the v2.1.0 release commit `4966106`.

The owner reports basic Firefox writing suggestions working in a real Google
Doc and a text input field. Full Docs parity (selection, formatting, undo/redo,
composition, and comparison with Chrome) still needs evidence. The Firefox
version used in that manual test has not been recorded.

Full live Google Docs acceptance, complete native Firefox toolbar checks, install
permission prompts, signed-install restart persistence, and store approval remain
pending. The browser tests use isolated profiles, not the owner's signed-in
browser sessions. The owner completed the Mozilla submission; its review outcome
and public listing URL have not yet been recorded. No website deployment was
performed as part of this verification.

## Submission warning cleanup

The rebuilt package reports zero errors, zero notices, and one warning in
`web-ext lint`. Both UI bundles now disable Preact's unused raw HTML rendering
path, removing the two dynamic `innerHTML` warnings. The Android minimum-version
warning remains because the validator checks Android compatibility even though
the manifest omits `gecko_android`. Desktop Firefox 140 support and the
no-data-collection declaration are preserved. See `REVIEWER.md` for the build
transformation and compatibility rationale.

Cleanup verification used Node 24.20.0 and npm 11.19.0: typecheck, lint,
168 unit/component tests, both release validators, and all six Chrome/Firefox
integration tests passed (Firefox 156.0). A fresh reviewer-source extraction
with offline dependency installation reproduced the Firefox ZIP byte-for-byte.
The application-installed Firefox 153.0.1 failed to launch in the harness;
the successful Firefox run used the pinned 156.0 test browser.

## Mozilla submission

1. The owner creates a Mozilla account, verifies it, and completes the publisher
   profile and developer agreement at <https://addons.mozilla.org/developers/>.
2. Submit a listed desktop Firefox extension named **Typoly**, ID
   `typoly@yufengzhao.com`. Do not opt into Android distribution.
3. Upload the Firefox ZIP and matching source ZIP; use `REVIEWER.md` for review
   notes. Declare no data collection/transmission, matching the manifest.
4. Use [the Firefox publication file](publication/firefox/listing.md), the existing 128px Typoly icon, and fresh Firefox
   screenshots from `dist/release-media/`. Capture the real toolbar popup, writing
   suggestion, and restored/transformed fixture page without personal data.
5. Deploy `website/`, including both pages, `styles.css`, and `assets/`. Supply the
   app's public homepage URL and its sibling `privacy.html` URL as the privacy
   policy. Verify both URLs are publicly accessible and the published policy
   matches `PRIVACY.md` before submission. Use the same policy URL for the Chrome
   Web Store listing.
6. Obtain a signed unlisted candidate for restart testing if needed before public
   review/release. Resolve review findings and install the signed listed build
   in a clean profile before considering the Firefox release complete.

Source submission requirements:
<https://extensionworkshop.com/documentation/publish/source-code-submission/>.

## Listing copy

Keep the copy-ready summary, description, and submission fields in
[the Firefox publication file](publication/firefox/listing.md).

## Chrome and website rollout

Use [the Google publication file](publication/google/listing.md) for listing
text and its adjacent `assets/` folder for store uploads.

Publish the Chrome ZIP to the existing listing after regression checks:
<https://chromewebstore.google.com/detail/typoly/nnnmffmjeijfaklckaaalljcafllecaj>.

Firefox public listing URL: **pending Mozilla approval**.

Only when the Firefox listing is live and verified, replace the disabled website
button with an anchor labeled **Install for Firefox**, preserving its logo and
styling. Use the actual listing URL, not a guessed slug. Change the requirements
line to **Chrome 111+ · Firefox 140+**, record that URL here and in the README,
and update the changelog release date. Store-managed updates preserve the existing
settings through the schema 4 migration, keeping English selected and preserving
existing intensity values and exclusions. No account synchronization or telemetry
is introduced.
