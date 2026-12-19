import {
  pickWindowBounds,
  windowBoundsDiffer,
  isOnConnectedDisplay,
  findWindowDisplay,
  centerOnDisplay,
  getDisplayName,
  describeDisplays,
  formatWindowPosition
} from "../../views/common/utilities";

const laptop = { bounds: { left: 0, top: 0, width: 1440, height: 900 } };
const external = { bounds: { left: 1440, top: 0, width: 1920, height: 1080 } };

describe("pickWindowBounds", () => {
  it("keeps only position, size and state", () => {
    expect(
      pickWindowBounds({ id: 5, left: 10, top: 20, width: 300, height: 200, state: "normal", alwaysOnTop: false })
    ).toEqual({
      left: 10,
      top: 20,
      width: 300,
      height: 200,
      state: "normal"
    });
  });

  it("returns null when there is no position", () => {
    expect(pickWindowBounds(undefined)).toBeNull();
    expect(pickWindowBounds({ id: 5 })).toBeNull();
  });
});

describe("windowBoundsDiffer", () => {
  const a = { left: 1500, top: 10, width: 800, height: 600, state: "normal" };

  it("ignores small differences", () => {
    expect(windowBoundsDiffer(a, { ...a, left: 1502 })).toBe(false);
  });

  it("detects moved, resized or state changes", () => {
    expect(windowBoundsDiffer(a, { ...a, left: 100 })).toBe(true);
    expect(windowBoundsDiffer(a, { ...a, height: 300 })).toBe(true);
    expect(windowBoundsDiffer(a, { ...a, state: "fullscreen" })).toBe(true);
  });

  it("handles missing positions", () => {
    expect(windowBoundsDiffer(null, null)).toBe(false);
    expect(windowBoundsDiffer(a, null)).toBe(true);
  });
});

describe("isOnConnectedDisplay", () => {
  const onExternal = { left: 1600, top: 100, width: 800, height: 600 };

  it("is true when the window is on a connected display", () => {
    expect(isOnConnectedDisplay(onExternal, [laptop, external])).toBe(true);
  });

  it("is false when that display is disconnected", () => {
    expect(isOnConnectedDisplay(onExternal, [laptop])).toBe(false);
  });

  it("needs at least half of the window to be visible", () => {
    expect(isOnConnectedDisplay({ left: 1000, top: 0, width: 800, height: 600 }, [laptop])).toBe(true);
    expect(isOnConnectedDisplay({ left: 1100, top: 0, width: 800, height: 600 }, [laptop])).toBe(false);
  });
});

describe("findWindowDisplay", () => {
  it("returns the display that shows most of the window", () => {
    expect(findWindowDisplay({ left: 1300, top: 0, width: 800, height: 600 }, [laptop, external])).toBe(external);
    expect(findWindowDisplay({ left: 100, top: 0, width: 800, height: 600 }, [laptop, external])).toBe(laptop);
  });

  it("returns null when the window is on no display", () => {
    expect(findWindowDisplay({ left: 5000, top: 0, width: 800, height: 600 }, [laptop, external])).toBeNull();
  });
});

describe("centerOnDisplay", () => {
  it("centers the window in the work area", () => {
    const display = { bounds: external.bounds, workArea: { left: 1440, top: 25, width: 1920, height: 1055 } };
    expect(centerOnDisplay({ width: 800, height: 600 }, display)).toEqual({
      left: 1440 + 560,
      top: 25 + 228,
      width: 800,
      height: 600
    });
  });

  it("keeps the window smaller than the display", () => {
    expect(centerOnDisplay({ width: 3000, height: 3000 }, laptop)).toEqual({
      left: 144,
      top: 90,
      width: 1152,
      height: 720
    });
  });
});

describe("screen names", () => {
  const main = { id: "60", isPrimary: true, isInternal: false, bounds: { left: 0, top: 0, width: 1920, height: 1080 } };
  const builtIn = {
    id: "1",
    isPrimary: false,
    isInternal: true,
    bounds: { left: 205, top: 1080, width: 1512, height: 982 }
  };
  const left = {
    id: "59",
    isPrimary: false,
    isInternal: false,
    bounds: { left: -1920, top: 0, width: 1920, height: 1080 }
  };
  const displays = [main, builtIn, left];

  it("describes the screens without names", () => {
    expect(getDisplayName(main)).toBe("main 1920×1080");
    expect(getDisplayName(builtIn)).toBe("built-in 1512×982");
    expect(getDisplayName(left)).toBe("external 1920×1080");
  });

  it("uses the real names when known", () => {
    const labels = { "60": "DELL S2721QS (2)", "1": "Built-in Retina Display" };
    expect(getDisplayName(main, labels)).toBe("DELL S2721QS (2), main");
    expect(getDisplayName(builtIn, labels)).toBe("Built-in Retina Display");
  });

  it("numbers the screens left to right, then top to bottom", () => {
    expect(describeDisplays(displays).map(d => [d.id, d.number])).toEqual([
      ["60", 2],
      ["1", 3],
      ["59", 1]
    ]);
  });

  it("formats a window position", () => {
    const [screen] = describeDisplays(displays, { "60": "DELL S2721QS (2)" });
    expect(formatWindowPosition({ state: "fullscreen" }, screen)).toBe(
      "fullscreen on Screen 2 – DELL S2721QS (2), main"
    );
    expect(formatWindowPosition({}, { name: "DELL S2721QS (1)" })).toBe("normal on DELL S2721QS (1) (not connected)");
    expect(formatWindowPosition({ state: "maximized" }, null)).toBe("maximized on an unknown screen");
  });
});
