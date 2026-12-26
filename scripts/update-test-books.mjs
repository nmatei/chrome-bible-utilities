#!/usr/bin/env node
/**
 * Saves the book lists used by the unit tests (test/unit/bible/version/bookCacheObj.<language>.json), as the
 * extension gets them from bible.com, so the tests run on real book names in more languages.
 * The folder has the path of the request: https://nodejs.bible.com/api/bible/version/3.1?id=191
 * Only for tests: the extension always loads the books of the opened version.
 *
 *   node scripts/update-test-books.mjs          # or: npm run update-test-books
 *
 * fetchVersionBooks is loaded from views/bibles/bible.com/common.js, not copied here, so the
 * saved books always have the fields of the real booksCacheObj.
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COMMON_JS = path.join(ROOT, "views/bibles/bible.com/common.js");

// bible.com version ids
const VERSIONS = {
  ro: 191, // VDC
  en: 111, // NIV
  "en-NKJV": 114, // roman numbers: "II Kings"
  uk: 186, // UBIO
  ru: 143 // НРП
};

const context = vm.createContext({ console, fetch });
vm.runInContext(fs.readFileSync(COMMON_JS, "utf8"), context, { filename: COMMON_JS });

for (const [language, id] of Object.entries(VERSIONS)) {
  const books = await context.fetchVersionBooks(id);
  if (books.length < 66) {
    throw new Error(`${language} (${id}): only ${books.length} books received, file not changed`);
  }
  const file = path.join(ROOT, `test/unit/bible/version/bookCacheObj.${language}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(books, null, 2) + "\n");
  console.log(`${path.relative(ROOT, file)}: ${books.length} books`);
}
