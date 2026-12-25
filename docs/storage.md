# 💾 Stored data

[⬅ Back to README](../README.md)

What the extension saves, under which key and where. **Update this table whenever a stored key is added, removed or moved.**

| Data                                                                       | Key                                                         | Where                      | Shared between computers? | Kept after Chrome restarts? |
| -------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------- | ------------------------- | --------------------------- |
| Slides look (fonts, colors, clock...) and the slide selected per window    | `options`                                                   | `storage.sync`             | ✅ Yes                    | ✅ Yes                      |
| Pinned verses 📌                                                           | `pinnedVerses`                                              | `storage.sync`             | ✅ Yes                    | ✅ Yes                      |
| Live Text 💬 (title, text, live updates)                                   | `liveText`                                                  | `storage.sync`             | ✅ Yes                    | ✅ Yes                      |
| Last bible.com page                                                        | `lastBibleUrl`                                              | `storage.sync`             | ✅ Yes                    | ✅ Yes                      |
| Toolbar buttons and panels: open, closed, hidden                           | `openStates`                                                | `storage.sync`             | ✅ Yes                    | ✅ Yes                      |
| Version whose release notes were seen                                      | `previousVersion`                                           | `storage.sync`             | ✅ Yes                    | ✅ Yes                      |
| Last position, size and state of the projection and settings windows       | `projectorWindow`<br>`projectorWindow2`<br>`settingsWindow` | `storage.local`            | ❌ No                     | ✅ Yes                      |
| What Window 1 / Window 2 display (or disabled)                             | `displaySettings`                                           | `storage.local`            | ❌ No                     | ✅ Yes                      |
| Positions saved by the user (popup: Save)                                  | `savedWindowPositions`                                      | `storage.local`            | ❌ No                     | ✅ Yes                      |
| Real names of the screens                                                  | `screenLabels`                                              | `storage.local`            | ❌ No                     | ✅ Yes                      |
| Uploaded background images                                                 | database `fileDB`<br>store `files`                          | `IndexedDB` (extension)    | ❌ No                     | ✅ Yes                      |
| Position of the Live Text / Help boxes, size of the Live Text editor       | `<box id>-position`<br>`<box id>-size`                      | `localStorage` (bible.com) | ❌ No                     | ✅ Yes                      |
| Verses of the pinned references (cache, used only on the day it was saved) | `project-ref-<reference>`                                   | `localStorage` (bible.com) | ❌ No                     | ✅ Yes                      |
| Verse to select after bible.com reloads (removed once read)                | `autoSelectVerse`                                           | `localStorage` (bible.com) | ❌ No                     | ⏳ Temporary                |
| Ids of the open windows                                                    | `projectorWindow`<br>`projectorWindow2`<br>`settingsWindow` | `storage.session`          | ❌ No                     | ⏳ Temporary                |
| External screen reconnected (↺ badge)                                      | `displayReconnected`                                        | `storage.session`          | ❌ No                     | ⏳ Temporary                |

## Where to save something new

- **`chrome.storage.sync`**: preferences the user expects on every computer with the same Chrome account. Small data only: Chrome refuses more than 8 KB per key and 100 KB in total.
- **`chrome.storage.local`**: what depends on this computer (screens, windows) or is too big for sync.
- **`chrome.storage.session`**: what is valid only until Chrome closes (eg. window ids). Never something the user saved.
- **`localStorage`** of bible.com: only caches and layout details, it's lost when the user clears the site data.

## Moving a key

Never lose what the user already saved: copy the old value when the new one is missing, and don't delete it from
`storage.sync`, other computers may still need to copy it (see `copySyncedData` in [views/background.js](../views/background.js)).

### History

- **2.25.0**: `displaySettings` and the window positions (`projectorWindow`, `projectorWindow2`, `settingsWindow`, `savedWindowPositions`) moved from `storage.sync` to `storage.local`, window ids to `storage.session`. The old values are still in `storage.sync`, not used anymore after the copy.
