import { latinizeText } from "../../views/common/latinizeText";
import {
  parseVerseList,
  summarizeVerseList,
  normalizeBookQuery,
  getVerseBooks,
  resolveBookKeyFromMap,
  pinVerseNumbers
} from "../../views/common/verse-list-parser";

global["latinizeText"] = latinizeText;

function texts(raw: string, books?: { key: string; name: string }[]) {
  return parseVerseList(raw, books).items.map(i => i.text);
}

describe("normalizeBookQuery", () => {
  test("roman prefixes become numbers", () => {
    expect(normalizeBookQuery("I Corinthians")).toBe("1 corinthians");
    expect(normalizeBookQuery("II Kings")).toBe("2 kings");
    expect(normalizeBookQuery("III John")).toBe("3 john");
    expect(normalizeBookQuery("1st Corinthians")).toBe("1 corinthians");
  });

  test("periods and extra spaces drop out", () => {
    expect(normalizeBookQuery("1 Cor.")).toBe("1 cor");
    expect(normalizeBookQuery("Gen.")).toBe("gen");
  });
});

describe("parseVerseList formats", () => {
  const cases: Array<[string, string[]]> = [
    ["John 3:16, Romans 8:28", ["Jn 3:16", "Rom 8:28"]],
    ["I Corinthians 13:4-7", ["1 Cor 13:4-7"]],
    ["II Kings 5:14", ["2 Ki 5:14"]],
    ["III John 2", ["3 Jn 2"]],
    ["1 Cor. 13:4-7", ["1 Cor 13:4-7"]],
    ["Gen. 1:1", ["Gen 1:1"]],
    ["Gensis 1:1", ["Gensis 1:1"]],
    ["Ep 4:4", ["Eph 4:4"]],
    ["Eph 4:4-5", ["Eph 4:4-5"]],
    ["Jn 3:16", ["Jn 3:16"]],
    ["Joh 3:16", ["Jn 3:16"]],
    ["JHN 3:16", ["Jn 3:16"]],
    ["John 3:16, 17, 18-20", ["Jn 3:16-20"]],
    ["John 3:16, 18", ["Jn 3:16,18"]],
    ["Jn 3:4-6", ["Jn 3:4-6"]],
    ["Jn 3:4,5,6", ["Jn 3:4-6"]],
    ["Jn 3:4,6", ["Jn 3:4,6"]],
    ["Jn 3:4,6; 4:7", ["Jn 3:4,6", "Jn 4:7"]],
    ["Jn 3:4; Mat 4:1", ["Jn 3:4", "Matt 4:1"]],
    ["Psalm 23", ["Ps 23"]],
    ["Ps 23:1-6", ["Ps 23:1-6"]],
    ["Matt 5.3-10", ["Matt 5:3-10"]],
    ["Matthew 5:3, 5, 7", ["Matt 5:3,5,7"]],
    ["Philippians 4:6-7; 4:13", ["Phil 4:6-7", "Phil 4:13"]],
    ["1st Corinthians 13", ["1 Cor 13"]],
    ["Song of Songs 2:1", ["Song 2:1"]],
    ["Rev. 3:20", ["Rev 3:20"]],
    ["Revelations 3:20", ["Rev 3:20"]],
    ["John 3:16 (KJV)", ["Jn 3:16"]],
    ["John 3:16 & 17", ["Jn 3:16-17"]],
    ["John 3:16 and Romans 8:28", ["Jn 3:16", "Rom 8:28"]],
    ["1. John 3:16\n2. Romans 8:28", ["Jn 3:16", "Rom 8:28"]],
    ["• John 3:16\n- Romans 8:28", ["Jn 3:16", "Rom 8:28"]],
    ["Isiah 6:8", ["Isiah 6:8"]],
    ["Mathew 5:3", ["Mathew 5:3"]],
    ["Pslam 23:1", ["Pslam 23:1"]],
    ["John 3:16a", ["Jn 3:16"]],
    ["Tit 2:11–12", ["Tit 2:11-12"]]
  ];

  test.each(cases)("%j -> %j", (raw, expected) => {
    expect(texts(raw)).toEqual(expected);
  });

  test("newlines and mixed commas", () => {
    const raw = `John 3:16
Romans 8:28, I Cor 13:4-7
II Tim 1:7`;
    expect(texts(raw)).toEqual(["Jn 3:16", "Rom 8:28", "1 Cor 13:4-7", "2 Tim 1:7"]);
  });

  test("custom lines stay as written", () => {
    const parsed = parseVerseList("Opening hymn\nJohn 3:16\nBenediction");
    expect(parsed.items.map(i => [i.status, i.text])).toEqual([
      ["custom", "Opening hymn"],
      ["ok", "Jn 3:16"],
      ["custom", "Benediction"]
    ]);
  });

  test("unnumbered Corinthians takes the first prefix/substring match", () => {
    const parsed = parseVerseList("Cor 13:4");
    expect(parsed.items[0].status).toBe("ok");
    expect(parsed.items[0].text).toBe("1 Cor 13:4");
  });

  test("parses the loaded version's book names into standard abbreviations", () => {
    const books = [
      { key: "JHN", name: "Ioan" },
      { key: "ROM", name: "Romani" }
    ];
    expect(texts("John 3:16, Romans 8:28", books)).toEqual(["Jn 3:16", "Rom 8:28"]);
    expect(texts("Ioan 3:16", books)).toEqual(["Jn 3:16"]);
  });

  test("each pin abbreviation maps to its USFM key", () => {
    getVerseBooks().forEach(book => {
      expect(resolveBookKeyFromMap(book.abbrev)).toBe(book.key);
    });
  });

  test("clean output parses again to the same lines", () => {
    const first = parseVerseList("I Cor. 13:4-7, Jn 3:16, Gensis 1:1");
    const second = parseVerseList(first.cleanText);
    expect(second.cleanText).toBe(first.cleanText);
  });

  test("pins get USFM keys", () => {
    const parsed = parseVerseList("Jn 3:16, II Kings 5:1-14");
    expect(parsed.items.map(i => i.key)).toEqual(["JHN", "2KI"]);
  });
});

describe("pinVerseNumbers", () => {
  const cases: Array<[string, number[]]> = [
    ["Jn 3:4-6", [4, 5, 6]],
    ["Jn 3:4,5,6", [4, 5, 6]],
    ["Jn 3:4,6", [4, 6]],
    ["Jn 3:4,6; 4:7", [4, 6]],
    ["Jn 3:4; Mat 4:1", [4]],
    ["Jn 3:1-20", [1, 2, 3, 4]],
    ["Jn 3:4", [4]],
    ["Ps 23", []],
    ["Matt 5:3,5,7", [3, 5, 7]],
    ["Jn 3:8,4-6", [8, 4, 5, 6]],
    ["Jn 3:4-6,8,10", [4, 5, 6, 8]]
  ];

  test.each(cases)("%j -> %j", (raw, expected) => {
    expect(pinVerseNumbers(raw)).toEqual(expected);
  });
});

describe("summarizeVerseList", () => {
  test("mentions lines kept as written", () => {
    const parsed = parseVerseList("Opening hymn\nJohn 3:16");
    expect(summarizeVerseList(parsed)).toMatch(/1 reference/);
    expect(summarizeVerseList(parsed)).toMatch(/kept as written/);
  });
});
