import { normalizeAppearance } from "../../views/common/appearance";

describe("normalizeAppearance", () => {
  test("keeps system, light, and dark", () => {
    expect(normalizeAppearance("system")).toBe("system");
    expect(normalizeAppearance("light")).toBe("light");
    expect(normalizeAppearance("dark")).toBe("dark");
  });

  test("defaults unknown values to system", () => {
    expect(normalizeAppearance(undefined)).toBe("system");
    expect(normalizeAppearance("")).toBe("system");
    expect(normalizeAppearance("auto")).toBe("system");
  });
});
