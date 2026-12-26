import fs from "fs";
import path from "path";
import vm from "vm";
import { latinizeText } from "../../views/common/latinizeText";
import { findBookKey, findBookText } from "../../views/common/utilities";

(global as any).latinizeText = latinizeText;

type Book = { key: string; name: string; abbreviation: string; chapters: number };

describe.each(["ro", "en", "en-NKJV", "uk", "ru"])("books of bible.com in %s", language => {
  const books: Book[] = require(`./bible/version/bookCacheObj.${language}.json`);
  const names = books.map(b => b.name);

  test("have all the fields", () => {
    expect(books).toHaveLength(66);
    books.forEach(book => {
      expect(book).toEqual({
        key: expect.stringMatching(/^[A-Z0-9]{3}$/),
        name: expect.any(String),
        abbreviation: expect.any(String),
        chapters: expect.any(Number)
      });
    });
  });

  test.each(books.map(b => [b.name, b.key]))("full name %s -> %s", (name, key) => {
    expect(findBookKey(name, books)).toBe(key);
    expect(findBookKey(name.toLowerCase(), books)).toBe(key);
    expect(findBookText(name, names)).toBe(name);
  });
});

describe("fetchVersionBooks", () => {
  test("keeps the abbreviation from bible.com", async () => {
    const response = {
      books: [
        {
          usfm: "GEN",
          human: "Geneza",
          human_long: "Întâia carte",
          abbreviation: "Gen.",
          chapters: [{}, {}]
        }
      ]
    };
    const context: any = vm.createContext({ fetch: async () => ({ json: async () => response }) });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../../views/bibles/bible.com/common.js"), "utf8"), context);
    const books = await context.fetchVersionBooks(191);
    expect(JSON.parse(JSON.stringify(books))).toEqual([
      {
        key: "GEN",
        name: "Geneza",
        abbreviation: "Gen.",
        chapters: 2
      }
    ]);
  });
});
