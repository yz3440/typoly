# Changelog

Release history for Typoly, spell-uncheck for typo lovers.

## [2.1.1] - Unreleased

- Bump the extension version for Mozilla resubmission after the deleted 2.1.0
  upload prevented reuse of that version.
- Update the tagline and store summary.
- Disable unused raw HTML rendering in the bundled Preact runtime, removing
  both Firefox `innerHTML` validation warnings while retaining text rendering.
- Add copy-ready Chrome and Firefox publication records and browser-specific
  ZIP filenames.

## [2.1.0] - 2026-09-19

GitHub release with Chrome and Firefox packages. Firefox store publication
remains pending.

- Enable Writing Assist and set both intensity defaults to 80% for new installs,
  preserving existing saved preferences.
- Fix Firefox slider tracks and thumbs and remove the unsupported MV3 background
  persistence property.
- Make Writing Assist independent of native spellcheck settings in text/search
  inputs, textareas, and simple editable content across sites, while preserving
  the Writing Assist toggle and sensitive-field exclusions.
- Add independently selectable English, French, and Spanish dictionaries for
  page replacements and Writing Assist, with accented Latin word handling.
- Preserve English on settings migration; update pages and suggestions immediately
  when languages change, skipping ambiguous shared words.
- Attribute the pinned LibreOffice French and Spanish autocorrection lists under
  MPL-2.0 and bundle their corresponding source, selections, and license notices.

- Add a Firefox desktop 140+ build sharing Chrome's dictionary, settings, popup,
  page transformations, and experimental Google Docs bridge.
- Normalize browser APIs and handle Firefox's nonpersistent background script
  and unsupported tab-replacement event.
- Add separate browser packages, reviewer sources, Firefox integration coverage,
  and a publication checklist requiring live Google Docs parity.
- Add browser logos to the website's Chrome install and Firefox coming-soon controls.
- Firefox store publication and live Google Docs parity verification are pending.

## [2.0.0] - Unreleased

A new Writing Assist brings Typoly's deliberate misspellings to your own text.
For writing that feels too polished, an occasional typo can make the tone more
immediate and personal. Typoly underlines correctly spelled words and lets you
choose which ones to change.

- Opt-in Writing Assist: enable Suggest Spellings to underline eligible words
  in text fields and offer up to three intentionally misspelled alternatives.
  Typed text changes only when you choose a suggestion.
- Experimental Google Docs writing suggestions using a dedicated local adapter,
  with stale-edit checks and a popup explanation when the integration is unavailable.
  Full live compatibility verification remains pending.
- Hover previews in Google Docs, with a menu sized to its text. Click or use
  Alt+Enter to open the menu for keyboard selection, and Escape to dismiss it.
- Independent intensity sliders for page replacements and writing suggestions.
  Existing settings keep the previous shared percentage as each slider's starting value.
- Content Optimization controls for global enablement, exact-site exclusions,
  and adjustable page replacement intensity.
- Restore original page text or reapply fresh typos without overwriting changes
  made by the webpage. Responsive processing handles dynamically added content.
- Chrome 111+ support through Manifest V3 and a compact, keyboard-accessible popup.
- A refreshed visual identity and live toolbar indicators showing whether
  Typoly is active on the current page.
- Local processing with no analytics or external requests. Only settings and
  excluded hostnames are saved; page and focused-field text are never transmitted
  or stored by Typoly.
- An updated typo dictionary with documented licensing and attribution.

## [1.0.0] - 2019-03-16

Original Manifest V2 release, created on March 16, 2019.

The original Git history was not recorded. The `v1.0.0` tag is a later
byte-faithful reconstruction from the original Chrome Web Store CRX; its Git
timestamps record the recovery, not the original creation date.
