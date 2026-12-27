/**
 * @jest-environment jsdom
 */
import { adjustBodySize, getMaxFontSize } from "../../../views/projector/font-size";
import { getDefaults } from "../../../views/settings/common";
import { project } from "./layout";
import { texts } from "./texts";

// "Max Font Size" from Settings (200 is the default)
const MAX_FONT_SIZES = [200, 120, 80, 40];

type Result = [fontSize: number, rows: number, filled: number];

/**
 * How each text looks on each screen: one [font size (px), rows (without the title), used height of the screen (%)]
 * for each of MAX_FONT_SIZES.
 *
 * What limits the font size:
 * - Max Font Size: a short text keeps it, most of the screen is empty
 * - the width of the screen: never more than width / 8 => 200 is 160 on 1280x720 and 128 on 1024x768
 * - the height of the text: a long text decreases until it fits, whatever Max Font Size is
 * - the minimum of 10px: a text that still doesn't fit is cut at the bottom (more than 100%)
 *
 * Compared with the real Chrome (Arial): same values, or at most 1px / one row different.
 */
const expected: Record<string, Record<string, Result[]>> = {
  "very short verse (John 11:35)": {
    "1920x1080": [
      [200, 1, 31],
      [120, 1, 22],
      [80, 1, 17],
      [40, 1, 12]
    ],
    "1280x720": [
      [160, 1, 40],
      [120, 1, 33],
      [80, 1, 25],
      [40, 1, 18]
    ],
    "1024x768": [
      [128, 1, 32],
      [120, 1, 31],
      [80, 1, 24],
      [40, 1, 17]
    ]
  },
  "medium verse (John 3:16)": {
    "1920x1080": [
      [134, 5, 88],
      [120, 5, 80],
      [80, 3, 36],
      [40, 2, 17]
    ],
    "1280x720": [
      [89, 5, 91],
      [89, 5, 91],
      [80, 5, 83],
      [40, 3, 33]
    ],
    "1024x768": [
      [88, 6, 100],
      [88, 6, 100],
      [80, 6, 92],
      [40, 3, 31]
    ]
  },
  "medium to long (Romans 8:38-39)": {
    "1920x1080": [
      [96, 8, 100],
      [96, 8, 100],
      [80, 7, 75],
      [40, 3, 22]
    ],
    "1280x720": [
      [61, 8, 99],
      [61, 8, 99],
      [61, 8, 99],
      [40, 5, 47]
    ],
    "1024x768": [
      [58, 9, 99],
      [58, 9, 99],
      [58, 9, 99],
      [40, 6, 51]
    ]
  },
  "4 verses (Psalm 23:1-4)": {
    "1920x1080": [
      [90, 8, 94],
      [90, 8, 94],
      [80, 7, 75],
      [40, 4, 27]
    ],
    "1280x720": [
      [60, 8, 98],
      [60, 8, 98],
      [60, 8, 98],
      [40, 6, 54]
    ],
    "1024x768": [
      [53, 9, 91],
      [53, 9, 91],
      [53, 9, 91],
      [40, 7, 58]
    ]
  },
  "15 verses": {
    "1920x1080": [
      [42, 17, 93],
      [42, 17, 93],
      [42, 17, 93],
      [40, 16, 84]
    ],
    "1280x720": [
      [28, 17, 97],
      [28, 17, 97],
      [28, 17, 97],
      [28, 17, 97]
    ],
    "1024x768": [
      [26, 20, 98],
      [26, 20, 98],
      [26, 20, 98],
      [26, 20, 98]
    ]
  },
  "300 verses": {
    "1920x1080": [
      [10, 84, 108],
      [10, 84, 108],
      [10, 84, 108],
      [10, 84, 108]
    ],
    "1280x720": [
      [10, 127, 240],
      [10, 127, 240],
      [10, 127, 240],
      [10, 127, 240]
    ],
    "1024x768": [
      [10, 159, 279],
      [10, 159, 279],
      [10, 159, 279],
      [10, 159, 279]
    ]
  },
  "Live Text: title and one line": {
    "1920x1080": [
      [200, 2, 88],
      [120, 1, 39],
      [80, 1, 26],
      [40, 1, 13]
    ],
    "1280x720": [
      [151, 2, 100],
      [120, 1, 58],
      [80, 1, 39],
      [40, 1, 20]
    ],
    "1024x768": [
      [128, 2, 80],
      [120, 2, 75],
      [80, 1, 37],
      [40, 1, 19]
    ]
  },
  "Live Text: list": {
    "1920x1080": [
      [124, 5, 100],
      [120, 5, 96],
      [80, 5, 65],
      [40, 5, 33]
    ],
    "1280x720": [
      [82, 5, 99],
      [82, 5, 99],
      [80, 5, 97],
      [40, 5, 49]
    ],
    "1024x768": [
      [88, 5, 100],
      [88, 5, 100],
      [80, 5, 91],
      [40, 5, 46]
    ]
  },
  "Live Text: checklist": {
    "1920x1080": [
      [124, 5, 100],
      [120, 5, 96],
      [80, 5, 65],
      [40, 5, 33]
    ],
    "1280x720": [
      [82, 5, 99],
      [82, 5, 99],
      [80, 5, 97],
      [40, 5, 49]
    ],
    "1024x768": [
      [88, 5, 100],
      [88, 5, 100],
      [80, 5, 91],
      [40, 5, 46]
    ]
  },
  "Live Text: long": {
    "1920x1080": [
      [38, 18, 91],
      [38, 18, 91],
      [38, 18, 91],
      [38, 18, 91]
    ],
    "1280x720": [
      [25, 18, 90],
      [25, 18, 90],
      [25, 18, 90],
      [25, 18, 90]
    ],
    "1024x768": [
      [26, 20, 96],
      [26, 20, 96],
      [26, 20, 96],
      [26, 20, 96]
    ]
  }
};

