// Draws one moment of a scene, called by render.mjs: draw(state) resolves when the images are decoded

const BAR_TITLES = {
  displays: "Bible Displays",
  settings: "Bible Display Options",
  projector1: "Bible - Window 1",
  projector2: "Bible - Window 2",
  projector3: "Bible - Window 3"
};
const CURSOR = `<svg class="cursor" viewBox="0 0 24 24"><path d="M4 2v17l4.6-4.3 3 7 3.2-1.4-3-6.8H18z"
  fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const imageCache = new Map();

async function loadImage(file) {
  if (!imageCache.has(file)) {
    const img = new Image();
    img.src = "file://" + encodeURI(file);
    imageCache.set(
      file,
      img.decode().then(() => img)
    );
  }
  return imageCache.get(file);
}

const escapeText = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

// the big window uses the height, the projection windows share the other column
function getLayout(images, { hasHeadline = true, left = 0, overlap = 0 } = {}) {
  const W = innerWidth;
  const H = innerHeight;
  const gap = Math.round(W * 0.02);
  const headline = hasHeadline ? Math.round(H * 0.105) : gap;
  const bar = Math.round(H * 0.045);
  const [main, ...others] = Object.keys(images);
  const ratio = pane => imageSizes[images[pane]];
  const rects = {};
  const imageHeight = H - headline - bar - gap;
  const mainWidth = Math.round(imageHeight * ratio(main));
  rects[main] = { x: left + gap, y: headline, width: mainWidth, height: imageHeight };
  if (overlap) {
    // promo images: one projection window, big, over the corner of the page
    const projector = others[0];
    const projectorWidth = Math.round((W - left) * overlap);
    const height = projectorWidth / ratio(projector);
    rects[projector] = { x: W - gap - projectorWidth, y: H - gap * 2 - height - bar, width: projectorWidth, height };
    return { headline, bar, rects };
  }
  const x = left + mainWidth + gap * 2;
  const columnWidth = W - x - gap;
  const fixed = others.length * bar + (others.length - 1) * gap;
  const maxHeight = (H - headline - gap - fixed) / others.length;
  const width = Math.min(columnWidth, ...others.map(pane => maxHeight * ratio(pane)));
  const total = others.reduce((sum, pane) => sum + width / ratio(pane), fixed);
  let y = headline + (H - headline - gap - total) / 2;
  others.forEach(pane => {
    const height = width / ratio(pane);
    rects[pane] = { x: x + (columnWidth - width) / 2, y, width, height };
    y += height + bar + gap;
  });
  return { headline, bar, rects };
}

const imageSizes = {}; // width / height by file

async function loadImages(images) {
  for (const file of Object.values(images)) {
    const { naturalWidth, naturalHeight } = await loadImage(file);
    imageSizes[file] = naturalWidth / naturalHeight;
  }
}

function drawWindows(images, { rects, bar }, { url = "", titles = {} }) {
  return Object.entries(images)
    .map(([pane, file]) => {
      const { x, y, width, height } = rects[pane];
      const cls = pane.startsWith("projector") ? "window dark" : "window";
      return `<div class="${cls}" style="left:${x}px;top:${y}px;width:${width}px;height:${height + bar}px">
        <div class="bar"><i></i><i></i><i></i><span>${escapeText(pane === "bible" ? url : titles[pane] || BAR_TITLES[pane])}</span></div>
        <img data-file="${file}"></div>`;
    })
    .join("");
}

function getPoint({ pane, fx, fy }, { rects, bar }) {
  const { x, y, width, height } = rects[pane];
  return { x: x + width * fx, y: y + bar + height * fy };
}

const ease = p => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/**
 * @param {Object} state
 *   card: html of a card, instead of a scene
 *   images: { pane: file }, url, titles (of the windows), caption, cursor, from, progress (0..1 from `from` to `cursor`), click, keys
 *   fade: 0..1
 */
async function draw(state) {
  let html = "";
  if (state.images) {
    await loadImages(state.images);
    const layout = getLayout(state.images, state.layout);
    document.body.style.setProperty("--headline", layout.headline + "px");
    document.body.style.setProperty("--bar", layout.bar + "px");
    html += drawWindows(state.images, layout, state);
    html += state.caption ? `<div class="headline">${escapeText(state.caption)}</div>` : "";
    if (state.cursor) {
      let { x, y } = getPoint(state.cursor, layout);
      if (state.from && state.progress < 1) {
        const from = getPoint(state.from, layout);
        const p = ease(state.progress);
        x = from.x + (x - from.x) * p;
        y = from.y + (y - from.y) * p;
      }
      const position = `style="left:${x}px;top:${y}px"`;
      html +=
        (state.click ? `<div class="ripple" ${position}></div>` : "") + CURSOR.replace("<svg", `<svg ${position}`);
    }
    if (state.keys) {
      const main = Object.values(layout.rects)[0];
      const keys = state.keys.split("+").map(key => `<kbd>${escapeText(key.trim())}</kbd>`);
      html += `<div class="keys" style="left:${main.x + main.width / 2}px;bottom:${innerHeight * 0.06}px">${keys.join("+")}</div>`;
    }
  }
  html += state.card || "";
  html += state.fade ? `<div class="fade" style="opacity:${state.fade}"></div>` : "";
  document.body.innerHTML = html;
  await Promise.all(
    [...document.images].map(async img => {
      if (img.dataset.file) {
        img.replaceWith((await loadImage(img.dataset.file)).cloneNode());
      } else {
        await img.decode();
      }
    })
  );
  await Promise.all([...document.images].map(img => img.decode()));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}
