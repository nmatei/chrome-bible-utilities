// What is shown in the GIFs, in the video and in the images. Every scene starts from a clean browser (see reset).
// setup: prepares the pages, not recorded. play: recorded with recorder.mjs

const KJV_JOHN_3 = "https://www.bible.com/bible/1/JHN.3.KJV";
// see readSavedPage in browser.mjs
const PARALLEL_PAGE = { url: "https://www.bible.com/bible/191/PSA.1.VDC?parallel=1", saved: "auto - PSA.1 - parallel" };

const PRIMARY = 2;
const BOTH = 3;

const verse = number => `[data-usfm="JHN.3.${number}"] [class*="_label"]`;
const psalmVerse = number => `[data-usfm="PSA.1.${number}"] [class*="_label"]`;
const pin = text => `return $$('#pinned-verses-list a[data-key="open"]').find(a => a.innerText.trim() === "${text}")`;

const scrollToVerse = (browser, number, top = 230) =>
  browser.inBible(`
    const el = document.querySelector('${verse(number)}');
    scrollTo({ top: el.getBoundingClientRect().top + scrollY - ${top}, behavior: "instant" });
  `);

export const SCENES = [
  {
    name: "verses",
    url: "bible.com/bible/1/JHN.3.KJV",
    async setup(browser) {
      await browser.reset({ windows: [{ index: 1, display: PRIMARY, slide: "night" }], open: { verses: 0 } });
      await browser.openBible(KJV_JOHN_3);
      await browser.openProjector(1);
      await scrollToVerse(browser, 16);
    },
    async play(r) {
      await r.show("bible", "projector1");
      r.caption("Click a verse number to project it");
      r.hold(900);
      await r.click("bible", verse(16), { hold: 1900 });
      r.caption("Arrow keys: next / previous verse");
      await r.key("bible", "ArrowDown", { keys: "↓", settle: 1000, hold: 1500 });
      await r.key("bible", "ArrowUp", { keys: "↑", settle: 1000, hold: 900 });
      r.caption("Select more verses");
      await r.click("bible", verse(17), { modifier: "ctrl", keys: "Ctrl + Click", hold: 2100 });
      r.caption("Esc: blank screen");
      await r.key("bible", "Escape", { keys: "Esc", hold: 1300 });
    }
  },
  {
    name: "pins",
    url: "bible.com/bible/1/JHN.3.KJV",
    async setup(browser) {
      await browser.reset({
        windows: [{ index: 1, display: PRIMARY, slide: "paper" }],
        pins: ["Mat 5:3-9", "Rom 8:28", "Heb 11:1"],
        open: { verses: 1 }
      });
      await browser.openBible(KJV_JOHN_3);
      await browser.openProjector(1);
      // under the list of pins
      await scrollToVerse(browser, 16, 440);
    },
    async play(r, browser) {
      await r.show("bible", "projector1");
      r.caption("Pin the references before the service");
      r.hold(900);
      await r.click("bible", "#pin-add-verse", { hold: 300 });
      await r.type("bible", "John 3:16-17");
      await r.key("bible", "Enter", { hold: 1000 });
      r.caption("Enter again: project the first verse");
      await r.key("bible", "Enter", { settle: 1500, hold: 1700 });
      r.caption("Shift + Click: project the entire reference");
      await browser.inBible(`(() => { ${pin("John 3:16-17")} })().id = "demo-pin";`);
      await r.click("bible", "#demo-pin", { modifier: "shift", keys: "Shift + Click", settle: 1800, hold: 2200 });
      r.still("primary");
    }
  },
  {
    name: "parallel",
    url: PARALLEL_PAGE.url.replace("https://www.", ""),
    async setup(browser) {
      await browser.reset({
        windows: [
          { index: 1, display: BOTH, slide: "night" },
          { index: 2, display: PRIMARY, slide: "paper" }
        ],
        open: { verses: 0 }
      });
      await browser.openBible(PARALLEL_PAGE.url, PARALLEL_PAGE);
      await browser.openProjector(1);
      await browser.openProjector(2);
    },
    async play(r) {
      await r.show("bible", "projector1", "projector2");
      r.caption("Two languages, different on each screen");
      r.hold(900);
      await r.click("bible", psalmVerse(1), { settle: 1000, hold: 2200 });
      await r.key("bible", "ArrowDown", { keys: "↓", settle: 1200, hold: 2000 });
      await r.key("bible", "ArrowDown", { keys: "↓", settle: 1200, hold: 2200 });
      r.still("parallel");
    }
  },
  {
    name: "live-text",
    url: "bible.com/bible/1/JHN.3.KJV",
    async setup(browser) {
      await browser.reset({ windows: [{ index: 1, display: PRIMARY, slide: "dawn" }] });
      await browser.openBible(KJV_JOHN_3);
      await browser.openProjector(1);
    },
    async play(r) {
      await r.show("bible", "projector1");
      r.caption("Live Text: announcements, notes, lyrics");
      r.hold(700);
      await r.click("bible", '#project-actions [data-key="live-text"]', { hold: 400 });
      await r.click("bible", "#liveTextTitle", { hold: 200 });
      await r.type("bible", "Welcome!", { hold: 200 });
      await r.click("bible", "#liveTextRich", { hold: 200 });
      r.caption("Format while typing, no Markdown needed");
      await r.click("bible", '#live-text-toolbar [data-action="bold"]', { hold: 200, settle: 200 });
      await r.type("bible", "This week", { hold: 200 });
      await r.click("bible", '#live-text-toolbar [data-action="bold"]', { hold: 200, settle: 200 });
      await r.key("bible", "Enter", { keys: "", settle: 150, hold: 100 });
      await r.type("bible", "- Prayer: Wednesday, 7 PM", { every: 3, speed: 50, hold: 100 });
      await r.key("bible", "Enter", { keys: "", settle: 150, hold: 100 });
      await r.type("bible", "Youth night: Friday", { every: 3, speed: 50, hold: 100 });
      await r.key("bible", "Enter", { keys: "", settle: 150, hold: 100 });
      await r.type("bible", "Picnic: Sunday", { every: 3, speed: 50, hold: 300 });
      r.caption("Ctrl + Enter: project it");
      await r.key("bible", "Enter", { modifier: "ctrl", keys: "Ctrl + Enter", settle: 900, hold: 2600 });
      r.still("live-text");
    }
  },
  {
    name: "displays",
    url: "",
    titles: { projector1: "Bible - Projector", projector2: "Bible - Stage" },
    async setup(browser) {
      await browser.reset({
        windows: [
          { index: 1, name: "Projector", display: PRIMARY, slide: "night" },
          { index: 2, name: "Stage", icon: "tv", display: PRIMARY, slide: "black" }
        ]
      });
      await browser.openBible(KJV_JOHN_3);
      await browser.inWorker(`
        const [laptop, church] = (await chrome.system.display.getInfo()).map(({ bounds }) => bounds);
        const place = (area, x, y, size) => ({
          state: "normal",
          left: Math.round(area.left + area.width * x),
          top: Math.round(area.top + area.height * y),
          width: Math.round(area.width * size),
          height: Math.round(area.height * size)
        });
        await openProjector(1);
        await openProjector(2);
        await setWindowPosition({ index: 1, bounds: place(laptop, 0.06, 0.16, 0.5) });
        await setWindowPosition({ index: 2, bounds: place(laptop, 0.46, 0.44, 0.45) });
        await saveProfile({ name: "Home" });
      `);
      await browser.openProjector(1);
      await browser.openProjector(2);
      await browser.inBible(`document.querySelector('${verse(16)}').click();`);
      await browser.openExtensionPage("displays", "displays/displays.html");
    },
    async play(r, browser) {
      await r.show("displays", "projector1", "projector2");
      r.caption("Arrange the windows on a map of your screens");
      r.hold(1300);
      const point = await browser.inPane(
        "displays",
        `const { left, top, width, height } = $$(".map-screen")[1].getBoundingClientRect();
        return { x: left + width * 0.5, y: top + height * 0.55 };`
      );
      await r.drag("displays", '.map-window[data-index="1"]', point, { hold: 1500 });
      r.caption("Save a profile for each place");
      await browser.inPane("displays", `window.savePromise = saveAsNewProfile(); return true;`);
      await r.refresh(500);
      await r.type("displays", "Church", { hold: 300 });
      await r.click("displays", "#custom-prompt button[type=submit]", { settle: 1200, hold: 2200 });
      r.still("displays");
    }
  },
  {
    name: "settings",
    url: "",
    async setup(browser) {
      await browser.reset({ windows: [{ index: 1, display: PRIMARY, slide: "night" }] });
      await browser.openBible(KJV_JOHN_3);
      await browser.openProjector(1);
      await browser.inBible(`document.querySelector('${verse(16)}').click();`);
      await browser.openExtensionPage("settings", "settings/options.html");
    },
    async play(r) {
      await r.show("settings", "projector1");
      r.caption("Your colors, fonts and backgrounds");
      r.hold(900);
      for (const index of [3, 2]) {
        await r.click("settings", `#slides-master-list .background-preview:nth-child(${index})`, { hold: 1900 });
      }
      r.still("settings");
    }
  }
];

