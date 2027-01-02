# Chrome extension to for Bible.com

![icon](views/icons/icon-48.png)

This extension will help you **project Bible verses in your Church**,
You decide which version to display and also can project parallel versions
or in **2 different languages**.

## ⚙ Install Plugin

- [x] ✔ Install Chrome plugin from **Chrome web store** [Project verses from bible.com](https://chrome.google.com/webstore/detail/project-verses-from-bible/fklnkmnlobkpoiifnbnemdpamheoanpj)
- [x] visit [https://bible.com/bible](https://bible.com/bible)
  - [x] new actions (💬, 🛠, ❔, 📌) should be visible in top/left corner
- [ ] 📌 **Pin** extension to see it after search bar for fast access
  - [ ] ![icon](views/icons/icon-16.png) Click on **Extension** icon

## Table of Contents

<!-- START doctoc generated TOC please keep comment here to allow auto update -->
<!-- DON'T EDIT THIS SECTION, INSTEAD RE-RUN doctoc TO UPDATE -->

- [⚙ Install Plugin](#-install-plugin)
- [💠 Features & Usage](#-features--usage)
- [📈 Release Notes](#-release-notes)
- [🎞 Results](#-results)
- [👋 Support my Work](#-support-my-work)
- [💠 Advanced Features](#-advanced-features)
- [🔌 External API (for other extensions)](#-external-api-for-other-extensions)
- [⚙ Setup Plugin as Developer](#-setup-plugin-as-developer)
- [▶ Build procedure](#-build-procedure)
- [📋 Developers TODOs (items to improve)](#-developers-todos-items-to-improve)
- [🎫 QR Code](#-qr-code)

<!-- END doctoc generated TOC please keep comment here to allow auto update -->

## 💠 Features & Usage

- [x] 🔤 **Project selected verses** (+/- parallel text)
  - [x] 🔎 `Search` Book and Chapter
  - [x] `Click` on verse number to **display** it on projector
  - [x] `Up / Down` arrows to navigate to **previous/next** verses
  - [x] `CTRL + Click` to **add verse** to selection (multi select)
  - [x] `Shift + Click` to multi select between last selection
  - [x] `ALT + Click` on verse number or Pinned reference, to force project window to be on top (in case is not visible)
  - [x] `ESC` to show **blank page** (hide all selected verses)
  - [x] `F11` to enter/exit **fullscreen** projector window (first focus it)
- [x] 💬 **Project "live text"** (fast and simple slide)
  - [x] input any text to be projected, **formatted** from the toolbar or while typing (`#`, `-`, `1.`, `[ ]` + space)
  - [x] `CTRL + Enter` to project live text (inside title or textarea)
  - [x] `iframe: https://...` (as the only text) to project an **external web page** (full size) - see [updateFrame](#updateframe--project-an-external-web-page) for security notes
    - [x] or paste the whole `<iframe ...>` **embed code** - only its `src` url is used
    - [x] with **Live** updates on, the page is loaded only on `CTRL + Enter` / submit (not while typing the url)
  - [ ] Select any text from page and allow it to be projected
- [x] 📌 **List/Pin some references** (verses)
  - [x] Store references for future selection and project them faster
  - [x] `Enter` to add references (`,` or `;` as separator) in **Pin verses 🔍** input
  - [x] `Enter + Enter` to project added reference
  - [x] `Shift + Enter` to add and project full reference (Mat 6:7-13)
  - [x] `ALT + Click` on Reference - force project (on top)
  - [x] `Shift + Click` or `CTRL + Click` project all verses from pin (Mat 6:7-13)
  - [x] **Paste a list** of references (one per line, `,` or `;`) - it is formatted in the input, then `Enter` to add them
  - [x] 📝 **Edit All** to Copy/Paste/Edit multiple references
  - [x] ➕ will pin current Reference if search input is empty
  - [x] 'Search pin': `16`, `2-4`, `2:4`, `2 4`, `+Enter` - pin current chapter or verses
  - [x] ↕ **drag & drop** to reorder verses
  - [x] 🖱 **Context menu** (right click) for more actions inside pin list
    - [x] 📄 **Copy** selected verse to clipboard
    - [x] 📄 **Copy** all pin verses to clipboard
    - [x] ✖ Clear all
  - [x] **Change Reference 🔍** from Projector tab - works same as **Add Ref's 🔍**
    - [x] `Tab` inside projector tab to see bottom dock-bar
    - [x] 🖱 move mouse at the bottom edge of projector tab
    - [x] Type any reference and use same shortcuts to project it (`Enter` or `Shift + Enter` for multiple verses)
- [x] 2️⃣ open **Multiple chrome tabs** with different chapters
  - [x] all windows will project to the same projector page
  - [x] projector page will close only when all tabs from bible.com are closed
- [x] 🛠 **User Settings** (top-left actions)
  - [x] Toggle 1️⃣ primary OR 2️⃣ parallel verses to be projected
  - [x] Adjust css variables (spacing, colors)
  - [x] remember last windows position (projector & settings)
  - [x] ☽ **Dark mode** — follows bible.com's own Appearance setting (Light / Dark / System)

## 📈 Release Notes

Check [release-notes.md](release-notes.md) changelog

💚 Love this extension? Share [feedback](https://chromewebstore.google.com/detail/project-verses-from-bible/fklnkmnlobkpoiifnbnemdpamheoanpj) and help us make it even better!

## 🎞 Results

🎬 **Watch the demo** (1 min): [youtu.be/DynE062cK5s](https://youtu.be/DynE062cK5s)

**🔤 Project verses** — click, arrows, multi select

![Click on verse numbers and use the arrows to project verses](docs/screens/verses.gif)

**📌 Pin verses** — prepare the references, project them fast

![Add a reference to the pinned list and project it](docs/screens/pins.gif)

**2️⃣ Parallel** — two languages, different on each screen

![Parallel verses in two projection windows](docs/screens/parallel.gif)

**💬 Live Text** — project any formatted text

![Write a formatted text and project it](docs/screens/live-text.gif)

**🖥 Displays** — arrange the windows on your screens, save profiles

![Move a projection window on the map of the screens and save a profile](docs/screens/displays.gif)

**🛠 Settings** — Slide Master

![Slide Master settings and the projected slide](docs/screens/store/settings.jpg)

## 👋 Support my Work

A simple way to **support my work** & to **improve** your programming skills is to buy **My course on Udemy**.
(Or you can **Gift this course** to someone that will benefit from it).

- [x] ‍💻 [Become a WEB Developer from Scratch, step by step Guide](https://nmatei.github.io/web) - by [Nicolae Matei](https://nmatei.github.io/)

Or **support development** of this extension directly:

- [x] ☕ [Buy me a coffee](https://www.buymeacoffee.com/nmatei)
- [x] 💳 [PayPal](https://paypal.me/mateinick)
- [x] ❤️ [GitHub Sponsors](https://github.com/sponsors/nmatei)

## 💠 Advanced Features

- [x] **Slide master** - allow **Multiple layouts** (easy switch between them)
  - [x] 🕒 **Clock** position (or hide)
  - [x] Upload multiple **background images** and allow to easy switch them
  - [x] Background Opacity (make image lighter or darker)
  - [x] **Export** / **Import** slides — on another computer with the same Chrome account the slides are synchronized, but **not the images**: use **Export Images only**, then **Import** them there
    - **Export All** - slides and images (eg. for another account)
    - **Export Images only** - only the background images
    - **Export Settings only** - slides without images (small file)
- [x] Allow other extensions to send data to be projected
  - [x] via `Chrome Runtime Messages` (chrome.runtime.sendMessage)
  - [x] example how to project songs on this extension: [github.com/unu-unu-ro/norless-improvements-extension](https://github.com/unu-unu-ro/norless-improvements-extension)
  - [x] project text/Markdown (`updateText`) or a full size **external web page** (`updateFrame`)
  - [x] get the text of a Bible reference (`getVerses`) or project it (`projectVerses`)
  - [x] choose the windows (`index`, `indexes`) and get their names, icons and state (`getWindows`)
  - [x] hear the verses projected from bible.com (`chrome.runtime.connect`, `verse` messages)
  - [x] see [🔌 External API](docs/external-api.md)

## 🔌 External API (for other extensions)

Other Chrome extensions (eg. song projection apps) can **project text**, **web pages** or **Bible references**
in the projection windows, and **hear the verses** projected from bible.com — with
[`chrome.runtime.sendMessage`](https://developer.chrome.com/docs/extensions/develop/concepts/messaging#external).

```js
const PROJECTOR_ID = "fklnkmnlobkpoiifnbnemdpamheoanpj";

await chrome.runtime.sendMessage(PROJECTOR_ID, {
  action: "updateText",
  payload: {
    text: "# Amazing Grace\n\nAmazing grace! How sweet the sound",
    markdown: true
  }
});
```

Available actions: `help`, `updateText`, `updateFrame`, `getVerses`, `projectVerses`, `getWindows` and the `verse` / `windows` messages.

📖 All the details (payloads, responses, status codes, security): **[docs/external-api.md](docs/external-api.md)**

💾 What the extension saves and where: **[docs/storage.md](docs/storage.md)**

## ⚙ Setup Plugin as Developer

If you want to try the latest versions before they are released, or to change code as you wish, try to install it as Developer

- [x] **Download/Clone** this repository
  - [x] `< > Code` (green button) then `Download ZIP`
    - [x] unzip it and you will have `chrome-bible-utilities` folder
  - [x] or `git clone https://github.com/nmatei/chrome-bible-utilities.git`
    - [x] to update use `git pull`
- [x] _(optional)_ If you have **Slide Master** configured in the production extension, preserve your settings:
  - [x] Open 🛠 **Settings** in the production extension
  - [x] Go to **Slide Master** and click **Export** / **Export All** to save your slides configuration and images
- [x] Open [chrome://extensions/](chrome://extensions/)
  - [x] **Disable** the production extension
  - [x] Activate `Developer mode`
- [x] **Load unpacked** Extension
- [x] Select `chrome-bible-utilities` folder (from unzipped or cloned repo)
  - [x] _(optional)_ If you exported slides earlier: open 🛠 **Settings**, go to **Slide Master** and click **Import** to restore your slides configuration
- [x] Visit [https://bible.com/bible](https://bible.com/bible) and enjoy the latest version!

> **Note:** Once the fix you needed is officially released on the Chrome Web Store, don't forget to:
>
> - **Disable** the dev extension in [chrome://extensions/](chrome://extensions/)
> - **Re-enable** the production extension to benefit from latest stable releases
> - Turn off `Developer mode` in [chrome://extensions/](chrome://extensions/) — it is only needed when running unpacked extensions or actively developing

## ▶ Build procedure

- make sure all files are commited and pushed
- `npm install`
- `npm run deploy`
- under /build folder you will find latest zip file
- upload it to [chrome web store](https://chrome.google.com/webstore/developer/dashboard)

## 📋 Developers TODOs (items to improve)

- [ ] document PR procedure - limit to small, focused changes with clear descriptions so I can review them efficiently.
  - [ ] auto check in github for PRs and issues (run tests, prettier check and report status)
- [ ] Multi slides to project content (same as live text but with multiple slides)
  - [ ] Add/Edit/Remove slides
- [ ] 🔳 Generate a **QR code on the main projector screen** from live text (eg. project a link or verse reference as a scannable QR)
- [ ] Check if verses are not in sync
  - [x] Available Language mappings and version
    - [x] Russian (НРП/СИНОД/SYNO/CARS/CARS-A)
    - [x] Ukrainian (UBIO)
      - [ ] Check `[RO] Ioel` mapping for Ukrainian (UBIO) - is it correct? (ex. Ioel 3:10 => Іоіл ?)
  - [ ] Review Translations and create other [mappings](views/common/bible-mappings.js)
    - [ ] Especially for 🟨🟦 Ukrainian & ⬜🟦🟥 Russian
    - [x] 🙏 [mappings tests](test/bible-mappings.test.ts)
    - [x] 🙏 need some external help here (if you find issues please create a [tiket](../../issues) with link you've seen)
- [ ] 🛠 **User Settings**
  - [ ] Allow video as background image...
  - [ ] Allow to easy select font family from drop down (or add your own)
  - [ ] Add config for body / verses text shadow.
  - [ ] Allow display inline/block for main screen
  - [ ] Empty Text display (ex. Church name, verse, motto, etc.)
    - [ ] Customize size & color
- [ ] Add WebHooks configs (ex. to publish to wireless monitors)
  - [ ] create integration app that can be installed
- [ ] i18n
- [ ] cleanup chars when add ref from copy/paste
  - [ ] ‭‭Filipeni‬
- [ ] use TypeScript and a build system?
  - [ ] https://medium.com/@tharshita13/creating-a-chrome-extension-with-react-a-step-by-step-guide-47fe9bab24a1
- [ ] when Books are not loaded even after second try, seems that clicking on 'next' chapter will load them - need to investigate more and find a better solution
- [ ] see if there is a new version of https://nodejs.bible.com/api/bible/chapter/3.1 and update the code to use it (if is better than current one)
- [ ] 🧹 **After ~March 2027** (2-3 months after `2.25.0` is released): automatically remove from `chrome.storage.sync` the old keys moved to `chrome.storage.local` — see [docs/storage.md](docs/storage.md#moving-a-key)
  - [ ] keys: `displaySettings`, `projectorWindow`, `projectorWindow2`, `settingsWindow`, `savedWindowPositions` (`displaySettings` and `savedWindowPositions` also from `local`, see `migrateDisplays`)
  - [ ] first copy the ones missing in `local` (`copySyncedData` in [views/background.js](views/background.js)), remove them from `sync` only after the copy succeeded: some users may update directly from an older version
  - [ ] a removal reaches all computers with the same account: one that was not updated until then starts with the default positions and display settings

### 🐛 Known bugs

-

## 🎫 QR Code

[bit.ly/project-bible](https://bit.ly/project-bible)

![bit.ly_project-bible](docs/screens/bit.ly_project-bible.jpg)
