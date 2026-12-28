import {
  createExportContent,
  findSlideFile,
  getDefaults,
  getImageId,
  mergeImportedSlides
} from "../../../views/settings/common";

const makeSlide = (slideName: string, values = {}) => ({ ...getDefaults(), slideName, ...values });
const makeFile = (key: number, id: string) => ({ key, content: { id, data: `data:${id}`, fileName: `${id}.png` } });

// same as the import from Settings: the key from json, then the key on this computer
const importJson = (slides, json, localFiles = []) => {
  let nextKey = 100;
  const files = json.files.map(({ key, content, usedBy }) => ({
    importKey: key,
    id: content.id,
    key: localFiles.find(file => file.content.id === content.id)?.key ?? nextKey++,
    usedBy
  }));
  return mergeImportedSlides(slides, json.slides, files, localFiles);
};

describe("image id", () => {
  test("is short and depends only on the content", async () => {
    const id = await getImageId("data:image/png;base64,AAAA");
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(await getImageId("data:image/png;base64,AAAA")).toBe(id);
    expect(await getImageId("data:image/png;base64,AAAB")).not.toBe(id);
  });
});

describe("findSlideFile", () => {
  const files = [makeFile(1, "sea"), makeFile(3, "sky")];
  test.each([
    ["id, even when the key is of another image", { pageBackgroundImageId: "sea", pageBackgroundImageKey: 3 }, 1],
    [
      "missing id: no image, never the one with the same key",
      { pageBackgroundImageId: "x", pageBackgroundImageKey: 3 }
    ],
    ["old slide, by key", { pageBackgroundImageKey: 3 }, 3],
    ["old slide, missing key", { pageBackgroundImageKey: 7 }],
    ["no image", {}]
  ])("%s", (_, values, key = undefined) => {
    expect(findSlideFile(makeSlide("Main", values), files)?.key).toBe(key);
  });
});

describe("export", () => {
  const files = [makeFile(1, "sea"), makeFile(3, "sky")];
  const slides = [
    makeSlide("Main", { pageBackgroundImageKey: 3 }),
    makeSlide("Other PC", { pageBackgroundImageKey: 3, pageBackgroundImageId: "sun" })
  ];

  test("all: key of this computer and image id", () => {
    const json = createExportContent(slides, files);
    expect(json.files).toEqual(files);
    expect(json.slides[0]).toMatchObject({ pageBackgroundImageKey: 3, pageBackgroundImageId: "sky" });
    // key 3 is another image here
    expect(json.slides[1]).toMatchObject({ pageBackgroundImageKey: -1, pageBackgroundImageId: "sun" });
  });

  test("images only", () => {
    const json = createExportContent(slides, files, "images");
    expect(json.slides).toEqual([]);
    expect(json.files.map(({ key, usedBy }: any) => [key, usedBy])).toEqual([
      [1, []],
      [3, ["Main"]]
    ]);
  });

  test("settings only", () => {
    const json = createExportContent(slides, files, "settings");
    expect(json.files).toEqual([]);
    expect(json.slides.map(slide => slide.pageBackgroundImageId)).toEqual(["sky", "sun"]);
  });

  test("one slide: only its image", () => {
    expect(createExportContent([slides[0]], files, "slide").files).toEqual([files[1]]);
  });
});

describe("import", () => {
  const files = [makeFile(3, "sky")];
  const slides = [makeSlide("Main", { pageBackgroundImageKey: 3 }), makeSlide("Simple")];
  const json = createExportContent(slides, files);
  // exported before 2.26.0
  const oldJson = { slides: slides.map(({ pageBackgroundImageId, ...slide }) => slide), files };

  test.each([
    ["new", json],
    ["old", oldJson]
  ])("same account, images missing: only the id is added (%s export)", (_, content) => {
    expect(importJson(slides, content)).toEqual([{ ...slides[0], pageBackgroundImageId: "sky" }, slides[1]]);
  });

  test("on the same computer nothing changes", () => {
    expect(importJson(slides, json, files)).toEqual(slides);
  });

  test("twice: nothing more is added", () => {
    const once = importJson(slides, json);
    expect(importJson(once, json, [makeFile(100, "sky")])).toEqual(once);
  });

  test("the slide has another image on this computer: copy", () => {
    const result = importJson(slides, json, [makeFile(3, "sea")]);
    expect(result.slice(0, 2)).toEqual(slides);
    expect(result.slice(2)).toEqual([
      { ...slides[0], slideName: "Main (copy)", pageBackgroundImageKey: 100, pageBackgroundImageId: "sky" }
    ]);
  });

  test("different settings: copy", () => {
    const changed = [{ ...slides[0], verseColor: "#ff0000" }, slides[1]];
    expect(importJson(changed, json).map(slide => slide.slideName)).toEqual(["Main", "Simple", "Main (copy)"]);
  });

  test("another account: new slides with their images", () => {
    const [first, ...added] = importJson([makeSlide("Mine")], json);
    expect(first.slideName).toBe("Mine");
    expect(added).toEqual([{ ...slides[0], pageBackgroundImageKey: 100, pageBackgroundImageId: "sky" }, slides[1]]);
  });

  test("images only: id added to the old slides with the same name and key", () => {
    const images = createExportContent(slides, files, "images");
    const others = [makeSlide("Another", { pageBackgroundImageKey: 3 }), makeSlide("Main")];
    expect(importJson([...slides, ...others], images)).toEqual([
      { ...slides[0], pageBackgroundImageId: "sky" },
      slides[1],
      ...others
    ]);
  });

  test("images only: an image visible on this computer is kept", () => {
    expect(importJson(slides, createExportContent(slides, files, "images"), [makeFile(3, "sea")])).toEqual(slides);
  });

  test("settings only: the image id is kept, the image is used when it exists", () => {
    const settings = createExportContent(slides, files, "settings");
    const mine = [makeSlide("Mine")];
    expect(importJson(mine, settings)[1]).toMatchObject({ pageBackgroundImageKey: -1, pageBackgroundImageId: "sky" });
    expect(importJson(mine, settings, [makeFile(8, "sky")])[1]).toMatchObject({
      pageBackgroundImageKey: 8,
      pageBackgroundImageId: "sky"
    });
  });
});