const ICON = new URL("../../views/icons/icon-128.png", import.meta.url).href;
const icon = `<img class="icon" src="${ICON}" alt="">`;

export const INTRO = `<div class="card">${icon}
  <h1>Project Bible verses</h1><p>from <strong>bible.com</strong> to your church screen</p></div>`;
export const OUTRO = `<div class="card">${icon}
  <h1>Free Chrome extension</h1><p>Project verses from bible.com</p><p><strong>bit.ly/project-bible</strong></p></div>`;

const store = { width: 1280, height: 800 };

/** scene, still: what was kept with recorder.still() */
export const IMAGES = [
  { name: "primary", scene: "pins", ...store, caption: "Click a verse, project it" },
  { name: "parallel", scene: "parallel", ...store, caption: "Two languages, up to 5 windows" },
  { name: "live-text", scene: "live-text", ...store, caption: "Live Text: announcements, notes, lyrics" },
  { name: "displays", scene: "displays", ...store, caption: "Every window on the right screen" },
  { name: "settings", scene: "settings", ...store, caption: "Your colors, fonts and backgrounds" },
  {
    name: "parallel-small",
    scene: "parallel",
    still: "parallel",
    width: 440,
    height: 280,
    overlap: 0.62,
    only: ["bible", "projector1"]
  },
  {
    name: "marquee",
    scene: "parallel",
    still: "parallel",
    width: 1400,
    height: 560,
    only: ["bible", "projector1"],
    left: 0.4,
    overlap: 0.56,
    card: `<div class="promo">${icon}<h1>Project Bible verses</h1>
      <p>From bible.com to your church screen, in one or two languages</p></div>`
  }
];
