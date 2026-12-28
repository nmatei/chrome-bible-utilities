import { centerOnDisplay } from "../../views/common/utilities";
import {
  dragWindow,
  getMapLayout,
  placeMissingScreens,
  placeWindow,
  resizeWindow,
  toMap
} from "../../views/displays/displays-map";

// a classic script on the page
(global as any).centerOnDisplay = centerOnDisplay;

const display = (left: number, top: number, width: number, height: number) => ({
  bounds: { left, top, width, height },
  workArea: { left, top: top + 20, width, height: height - 20 }
});
const laptop = display(0, 0, 1000, 800);
const above = display(-500, -1000, 2000, 1000);
const displays = [laptop, above];
const win = { left: 100, top: 100, width: 400, height: 300, state: "normal" };

it("shows all the screens, also with negative coordinates, centered", () => {
  const layout = getMapLayout(displays, { width: 420, height: 380 }, 10);
  expect(layout.scale).toBe(0.2);
  expect(toMap(above.bounds, layout)).toEqual({ left: 10, top: 10, width: 400, height: 200 });
  expect(toMap(laptop.bounds, layout)).toEqual({ left: 110, top: 210, width: 200, height: 160 });
});

describe("dragWindow", () => {
  it.each([
    ["inside the screen", 50, 60, { left: 150, top: 160 }],
    ["over the margin", 900, 0, { left: 600, top: 100 }],
    ["close to the margins", -95, -75, { left: 0, top: 20 }],
    ["to another screen", 0, -700, { left: 100, top: -600 }],
    ["outside of all screens", 0, 5000, { left: 100, top: 500 }]
  ])("%s", (_, dx, dy, expected) => {
    expect(dragWindow(win, dx, dy, displays, 10)).toEqual({ ...win, ...expected });
  });

  it("keeps fullscreen on the new screen", () => {
    const fullscreen = { ...laptop.bounds, state: "fullscreen" };
    expect(dragWindow(fullscreen, 0, -900, displays)).toEqual({ ...above.bounds, state: "fullscreen" });
    expect(dragWindow(fullscreen, 20, 10, displays)).toEqual(fullscreen);
  });
});

it("placeMissingScreens keeps the saved place, or uses the right side when another screen is there", () => {
  const missing = (left: number) => ({
    bounds: { left, top: 0, width: 800, height: 600 },
    windows: [{ index: 1, bounds: { left: left + 10, top: 5, width: 300, height: 200 } }]
  });
  expect(placeMissingScreens([missing(-800)], [laptop])).toEqual([missing(-800)]);
  expect(placeMissingScreens([missing(500), missing(1000)], [laptop])).toEqual([missing(1000), missing(1800)]);
});

it("resizeWindow stays inside the screen, not too small", () => {
  expect(resizeWindow(win, 100, 50, laptop)).toMatchObject({ width: 500, height: 350 });
  expect(resizeWindow(win, 5000, 5000, laptop)).toMatchObject({ width: 900, height: 700 });
  expect(resizeWindow(win, -5000, -5000, laptop)).toMatchObject({ width: 300, height: 200 });
});

it("placeWindow uses the whole screen, or a centered window", () => {
  expect(placeWindow(win, above, "fullscreen")).toEqual({ ...above.bounds, state: "fullscreen" });
  expect(placeWindow(win, laptop, "normal")).toEqual({ left: 300, top: 260, width: 400, height: 300, state: "normal" });
  const fullscreen = { ...laptop.bounds, state: "fullscreen" };
  expect(placeWindow(fullscreen, above, "normal")).toMatchObject({ width: 850, height: 600, state: "normal" });
});
