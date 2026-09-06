# Permission justification

Typoly requests the smallest permission set needed for its user-facing
behavior.

## `storage`

The `storage` permission saves the global enabled toggle, intensity, exact host
exclusions, and writing-suggestions opt-in in `chrome.storage.local`. It also
lets open tabs react to a setting change without reloads. No page or
focused-field text is stored.

## HTTP(S) page access

The manifest's `content_scripts.matches` entries cover top-level HTTP and HTTPS
pages because transforming visible webpage text and providing opt-in suggestions
inside eligible focused editors are Typoly's sole functions.
Execution remains in Chrome's isolated extension world. Typoly does not run on
`file:`, Chrome-internal, extension, or PDF-viewer documents, and it does not
inject into frames.

## Packaged resources

The generated `assets/corpus.json.gz` dictionary and static
`assets/editor.css` Shadow DOM stylesheet are the only web-accessible resources.
They are limited to the same HTTP(S) matches and use session-randomized dynamic
extension URLs. The isolated content script loads these local packaged files
only after its lightweight message bridge starts and only when the corresponding
feature needs them. This declaration is not an added permission and does not
contact an external host.

## Event-driven service worker

The Manifest V3 service worker updates the toolbar icon and accessible title for
the tab that sent an internal state report. The message payload contains only an
active, inactive, or neutral enum. From Chrome's standard sender metadata, the
worker reads only the extension ID, top-frame ID, and numeric tab ID; it never
reads URL or title fields. It also resets a tab to neutral during navigation or
tab replacement so a previous page's state is never left behind. The worker
uses no timers, storage, network access, or persistent process, and declaring it
does not request an additional permission.

## Permissions intentionally omitted

- No `tabs`: the popup queries only the active tab's numeric ID and gets the
  hostname from Typoly's content script, never from `Tab.url`. The worker uses
  only sender tab IDs and navigation lifecycle events, not URL/title metadata.
- No `activeTab` or `scripting`: all supported pages use the declared static
  content scripts.
- No separate `host_permissions`: the content-script match patterns already
  define where the runtime loads.
- No external network, analytics, telemetry, or remote-code permissions.
