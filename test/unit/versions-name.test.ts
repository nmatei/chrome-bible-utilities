/**
 * @jest-environment jsdom
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const read = (file: string) => fs.readFileSync(path.join(__dirname, "../../views/bibles/bible.com", file), "utf8");

// jsdom has no layout: the elements inside .not-displayed have no boxes, as in the browser
function getVersionsName(html: string) {
  document.body.innerHTML = html;
  const $$ = (selector: string) =>
    Array.from(document.querySelectorAll(selector)).map(el => ({
      innerText: el.textContent,
      getClientRects: () => (el.closest(".not-displayed") ? [] : [{}])
    }));
  const context: any = vm.createContext({ $$, $: () => null });
  vm.runInContext(read("selectors.js") + read("common.js"), context);
  return JSON.parse(JSON.stringify(context.getVersionsName()));
}

const popover = (content: string) => `<button id="headlessui-popover-button-_R_1_">${content}</button>`;
const dialog = (content: string, attrs = "") => `<button aria-haspopup="dialog" ${attrs}>${content}</button>`;

describe("getVersionsName", () => {
  it("parallel view: ignores the button of the phone toolbar when it is not displayed", () => {
    const html = `
      <div class="z-docked"><div class="not-displayed">${popover("<div>VDC</div>")}</div>
        ${popover("<div><svg></svg></div>")}</div>
      <div class="z-docked">${popover("<div>VDC</div>")}${popover("<div>KJV</div>")}</div>`;
    expect(getVersionsName(html)).toEqual(["VDC", "KJV"]);
  });

  it("version buttons that open a dialog, without the chapter picker", () => {
    const html = `
      <div class="not-displayed">${dialog("<span>KJV</span>")}</div>
      <div class="z-docked">${dialog("<span>John 3</span>", 'aria-keyshortcuts="B"')}${dialog("<span>KJV</span>")}</div>`;
    expect(getVersionsName(html)).toEqual(["KJV"]);
  });

  it("no version button", () => {
    expect(getVersionsName("<h1>John 3</h1>")).toEqual([]);
  });
});
