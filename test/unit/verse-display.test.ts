import { parseGroupedVerseLabel } from "../../views/bibles/bible.com/selectors";
import { verseNumberSpan, verseDisplayBreaks } from "../../views/common/utilities";

(global as any).parseGroupedVerseLabel = parseGroupedVerseLabel;

describe("verseNumberSpan", () => {
  test("single verse", () => {
    expect(verseNumberSpan("2")).toEqual({ start: 2, end: 2 });
  });

  test("grouped verse label", () => {
    expect(verseNumberSpan("29-30")).toEqual({ start: 29, end: 30 });
  });
});

describe("verseDisplayBreaks", () => {
  test("adjacent verses stay in one paragraph", () => {
    expect(verseDisplayBreaks([{ verseNr: "2" }, { verseNr: "3" }, { verseNr: "4" }])).toEqual([
      false,
      false,
      false
    ]);
  });

  test("gapped verses get a line break", () => {
    expect(verseDisplayBreaks([{ verseNr: "2" }, { verseNr: "4" }, { verseNr: "6" }])).toEqual([
      false,
      true,
      true
    ]);
  });

  test("a gap after a run of adjacent verses", () => {
    expect(verseDisplayBreaks([{ verseNr: "2" }, { verseNr: "3" }, { verseNr: "6" }])).toEqual([
      false,
      false,
      true
    ]);
  });

  test("a grouped verse is adjacent to the next number after its end", () => {
    expect(verseDisplayBreaks([{ verseNr: "29-30" }, { verseNr: "31" }])).toEqual([false, false]);
    expect(verseDisplayBreaks([{ verseNr: "29-30" }, { verseNr: "32" }])).toEqual([false, true]);
  });

  test("primary and parallel streams gap independently", () => {
    expect(
      verseDisplayBreaks([
        { verseNr: "2", parallel: false },
        { verseNr: "4", parallel: false },
        { verseNr: "2", parallel: true },
        { verseNr: "4", parallel: true }
      ])
    ).toEqual([false, true, false, true]);
  });
});
