// The locally installed Chrome with a temporary profile and this unpacked extension, over the DevTools protocol
// (pipe: branded Chrome ignores --load-extension)

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome"
].find(p => p && fs.existsSync(p));

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * @param {string} name - prefix of the temporary profile
 * @param {{ profileDir?: string, args?: string[] }} [options] - profileDir: a profile that is kept (not temporary)
 */
export async function startChrome(name, { profileDir, args = [] } = {}) {
  if (!CHROME) {
    throw new Error("Chrome not found, set CHROME_PATH");
  }
  const profile = profileDir || fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  const chrome = spawn(
    CHROME,
    [
      `--user-data-dir=${profile}`,
      "--remote-debugging-pipe",
      "--enable-unsafe-extension-debugging",
      "--no-first-run",
      "--no-default-browser-check",
      ...args,
      "about:blank"
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] }
  );
  const pending = new Map();
  const listeners = [];
  let lastId = 0;
  let buffer = "";
  chrome.stdio[4].setEncoding("utf8");
  chrome.stdio[4].on("data", chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const request = pending.get(message.id);
      if (request) {
        pending.delete(message.id);
        message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
      } else if (message.method) {
        listeners.forEach(listener => listener(message));
      }
    }
  });

  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++lastId;
      pending.set(id, { resolve, reject });
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });

  const evaluate = async (expression, sessionId, contextId) => {
    const result = await send(
      "Runtime.evaluate",
      {
        expression: `(async () => { ${expression} })()`,
        contextId,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true
      },
      sessionId
    );
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || JSON.stringify(result.exceptionDetails));
    }
    return result.result.value;
  };

  const attach = async targetId => {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const isLoaded = `return !self.document || (document.readyState === "complete");`;
    for (let i = 0; i < 50 && !(await evaluate(isLoaded, sessionId).catch(() => false)); i++) {
      await sleep(200);
    }
    await sleep(300); // scripts started on load
    return sessionId;
  };

  await sleep(1500);
  const { id: extensionId } = await send("Extensions.loadUnpacked", { path: ROOT });
  const origin = `chrome-extension://${extensionId}`;

  const waitTarget = async matches => {
    for (let i = 0; i < 50; i++) {
      const { targetInfos } = await send("Target.getTargets");
      const target = targetInfos.find(matches);
      if (target) {
        return target;
      }
      await sleep(200);
    }
    throw new Error("page or service worker not found");
  };

  return {
    origin,
    listeners,
    send,
    evaluate,
    attach,
    waitTarget,
    async close() {
      await send("Browser.close").catch(() => {});
      await sleep(1000);
      chrome.kill();
      if (!profileDir) {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
  };
}
