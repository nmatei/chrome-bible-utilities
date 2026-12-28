// Displays page: the map of the screens, at scale. Only calculations, see displays.js for the elements.
// "screen" coordinates are the ones of the operating system (can be negative), "map" ones are pixels of the map.

const minWindowSize = {
  width: 300,
  height: 200
};

/**
 * Scale and offset to show all the screens, centered in the map
 * @param {{bounds: {left, top, width, height}}[]} displays
 * @param {{width: number, height: number}} size - of the map
 */
function getMapLayout(displays, size, padding = 16) {
  const left = Math.min(...displays.map(({ bounds }) => bounds.left));
  const top = Math.min(...displays.map(({ bounds }) => bounds.top));
  const width = Math.max(...displays.map(({ bounds }) => bounds.left + bounds.width)) - left;
  const height = Math.max(...displays.map(({ bounds }) => bounds.top + bounds.height)) - top;
  const scale = Math.min((size.width - 2 * padding) / width, (size.height - 2 * padding) / height);
  return {
    scale,
    x: (size.width - width * scale) / 2 - left * scale,
    y: (size.height - height * scale) / 2 - top * scale
  };
}

function toMap({ left, top, width, height }, { scale, x, y }) {
  return {
    left: left * scale + x,
    top: top * scale + y,
    width: width * scale,
    height: height * scale
  };
}

function fillsScreen(state) {
  return state === "fullscreen" || state === "maximized";
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}

// the display under the point, else the nearest one
function findDisplayAt(x, y, displays) {
  const distance = ({ bounds: b }) =>
    Math.hypot(x - clamp(x, b.left, b.left + b.width), y - clamp(y, b.top, b.top + b.height));
  return displays.reduce((best, display) => (distance(display) < distance(best) ? display : best));
}

// inside the area, on its margin when it's closer than snap
function fitInside(start, length, areaStart, areaLength, snap) {
  const end = areaStart + areaLength - length;
  const position = clamp(start, areaStart, Math.max(areaStart, end));
  if (position - areaStart <= snap) {
    return areaStart;
  }
  return end - position <= snap ? end : position;
}

/**
 * New position of a window after it was dragged. Fullscreen / maximized ones keep their state on the new screen.
 * @param {{left, top, width, height, state}} bounds
 * @param {number} dx - in screen pixels
 * @param {number} dy
 * @param {number} snap - distance to stick to the margins of the screen
 */
function dragWindow(bounds, dx, dy, displays, snap = 0) {
  const left = Math.round(bounds.left + dx);
  const top = Math.round(bounds.top + dy);
  const display = findDisplayAt(left + bounds.width / 2, top + bounds.height / 2, displays);
  if (fillsScreen(bounds.state)) {
    return { ...display.bounds, state: bounds.state };
  }
  const area = display.workArea || display.bounds;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    left: fitInside(left, width, area.left, area.width, snap),
    top: fitInside(top, height, area.top, area.height, snap),
    width,
    height,
    state: "normal"
  };
}

/**
 * Screens of the profile that are not connected, where they were saved. When another screen is there now: on the right.
 * @returns {Object[]} the missing screens with the new bounds, their windows are moved too
 */
function placeMissingScreens(missing, displays) {
  const placed = displays.map(({ bounds }) => bounds);
  const overlaps = (a, b) =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
  return missing.map(screen => {
    const { bounds } = screen;
    const right = Math.max(...placed.map(b => b.left + b.width));
    const dx = placed.some(b => overlaps(bounds, b)) ? right - bounds.left : 0;
    const move = b => ({ ...b, left: b.left + dx });
    placed.push(move(bounds));
    return {
      ...screen,
      bounds: move(bounds),
      windows: screen.windows.map(win => ({ ...win, bounds: move(win.bounds) }))
    };
  });
}

/**
 * New size of a window, inside its screen
 */
function resizeWindow(bounds, dx, dy, display) {
  const area = display.workArea || display.bounds;
  const { width, height } = minWindowSize;
  return {
    ...bounds,
    width: Math.round(clamp(bounds.width + dx, width, Math.max(width, area.left + area.width - bounds.left))),
    height: Math.round(clamp(bounds.height + dy, height, Math.max(height, area.top + area.height - bounds.top)))
  };
}

/**
 * Position of a window for the screen and state selected in the form
 */
function placeWindow(bounds, display, state) {
  if (fillsScreen(state)) {
    return { ...display.bounds, state };
  }
  const size = bounds && !fillsScreen(bounds.state) ? bounds : { width: 850, height: 600 };
  return { ...centerOnDisplay(size, display), state: "normal" };
}

if (typeof module === "object" && typeof module.exports === "object") {
  module.exports = { getMapLayout, toMap, findDisplayAt, dragWindow, placeMissingScreens, resizeWindow, placeWindow };
}
