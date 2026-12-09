const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdtemp, readFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

async function retry(check, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (true) {
    try { return await check(); }
    catch (error) {
      if (Date.now() >= deadline) throw error;
      await delay(250);
    }
  }
}

async function evaluate(url, expression) {
  const ws = new WebSocket(url);
  try {
    return await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Editor evaluation timed out")), 5_000);
      ws.addEventListener("open", () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true } })), { once: true });
      ws.addEventListener("error", () => reject(new Error("Could not connect to packaged editor")), { once: true });
      ws.addEventListener("message", (event) => {
        const { id, result, error } = JSON.parse(event.data);
        if (id !== 1) return;
        if (error || result.exceptionDetails) reject(new Error(JSON.stringify(error || result.exceptionDetails)));
        else resolve(result.result.value);
      });
      ws.addEventListener("close", () => clearTimeout(timeout), { once: true });
    });
  } finally { ws.close(); }
}

async function smoke(executable) {
  const profile = await mkdtemp(path.join(tmpdir(), "timesgate-packaged-"));
  const child = spawn(path.resolve(executable), [`--user-data-dir=${profile}`, "--remote-debugging-port=0"],
    { windowsHide: true, stdio: "ignore" });
  let launchError;
  const closed = new Promise((resolve) => child.once("close", resolve));
  child.on("error", (error) => { launchError = error; });
  try {
    const target = await retry(async () => {
      if (launchError) throw launchError;
      const [port] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n");
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1_000) });
      const pages = await response.json();
      const page = pages.find((item) => item.type === "page" && item.url === "timesgate://app/");
      assert.ok(page, "Packaged editor page did not open");
      return page;
    });
    const result = await retry(async () => {
      const status = await evaluate(target.webSocketDebuggerUrl, `(async () => {
        const screens = document.querySelectorAll('#screen-preview canvas').length;
        if (screens !== 5 || !document.querySelector('#studio-language option')) return { screens };
        const fonts = await fetch('/fonts/catalog.json').then(response => response.json());
        const templates = await fetch('/studio-templates.json').then(response => response.json());
        const font = fonts.find(item => item.preview);
        const glyphs = await fetch('/fonts/' + font.id + '.json').then(response => response.json());
        const rawFont = await fetch('/fonts/raw/' + font.id + '.bin');
        const update = await window.desktopUpdates.getState();
        return { screens, fonts: fonts.length, templates: templates.length, glyphs: Object.keys(glyphs).length,
          rawFontBytes: (await rawFont.arrayBuffer()).byteLength, updates: update.enabled };
      })()`);
      assert.equal(status.screens, 5, "Packaged editor modules did not initialize");
      return status;
    });
    assert.ok(result.fonts && result.templates && result.glyphs && result.rawFontBytes && result.updates,
      "Packaged editor is missing bundled resources or its desktop update bridge");
    console.log(JSON.stringify(result));
  } finally {
    child.kill();
    await closed;
    await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

smoke(process.argv[2]).catch((error) => { console.error(error); process.exitCode = 1; });
