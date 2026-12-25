const SIZE = 64;
const COLORS = { 1: "#1565c0", 2: "#c2410c" };

async function drawLogo(ctx) {
  const logo = new Image();
  logo.src = chrome.runtime.getURL("views/icons/icon-128.png");
  try {
    await logo.decode();
    ctx.drawImage(logo, 0, 0, SIZE, SIZE);
  } catch (e) {
    // the number alone is enough
  }
}

function drawNumber(ctx, index) {
  const center = 40;
  ctx.beginPath();
  ctx.arc(center, center, 22, 0, 2 * Math.PI);
  ctx.fillStyle = COLORS[index] || COLORS[1];
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 36px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(index), center, center + 2);
}

/**
 * Window icon (title bar, taskbar): the extension logo with the window number on it,
 * to tell the projection windows apart.
 * @param {Number} index - window 1 or 2
 */
export async function showWindowNumber(index) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  await drawLogo(ctx);
  drawNumber(ctx, index);

  document.querySelectorAll('link[rel="icon"]').forEach(link => link.remove());
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.type = "image/png";
  icon.href = canvas.toDataURL("image/png");
  document.head.append(icon);
}
