import { latinizeText } from "../../views/common/latinizeText";
import { getVerseInfo, getVerseStr, formatVerseRef } from "../../views/common/bible-mappings";
import {
  adaptBookNumber,
  fixSplitedRefereces,
  formatPastedReferences,
  splitVerses
} from "../../views/common/utilities";

// content-script globals (loaded via manifest)
Object.assign(global, { latinizeText, getVerseInfo, getVerseStr, formatVerseRef });

const books: Record<string, any[]> = {
  en: require("./bible/version/bookCacheObj.en.json"),
  "en-NKJV": require("./bible/version/bookCacheObj.en-NKJV.json"),
  ro: require("./bible/version/bookCacheObj.ro.json"),
  uk: require("./bible/version/bookCacheObj.uk.json"),
  ru: require("./bible/version/bookCacheObj.ru.json")
};

describe("paste in Add Ref's", () => {
  // [language, pasted text, text in the input]
  // template strings, to copy the text with its new lines and paste it in the real input
  const cases: [string, string, string][] = [
    // new lines (dropped by a normal paste)
    [
      "en",
      `John 3:16
Romans 8:28`,
      "John 3:16; Romans 8:28"
    ],
    ["ro", "Ioan 3:16\r\n\r\nRomani 8:28\r\n", "Ioan 3:16; Romani 8:28"],
    [
      "uk",
      `Буття 1:1
До римлян 8:28`,
      "Буття 1:1; До римлян 8:28"
    ],
    [
      "ru",
      `Бытие 1:1
От Иоанна 3:16-18`,
      "Бытие 1:1; От Иоанна 3:16-18"
    ],
    // mixed separators, roman numbers, custom text
    ["en", "John 3:16, I Corinthians 13:4-7; Opening hymn", "John 3:16; 1 Corinthians 13:4-7; Opening hymn"],
    [
      "en",
      `II Kings 5:14
III John 1:2`,
      "2 Kings 5:14; 3 John 1:2"
    ],
    // the same text in a version with roman numbers (NKJV)
    [
      "en-NKJV",
      `II Kings 5:14
III John 1:2`,
      "II Kings 5:14; III John 1:2"
    ],
    [
      "en-NKJV",
      `2 Kings 5:14
3 John 1:2
1 Cor 13:4`,
      "II Kings 5:14; III John 1:2; I Cor 13:4"
    ],
    [
      "en-NKJV",
      `1. John 3:16
2. Romans 8:28`,
      "John 3:16; Romans 8:28"
    ],
    [
      "ro",
      `I Corinteni 13:4
II Tim 1:7`,
      "1 Corinteni 13:4; 2 Tim 1:7"
    ],
    [
      "en",
      `I am the vine
II Unknown 3:4`,
      "I am the vine; II Unknown 3:4"
    ],
    // short or long, as written (only case and diacritics are completed)
    [
      "ro",
      `mat 6:7-13
Matei 6:9
1 imp 3:5`,
      "Mat 6:7-13; Matei 6:9; 1 Împ 3:5"
    ],
    [
      "en",
      `Eph 4:4
Ephesians 4:5`,
      "Eph 4:4; Ephesians 4:5"
    ],
    // same book / same chapter
    ["ro", "Ioan 3:16, 18, 20-21", "Ioan 3:16; Ioan 3:18; Ioan 3:20-21"],
    ["en", "John 3:16, 4:12, 14", "John 3:16; John 4:12; John 4:14"],
    ["en", "Psalm 23, 24", "Psalm 23; Psalm 24"],
    ["en", "John 3:16, Song, 5", "John 3:16; Song; 5"],
    // bullets, numbered lists, long dashes
    [
      "ro",
      `• Ioan 3:16–18
- Rom 8:28
* Ps 23`,
      "Ioan 3:16-18; Rom 8:28; Ps 23"
    ],
    [
      "en",
      `1. John 3:16
2. Romans 8:28
3. Prayer`,
      "John 3:16; Romans 8:28; Prayer"
    ],
    [
      "en",
      `1 John 3:16
2 Peter 1:3`,
      "1 John 3:16; 2 Peter 1:3"
    ],
    // nothing to change
    ["ro", "Ioan 3:16", "Ioan 3:16"],
    ["ro", "3:16", "3:16"],
    ["ro", "Bun venit", "Bun venit"]
  ];

  test.each(cases)("%s: %j -> %j", (language, pasted, expected) => {
    const formatted = formatPastedReferences(pasted, books[language]);
    expect(formatted).toBe(expected);
    // pasting the result again changes nothing
    expect(formatPastedReferences(formatted, books[language])).toBe(expected);
  });

  test("numbered books are not a numbered list (German)", () => {
    const de = [
      { key: "GEN", name: "1. Mose", chapters: 50 },
      { key: "EXO", name: "2. Mose", chapters: 40 }
    ];
    expect(
      formatPastedReferences(
        `1. Mose 3:1
2. Mose 4:1`,
        de
      )
    ).toBe("1. Mose 3:1; 2. Mose 4:1");
  });

  test("books not loaded yet: the lines are still separated", () => {
    expect(
      formatPastedReferences(
        `Ioan 3:16
Romani 8:28`,
        []
      )
    ).toBe("Ioan 3:16; Romani 8:28");
  });
});

describe("number of the book, written as in the opened version", () => {
  const de = [{ key: "2KI", name: "2. Könige", chapters: 25 }];
  const cases: [string, any[], string, string][] = [
    ["NIV", books.en, "II Kings 5:14", "2 Kings 5:14"],
    ["NIV", books.en, "ii kings 5:14", "2 kings 5:14"],
    ["NIV", books.en, "2 Kings 5:14", "2 Kings 5:14"],
    ["NKJV", books["en-NKJV"], "II Kings 5:14", "II Kings 5:14"],
    ["NKJV", books["en-NKJV"], "2 Kings 5:14", "II Kings 5:14"],
    ["NKJV", books["en-NKJV"], "2 Ki 5:14", "II Ki 5:14"],
    ["NKJV", books["en-NKJV"], "1 John 3:16", "I John 3:16"],
    ["German", de, "2 Könige 5:14", "2. Könige 5:14"],
    ["German", de, "II Könige 5:14", "2. Könige 5:14"],
    // not a book
    ["NKJV", books["en-NKJV"], "2 4", "2 4"],
    ["NKJV", books["en-NKJV"], "3 songs", "3 songs"],
    ["NIV", books.en, "I am the vine", "I am the vine"],
    ["NIV", books.en, "II Unknown 3:4", "II Unknown 3:4"]
  ];

  cases.forEach(([version, versionBooks, text, expected]) => {
    test(`${version}: "${text}" -> "${expected}"`, () => {
      expect(adaptBookNumber(text, versionBooks)).toBe(expected);
    });
  });
});

test("typed verses continue the previous reference", () => {
  expect(fixSplitedRefereces(splitVerses("Ioan 3:16, 18"))).toEqual(["Ioan 3:16", "Ioan 3:18"]);
});
