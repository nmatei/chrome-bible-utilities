# 📈 Release Notes (Changelog)

for [Chrome extension to for Bible.com](README.md) by [@Matei Nicolae](https://nmatei.github.io) - Source [github.com/nmatei/chrome-bible-utilities](https://github.com/nmatei/chrome-bible-utilities)

💚 **Love this extension?** Share [feedback](https://chromewebstore.google.com/detail/project-verses-from-bible/fklnkmnlobkpoiifnbnemdpamheoanpj) and help us make it even better + helps others to find this resource.

☕ **Support development:**
<a href="https://www.buymeacoffee.com/nmatei" target="_blank"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy Me A Coffee" height="26"></a>
<a href="https://paypal.me/mateinick" target="_blank"><img src="https://img.shields.io/badge/PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white" alt="PayPal" height="26"></a>
<a href="https://github.com/sponsors/nmatei" target="_blank"><img src="https://img.shields.io/badge/Github_Sponsor-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" height="26"></a>

## 2.27.0 (soon)

- [x] 🔌 **Other extensions work better with your projection windows** (eg. the one that projects songs from [norless.com](https://norless.com/)), once they use the new options — see [🔌 External API](docs/external-api.md)
  - 🏷️ they can show your windows with their **name** and icon (eg. `Projector`, `Stage TV` instead of `Window 1`), and if they are enabled or open — always up to date when you rename, enable, open or close one (`getWindows`, `windows` message)
  - 🎯 they can project **only in the windows they choose** (eg. a Bible reading in `1` and `3`), the other ones keep what they show (`indexes`)
  - ⚡ a web page that is already projected is **not reloaded** when it's sent again, so it doesn't flicker or start from the beginning (`updateFrame`)
  - 🐛 two Bible references sent quickly one after the other, for different windows, no longer end up in the wrong windows

## 2.26.0 (2027-01-02)

- [x] 🖥 **Up to 5 projection windows** (eg. projector, stage TV, live stream), each with its own **name**, icon, verses (primary / parallel) and slide — the name is shown in the popup, on bible.com and in the title of the window
- [x] 🖥 **Displays** — a new page (extension icon or Settings on bible.com) with the **map of your screens**: drag each projection window where you want it, or select its screen and Fullscreen / Maximized / Window; **Identify** shows the number of each screen on it
- [x] 💾 **Profiles** (eg. `Home`, `Church`) — save the windows, their slides and positions, and switch between them from the popup; your saved positions are in the `Default` profile
  - a screen of the profile that is not connected is shown **disabled** on the map, with its windows: they keep their place until it's connected again
  - when the screens of another profile are connected, bible.com asks if you want to **switch** to it (or always do it automatically)
- [x] 🎨 **Settings** (🛠) shows which windows use each slide, and saving no longer changes the slide of all windows: select it for each window from the popup, bible.com or Displays (with only one window enabled, it still gets the slide you edited)
- [x] 🔌 **External API**: `index` can be `1` to `5`; without `index`, all enabled windows are updated — see [🔌 External API](docs/external-api.md)
- [x] 🐛 **Parallel verses show the right version names** again in the projected title (eg. `VDC Psalmul 1:3  KJV Psalm 1:3`) — after the latest bible.com changes the first version was shown twice (`VDC … VDC`) or the names were missing
- [x] 🐛 The fullscreen button of the projection window works for its own window, not always for `Window 1`
- [x] 🔤 **Short texts are projected bigger** — short verses (eg. `John 11:35`) and short **Live Text** (💬) use more of the screen when **Max Font Size** allows it (eg. up to `200` instead of `160` on a Full HD screen); long texts keep the same size. Prefer them smaller? Decrease **Max Font Size** in Settings (🛠)
  - **why not always `200`?** The same size looks very different on a small screen, so the text is never bigger than **1/8 of the window width**: `200` on Full HD (1920px), `160` on 1280px, `128` on 1024px. This way a short text looks about the same on any projector, and a few words are not split on more rows than needed (eg. `Jesus wept.` stays on one row)
- [x] 🎨 **Background images on more computers** — with the same Chrome account the slides are synchronized, but the images are not: now **Import** (Settings 🛠) adds the missing images to your slides, instead of creating `(copy)` slides that also appeared on the first computer, without image or with a wrong one
  - slides changed after the export are still imported as `(copy)`
- [x] 💾 **Export** has a menu: **Export All**, **Export Images only** (enough for another computer with the same account) or **Export Settings only**
- [x] 🖥 **Restore the projection windows?** — closing this message (shown on bible.com when a screen is connected, disconnected or its resolution changes) with `✕` is remembered: it's not shown again for the same window positions until Chrome is restarted; **Restore** is still available from the extension icon
- [x] 🐛 A clear message when the slides can't be saved because there are too many (Chrome limits the space for synchronized settings)
- [x] 🎨 **Dark theme for Live Text** — the rich text editor now has a dark background (`#1a1a1a`), light text (`#f9fafb`), and a visible caret; borders are also adjusted for better contrast (Thanks to @JHansenWMI)

## 2.25.0 (2026-12-26)

- [x] 🪟 **No more duplicate projection windows** — `Window 1` and `Window 2` are opened **only once** and reused, also when more pages of another app (eg. several [norless.com](https://norless.com/) output windows) project at the same time; duplicates already open are closed
- [x] 🪟 **The projection windows are easier to tell apart** — a clearer title, `Bible - Window 1` / `Bible - Window 2`, and the number on the window icon (**1** blue, **2** orange); on Mac, where Chrome does not show the window icon, the number is in the title: 1️⃣ / 2️⃣
- [x] 🐛 Using the same Chrome account **on more computers** no longer makes the one that projects lose its projection windows (and open new ones)
- [x] 🖥 **The position of the projection windows is kept on each computer** — moving a window or **Save** at home no longer changes the positions used at church; your current positions are kept
  - the same for what **Window 1 / Window 2** display: turning `Window 2` off at home no longer turns it off at church
- [x] 📌 **Paste a list of references** in **Add Ref's**, one per line or separated by `,` / `;` — it is formatted before you press `Enter`: bullets and list numbers are removed, `John 3:16, 18` becomes `John 3:16; John 3:18`; the other text is kept
- [x] 🔤 **Short book names** find the book that **starts** with them, in any language: `Eph` opens Ephesians (not Zephaniah), `Ro` Romans, `Apo` Apocalipsa
- [x] 🔤 **Numbered books** can be typed or pasted as `2 Kings` or `II Kings` — the reference is written as in the opened version (eg. `2 Kings` in NIV, `II Kings` in NKJV)

## 2.24.0 (2026-12-19)

- [x] ✍️ **Live Text** (💬) has a **rich text editor** now: format the text with the new toolbar or with shortcuts (`CTRL + B` bold, `CTRL + I` italic, `CTRL + U` underline) — text & background **colors**, bullet / numbered **lists**, indent, clear formatting
  - ☑ **checklists**: use the toolbar button or type `[ ]` / `[x]` + space at the beginning of a line (they can be checked from the projector too)
  - **headings** (toolbar or type `#` / `##` / `###` + space) and lists typed as before (`-` or `1.` + space)
  - the **size** of the editor (drag its bottom-right corner) is remembered, same as the position of the box
  - Markdown syntax is not needed anymore (your saved Markdown text is converted when Live Text opens)
- [x] 🖥 **Save / Restore the position of the projection windows** — two new buttons in the extension popup (toolbar icon). If you project before the external screen (HDMI / wireless display) is connected, the windows open on another screen: when the screen is connected again, a ↺ badge on the extension icon and a message on bible.com let you **restore** them to your saved position with one click
  - the tooltips of the buttons show where each window is and where it was saved, eg. `Window 1: fullscreen on Screen 3 – DELL S2721QS`; click **🖥 Show screen names** (once) to see the real names of your screens
- [x] 🔤 **References copied from the web** now work in **Add Ref's** (📌): long dashes are replaced with `-` (eg. `Tit 2:11–12` copied from Google becomes `Tit 2:11-12`)

## 2.23.0 (2026-11-22)

- [x] ⌨️ **Only `Up / Down` arrows navigate verses** now — `Left / Right` are left to bible.com, which uses them to **change the chapter** (Help ❔ and the projector ◀ ▶ buttons updated)
- [x] 🔌 **External API: hear the verses projected from bible.com** — other extensions (eg. song projection apps) can **connect** (`chrome.runtime.connect`) and get a `verse` message with the **reference and text** each time bible.com projects or clears verses in a window, so they know what's on screen — see [🔌 External API](docs/external-api.md#verse--hear-the-verses-projected-from-biblecom)

## 2.22.0 (2026-11-05)

- [x] 🌙 **Dark mode, built in** — the extension now follows **bible.com's own dark mode** (bible.com menu: Light / Dark): verse numbers, projected verse highlight, menus, prompts and scrollbars all switch to dark colors.
- [x] 🔄 **Up to date with bible.com's new layout** — opening a **pinned verse** from another book or chapter switches the chapter **without a page refresh** again
- [x] 🔌 **External API: Bible references from other extensions** — other extensions (eg. song projection apps) can now **get the text of a reference** (`getVerses`, eg. `John 3:16-18`) or **project it** (`projectVerses`): bible.com opens the chapter and projects the verses just like a 📌 pinned reference, parallel version included. Invalid references are never projected — see [🔌 External API](docs/external-api.md)
- [x] 🔒 Updated **dompurify** library to `v3.4.17` (security fixes for HTML sanitization of projected text) and **marked** library to `v18.1.3` (Markdown parser)

## 2.21.0 (2026-10-17)

- [x] 🔄 **Up to date with bible.com's new parallel view** — in **parallel view** (two versions side by side) verse numbers can be **clicked and projected** again, with the usual verse highlighting and hidden footnotes
- [x] 🔄 **More resilient to bible.com updates** — if a future bible.com update changes how verses are displayed, the extension finds the verses by itself, so you can still **click and project** them until the next extension update

## 2.20.0 (2026-09-30)

- [x] 🔄 **Up to date with bible.com's new Books dialog** — switching book & chapter when opening a pinned reference (📌) works **without page refresh** again, also on narrow windows and in parallel view
- [x] 🎨 **Live Text** (💬) and **Help** (❔) boxes can be **moved with drag & drop** by their title — the new position is remembered (in this browser); drag it back next to its toolbar button to **re-attach** it
- [x] 🔌 Other extensions can now project a **full size external web page** (eg. slides, video, countdown) with the new `updateFrame` message — the page can't read anything from the projector window. See [External API](docs/external-api.md)
- [x] 🔌 When another extension projects (`updateText` / `updateFrame`) and the projection window is closed, it is **opened automatically** (only the windows enabled in settings), together with bible.com (in background) if it's not open
- [x] 🌐 **Live text** can project an external web page too: type `iframe: https://...` (as the only text) or paste an `<iframe>` embed code, then press `CTRL + Enter`
- [x] 📦 Updated marked library to v17.0.6, and dompurify library to v3.4.16

## 2.19.0 (2026-08-15)

- [x] 🐛 Fixes and improvements for **book & chapter selection** (after bible.com's latest site update):
  - **switching book & chapter** works again, without page refresh
  - the **book/chapter picker no longer shows up** during the switch
  - a reference **past the end of a book** (eg. `Matei 44`) opens the **last chapter** (`Matei 28`)
- [x] 🌍 **Changing the Bible version** on bible.com reloads the book names again, so pinned references keep resolving in the new language
- [x] 🐛 Fixed a console error (`updateProjectorBadge`) on bible.com when the Settings (🛠) button is hidden from the toolbar popup
- [x] 🎨 Fixed the **projected verse number** colors in **night mode** — they stopped applying after a bible.com class rename

## 2.18.0 (2026-07-27)

- [x] 🖥️ New **Open & focus projector** button in the toolbar popup (right next to 📖 Open bible.com) — **one-click setup**: reopens your **last used** bible.com page _and_ opens/focuses the projection window(s) for your enabled displays, so your whole projection setup is ready to go in a single click. A status dot lights up green when a projection screen is already open
- [x] 🙈 New **Show on bible.com** toggles in the toolbar popup to **hide/show the Settings (🛠) and Help (❔) buttons** on the bible.com toolbar. If you don't need them on the page, hide them for a **cleaner, roomier bible.com view** — you'll always find Settings and Help right here in the popup. Your choice is saved and applied **live** to any open bible.com tab (no reload needed)

## 2.17.0 (2026-06-26)

- [x] 🧹 **Copy all to clipboard** and **Save all to json** no longer leave extra/multiple spaces inside verses (eg. `John 15:18-27`) — whitespace is now collapsed consistently
- [x] ⚡ Copying a pinned reference whose chapter is **already open** now reads verses straight from the page instead of re-fetching from bible.com (fewer API requests; falls back to the API for any other chapter)

## 2.16.0 (2026-06-23)

- [x] Change icon for extension to have `cast borders` (like in Google Cast)
- [x] 🧰 New toolbar **popup** (click the extension icon) for quick access to common actions:
  - 📖 Open / focus bible.com — reopens the last page you had open, or focuses an existing bible.com tab instead of opening a new one
  - 🪟 Per-window display toggle (Off / Primary / Parallel / Both) and slide selection — kept in sync live with any open bible.com tabs (and vice versa)
  - ⚙️ Open Projector Screen Settings (Advanced)
  - ❔ Collapsible Help / Usage (with version info)
- [x] 🔤 Improved diacritics matching when adding verses: accent-free shortcuts now resolve books with diacritics (eg. `1 imp 2` → `1 Împ 2`, `tef 1` → `Țef 1`). Now handles the modern Romanian comma-below `ș`/`ț` forms used by bible.com, plus uppercase accents.
- [x] 🎨 Pin list now shows **custom text** in teal and **bible references** in gray, so a mixed list is easier to scan
- [x] 🌍 Pinned references are now language-independent: each ref remembers its book (eg. `JHN`), so when you switch the bible.com source language the list re-localizes (eg. `Ioan 3:16` → `John 3:16`) and clicking still opens the right chapter. Your own shorthand (eg. `Mat`, `Ps`) is kept as typed
- [x] ⚡ Faster **Copy all to clipboard** (primary & parallel): chapters are now fetched in parallel from the API with live progress, instead of opening each reference one by one (falls back to the previous flow on any error)
- [x] 💾 New **Save all to json** action (pin list right-click menu): exports all references of the current version to a `.json` file. A whole-chapter ref (eg. `Ioan 3`) is split into one item per verse; a single verse or range (eg. `Exo 2:4-5`) stays one item. Aimed at **developers** who want to integrate bible references/verses into their own apps

## 2.15.0 (2026-03-11)

- [x] Fix English "The Message" version selections when verses are grouped (eg. Mat 5:1-2) - https://github.com/nmatei/chrome-bible-utilities/issues/2
- [x] ⏰ Clock time format option in Slide settings: `24h`, `12h` (without AM/PM), `12h AM/PM` — shown only when Clock Position is not `none`
- [x] ⚡ After page reload, triggered by verse navigation on bible.com, the pin list is shown with the active verse highlighted and scrolled into view:
      if page is refreshed after verse navigation - not sure yet why it happens, but
      => Temporary fix: select `Parallel` view then `Exit Parallel Mode`, this seems to fix the reload issue.
- [x] 📦 Updated marked library to v17.0.4, and dompurify library to v3.3.2

## 2.14.0 (2026-03-01)

- [x] 🔧 Major bug fix: remap html/css selectors for [bible.com](https://www.bible.com) (after their recent update)
- [x] ⚡ Improvement - Clicking on new reference with the same book & chapter will not reload chapter but will scroll to verse (if chapter already loaded)
- [x] 🗑️ Removed my.bible.com support (consolidating to [bible.com](https://www.bible.com) only, since is not maintained from youversion anymore)

## 2.13.0 (2025-12-03)

- [x] 🔌 Improve external extensions `updateText` (allow '-' chars inside html tags, classes)

## 2.12.0 (2025-11-26)

- [x] 📦 Updated marked library from v15.0.6 to v17.0.1 (latest Markdown parser)
- [x] 🔒 Added DOMPurify v3.3.0 for HTML sanitization (security enhancement)
- [x] 🔌 Allow external extensions to send `updateText` messages to projector tab (with text and markdown flag)

## 2.11.0 (2025-10-07)

- [x] Allow different design (slide master) on each window - from settings button select Window 1 or Window 2 then "Slide:" menu to select design for that particular window (eg. Window 1 = Projector, Window 2 = TV)

## 2.10.0 (2025-07-15)

- [x] improvements when add multiple references (`Ioan 3 16 ;; Fapte 2 3;`)
- [x] screen-badge number (1, 2) - instead of [1] or [2] on windows for projection (so we know which one is backstage or live) + header when menu is open
- [x] fix verses with that go to new line and have user background color

## 2.9.0 (2025-05-19)

- [x] while typing in the search field, ignore last char if is '-' (e.g. "Mat 6:7-" => "Mat 6:7")
- [x] copy parallel verses to clipboard
- [x] when change to different slide master will update header font-size
- [x] adding multiple references improvements (1 John 3:2; 4:12; 15:11 -> "1 John 3:2", "1 John 4:12", "1 John 15:11")

## 2.8.0 (2025-04-07)

- [x] in projector page if there are checkboxes from live text "[x] / [ ]", allow to 'check/uncheck' (+ improve UX for them)
- [x] when add new ref using short ref (ex. "2:4") - add it to the list using existing book short name (ex. "Exo 2:4"), search for book name in list
- [x] Context menu on verses number (right click) - copy verse
- [x] Fix bug where force project window will not be on top for second screen

## 2.7.0 (2025-03-05)

- [x] Store state of help/live when is closed with X button
- [x] Fix notification popup when new version updated and user press 'No' button

## 2.6.0 (2025-02-16)

- [x] Add close buttons for "Help" and "Live Text"
- [x] Add [1] or [2] on windows for projection (so we know which one is backstage or live)
- [x] Save live preview state in storage (text, title and live checkbox - restores content after page refresh)
- [x] Add a notification when new version updated (with release notes link)

## 2.5.0

- [x] Possibility to Display on **2 different screens** (primary => Screen 1, parallel => Screen 2)
- [x] Export Selected Slide (right click on slide)
- [x] Allow to upload multiple images for Backgrounds

## 2.4.0

- [x] Duplicate Slide with Context Menu (right click)
- [x] Check duplicate content when import settings
- [x] Improve tables design in projector view (live text with markdown - add borders, padding)
- [x] Allow more spaces to be displayed in live text markdown
- [x] Update [markdown](https://marked.js.org/#usage) library to latest version

## 2.3.0

- [x] Context menu on verses number (right click) - Add to list & project
- [x] Reordering slides master layouts (right click) - Move up / down

## 2.2.0

- [x] Update all **icons with new design**
- [x] **Export & Import settings** (for easy backup/restore/share)
- [x] Don't allow to remove images from settings if they are used in slides

## 2.1.0

- [x] Duplicate Slide in Slide Master
- [x] Fix missing options bug, that will not project any verses

## 2.0.0

- [x] **Slide master** - allow **Multiple layouts** (easy switch between them)
- [x] Improved Shift key visibility (when press)

## 1.34.0

- [x] Improve color picker to allow copy/paste hex color.
- [x] Add config for body / verses font family.
- [x] When screen 1 & 2 are not selected to project -> add a 'bullet' on settings button so we know

## 1.32.0

- [x] Don't let share verse tooltip appear when click on verse number
- [x] Fix scroll into view when selected verse is already loaded (scrolls only if chapter not loaded)

## 1.31.0

- [x] Visual improvements for Shift key when press
- [x] Display Reference version (VDC, НРП) in the projector tab
- [x] Bug fixing (issue when chapter was not loaded => auto refresh page and try to select verse again)

## 1.30.0

- [x] **Shift + Enter** to add and project full reference (Mat 6:7-13)
- [x] Force Project (bring to front) within right click menu (ContextMenu)
- [x] Bug fix for MacOs - make sure projector window is not hidden when minimized

## 1.29.0

- [x] Request reference from Project TAB (press TAB inside projector tab to request reference, or move to bottom screen)

## 1.28.0

- [x] Fix bug when inputs in live updates did not work when input was empty and pin was opened
- [x] UX improvements when inside bible.com

## 1.27.0

- [x] Add config for title / chapters font family.
- [x] UX improvements for pin verses (left border, hover effect)

## 1.26.0

- [x] UX changes - Add Opacity for all boxes (eg. help, pin items)
- [x] Fix ContextMenu position when is out of window bounds

## 1.25.0

- [x] Copy selected verse to clipboard within right click menu (ContextMenu)
- [x] Clear all except selected verse within right click menu (ContextMenu)

## 1.24.0

- [x] Show Notification Badge after app updates
- [x] Bug fixing

## 1.23.0

- [x] Use slider input range for Background Opacity
- [x] Save opened state for each main action button (will open view after refresh)

## 1.22.0

- [x] Background Opacity (make image lighter or darker)

## 1.21.0

- [x] Allow copy from page (disable auto focus when ctrlKey or metaKey are pressed)
- [x] Use text shadow and for list items in live text
- [x] Allow navigation using keys when focus is on input but empty

## 1.20.0

- [x] Add Context menu (right click) inside pin list
- [x] Improve UX for focus inputs

## 1.19.0

- [x] Easy focus in search field when type outside
- [x] Improve UX for focus elements by Tab key
- [x] Make sure content is not in new line and last char is verse number

## 1.18.0

- [x] Add Russian mappings for RSP - Святая Библия: Современный перевод
- [x] Visual improvements

## 1.17.0

- [x] Visual improvements while selecting chapter in bible.com
- [x] UI improvements in Settings page
- [x] Fix loading Parallel chapter for RU (Psalms)

## 1.16.0

- [x] Settings - clock position
- [x] `CTRL + Click` project all verses from pin (Mat 6:7-13)
- [x] Fix a bug on drag and drop references

## 1.15.0

- [x] Improvements when add reference
- [x] Background images

## 1.14.0

- [x] Fix mappings for UBIO (Ukrainian)
- [x] Fix more RU mappings (DAN.4, HOS.14, JON.2)
- [x] Fix error when parallel verse not found

## 1.13.0

- [x] 📄 **Copy** all pin verses to clipboard

## 1.12.0

- [x] ↕ **drag & drop** to reorder verses
- [x] Highlight current Pin

## 1.11.0

- [x] Improved search in pin verses
- [x] Improved Russian mappings (Psalms 10-150, eg. `[VDC] PSA 23:1  -> [НРП] PSA 22:1`)
- [x] Add 2 implementations (bible.com & my.bible.com)
