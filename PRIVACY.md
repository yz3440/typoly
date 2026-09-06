# Typoly privacy policy

The canonical version of this policy is published on the
[Typoly project website](https://www.yufengzhao.com/projects/typoly#privacy-policy).
This file is its version-controlled repository copy.

Effective September 6, 2026

Typoly processes visible webpage text locally in Chrome to display playful
misspellings. When the user opts into writing suggestions, Typoly also analyzes
the currently focused eligible field and temporarily calculates word offsets and
screen geometry for its underlines. Page and focused-field text never leave the
page's browser context and are not transmitted, logged, sold, stored, or
retained by Typoly.

Typoly stores one settings object in `chrome.storage.local` containing:

- Whether Typoly is globally enabled.
- The selected intensity percentage.
- Exact hostnames where the user has disabled Typoly.
- Whether the user has opted into writing suggestions.

The current hostname is used locally to support the “This site” control. It is
stored only when the user chooses to disable Typoly for that hostname.

No browsing history, transformed text, original page text, account information,
or personal identifiers are stored. Typoly has no analytics, advertising,
remote code, telemetry, or external network service.

No user data is sold or shared with third parties.

The typo dictionary and editor stylesheet are files packaged inside the
extension. Typoly loads them locally only when their corresponding behavior is
needed. These internal extension requests do not send the page hostname, page
text, focused-field text, or settings to any server.

Typoly uses a small event-driven extension service worker to keep the toolbar
icon synchronized with each tab. The content script reports only one of three
visual states: active, inactive, or neutral. Chrome adds its standard sender
metadata to that internal message; the worker reads only the extension ID,
top-frame ID, and numeric tab ID. It never reads the available URL or origin
fields. The content-authored payload contains no page text, focused-field text,
hostname, or settings. The worker does not store these state reports and makes
no network requests.

Settings stay in the browser profile's extension storage and are subject to
Chrome's own profile and device-management behavior. Users can remove them by
clearing Typoly's extension data or uninstalling the extension.

Typoly reads only the text needed to perform its visible local function.
Automatic page transformations avoid every form and editable area. The separate
opt-in suggestion interface reads only a focused text/search input, textarea, or
simple contenteditable field, keeps that field's text, offsets, and geometry in
memory only while focused, and clears them on blur, disablement, exclusion,
detachment, or navigation. Passwords, sensitive fields, complex rich-text and
code editors, hidden or inert fields, iframes, shadow-root editors, and internal
or restricted Chrome pages are excluded.

Typoly's use of information complies with the Chrome Web Store User Data
Policy, including its Limited Use requirements.

Questions about Typoly can be directed through the project website at
<https://www.yufengzhao.com/projects/typoly>.
