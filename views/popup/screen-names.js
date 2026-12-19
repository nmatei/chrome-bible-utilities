// Opened from the toolbar popup ("Show screen names"): the permission prompt can't be
// shown in the popup itself (it closes when the prompt takes the focus).

async function showScreens() {
  const displays = await chrome.system.display.getInfo();
  const { screenLabels = {} } = await chrome.storage.local.get("screenLabels");
  const list = document.getElementById("screens");
  list.innerHTML = "";
  describeDisplays(displays, screenLabels)
    .sort((a, b) => a.number - b.number)
    .forEach(screen => {
      const item = document.createElement("li");
      item.textContent = `Screen ${screen.number} – ${screen.name}`;
      list.appendChild(item);
    });
}

async function allow() {
  const message = document.getElementById("message");
  try {
    await saveScreenLabels();
    message.textContent = "✅ Done, you can close this window.";
    document.getElementById("allow").hidden = true;
  } catch (e) {
    message.textContent =
      "❌ Permission not given. To change it later: chrome://settings/content/windowManagement (or the icon in the address bar).";
  }
  await showScreens();
}

async function init() {
  document.getElementById("allow").addEventListener("click", allow);
  if ((await getScreenNamesPermission()) === "granted") {
    await refreshScreenLabels();
    document.getElementById("allow").hidden = true;
    document.getElementById("message").textContent = "✅ Screen names are allowed.";
  }
  await showScreens();
}

init();
