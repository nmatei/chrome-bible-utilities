export function getMaxFontSize(slide) {
  const fontSize = parseInt(slide.maxFontSize);
  // short texts: not bigger than 1/8 of the window width, even if Max Font Size allows it
  const zoom = Math.round(window.innerWidth / 8);
  // console.debug("max font size %o -> %o", { fontSize, zoom }, Math.min(fontSize, zoom));
  return Math.min(fontSize, zoom);
}

const shadowBreakpoints = {
  35: [1, 1, 1],
  50: [1, 1, 2],
  70: [4, 2, 4]
};

function getIntervalValue(intervals, limit) {
  const keys = Object.keys(intervals);
  const [first] = keys;
  let value = intervals[first];
  keys.forEach(function (key) {
    if (limit >= key) {
      value = intervals[key];
    }
  });
  return value;
}

function updateShadows(fontSize) {
  const [shadowX, shadowY, shadowBlur] = getIntervalValue(shadowBreakpoints, fontSize);
  const root = $(":root");
  root.style.setProperty("--shadowOffsetX", shadowX + "px");
  root.style.setProperty("--shadowOffsetY", shadowY + "px");
  root.style.setProperty("--shadowBlur", shadowBlur + "px");
}

/**
 * Decrease the font size of the body, starting from maxFontSize, until the text fits the screen
 * @param {Object} slide - settings of the projected slide
 * @param {number} maxFontSize - from getMaxFontSize
 */
export function adjustBodySize(slide, maxFontSize) {
  const minFontSize = 10;
  let fontSize = maxFontSize;
  const body = document.body;
  // elements that could exceed screen width
  const wideElements = $$("table, .singlelines p");
  const padding = 1 * slide.rootPaddingLeft + 1 * slide.rootPaddingRight;
  let shouldDecrease = false;
  do {
    body.style.fontSize = fontSize + "px";
    const zoom = Math.round(body.offsetHeight / window.innerHeight);
    const step = Math.max(1, Math.min(zoom, fontSize - minFontSize, 20));
    //console.debug({ step, zoom, fontSize });
    fontSize = fontSize - step;
    shouldDecrease = body.offsetHeight > window.innerHeight;
    if (fontSize >= minFontSize && !shouldDecrease) {
      const hasWideElement = wideElements.some(el => el.scrollWidth > window.innerWidth - padding);
      if (hasWideElement) {
        shouldDecrease = true;
      }
    }
  } while (fontSize >= minFontSize && shouldDecrease);

  updateShadows(fontSize + 1);
}
