#!/usr/bin/env node
/**
 * Integration test for the external API (docs/external-api.md): a small extension sends messages to the real one.
 *
 *   npm run test-integration -- external-api
 *
 * The bible.com pages are minimal ones served by this test, the books and the verses are loaded live
 * from the bible.com API (needs internet). The external pages come from a local server that counts the requests.
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { sleep, startChrome } from "./helpers/chrome.mjs";

const failures = [];
const BOOKS = { JHN: "Ioan", GEN: "Geneza" };

const chapterPage = url => {
  const [, book, chapter] = url.match(/\/([A-Z0-9]{3})\.(\d+)/) || [null, "JHN", "3"];
  const verses = Array.from(
    { length: 31 },
    (_, i) => `<span class="test_verse" data-usfm="${book}.${chapter}.${i + 1}"><span class="test_label">${i + 1}</span>
      <span class="test_content">${book} ${chapter} verse ${i + 1}.</span></span>`
  );
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Test page</title></head><body>
    <div class="test_bible-reader"><div class="test_reader"><h1>${BOOKS[book]} ${chapter}</h1>
    <div class="test_chapter">${verses.join("\n")}</div></div></div></body></html>`;
};

async function main({ origin, listeners, send, evaluate, attach, waitTarget }, senderDir, server) {
  const check = async (name, read, expected, timeout = 15000) => {
    const end = Date.now() + timeout;
    let value = await read();
    while (JSON.stringify(value) !== JSON.stringify(expected) && Date.now() < end) {
      await sleep(200);
      value = await read();
    }
    const ok = JSON.stringify(value) === JSON.stringify(expected);
    console.log(`${ok ? "PASS" : "FAIL"} - ${name}`);
    if (!ok) {
      console.log(`       expected: ${JSON.stringify(expected)}\n       received: ${JSON.stringify(value)}`);
      failures.push(name);
    }
  };

  const extensionId = new URL(origin).host;
  const worker = await attach(
    (await waitTarget(t => t.type === "service_worker" && t.url.startsWith(origin))).targetId
  );
  const inWorker = expression => evaluate(expression, worker);

  // ----- the other extension -----
  const { id: senderId } = await send("Extensions.loadUnpacked", { path: senderDir });
  const sender = await attach(
    (await waitTarget(t => t.type === "service_worker" && t.url.includes(senderId))).targetId
  );
  const inSender = expression => evaluate(expression, sender);
  const request = (action, payload) =>
    inSender(`return chrome.runtime.sendMessage("${extensionId}", ${JSON.stringify({ action, payload })});`);
  const status = async (action, payload) => (await request(action, payload))?.status;
  const received = action => inSender(`return received.filter(m => m.action === "${action}").map(m => m.payload);`);
  const forget = () => inSender(`received.length = 0;`);

  // ----- windows 1, 2, 3 enabled, 4 disabled -----
  await inWorker(`
    await chrome.storage.local.set({ displayWindows: [
      { index: 1, name: "Projector", icon: "projector", display: 2 },
      { index: 2, icon: "tv", display: 2 },
      { index: 3, name: "Stream", icon: "stream", display: 2 },
      { index: 4, display: 0 }
    ] });
  `);

  console.log("\n# getWindows\n");
  const countTabs = () => inWorker(`return (await chrome.tabs.query({})).length;`);
  const tabsBefore = await countTabs();
  await check("the defined windows", () => request("getWindows"), {
    status: 200,
    windows: [
      { index: 1, name: "Projector", icon: "projector", enabled: true, open: false },
      { index: 2, name: "Window 2", icon: "tv", enabled: true, open: false },
      { index: 3, name: "Stream", icon: "stream", enabled: true, open: false },
      { index: 4, name: "Window 4", icon: "projector", enabled: false, open: false }
    ]
  });
  await sleep(1000);
  await check("nothing was opened", countTabs, tabsBefore);

  // ----- bible.com -----
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const page = await attach(targetId);
  let contextId;
  let loads = 0;
  listeners.push(({ method, params, sessionId }) => {
    if (sessionId !== page) {
      return;
    }
    if (method === "Runtime.executionContextCreated" && params.context.origin === origin) {
      contextId = params.context.id;
    } else if (method === "Fetch.requestPaused") {
      loads++;
      const body = Buffer.from(chapterPage(params.request.url)).toString("base64");
      const responseHeaders = [{ name: "content-type", value: "text/html; charset=utf-8" }];
      send(
        "Fetch.fulfillRequest",
        { requestId: params.requestId, responseCode: 200, responseHeaders, body },
        page
      ).catch(() => {});
    }
  });
  await send("Runtime.enable", {}, page);
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://www.bible.com/*", resourceType: "Document" }] }, page);
  await send("Page.navigate", { url: "https://www.bible.com/bible/191/JHN.3.VDC" }, page);
  const inExtension = expression => evaluate(expression, page, contextId).catch(() => null);
  await check("bible.com is loaded", () => inExtension(`return booksCacheObj.filter(b => b.key).length;`), 66, 20000);

  // ----- what the projection windows show -----
  const sessions = {};
  const inWindow = async (index, expression) => {
    sessions[index] ??= await attach(
      (await waitTarget(t => t.type === "page" && t.url === `${origin}/views/projector/tab.html?index=${index}`))
        .targetId
    );
    return evaluate(expression, sessions[index]);
  };
  const readText = index =>
    inWindow(
      index,
      `const root = document.getElementById("root");
       const verses = [...root.querySelectorAll(".verse")].map(v => v.innerText.replace(/\\s+/g, " ").trim());
       return verses.length ? verses : root.innerText.trim();`
    );
  const readWindows = async () => [await readText(1), await readText(2), await readText(3)];
  const hasFrame = index => inWindow(index, `return !!document.getElementById("external-frame");`);

  console.log("\n# updateText\n");
  await check("without index", () => status("updateText", { text: "all" }), 200);
  await check("  all enabled windows", readWindows, ["all", "all", "all"]);
  await check("index: 2", () => status("updateText", { index: 2, text: "two" }), 200);
  await check("  only window 2", readWindows, ["all", "two", "all"]);
  await check("indexes: [1, 3, 3]", () => status("updateText", { indexes: [1, 3, 3], text: "some" }), 200);
  await check("  only windows 1 and 3", readWindows, ["some", "two", "some"]);
  await check("a disabled window gives 404", () => status("updateText", { indexes: [4, 2], text: "ok" }), 404);
  await check("  the other one is updated", readWindows, ["some", "ok", "some"]);
  await check("empty list", () => status("updateText", { indexes: [], text: "no" }), 400);
  await check("index and indexes", () => status("updateText", { index: 1, indexes: [1], text: "no" }), 400);
  await check("  nothing changed", readWindows, ["some", "ok", "some"]);

  console.log("\n# updateFrame\n");
  const url = `http://localhost:${server.address().port}/page`;
  const requests = () => server.requests;
  await check("show a page", () => status("updateFrame", { index: 1, url }), 200);
  await check("  it's loaded", requests, 1);
  await check("the same url again", () => status("updateFrame", { index: 1, url }), 200);
  await sleep(1000);
  await check("  not reloaded", requests, 1);
  await check("another url", () => status("updateFrame", { index: 1, url: `${url}?2` }), 200);
  await check("  loaded", requests, 2);
  await check("a text replaces it", () => status("updateText", { index: 1, text: "text" }), 200);
  await check("  no page", () => hasFrame(1), false);
  await check("the same url after it was replaced", () => status("updateFrame", { index: 1, url: `${url}?2` }), 200);
  await check("  loaded again", requests, 3);
  await inExtension(`projectFrame(${JSON.stringify(`${url}?2`)}, 1);`);
  await check("Live Text (iframe: url) still reloads it", requests, 4);

  console.log("\n# projectVerses\n");
  const verses = (usfm, ...numbers) => numbers.map(n => `${n} ${usfm.replace(".", " ")} verse ${n}.`);
  await status("updateText", { indexes: [2, 3], text: "before" });
  await forget();
  const john = verses("JHN.3", 16, 17);
  await check(
    "other windows keep their content",
    () => status("projectVerses", { reference: "JHN 3:16-17", indexes: [2, 3, 4] }),
    200
  );
  await check("  verses in windows 2 and 3", async () => [await readText(2), await readText(3)], [john, john]);
  await check("  the page stays in window 1", () => hasFrame(1), true);
  const verseWindows = async () => [...new Set((await received("verse")).map(v => v.index))];
  await check("  verse messages", verseWindows, [2, 3]);
  await check("disabled window", () => status("projectVerses", { reference: "JHN 3:1", indexes: [4] }), 404);

  await status("updateText", { text: "before" });
  await forget();
  const loadsBefore = loads;
  await check(
    "another chapter (the page reloads)",
    () => status("projectVerses", { reference: "GEN 1:1-3", indexes: [1, 3] }),
    200
  );
  const genesis = verses("GEN.1", 1, 2, 3);
  await check("  the windows survive the reload", readWindows, [genesis, "before", genesis]);
  await check("  the page was loaded", async () => loads > loadsBefore, true);
  await check("  verse messages", verseWindows, [1, 3]);

  await status("updateText", { text: "before" });
  await forget();
  await inSender(`
    const project = payload => chrome.runtime.sendMessage("${extensionId}", { action: "projectVerses", payload });
    await Promise.all([
      project({ reference: "GEN 1:5", indexes: [1] }),
      project({ reference: "GEN 1:6", indexes: [3] })
    ]);
  `);
  await check("two quick requests don't mix their windows", readWindows, [
    verses("GEN.1", 5),
    "before",
    verses("GEN.1", 6)
  ]);

  await status("updateText", { text: "before" });
  await forget();
  await inSender(`
    const project = payload => chrome.runtime.sendMessage("${extensionId}", { action: "projectVerses", payload });
    await project({ reference: "JHN 3:5", indexes: [1] });
    await project({ reference: "JHN 3:6", indexes: [3] });
  `);
  await check("a new request while the chapter loads", () => readText(3), verses("JHN.3", 6));
  await sleep(2000);
  await check("  window 2 is not touched", () => readText(2), "before");
  await check("  no message for window 2", async () => (await verseWindows()).includes(2), false);

  await sleep(1000);
  await check("without index", () => status("projectVerses", { reference: "JHN 3:7" }), 200);
  const seven = verses("JHN.3", 7);
  await check("  all enabled windows", readWindows, [seven, seven, seven]);

  console.log("\n# windows message\n");
  await sleep(1000);
  await forget();
  const last = async () => (await received("windows")).at(-1)?.map(w => [w.index, w.name, w.enabled, w.open]);
  await inWorker(`await saveDisplayWindow(1, { slide: "other" });`);
  await sleep(1000);
  await check("nothing for a change that is not in the list", () => received("windows"), []);
  await inWorker(`await saveDisplayWindow(2, { name: "Stage" });`);
  const list = (stage, streamOpen) => [
    [1, "Projector", true, true],
    [2, "Stage", stage, true],
    [3, "Stream", true, streamOpen],
    [4, "Window 4", false, false]
  ];
  await check("renamed", last, list(true, true));
  await inWorker(`await saveDisplayWindow(2, { display: 0 });`);
  await check("disabled", last, list(false, true));
  await inWindow(3, `setTimeout(() => window.close(), 100);`);
  delete sessions[3];
  await check("closed from the window itself", last, list(false, false));
  await status("updateText", { index: 3, text: "open" });
  await check("opened", last, list(false, true));
  await sleep(1000);
  await check("one message for each change", async () => (await received("windows")).length, 4);

  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
}

const server = http.createServer((request, response) => {
  if (request.url.startsWith("/page")) {
    server.requests++;
  }
  response.setHeader("content-type", "text/html");
  response.end("<h1>External page</h1>");
});
server.requests = 0;
await new Promise(resolve => server.listen(0, "localhost", resolve));

const senderDir = fs.mkdtempSync(path.join(os.tmpdir(), "external-api-sender-"));
fs.writeFileSync(
  path.join(senderDir, "manifest.json"),
  JSON.stringify({
    manifest_version: 3,
    name: "External API sender",
    version: "1.0",
    background: { service_worker: "worker.js" }
  })
);

let browser;
try {
  browser = await startChrome("external-api", { args: ["--window-size=1100,900"] });
  fs.writeFileSync(
    path.join(senderDir, "worker.js"),
    `const received = [];
    function connect() {
      const port = chrome.runtime.connect("${new URL(browser.origin).host}", { name: "test" });
      port.onMessage.addListener(message => received.push(message));
      port.onDisconnect.addListener(() => setTimeout(connect, 500));
    }
    connect();`
  );
  await main(browser, senderDir, server);
} catch (error) {
  console.error("ERROR", error);
  failures.push("error");
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
  fs.rmSync(senderDir, { recursive: true, force: true });
}
process.exit(failures.length ? 1 : 0);
