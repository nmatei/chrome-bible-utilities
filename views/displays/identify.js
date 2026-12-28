// The number of a screen, shown on it for a few seconds (views/background.js -> identifyScreens)
const params = new URLSearchParams(window.location.search);
document.title = `Screen ${params.get("number")}`;
document.getElementById("number").textContent = params.get("number");
document.getElementById("name").textContent = params.get("name");
