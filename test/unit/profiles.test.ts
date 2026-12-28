import {
  adaptBounds,
  findMatchingProfile,
  getMissingScreens,
  getScreensInfo,
  getScreensOffset,
  isSameScreen,
  matchScreens,
  windowSettingsDiffer
} from "../../views/common/profiles";

const screen = (id: string, label = "", values = {}) => ({
  id,
  label,
  isInternal: false,
  left: 0,
  top: 0,
  width: 1920,
  height: 1080,
  ...values
});

describe("isSameScreen", () => {
  it.each([
    [
      "same name, other id, resolution and number",
      screen("1", "EPSON (1)"),
      screen("2", "EPSON", { width: 1280 }),
      true
    ],
    ["other name, same resolution", screen("1", "EPSON"), screen("1", "LG"), false],
    ["a name not known, same resolution", screen("1"), screen("2", "LG"), true],
    ["a name not known, other resolution", screen("1"), screen("2", "LG", { width: 1280 }), false],
    ["built-in and external", screen("1"), screen("1", "", { isInternal: true }), false]
  ])("%s", (_, a, b, expected) => {
    expect(isSameScreen(a, b)).toBe(expected);
  });
});

describe("matchScreens", () => {
  const [laptop, lg, epson] = [screen("1", "Built-in"), screen("2", "LG"), screen("3", "EPSON")];
  it.each([
    ["any order", [laptop, lg], [lg, laptop], true],
    ["one missing", [laptop, lg], [laptop], false],
    ["one more", [laptop], [laptop, lg], false],
    ["another one", [laptop, lg], [laptop, epson], false],
    ["two of the same model", [lg, lg], [lg, laptop], false],
    ["not known", null, [laptop], false]
  ])("%s", (_, saved: any, connected, expected) => {
    expect(matchScreens(saved, connected)).toBe(expected);
  });
});

describe("getMissingScreens", () => {
  const laptop = screen("1", "Built-in");
  const lg1 = screen("2", "LG (1)");
  const lg2 = screen("3", "LG (2)");

  it("returns the saved screens that are not connected", () => {
    expect(getMissingScreens([laptop, lg1], [laptop])).toEqual([lg1]);
    expect(getMissingScreens([laptop, lg1], [laptop, { ...lg1, id: "9" }])).toEqual([]);
    expect(getMissingScreens(null as any, [laptop])).toEqual([]);
  });

  it("finds the right one of two screens of the same model", () => {
    expect(getMissingScreens([laptop, lg1, lg2], [laptop, lg2])).toEqual([lg1]);
  });

  it("getScreensOffset follows a screen that is still connected", () => {
    const saved = [lg1, screen("1", "Built-in", { left: -1500, top: 100 })];
    expect(getScreensOffset(saved, [laptop])).toEqual({ left: 1500, top: -100 });
    expect(getScreensOffset([lg1], [laptop])).toEqual({ left: 0, top: 0 });
  });
});

describe("findMatchingProfile", () => {
  const screens = [screen("1", "LG")];
  const profile = (id: string, usedAt: number, saved: any = screens) => ({ id, usedAt, screens: saved });

  it("prefers the last used one", () => {
    const profiles = [profile("a", 1), profile("b", 3), profile("c", 2), profile("d", 9, null)];
    expect(findMatchingProfile({ active: "d", profiles }, screens)?.id).toBe("b");
  });

  it("is null when the active one matches, or none", () => {
    const profiles = [profile("a", 1), profile("b", 3)];
    expect(findMatchingProfile({ active: "a", profiles }, screens)).toBeNull();
    expect(findMatchingProfile({ active: "a", profiles }, [screen("1", "EPSON")])).toBeNull();
  });
});

describe("adaptBounds", () => {
  const bounds = { left: 2000, top: 50, width: 800, height: 600, state: "normal" };
  const saved = screen("2", "LG (1)", { left: 1920 });

  it("moves the window together with its screen", () => {
    const connected = [screen("1", "Built-in"), screen("7", "LG", { left: -1920, top: 100 })];
    expect(adaptBounds(bounds, saved, connected)).toEqual({ ...bounds, left: -1840, top: 150 });
  });

  it("uses the right one of two screens of the same model", () => {
    const connected = [screen("1", "LG (2)", { left: 0 }), screen("2", "LG (1)", { left: 3840 })];
    expect(adaptBounds(bounds, saved, connected).left).toBe(3920);
  });

  it("changes nothing for a missing screen or position", () => {
    expect(adaptBounds(bounds, saved, [screen("1", "EPSON")])).toBe(bounds);
    expect(adaptBounds(bounds, { id: "2", name: "LG" }, [saved])).toBe(bounds);
    expect(adaptBounds(null, saved, [saved])).toBeNull();
  });
});

it("windowSettingsDiffer ignores the positions", () => {
  const win = { index: 1, name: "A", icon: "tv", display: 3, slide: "s1" };
  expect(windowSettingsDiffer([win], [{ ...win, bounds: { left: 1 } }])).toBe(false);
  expect(windowSettingsDiffer([win], [{ ...win, slide: "s2" }])).toBe(true);
  expect(windowSettingsDiffer([win], [])).toBe(true);
});

it("getScreensInfo adds the known names", () => {
  const display = { id: "5", isInternal: false, bounds: { left: 1, top: 2, width: 3, height: 4 } };
  expect(getScreensInfo([display], { 5: "LG" })).toEqual([
    { id: "5", label: "LG", isInternal: false, left: 1, top: 2, width: 3, height: 4 }
  ]);
});