const cases = Object.entries(expected).flatMap(([text, screens]) =>
  Object.entries(screens).flatMap(([screen, results]) =>
    results.map(([fontSize, rows, filled], i) => ({ text, screen, max: MAX_FONT_SIZES[i], fontSize, rows, filled }))
  )
);

function getScreen(screen: string) {
  const [width, height] = screen.split("x").map(Number);
  return { width, height };
}

function projectWith(html: string, screen: string, maxFontSize: number) {
  const page = project(html, getScreen(screen));
  const slide = { ...getDefaults(), maxFontSize: String(maxFontSize) };
  const start = getMaxFontSize(slide);
  adjustBodySize(slide, start);
  return { ...page, start };
}

describe("font size of the projected text", () => {
  beforeAll(() => {
    // from views/common/utilities.js
    global["$"] = (selector: string) => document.querySelector(selector);
    global["$$"] = (selector: string) => [...document.querySelectorAll(selector)];
  });

  test("all the texts have expected values", () => {
    expect(Object.keys(expected)).toEqual(Object.keys(texts));
  });

  test.each([
    ["1920x1080", [200, 120, 80, 40]],
    ["1280x720", [160, 120, 80, 40]],
    ["1024x768", [128, 120, 80, 40]]
  ])("biggest font size on %s, for each Max Font Size: %j", (screen, sizes) => {
    project("", getScreen(screen));
    expect(MAX_FONT_SIZES.map(max => getMaxFontSize({ maxFontSize: String(max) }))).toEqual(sizes);
  });

  test.each(cases)(
    "$text | $screen | max $max → $fontSize px, $rows rows, $filled% of the screen",
    ({ text, screen, max, ...result }) => {
      const { result: getResult } = projectWith(texts[text], screen, max);
      const { fontSize, lines, filled } = getResult();
      expect({ fontSize, rows: lines, filled }).toEqual(result);
    }
  );

  test.each(cases)("$text | $screen | max $max: the biggest size that fits", ({ text, screen, max }) => {
    const { result, measure, start } = projectWith(texts[text], screen, max);
    const { height } = getScreen(screen);
    const { fontSize } = result();
    expect(fontSize).toBeLessThanOrEqual(max);
    if (fontSize > 10) {
      expect(measure(fontSize).height).toBeLessThanOrEqual(height);
    }
    if (fontSize < start) {
      expect(measure(fontSize + 1).height).toBeGreaterThan(height);
    }
  });

  test("empty text (ESC) keeps the biggest size", () => {
    expect(projectWith("", "1920x1080", 200).result().fontSize).toBe(200);
  });

  test(".singlelines: decreases until the longest line fits the width", () => {
    const line = "Ne bucurăm că ești aici, fii binevenit în mijlocul nostru";
    const { result } = projectWith(`<div class="singlelines"><p>${line}</p><p>Amin</p></div>`, "1920x1080", 200);
    const { fontSize, filled } = result();
    const p = document.querySelector(".singlelines p");
    expect(filled).toBeLessThan(50); // not limited by the height
    expect(fontSize).toBe(80);
    expect(p.scrollWidth).toBeLessThanOrEqual(1910);
    document.body.style.fontSize = fontSize + 1 + "px";
    expect(p.scrollWidth).toBeGreaterThan(1910);
  });

  test.each([
    [160, "4px 2px 4px"],
    [70, "4px 2px 4px"],
    [69, "1px 1px 2px"],
    [50, "1px 1px 2px"],
    [49, "1px 1px 1px"],
    [20, "1px 1px 1px"]
  ])("text shadow for %i px: %s", (max, shadow) => {
    projectWith(texts["very short verse (John 11:35)"], "1920x1080", max);
    const { style } = document.documentElement;
    const values = ["OffsetX", "OffsetY", "Blur"].map(name => style.getPropertyValue("--shadow" + name));
    expect(values.join(" ")).toBe(shadow);
  });

  // all the font sizes tried by adjustBodySize, in order: the last one is used
  describe("progression of the font size", () => {
    describe("short text (John 11:35): fits from the first try => a single step", () => {
      test.each([
        // min(Max Font Size, width / 8)
        { screen: "1920x1080", max: 200, steps: [200] },
        { screen: "1920x1080", max: 120, steps: [120] },
        { screen: "1920x1080", max: 80, steps: [80] },
        { screen: "1920x1080", max: 40, steps: [40] },
        { screen: "1280x720", max: 200, steps: [160] },
        { screen: "1024x768", max: 200, steps: [128] }
      ])("$screen | max $max → $steps px", ({ screen, max, steps }) => {
        const page = projectWith(texts["very short verse (John 11:35)"], screen, max);
        expect(page.steps).toEqual(steps);
        expect(page.result()).toMatchObject({ fontSize: steps[0], lines: 1 });
      });
    });

    test("medium text (John 3:16): a little too high => 2px, then 1px at a time, 200 → 134", () => {
      const { steps } = projectWith(texts["medium verse (John 3:16)"], "1920x1080", 200);
      // prettier-ignore
      expect(steps).toEqual([
        200, 198, 196, 194, 192, 190, 188, 186, 184, 182, 180, 178, 176, 174, 172, 170, 168, // -2
        167, 166, 165, 164, 163, 162, 161, // -1
        160, 159, 158, 157, 156, 155, 154, 153, 152, 151, 150, 149, 148, 147,
        146, 145, 144, 143, 142, 141, 140, 139, 138, 137, 136, 135, 134
      ]);
    });

    test("long text (15 verses): 20+ times the screen => big steps first (max 20px), then smaller, 200 → 42", () => {
      const { steps } = projectWith(texts["15 verses"], "1920x1080", 200);
      // prettier-ignore
      expect(steps).toEqual([
        200, 180, 162, 148, 137, 127, 119, 112, 106, 100, 95, 90, 86, 82, 78, 75, 72, 69, // -20 ... -3
        67, 65, 63, 61, 59, 57, 55, 53, // -2
        52, 51, 50, 49, 48, 47, 46, 45, 44, 43, 42 // -1
      ]);
    });
  });
});
