const { app, BrowserWindow, clipboard, dialog, ipcMain, net, protocol, shell } = require("electron");
const { bindDesktopUpdates } = require("./desktop-updates.cjs");
const { desktopUpdateRepository } = require("./package.json");
const { readFile } = require("node:fs/promises");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

const scheme = "timesgate";
const origin = scheme + "://app";
const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/editor.js", ["editor.js", "text/javascript; charset=utf-8"]],
  ["/desktop-update-ui.mjs", ["desktop-update-ui.mjs", "text/javascript; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ["/timesgate-format.mjs", ["timesgate-format.mjs", "text/javascript; charset=utf-8"]],
  ["/element-usage.mjs", ["element-usage.mjs", "text/javascript; charset=utf-8"]],
  ["/studio-library.mjs", ["studio-library.mjs", "text/javascript; charset=utf-8"]],
  ["/studio-i18n.mjs", ["studio-i18n.mjs", "text/javascript; charset=utf-8"]],
  ["/studio-templates.json", ["studio-templates.json", "application/json; charset=utf-8"]],
]);
const policy = "default-src 'self'; img-src 'self' data: https://f.divoom-gz.com; object-src 'none'; frame-ancestors 'none'";

protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, supportFetchAPI: true } }
]);

let window;
function showWindow() {
  if (window) {
    if (window.isMinimized()) window.restore();
    if (!window.isVisible()) window.show();
    window.focus();
    return;
  }
  const editorWindow = new BrowserWindow({
    title: "TimesGate 表盘工具",
    width: 1440,
    height: 900,
    minWidth: 1050,
    minHeight: 680,
    backgroundColor: "#181a22",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "desktop-preload.cjs"),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    },
  });
  window = editorWindow;
  editorWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  editorWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(origin + "/")) event.preventDefault();
  });
  const reveal = () => {
    if (!editorWindow.isDestroyed() && !editorWindow.isVisible()) editorWindow.show();
  };
  editorWindow.once("ready-to-show", reveal);
  editorWindow.on("closed", () => { window = undefined; });
  editorWindow.loadURL(origin + "/").then(reveal, error => {
    if (editorWindow.isDestroyed()) return;
    dialog.showErrorBox("TimesGate 启动失败", error.message);
    editorWindow.close();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (window) showWindow(); });
  app.whenReady().then(async () => {
    const root = app.getAppPath();
    const { handleDesktopApi } = await import(pathToFileURL(path.join(root, "server.mjs")).href);
    protocol.handle(scheme, async (request) => {
      const url = new URL(request.url);
      if (url.hostname !== "app") return new Response(null, { status: 404 });
      if (url.pathname.startsWith("/api/")) return handleDesktopApi(request, url.pathname);
      if (request.method !== "GET") return new Response(null, { status: 405 });
      let file = staticFiles.get(url.pathname);
      if (url.pathname === "/fonts/catalog.json") file = ["fonts/catalog.json", "application/json"];
      if (/^\/fonts\/(?:\d+)\.json$/.test(url.pathname)) file = [url.pathname.slice(1), "application/json"];
      if (/^\/fonts\/raw\/\d+\.bin$/.test(url.pathname)) file = [url.pathname.slice(1), "application/octet-stream"];
      if (!file) return new Response(null, { status: 404 });
      try {
        const bytes = await readFile(path.join(root, file[0]));
        return new Response(bytes, { headers: { "content-type": file[1], "content-security-policy": policy } });
      } catch {
        return new Response(null, { status: 404 });
      }
    });
    bindDesktopUpdates({ app, ipcMain, shell, origin, getWindow: () => window,
      fetch: (url, options) => net.fetch(url, options),
      repository: desktopUpdateRepository, productPrefix: "TimesGate-Watchface-Editor-" });
    ipcMain.handle("desktop-clipboard:write-text", (event, text) => {
      if (event.sender !== window?.webContents || event.senderFrame?.url !== origin + "/" ||
          typeof text !== "string" || text.length > 20000) throw new Error("Invalid diagnostics request");
      clipboard.writeText(text);
    });
    showWindow();
  }).catch(error => {
    dialog.showErrorBox("TimesGate 启动失败", error.message);
    app.quit();
  });
  app.on("window-all-closed", () => app.quit());
}

