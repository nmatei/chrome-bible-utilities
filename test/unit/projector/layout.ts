/**
 * Simulated layout of the projector page: jsdom has no layout (offsetHeight / scrollWidth are always 0).
 *
 * Supports only what the texts from texts.ts use, with the sizes from views/projector/tab.css.
 * The font is Arial: the fallback from tab.css when Calibri is not installed (eg. Mac). Calibri is narrower,
 * so with it the real font sizes can be a little bigger.
 */

// width of the characters from " " (32) to "~" (126), in 1/1000 of the font size
const charWidths = {
  bold: [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
    556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833,
    722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611,
    556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389,
    280, 389, 584
  ],
  normal: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
    556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
    722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
    556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
    260, 334, 584
  ]
};

type Weight = keyof typeof charWidths;
type TextStyle = { weight: Weight; size?: number; smallCaps?: boolean; letterSpacing?: number };
// widths and heights are em * font size + px
type Size = { em: number; px: number };
type Block = { words: Size[]; space: Size; indent: number; height: (fontSize: number, lines: number) => number };

function charWidth(char: string, weight: Weight) {
  // ă -> a, non-breaking space / hyphen -> normal ones
  const base = char.normalize("NFD")[0].replace("\u00a0", " ").replace("\u2011", "-");
  const width = charWidths[weight][base.charCodeAt(0) - 32];
  if (width === undefined) {
    throw new Error(`no width for "${char}"`);
  }
  return width / 1000;
}

function textSize(text: string, { weight, size = 1, smallCaps, letterSpacing = 0 }: TextStyle): Size {
  const em = [...text].reduce((sum, char) => {
    const upper = char.toUpperCase();
    return sum + (smallCaps && upper !== char ? 0.7 * charWidth(upper, weight) : charWidth(char, weight));
  }, 0);
  return { em: em * size, px: text.length * letterSpacing };
}

const add = (a: Size, b: Size) => ({ em: a.em + b.em, px: a.px + b.px });

// words of an element; <sup> (the verse number) is glued to the first word with a non-breaking space
function getWords(el: Element, style: TextStyle): Size[] {
  const sup = el.querySelector("sup");
  const text = [...el.childNodes].filter(node => node !== sup).map(node => node.textContent);
  const words = text
    .join("")
    .trimEnd()
    .split(" ")
    .map(word => textSize(word, style));
  if (sup) {
    words[0] = add(textSize(sup.textContent, { ...style, size: 0.6 }), words[0]);
  }
  return words;
}

function countLines({ words, space, indent }: Block, fontSize: number, width: number) {
  const px = (size: Size) => size.em * fontSize + size.px;
  const available = width - indent * fontSize;
  let lines = 1;
  let x = 0;
  words.forEach(word => {
    if (x && x + px(space) + px(word) > available) {
      lines++;
      x = px(word);
    } else {
      x += (x && px(space)) + px(word);
    }
  });
  return lines;
}

// "line-height: normal" of Arial
const normalLineHeight = (fontSize: number) =>
  Math.round(0.905 * fontSize) + Math.round(0.212 * fontSize) + 0.033 * fontSize;

function textBlock(words: Size[], style: TextStyle, indent = 0): Block {
  return { words, space: textSize(" ", style), indent, height: (fontSize, lines) => lines * 1.3 * fontSize };
}

function listItem(li: Element): Block {
  const style: TextStyle = { weight: "normal" };
  const block = textBlock(getWords(li, style), style, 1);
  if (li.querySelector("input")) {
    // the checkbox doesn't scale with the text: 2.5em of its own font (13.33px) + margins
    const half = (2.5 * 13.33) / 2 + 3;
    block.words[0] = add(block.words[0], { em: 0, px: 4 + 2.5 * 13.33 + 0.5 * 13.33 });
    block.height = (fontSize, lines) => {
      // vertical-align: middle
      const firstLine =
        Math.max(0.9965 * fontSize, half + 0.26 * fontSize) + Math.max(0.3035 * fontSize, half - 0.26 * fontSize);
      return firstLine + (lines - 1) * 1.3 * fontSize;
    };
  }
  return block;
}

function getContent(root: Element) {
  const blocks: Block[] = [];
  let title: Element;
  let verses: Size[];
  [...root.children].forEach(el => {
    if (el.matches("h1")) {
      title = el;
    } else if (el.matches("p.verse")) {
      // display: inline => all the verses are in the same paragraph
      if (!verses) {
        verses = [];
        blocks.push(textBlock(verses, { weight: "bold" }));
      }
      verses.push(...getWords(el, { weight: "bold" }));
    } else if (el.matches("p")) {
      blocks.push(textBlock(getWords(el, { weight: "normal" }), { weight: "normal" }));
    } else if (el.matches("ul")) {
      blocks.push(...[...el.children].map(listItem));
    } else if (el.matches(".singlelines")) {
      // white-space: nowrap
      blocks.push(...[...el.children].map(() => textBlock([], { weight: "normal" })));
    } else {
      throw new Error(`layout not supported: ${el.outerHTML}`);
    }
  });
  return { title, blocks };
}

function titleHeight(title: Element, fontSize: number, screenWidth: number, width: number) {
  if (title.matches(".reference")) {
    // clamp(2vw, --referenceFontSize, 8vw), always on one line
    const size = Math.min(Math.max(0.02 * screenWidth, 40), 0.08 * screenWidth);
    return normalLineHeight(size) + 0.6 * size;
  }
  const size = 1.2 * fontSize;
  const style: TextStyle = { weight: "bold", smallCaps: true, letterSpacing: 3.2 };
  const words = getWords(title, style);
  const lines = countLines({ ...textBlock(words, style) }, size, width);
  return lines * normalLineHeight(size) + 0.6 * size;
}

/**
 * Show a text on a screen (fullscreen projector window)
 */
export function project(html: string, screen: { width: number; height: number }, padding = 5) {
  document.body.innerHTML = `<div id="root">${html}</div>`;
  document.body.removeAttribute("style");
  const { title, blocks } = getContent(document.getElementById("root"));
  const width = screen.width - 2 * padding;

  const measure = (fontSize: number) => {
    let height = 2 * padding + (title ? titleHeight(title, fontSize, screen.width, width) : 0);
    let lines = 0;
    blocks.forEach(block => {
      const blockLines = countLines(block, fontSize, width);
      lines += blockLines;
      height += block.height(fontSize, blockLines);
    });
    return { lines, height: Math.round(height) };
  };
  const steps: number[] = [];
  const getFontSize = () => parseFloat(document.body.style.fontSize);

  const define = (target: any, name: string, get: () => number) =>
    Object.defineProperty(target, name, { configurable: true, get });
  define(window, "innerWidth", () => screen.width);
  define(window, "innerHeight", () => screen.height);
  // min-height: 100%
  define(document.body, "offsetHeight", () => {
    const fontSize = getFontSize();
    if (steps[steps.length - 1] !== fontSize) {
      steps.push(fontSize);
    }
    return Math.max(screen.height, measure(fontSize).height);
  });
  document.querySelectorAll(".singlelines p").forEach(p => {
    const { em } = textSize(p.textContent, { weight: "normal" });
    define(p, "scrollWidth", () => Math.max(width, Math.ceil(em * getFontSize())));
  });

  return {
    measure,
    /** all the font sizes tried by adjustBodySize, in order: the last one is used */
    steps,
    /** what is seen on the screen: rows (without the title) and how much of the height is used, in % */
    result() {
      const fontSize = getFontSize();
      const { lines, height } = measure(fontSize);
      return { fontSize, lines, filled: Math.round((100 * height) / screen.height) };
    }
  };
}
