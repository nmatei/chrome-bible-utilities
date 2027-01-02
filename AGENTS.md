# Agent Instructions for Chrome Bible Utilities Extension

## Agent configuration

`AGENTS.md` is the single source of truth for agent instructions. The other files only point here:

| File                              | Read by                                                            |
| --------------------------------- | ------------------------------------------------------------------ |
| `AGENTS.md`                       | canonical — edit rules here                                        |
| `CLAUDE.md`                       | Claude Code — pointer only (`@AGENTS.md`); do not add content here |
| `.github/copilot-instructions.md` | GitHub Copilot — pointer only; do not add content here             |

**When asked to update these rules or instructions, edit `AGENTS.md`** — never the pointer files, even if that is the file your tool loaded.

### Skills (Claude ↔ Copilot)

Reusable agent skills are mirrored across tools. Claude Code and GitHub Copilot / VS Code use the **same `SKILL.md` format** ([VS Code agent skills](https://code.visualstudio.com/docs/agent-customization/agent-skills)), so the two files are **byte-identical**:

| File                             | Tool                     |
| -------------------------------- | ------------------------ |
| `.claude/skills/<name>/SKILL.md` | Claude Code              |
| `.github/skills/<name>/SKILL.md` | GitHub Copilot / VS Code |

Frontmatter requires `name` (lowercase-hyphen, must match the parent directory) and `description`. Edit either file, then `bash .claude/sync-skills.sh <path-to-edited-file>` copies it to the mirror (also run automatically by the `PostToolUse` hook). Current skills:

- **`testing`** — add, run, and edit Jest + ts-jest unit tests.
- **`update-selectors`** — re-validate and fix the bible.com DOM selectors after bible.com changes.

---

## Project Overview

This is a **Chrome extension** published on the Google Chrome Web Store that helps churches and users **project Bible verses** from bible.com onto external screens/projectors. The extension provides an intuitive interface for selecting verses from the Bible and displaying them in popup projection windows.

### Key Characteristics

- **Target Platform**: Chrome Extension (Manifest V3)
- **Architecture**: Simple vanilla JavaScript components (no frameworks)
- **Primary Purpose**: Project selected Bible verses to external displays
- **Communication**: Uses `chrome.runtime.sendMessage` for inter-window communication
- **Storage**: Chrome extension storage API for user settings and preferences

## Core Functionality

### Main Features

1. **Verse Selection & Projection**: Users click on verse numbers on bible.com to select and project them
2. **Multiple Projection Windows**: Up to 5 projection windows, each with name, icon, content and slide (`views/common/display-settings.js`); windows 1 and 2 always exist, an index is never renumbered. **Display profiles** (`views/common/profiles.js`) save the windows and their positions for the connected screens
3. **Parallel Bible Support**: Can display verses in multiple translations/languages simultaneously
4. **Live Text Projection**: Project custom text/slides with Markdown formatting
5. **Pin Verses**: Save and quickly access frequently used verse references
6. **Settings Panel**: Customize display appearance, fonts, colors, backgrounds

### Window Architecture

- **Content Scripts**: Injected into bible.com pages for verse selection
- **Background Script**: Service worker handling window management and messaging
- **Projection Windows**: Popup windows (`views/projector/tab.html`) for displaying verses
- **Displays Window**: map of the screens, windows and profiles (`views/displays/displays.html`)
- **Settings Window**: Configuration panel (`views/settings/options.html`)

### Communication Flow

```javascript
// Content script to background script
chrome.runtime.sendMessage({
  action: "updateText",
  payload: { text, markdown, index }
});

// Background script to projection window
chrome.tabs.sendMessage(tab.id, message);
```

## Codebase Structure

### Key Directories

- `views/main/`: Core content script functionality and UI actions
- `views/background.js`: Service worker for window management
- `views/projector/`: Projection window HTML/CSS/JS
- `views/settings/`: Settings panel and user preferences
- `views/displays/`: Displays page (names, positions, profiles) and the profile bar shared with the popup
- `views/common/`: Shared utilities and components
- `views/bibles/`: Bible.com specific selectors and mappings
- `test/`: Unit and integration tests
- `docs/`: Documentation; `docs/screens/` has the GIFs for the README, the images for the Chrome Web Store (`store/`) and the store description (`Store Listing.md`); `docs/demo/` has the YouTube video
- `scripts/demo/`: generates those images, the GIFs and the YouTube video (`npm run demo`)

### Important Files

- `manifest.json`: Extension configuration and permissions
- `views/main/runtime-messages.js`: Communication layer between windows
- `views/main/index.js`: Main content script entry point
- `views/background.js`: Background service worker
- `views/bibles/bible.com/selectors.js`: DOM selectors for bible.com
- `views/common/utilities.js`: Shared utility functions

## Development Guidelines

### Code Style & Patterns

- **Vanilla JavaScript**: No frameworks, use native DOM APIs
- **Modular Components**: Each action/feature is a separate module
- **ES6+ Features**: Use modern JavaScript (async/await, arrow functions, etc.)
- **CSS Custom Properties**: For theming and user customization
- **Chrome Extensions APIs**: Storage, tabs, windows, runtime messaging

### Common Patterns

```javascript
// DOM selection utility
function $(selector, parent = document) {
  return parent.querySelector(selector);
}

// Async messaging
async function projectText(text, markdown = false, index) {
  return chrome.runtime.sendMessage({
    action: "updateText",
    payload: { text, markdown, index }
  });
}

// Event handling with debouncing
const debouncedHandler = debounce(async win => {
  // Handle window changes
}, 500);
```

### File Organization

- Each UI action has its own file in `views/main/actions/`
- Bible-specific logic in `views/bibles/bible.com/`
- Shared utilities in `views/common/`
- CSS follows BEM-like conventions with component-specific files

## Technical Constraints

### Chrome Extension Limitations

- **Manifest V3**: Service worker instead of background pages
- **Content Security Policy**: No inline scripts, use external files
- **Host Permissions**: Limited to bible.com domains
- **Storage**: `chrome.storage.sync` for user preferences (all computers of the account), `chrome.storage.local` for what depends on this computer (window positions, display settings, screen names), `chrome.storage.session` for what is valid only until Chrome closes (ids of the open windows). All keys are listed in `docs/storage.md`: **update it whenever a stored key is added, removed or moved** (any storage, `localStorage` and `IndexedDB` included)

### Bible.com Integration

- **DOM Selectors**: Match the CSS-module suffix, never the prefix (e.g., `[class*="_verse"]`) — bible.com class names carry a build hash that changes on every deploy, in two formats (`ChapterContent-module__cat7xG__verse` and, in parallel view, `cat7xG_verse`); a single `_` matches both
- **Runtime fallback**: `views/bibles/bible.com/selector-fallback.js` re-detects the verse markup (by `data-usfm`, else by the verse numbers 1, 2, 3…) when the verse selectors stop matching after a bible.com deploy — a temporary backup, the selectors must still be fixed
- **Dynamic Content**: Handle async content loading with `waitElement()`
- **Multiple Versions**: Support parallel translations and language mappings
- **Validating selectors**: `npm run capture-pages` saves bible.com pages (headless Chrome, book picker included) into `test/integration/bible.com.content/` (gitignored, and kept out of `views/` so `npm run zip` can't ship them); `npm run check-selectors` runs the selectors against them. See the `update-selectors` skill.

## User Interface Components

### Action Buttons

- **Project All** (💬): Toggle projection display
- **Settings** (🛠): Open settings window
- **Help** (❔): Show usage instructions
- **Pin Verses** (📌): Manage saved references

### Projection Features

- **Keyboard Navigation**: Up / Down arrows for verse navigation
- **Multi-select**: Ctrl+Click, Shift+Click for ranges
- **Fullscreen**: F11 for projection mode
- **Blank Screen**: ESC to hide content

### Shortcuts

Users rely on these: **don't change what an existing shortcut (or a simple click) does**. When one is added or changed, update this table, `views/common/help-content.js` (Help ❔ and popup) and `README.md`. On Mac, `CTRL` is `⌘`.

| Where                       | Shortcut                             | Action                                                                           |
| --------------------------- | ------------------------------------ | -------------------------------------------------------------------------------- |
| Verse number                | `Click`                              | project only this verse                                                          |
| Verse number                | `CTRL + Click`                       | add / remove the verse from the selection                                        |
| Verse number                | `Shift + Click`                      | select all verses between the last selection and this one                        |
| Verse number, pin           | `ALT + Click`                        | project and bring the projection window to front                                 |
| bible.com, projector        | `Up` / `Down`                        | previous / next verse (`Left` / `Right` belong to bible.com: change the chapter) |
| bible.com, projector        | `ESC`                                | blank screen (deselect all verses)                                               |
| Projector                   | `F11` (Mac `⌃⌘F`)                    | fullscreen                                                                       |
| Projector                   | `Tab`                                | show the bottom bar, with the **Change Reference** input                         |
| Pin 📌                      | `Click`                              | open the chapter and project **only the first verse** of the reference           |
| Pin 📌                      | `Shift + Click` / `CTRL + Click`     | project the **entire** reference (`Mat 6:7-13`)                                  |
| Pin 📌                      | right click                          | menu with more actions (copy, remove, save to json)                              |
| Add Ref's                   | `Enter`                              | add the references (separated by `,` or `;`)                                     |
| Add Ref's                   | `Enter`, then `Enter`                | project the first verse of the added reference                                   |
| Add Ref's, Change Reference | `Shift + Enter`                      | add and project the **entire** reference                                         |
| Add Ref's                   | `16`, `2-4` / `2:4`, `2 4` + `Enter` | verses of the current chapter / chapter and verse of the current book            |
| Add Ref's                   | paste a list                         | new lines, roman numbers, bullets are formatted in the input, `Enter` adds them  |
| Live Text 💬                | `CTRL + Enter`                       | project the text                                                                 |
| Live Text 💬                | `CTRL + B` / `I` / `U`               | bold / italic / underline                                                        |
| Live Text 💬                | `Tab` / `Shift + Tab`                | indent / outdent                                                                 |
| Live Text 💬                | `[ ]`, `[x]`, `#`, `-`, `1.` + space | checklist, heading, bullet list, numbered list                                   |

To project a long passage in blocks: open the chapter, type `1-4` + `Shift + Enter`, then `5-8` + `Shift + Enter`.

### References and languages

- **References stay in the user's language**, short or long as they were typed (`Ioan`, `Mat`, `1 Împ`): never convert them to English or to a standard abbreviation
- **Book names come from `booksCacheObj`** (books of the opened version, loaded from bible.com; fields: `BibleBook` typedef in `views/bibles/bible.com/common.js`). Don't add lists of books or abbreviations to maintain per language
- **Matching** (`findByBookName`): start of the name first, then anywhere in the name
- **Book numbers** differ by version (`2 Kings` NIV, `II Kings` NKJV, `2. Könige` German): `adaptBookNumber` writes them as in the opened version
- Pins keep the language-independent USFM `key`, so they are translated when the bible.com version changes

### Settings System

- **Slide Master**: Multiple layout configurations
- **Background Images**: Upload and manage custom backgrounds
- **Typography**: Font size, color, shadow customization
- **Clock Display**: Configurable time display

## Testing Approach

### Test Structure

- `test/unit/`: Unit tests for individual functions
- `test/unit/projector/font-size.test.ts`: font size, rows and used height of short / medium / long verses and Live Text, on standard screens and several `Max Font Size` values. jsdom has no layout, so it is simulated in `layout.ts` (Arial widths, sizes from `views/projector/tab.css`): when the text styles from `tab.css` change, update it too
- `test/integration/`: End-to-end extension testing
- `npm run test-integration`: runs **all** the integration tests, one after another — every `test/integration/*.mjs`, so a new one is included automatically (it must exit non-zero when it fails); `-- pin` runs only the files with `pin` in the name
- `npm run test-window-positions` (`test/integration/window-positions.mjs`): Save / Restore positions of the projection windows on the real screens — loads the extension in a temporary Chrome profile over the DevTools protocol, needs 2+ connected screens, moves windows for ~2 min (not run by `npm test`)
- `npm run test-integration -- display-profiles` (`test/integration/display-profiles.mjs`): Displays page, popup and profiles, with simulated screens (one real screen is enough). `SCREENSHOTS=/folder` saves images of the pages. New integration tests can start from `test/integration/helpers/chrome.mjs`
- `npm run test-pins` (`test/integration/pin-references.mjs`): pins translated when the version changes (ro, en NIV / NKJV, uk, ru), paste in Add Ref's, click / Shift + Click — real extension in a temporary Chrome profile, on a minimal bible.com page, book names live from the bible.com API. `SLOW=1` to follow it on the screen (not run by `npm test`)
- `npm run test-integration -- slide-images` (`test/integration/slide-images.mjs`): background images of the slides — export menu, import on another computer with the same account, images uploaded before 2.26.0; run it after changing `views/settings/` (not run by `npm test`)
- `npm run test-integration -- external-api` (`test/integration/external-api.mjs`): external API (`docs/external-api.md`) — a small temporary extension sends messages to the real one; run it after changing the external actions or the `verse` / `windows` messages (needs internet, not run by `npm test`)
- `npm run update-test-books`: refresh `test/unit/bible/version/bookCacheObj.{ro,en,en-NKJV,uk,ru}.json` (real book names, used only by unit tests)
- **PR checks** (`.github/workflows/pr.yml`): every pull request runs `npm run format:check` and `npm test` and posts the result as one comment on the PR; run `npm run format` before pushing
- **Mock Objects**: Chrome APIs mocked for testing
- **Bible Mappings**: Translation accuracy tests

### Key Test Areas

- Bible verse mapping between translations
- Chrome runtime message handling
- Storage synchronization
- DOM selector reliability

## Common Development Tasks

### Adding New Features

1. Create component file in appropriate `views/` subdirectory
2. Add to manifest.json if new permissions needed
3. Update `views/main/index.js` for content script integration
4. Add corresponding tests

### Bible.com Updates

1. Update selectors in `views/bibles/bible.com/selectors.js`
2. Test across different Bible versions/languages
3. Update mappings in `views/common/bible-mappings.js`

### UI Enhancements

1. Add CSS to component-specific files
2. Update `views/common/common.css` for shared styles
3. Use CSS custom properties for user customization
4. Ensure responsive design for projection windows

## Browser Compatibility

### Target Browser

- **Primary**: Google Chrome (latest stable)
- **Extension Store**: Chrome Web Store distribution
- **APIs**: Chrome Extension APIs (not WebExtensions standard)

### Key Dependencies

- Chrome Storage API for settings persistence
- Chrome Tabs/Windows API for projection management
- Chrome Runtime messaging for inter-window communication

## Build & Deployment

### Development Setup

```bash
npm install
# Load unpacked extension in Chrome developer mode
```

### Images, GIFs and video

`npm run demo` regenerates them with the real extension, after a visible UI change (`-- images`, `gifs`, `video` or a scene name for only a part). Scenes are defined in `scripts/demo/scenes.mjs`, details in `docs/screens/README.md`. Never edit the generated files by hand.

### Production Build

```bash
npm run deploy
# Creates build/{extension-name}-{version}.zip for Chrome Web Store
```

### Version Management

- Version synced between `package.json`, `package-lock.json` and `manifest.json`
- `package-lock.json` is committed: commit it together with any dependency change (CI installs with `npm ci`)
- Release notes maintained in `release-notes.md`
- Automated version bumping with `scripts/sync-version.js`

## Questions & Clarifications

When working on this codebase, prefer:

- Simple, readable JavaScript over complex abstractions
- Component-based organization over monolithic files
- Chrome Extension best practices for security and performance
- Accessibility considerations for church/presentation use
- Cross-translation Bible accuracy and mapping reliability

For any Chrome Extension API questions, window management, or Bible.com integration challenges, please ask for specific guidance based on the existing patterns in this codebase.
