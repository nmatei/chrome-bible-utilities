import {
  createWindowsFromOldSettings,
  getFreeWindowIndex,
  getSlideIndex,
  getSlidesWithIds,
  getWindowName,
  getWindowsDisplays,
  normalizeDisplayWindows
} from "../../views/common/display-settings";

const slides = [{ slideName: "A" }, { slideName: "B" }, { slideName: "C" }];

describe("createWindowsFromOldSettings", () => {
  const pick = (windows: any[]) => windows.map(({ index, display, slide }) => [index, display, slide]);

  it.each([
    [
      "nothing saved",
      undefined,
      undefined,
      [
        [1, 3, ""],
        [2, 0, ""]
      ]
    ],
    [
      "both windows",
      [2, 1],
      { selected: [2, 1], slides },
      [
        [1, 2, "s3"],
        [2, 1, "s2"]
      ]
    ],
    [
      "one window (old format)",
      2,
      { selected: 1, slides },
      [
        [1, 2, "s2"],
        [2, 0, "s2"]
      ]
    ],
    [
      "a removed slide",
      [3, 0],
      { selected: [7, 0], slides },
      [
        [1, 3, "s1"],
        [2, 0, "s1"]
      ]
    ]
  ])("%s", (_, displaySettings: any, options: any, expected) => {
    expect(pick(createWindowsFromOldSettings(displaySettings, options))).toEqual(expected);
  });
});

describe("slide ids", () => {
  it("are the same on all computers and kept after a reorder", () => {
    const [a, b, c] = getSlidesWithIds(slides);
    expect([a.id, b.id, c.id]).toEqual(["s1", "s2", "s3"]);
    const reordered = getSlidesWithIds([c, a, b]);
    expect(reordered.map((s: any) => s.id)).toEqual(["s3", "s1", "s2"]);
    expect(getSlideIndex(reordered, "s2")).toBe(2);
  });

  it("are unique when an older version added a slide", () => {
    const ids = getSlidesWithIds([{ id: "s2" }, {}, { id: "s1" }]).map((s: any) => s.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("fall back to the first slide", () => {
    expect(getSlideIndex(getSlidesWithIds(slides), "removed")).toBe(0);
    expect(getSlidesWithIds(undefined)).toEqual([]);
  });
});

describe("windows", () => {
  it("always include 1 and 2, only valid indexes, in order", () => {
    const windows = normalizeDisplayWindows([{ index: 4, display: 1 }, { index: 1, display: 3 }, { index: 9 }, null]);
    expect(windows.map((w: any) => w.index)).toEqual([1, 2, 4]);
    expect(getWindowsDisplays(windows)).toEqual([3, 0, 0, 1, 0]);
  });

  it("use the first free index", () => {
    const windows = (...indexes: number[]) => normalizeDisplayWindows(indexes.map(index => ({ index })));
    expect(getFreeWindowIndex(windows(1, 2, 4))).toBe(3);
    expect(getFreeWindowIndex(windows(1, 2, 3, 4, 5))).toBeUndefined();
  });

  it("have a default name", () => {
    expect(getWindowName({ index: 2, name: "" })).toBe("Window 2");
    expect(getWindowName({ index: 2, name: "Stage" })).toBe("Stage");
  });
});
