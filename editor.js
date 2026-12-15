import {
  anykaAnimationFrameLimit, anykaScreenSize, decodeAnykaJpeg, fitWatchfaceFont, hasCustomTextSettings, isAnykaBackground,
  lanWatchfaceElementIds, packAnykaBackgroundAsset, readAnykaBackgroundAsset, supportsWatchfaceFont, unsupportedLanElements,
  selectableWatchfaceElementIds, watchfaceElementGroups, watchfaceImageElementIds, watchfaceLayerLabel, watchfaceLayerMinWidth,
} from "./timesgate-format.mjs";
import {
  isStudioCover, normalizeStudioDesign, readStudioDesign, readStudioDesigns, readStudioTemplates,
  saveStudioDesigns, saveStudioTemplates, studioCoverWidth, studioCoverHeight, studioDescription, splitStudioBindings, studioDesignVisibleOn, studioRequest,
} from "./studio-library.mjs";
import { studioLanguages, translateStudio } from "./studio-i18n.mjs";
import { elementUsage, gifFrameIndexes } from "./element-usage.mjs";
import { wireDesktopUpdateUi } from "./desktop-update-ui.mjs";

const languageKey = "timesgate-studio-language";
const preferredLocale = stored(languageKey, "zh-CN");
const locale = studioLanguages.some(([code]) => code === preferredLocale) ? preferredLocale : "zh-CN";
const t = (source, values) => translateStudio(locale, source, values);

document.documentElement.lang = locale;
document.title = t(document.title);
const staticText = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
for (let node = staticText.nextNode(); node; node = staticText.nextNode()) {
  const source = node.nodeValue.trim();
  if (source) node.nodeValue = node.nodeValue.replace(source, () => t(source));
}
for (const node of document.querySelectorAll("[aria-label], [placeholder], [alt]")) {
  for (const attr of ["aria-label", "placeholder", "alt"]) {
    if (node.hasAttribute(attr)) node.setAttribute(attr, t(node.getAttribute(attr)));
  }
}

const fontResponse = await fetch("/fonts/catalog.json");
if (!fontResponse.ok) throw new Error("TimesGate 字库加载失败");
const factoryFonts = await fontResponse.json();
const fontById = new Map(factoryFonts.map(font => [font.id, font]));
const glyphsById = new Map();
const fontLabels = { 0: "点阵", 1: "图像字形", 2: "整屏动画", 3: "彩色字形" };

function labelFont(font) {
  return "#" + font.id + " · " + t(fontLabels[font.type]) + " · " + font.w + "×" + font.h;
}

function readGlyphs(id) {
  if (!glyphsById.has(id)) {
    glyphsById.set(id, fetch("/fonts/" + id + ".json")
      .then(response => response.ok ? response.json() : null)
      .catch(() => null));
  }
  return glyphsById.get(id);
}

async function drawGlyphs(ctx, text, font, item) {
  if (!font?.preview) return false;
  const glyphs = await readGlyphs(font.id);
  if (!glyphs || [...text].some(char => !glyphs[char])) return false;
  const packed = Number.parseInt(item.color.slice(1), 16);
  const rgba = [packed >> 16, packed >> 8 & 255, packed & 255, 255];
  const shade = Number.parseInt((item.backgroundColor ?? "#000000").slice(1), 16);
  const shadeRgba = [shade >> 16, shade >> 8 & 255, shade & 255, 255];
  const gap = Math.max(1 - font.w, item.spacing ?? 1);
  const available = Math.max(0, item.w - (text.length * font.w + (text.length - 1) * gap));
  const x = item.x + (item.align === 4 ? 0 : item.align === 5 ? available : Math.floor(available / 2));
  const y = item.y + Math.floor((item.h - font.h) / 2);
  for (const [j, char] of [...text].entries()) {
    const bytes = atob(glyphs[char]);
    const image = new ImageData(font.w, font.h);
    if (font.type === 3) {
      image.data.set(Uint8Array.from(bytes, c => c.charCodeAt(0)));
    } else {
      for (let i = 0; i < bytes.length; i++) {
        const channel = bytes.charCodeAt(i);
      if (channel) image.data.set(channel === 1 ? rgba : shadeRgba, i * 4);
      }
    }
    const stamp = canvas(font.w, font.h);
    stamp.getContext("2d").putImageData(image, 0, 0);
    ctx.drawImage(stamp, x + j * (font.w + gap), y);
  }
  return true;
}

const byId = (id) => document.getElementById(id);
const elementGroups = watchfaceElementGroups.map(({ label, items }) => ({
  label,
  items: items.map(([id, name, symbol]) => ({
    id, group: label, symbol: "DIVOOM_CLOCK_DISP_SUPPORT_" + symbol,
    name: localizedElementName(name, symbol),
  })),
}));
function localizedElementName(name, symbol) {
  const localized = t(name);
  if (locale.startsWith("zh") || localized !== name) return localized;
  return symbol.replaceAll("_", " ").toLowerCase().replace(/^./, char => char.toUpperCase());
}

const elementsById = new Map(elementGroups.flatMap(group => group.items.map(item => [item.id, item])));
const selectableElementGroups = elementGroups.map(({ label, items }) => ({
  label, items: items.filter(item => selectableWatchfaceElementIds.has(item.id)),
}));
const elementLabel = (item) => item.id + " | " + item.name;
const elementDescriptions = {
  2: "本地时间的分钟。使用两位数字，范围 00–59。",
  3: "本地时间的小时。使用两位数字，设备按当前时间制显示。",
  8: "公历日期的日。使用两位数字，月初补零。",
  37: "当前星期的英文三字母缩写，如 MON、FRI。",
};
const groupDescriptions = {
  "时间": ["读取设备本地时钟或所选城市的时间。", "Uses the device clock or the time in the selected city."],
  "日期与星期": ["按当前日期计算，具体显示方式由该元素定义。", "Derived from the current date using this element’s display format."],
  "天气与环境": ["使用设备天气或环境数据，部分元素还需要图标资源。", "Uses device weather or environmental data. Some elements also need icon assets."],
  "农历与天文": ["用于显示农历、节气或日月潮汐等天文信息。", "Displays lunar calendar, solar terms or astronomical data such as sun, moon and tides."],
  "图片与动画": ["该类型使用设备图像或动画资源，普通数字字体与其用途不同。", "Uses device image or animation assets."],
  "音乐与声音": ["由设备音频、音量或音乐应用数据驱动。", "Driven by device audio, noise levels or music apps."],
  "网络与应用": ["需由相应应用配置提供数据、文本或图像。", "Requires data, text or images supplied by an app configuration."],
  "文本与计时": ["显示消息或在设备上运行的计时数据。", "Displays messages or timing data maintained by the device."],
  "LCD 数字部件": ["与整屏 LCD 数字配置配合使用，控制指定位置的一位数字或分隔符。", "Works with a full-screen LCD configuration and displays one digit or separator."],
  "时间信息": ["读取设备本地时钟或所选城市的时间。", "Uses the device clock or the time in the selected city."],
  "天气": ["使用设备天气或环境数据。", "Uses device weather or environmental data."],
  "网络数据": ["需由相应应用配置提供数据、文本或图像。", "Uses data from the associated app configuration."],
};
function elementDescription(item) {
  if (elementDescriptions[item.id]) return t(elementDescriptions[item.id]);
  if (watchfaceImageElementIds.has(item.id)) return t("使用该元素自己的图像素材。");
  return groupDescriptions[item.group]?.[locale === "zh-CN" ? 0 : 1] ?? "";
}
const size = anykaScreenSize;
const count = 5;
const layerLimit = 4;
const selectedDeviceKey = "timesgate-selected-device-v1";
const openDesignKey = "timesgate-open-design";
const uploadsKey = "timesgate-upload-history-v1";
const color = "#76ffc6";
const previews = [];
const thumbnails = [];
const images = new Map();
const backgroundLoads = new WeakMap();
const layerMediaLoads = new WeakMap();
const layerPreviewTexts = new WeakMap();

function stored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

let designStoreAvailable = true;
let designs = await readStudioDesigns().catch(() => {
  designStoreAvailable = false;
  return undefined;
}) ?? stored("timesgate-designs-v1", undefined) ?? [createProject(true)];
designs = designs.flatMap(splitStudioBindings);
const uploadHistory = stored(uploadsKey, {});
let lanDevices = new Map();
let device;
let designDeviceId = "";
let connecting = false;
let refreshingDevices = false;
let syncingDevice;
let busy = false;
let submissionTarget;
let applyCheck;
let elementUsageExpanded = false;
const downloadedDeviceConfigs = new WeakMap();
let index = 0;
let previewOnly = false;
let saveTimer;
let saveRevision = 0;

function layer(type, x = 16, y = 26, w = 96, h = 70) {
  return { type, x, y, w, h, color };
}

function createProject(sample = false) {
  const project = {
    id: crypto.randomUUID(), name: t(sample ? "极光时钟" : "未命名表盘"),
    screens: Array.from({ length: count }, () => ({ bg: "#101629", layers: [] })),
  };
  if (sample) {
    project.screens.forEach((screen, i) => { screen.preset = i + 1; });
    project.screens[0].layers.push(layer(3));
    project.screens[1].layers.push(layer(2));
    project.screens[2].layers.push(layer(37, 22, 23, 84, 36), layer(8, 24, 62, 80, 46));
  }
  return project;
}

function visibleDesigns() {
  return designs.filter(design => studioDesignVisibleOn(design, designDeviceId));
}

function designSelectionKey() {
  return designDeviceId ? openDesignKey + "-" + designDeviceId : openDesignKey;
}

function preferredDesign(available) {
  const storedId = stored(designSelectionKey(), stored(openDesignKey, ""));
  return available.find(item => item.id === storedId) ?? available[0] ?? createProject();
}

let project = preferredDesign(visibleDesigns());
let selected = project.screens[index].layers.length ? 0 : -1;
let listSelectedLayer = null;

async function save() {
  clearTimeout(saveTimer);
  const revision = ++saveRevision;
  const currentId = designs.includes(project) ? project.id : null;
  const selectionKey = designSelectionKey();
  try {
    if (!designStoreAvailable) throw new Error("无法读取设计库");
    await saveStudioDesigns(designs);
    if (revision === saveRevision) {
      try { if (currentId) localStorage.setItem(selectionKey, JSON.stringify(currentId)); }
      catch { /* The design library is already saved. */ }
      byId("save-state").textContent = t("已保存");
    }
    return true;
  } catch {
    if (revision === saveRevision) byId("save-state").textContent = t("保存失败，存储空间不足");
    return false;
  }
}

const desktopUpdateLabels = {
  "desktopUpdate.check": "检查更新",
  "desktopUpdate.install": "立即更新",
  "desktopUpdate.continue": "继续安装",
  "desktopUpdate.downloadPage": "打开下载页",
  "desktopUpdate.checking": "正在检查 GitHub 上的更新…",
  "desktopUpdate.current": "当前已是最新版本。",
  "desktopUpdate.available": "发现新版本 {version}。",
  "desktopUpdate.prerelease": "发现预发行版 {version}。",
  "desktopUpdate.downloading": "正在下载 {version}… {percent}%",
  "desktopUpdate.ready": "版本 {version} 已下载。",
  "desktopUpdate.installing": "正在启动安装程序，编辑器即将关闭。",
  "desktopUpdate.checkFailed": "暂时无法检查更新。请检查网络后重试。",
  "desktopUpdate.applyFailed": "更新失败，请重试。",
  "desktopUpdate.saveFirst": "更新已下载，请保存当前设计并等待设备操作完成，然后继续安装。",
  "desktopUpdate.dismiss": "关闭",
};
wireDesktopUpdateUi({
  t: (key, values) => t(desktopUpdateLabels[key], values),
  editorPanels: [...document.querySelectorAll("main, .top-nav, .device-bar")],
  prepareInstall: () => !busy && !connecting && !syncingDevice && save()
});

function changed(structure = false) {
  if (!designs.includes(project)) {
    designs.push(project);
    showProjectList();
  }
  byId("save-state").textContent = t("正在保存");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 220);
  if (structure) showPanels();
  applyCheck = undefined;
  showDevice();
  drawPreviews();
  refreshAppPreview();
}

function button(label, action, pressed) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = t(label);
  element.addEventListener("click", action);
  if (pressed !== undefined) element.setAttribute("aria-pressed", pressed);
  return element;
}

function element(tag, value) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  return node;
}

function setScreen(i) {
  if (i !== index) selected = project.screens[i].layers.length ? 0 : -1;
  index = i;
  showPanels();
  drawPreviews();
}

function canvas(width = size, height = size) {
  const node = document.createElement("canvas");
  node.width = width;
  node.height = height;
  return node;
}

const selectionBox = element("span");
selectionBox.className = "layer-selection";
for (const direction of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
  const handle = element("span");
  handle.dataset.handle = direction;
  handle.style.cursor = direction + "-resize";
  selectionBox.append(handle);
}

function hitLayer(layers, px, py) {
  // Prefer a manual list choice, then the smallest box, breaking ties in paint order.
  let hit = -1;
  let minArea = Infinity;
  for (const [i, layer] of layers.entries()) {
    const { x, y, w, h } = layer;
    if (px < x || px >= x + w || py < y || py >= y + h) continue;
    if (layer === listSelectedLayer) return i;
    if (w * h <= minArea) {
      hit = i;
      minArea = w * h;
    }
  }
  return hit;
}

let drag;
function bindLayerDrag(surface, picture, i) {
  surface.onpointerdown = event => {
    if (previewOnly || drag || event.button !== 0) return;
    const rect = picture.getBoundingClientRect();
    const scale = size / (rect.width - 2);
    const layers = project.screens[i].layers;
    if (!event.target.dataset.handle) {
      const px = (event.clientX - rect.left - 1) * scale;
      const py = (event.clientY - rect.top - 1) * scale;
      const hit = hitLayer(layers, px, py);
      if (hit < 0) return;
      if (i !== index || selected !== hit) {
        index = i;
        selected = hit;
        showPanels();
        drawPreviews();
      }
    }
    const item = layers[selected];
    if (!item) return;
    const font = fontById.get(item.fontId);
    drag = {
      item, start: { ...item }, scale, pointer: event.pointerId, handle: event.target.dataset.handle,
      left: event.clientX, top: event.clientY,
      minW: Math.max(watchfaceLayerMinWidth(item.type, font?.w), font?.w || 0),
      minH: Math.max(8, font?.h || 0)
    };
    event.target.setPointerCapture(event.pointerId);
  };
  surface.onpointermove = event => {
    if (drag?.pointer !== event.pointerId || previewOnly || i !== index ||
        project.screens[i].layers[selected] !== drag.item) return;
    const { item, start, scale, handle, minW, minH } = drag;
    const { x, y, w, h } = start;
    const dx = Math.round((event.clientX - drag.left) * scale);
    const dy = Math.round((event.clientY - drag.top) * scale);
    const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
    if (!handle) {
      item.x = clamp(x + dx, 0, size - w);
      item.y = clamp(y + dy, 0, size - h);
    } else {
      if (handle.includes("w")) {
        item.x = clamp(x + dx, 0, x + w - minW);
        item.w = x + w - item.x;
      } else if (handle.includes("e")) item.w = clamp(w + dx, minW, size - x);
      if (handle.includes("n")) {
        item.y = clamp(y + dy, 0, y + h - minH);
        item.h = y + h - item.y;
      } else if (handle.includes("s")) item.h = clamp(h + dy, minH, size - y);
    }
    for (const input of document.querySelectorAll("#inspector [data-geometry]")) {
      input.value = item[input.dataset.geometry];
    }
    drawPreviews();
  };
  surface.onpointerup = surface.onpointercancel = surface.onlostpointercapture = event => {
    if (drag?.pointer !== event.pointerId) return;
    const { item, start } = drag;
    drag = null;
    if (project.screens[i].layers.includes(item) && ["x","y","w","h"].some(key => item[key] !== start[key])) changed(true);
  };
}

for (let i = 0; i < count; i++) {
  const screen = button("", () => setScreen(i), false);
  screen.className = "screen";
  const picture = canvas();
  const surface = element("span");
  surface.className = "layer-surface";
  surface.append(picture);
  bindLayerDrag(surface, picture, i);
  screen.append(surface, element("span", String(i + 1)));
  screen.setAttribute("aria-label", t("屏 {n}", { n: i + 1 }));
  byId("screen-preview").append(screen);
  previews.push(picture);

  const row = button("", () => setScreen(i), false);
  row.className = "screen-row";
  const thumbnail = canvas(36, 36);
  thumbnail.setAttribute("aria-hidden", "true");
  row.setAttribute("aria-label", t("屏 {n}", { n: i + 1 }));
  row.append(thumbnail, element("span", String(i + 1)));
  byId("screen-list").append(row);
  thumbnails.push(thumbnail);
}

function presetBackground(ctx, preset) {
  const glow = ctx.createLinearGradient(0, 0, 0, 128);
  glow.addColorStop(0, "#0b102b");
  glow.addColorStop(.58, "#1c1753");
  glow.addColorStop(1, "#171b40");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 2) {
    const y = 58 - Math.sin(x / 28 + preset / 2) * 29 - Math.sin(x / 14) * 12;
    for (let h = 0; h < 13; h++) {
      ctx.fillStyle = "rgba(47,238,176," + ((13 - h) / (preset === 4 ? 24 : 43)) + ")";
      ctx.fillRect(x, Math.round(y + h * 2), 2, 2);
    }
    const mountain = 112 - Math.sin(x * 0.06 + preset) * 7 - Math.cos(x * .18) * 6;
    if (preset !== 5) {
      ctx.fillStyle = "#28265a";
      ctx.fillRect(x, mountain, 2, 128 - mountain);
      ctx.fillStyle = "#49398d";
      ctx.fillRect(x, mountain, 2, 2);
    }
  }
  ctx.fillStyle = "#d4cafa";
  for (let i = 0; i < 29; i++) {
    const x = (7 + i * 31 + preset * 19) % 126;
    const y = (3 + i * 17 + preset * 11) % 80;
    ctx.fillRect(x, y, i % 8 ? 1 : 2, i % 8 ? 1 : 2);
  }
}

function getImage(url) {
  let decoded = images.get(url);
  if (decoded) images.delete(url);
  else {
    const img = new Image();
    img.src = url;
    decoded = img.decode().then(() => img);
  }
  images.set(url, decoded);
  if (images.size > count * anykaAnimationFrameLimit + 32) images.delete(images.keys().next().value);
  return decoded;
}

function layerText(type, simulated) {
  const date = new Date(simulated);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (value) => String(value).padStart(2, "0");
  if (type === 1) return pad(date.getSeconds());
  if (type === 3) return pad(date.getHours());
  if (type === 2) return pad(date.getMinutes());
  if (type === 4 || type === 5) {
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()];
    return time.slice(0, type === 4 ? 2 : 3).map(pad).join(":");
  }
  if (type === 15 || type === 273) return date.getHours() < 12 ? "AM" : "PM";
  if (type === 7) return String(date.getFullYear());
  if (type === 8) return pad(date.getDate());
  if (type === 9) return pad(date.getMonth() + 1);
  if (type === 37) return ["SUN","MON","TUE","WED","THU","FRI","SAT"][date.getDay()];
  return "";
}

function drawCatalogElement(ctx, item, text, fontSize) {
  const { x, y, w, h, color } = item;
  ctx.save();
  if (!text) {
    ctx.fillStyle = "rgba(25, 31, 41, .8)";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = color;
    ctx.setLineDash([2, 2]);
    ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
  }
  ctx.font = "600 " + (text ? fontSize || Math.floor(h * .8) : Math.min(12, h - 2)) + "px sans-serif";
  ctx.fillStyle = color;
  ctx.textAlign = item.align === 4 ? "left" : item.align === 5 ? "right" : "center";
  ctx.textBaseline = "middle";
  const anchor = item.align === 4 ? x + 2 : item.align === 5 ? x + w - 2 : x + w / 2;
  ctx.letterSpacing = (item.spacing ?? 1) + "px";
  if (text && item.backgroundColor && item.backgroundColor !== "#000000") {
    ctx.strokeStyle = item.backgroundColor;
    ctx.lineWidth = 2;
    ctx.strokeText(text, anchor, y + h / 2, w - 4);
  }
  ctx.fillText(text || elementsById.get(item.type)?.name || String(item.type), anchor, y + h / 2, w - 4);
  ctx.restore();
}

async function draw(node, screen, options) {
  const ctx = node.getContext("2d", { alpha: false });
  ctx.fillStyle = screen.bg;
  ctx.fillRect(0, 0, size, size);
  if (screen.preset) presetBackground(ctx, screen.preset);
  const animation = screen.animation;
  const image = animation && options.animationTime !== undefined
    ? animation.frames[Math.floor(options.animationTime / animation.delay) % animation.frames.length]
    : screen.image;
  if (image) ctx.drawImage(await getImage(image), 0, 0, size, size);
  if (options.time) {
    for (const item of screen.layers) {
      ctx.save();
      ctx.globalAlpha = (item.opacity ?? 100) / 100;
      ctx.beginPath();
      ctx.rect(item.x, item.y, item.w, item.h);
      ctx.clip();
      try {
        if (item.media) {
          const { frames, delay } = item.media;
          const frame = frames[Math.floor((options.animationTime ?? 0) / delay) % frames.length];
          ctx.drawImage(await getImage(frame), 0, 0, item.media.width ?? size, item.media.height ?? size,
            item.x, item.y, item.w, item.h);
          continue;
        }
        const override = options.usePreviewText ? layerPreviewTexts.get(item) : "";
        const text = override || layerText(item.type, options.time);
        const native = fontById.get(item.fontId || fitWatchfaceFont(item.type, item.w, item.h)?.id);
        if (text && await drawGlyphs(ctx, text, native, item)) continue;
        drawCatalogElement(ctx, item, text, native && Math.round(native.h / .75));
      } finally {
        ctx.restore();
      }
    }
  }
  if (options.grid) {
    ctx.fillStyle = "#ffffff28";
    for (let n = 8; n < size; n += 8) {
      ctx.fillRect(n, 0, 1, size);
      ctx.fillRect(0, n, size, 1);
    }
  }
}

let drawRevision = 0;
let animationTimer;
async function drawPreviews() {
  clearTimeout(animationTimer);
  const item = !previewOnly && project.screens[index].layers[selected];
  if (item) {
    const surface = previews[index].parentElement;
    if (selectionBox.parentElement !== surface) surface.append(selectionBox);
    const percent = value => value / size * 100 + "%";
    Object.assign(selectionBox.style, {
      left: percent(item.x), top: percent(item.y), width: percent(item.w), height: percent(item.h)
    });
  } else selectionBox.remove();
  const revision = ++drawRevision;
  const animationTime = performance.now();
  const zoom = byId("zoom").value;
  byId("screen-preview").classList.toggle("fixed", zoom !== "fit");
  const frames = await Promise.all(project.screens.map(async (screen, i) => {
    const frame = canvas();
    await draw(frame, screen, {
      time: byId("simulation").value,
      usePreviewText: true,
      animationTime,
      grid: !previewOnly && i === index && byId("grid").checked,
    });
    return frame;
  })).catch(() => null);
  if (!frames || revision !== drawRevision) return;
  previews.forEach((target, i) => {
    target.style.width = zoom === "fit" ? "" : (size * Number(zoom) + 2) + "px";
    target.closest(".screen").setAttribute("aria-pressed", !previewOnly && i === index);
    target.getContext("2d").drawImage(frames[i], 0, 0);

    const thumbnail = thumbnails[i];
    const ctx = thumbnail.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frames[i], 0, 0, thumbnail.width, thumbnail.height);
  });
  const cover = byId("current-design-cover");
  if (cover) paintCover(cover, frames);
  if (view === "edit") {
    const delays = project.screens.flatMap(screen => [
      ...(screen.animation ? [screen.animation.delay] : []),
      ...screen.layers.filter(item => item.media?.frames.length > 1).map(item => item.media.delay),
    ]);
    if (delays.length) {
      const nextFrame = Math.min(...delays.map(delay => delay - animationTime % delay));
      animationTimer = setTimeout(drawPreviews, Math.max(12, nextFrame - (performance.now() - animationTime)));
    }
  }
}

function paintCover(target, frames) {
  const ctx = target.getContext("2d");
  const width = target.width / count;
  ctx.imageSmoothingEnabled = false;
  frames.forEach((frame, i) => ctx.drawImage(frame, i * width, 0, width, target.height));
}

async function drawCover(target, design) {
  const frames = await Promise.all(design.screens.map(async screen => {
    const frame = canvas();
    await draw(frame, screen, { time: byId("simulation").value });
    return frame;
  }));
  paintCover(target, frames);
}

function field(label, control, parent) {
  const wrapper = element("label", t(label));
  wrapper.className = "field";
  wrapper.append(control);
  parent.append(wrapper);
}

function selectOption(value, label) {
  const option = element("option", t(label));
  option.value = value;
  return option;
}

function nextItemId(layers) {
  const taken = new Set(layers.map(item => item.itemId));
  let number = 1;
  while (taken.has("item_" + number)) number++;
  return "item_" + number;
}

function layerNumberInput(value, min, max, apply) {
  const input = element("input");
  input.type = "number";
  input.min = min;
  input.max = max;
  input.value = input.defaultValue = value;
  input.onchange = () => {
    const number = input.valueAsNumber;
    if (!Number.isInteger(number)) {
      input.value = input.defaultValue;
      return;
    }
    input.value = input.defaultValue = Math.min(max, Math.max(min, number));
    apply(input.valueAsNumber);
  };
  return input;
}

const elementColors = [
  "#ffffff", "#000000", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff", "#ff9500", "#8a2be2",
  "#00bcd4", "#90cfff", "#90ee90", "#ffd700", "#ffabcd", "#829297", "#24374a", "#e34836",
];

function elementPalette(label, color, apply, disabled = false) {
  const control = element("div");
  control.className = "field element-color";
  const value = element("div");
  value.className = "element-color-value";
  const input = element("input");
  input.type = "color";
  input.value = color;
  input.disabled = disabled;
  input.setAttribute("aria-label", t(label));
  const hex = element("span", color.toUpperCase());
  value.append(input, hex);
  const choices = element("div");
  choices.className = "element-color-swatches";
  const update = () => {
    hex.textContent = input.value.toUpperCase();
    for (const swatch of choices.children) {
      swatch.setAttribute("aria-pressed", String(swatch.dataset.color === input.value));
    }
    apply(input.value);
  };
  for (const swatch of elementColors) {
    const choice = button("", () => {
      input.value = swatch;
      update();
    }, swatch === input.value);
    choice.dataset.color = swatch;
    choice.setAttribute("aria-label", t(label) + " " + swatch.toUpperCase());
    choice.style.setProperty("--swatch", swatch);
    choice.disabled = disabled;
    choices.append(choice);
  }
  input.oninput = update;
  control.append(element("span", t(label)), value, choices);
  return control;
}

function showPanels() {
  const screen = project.screens[index];
  if (screen.layers[selected] !== listSelectedLayer) listSelectedLayer = null;
  thumbnails.forEach((thumbnail, i) => thumbnail.parentElement.setAttribute("aria-pressed", i === index));
  const layers = screen.layers.map((item, i) => {
    item.itemId ||= nextItemId(screen.layers);
    const definition = elementsById.get(item.type);
    const row = button("", () => {
      selected = i;
      listSelectedLayer = item;
      showPanels();
      drawPreviews();
    }, selected === i);
    row.title = definition?.symbol ?? item.itemId;
    row.append(element("span", "#" + i), element("span", definition?.name ?? String(item.type)));
    const entry = element("li");
    entry.append(row);
    return entry;
  });
  byId("layer-list").replaceChildren(...layers);
  byId("element-count").textContent = screen.layers.length + " / " + layerLimit;
  byId("add-layer").disabled = screen.layers.length >= layerLimit;
  byId("duplicate-layer").disabled = screen.layers.length >= layerLimit ||
    !selectableWatchfaceElementIds.has(screen.layers[selected]?.type);
  byId("delete-layer").disabled = selected < 0;
  byId("raise-layer").disabled = selected <= 0;
  byId("lower-layer").disabled = selected < 0 || selected >= screen.layers.length - 1;

  const background = byId("background-properties");
  const hasBackground = !!(screen.image || screen.preset);
  byId("background-title").textContent = t("第 {n} 屏底图", { n: index + 1 });
  const thumbnail = canvas();
  thumbnail.setAttribute("aria-hidden", "true");
  const label = t(hasBackground ? "更换底图" : "选择底图");
  byId("add-image").replaceChildren(thumbnail, element("span", screen.animation
    ? label + " · " + t("{n} 帧", { n: screen.animation.frames.length }) : label));
  void draw(thumbnail, screen, {}).catch(() => undefined);
  background.replaceChildren();
  const input = element("input");
  input.type = "color";
  input.value = screen.bg;
  input.addEventListener("input", () => {
    screen.bg = input.value;
    if (!hasBackground) void draw(thumbnail, screen, {});
    changed();
  });
  field(hasBackground ? "无底图时的底色" : "底色", input, background);
  if (hasBackground) background.append(button("移除底图", () => {
    backgroundLoads.delete(screen);
    delete screen.image;
    delete screen.animation;
    delete screen.preset;
    changed(true);
  }));

  const inspector = byId("inspector");
  inspector.replaceChildren();
  const item = screen.layers[selected];
  if (!item) {
    const hint = element("p", t("点击「新增」添加显示元素。"));
    hint.className = "asset-note";
    inspector.append(hint);
    return;
  }

  const itemName = element("input");
  itemName.maxLength = 64;
  itemName.value = item.itemId;
  itemName.oninput = () => itemName.setCustomValidity("");
  itemName.onchange = () => {
    const value = itemName.value.trim() || item.itemId;
    if (screen.layers.some(other => other !== item && other.itemId === value)) {
      itemName.setCustomValidity(t("元素标识已存在"));
      itemName.reportValidity();
      return;
    }
    itemName.value = item.itemId = value;
    changed();
  };
  field("元素标识 (item_id)", itemName, inspector);

  const sourceFields = element("div");
  sourceFields.className = "element-source";
  const definition = elementsById.get(item.type);
  const category = element("select");
  category.id = "element-category";
  category.setAttribute("aria-label", t("分类"));
  category.append(...selectableElementGroups.map(({ label, items }) => selectOption(label, t(label) + " (" + items.length + ")")));
  category.value = definition?.group ?? selectableElementGroups[0].label;
  const source = element("select");
  source.id = "element-type";
  source.setAttribute("aria-label", t("显示元素类型 (disp)"));
  const showSourceOptions = () => {
    const group = selectableElementGroups.find(group => group.label === category.value);
    source.replaceChildren(...group.items.map(entry => {
      const option = selectOption(entry.id, elementLabel(entry));
      option.title = entry.symbol;
      return option;
    }));
    if (definition?.group === category.value && !selectableWatchfaceElementIds.has(item.type)) {
      const current = selectOption(item.type, elementLabel(definition));
      current.disabled = true;
      source.prepend(current);
    } else if (!group.items.some(entry => entry.id === item.type)) {
      const placeholder = selectOption("", "选择元素");
      placeholder.disabled = true;
      source.prepend(placeholder);
      source.value = "";
      return;
    }
    source.value = String(item.type);
  };
  category.addEventListener("change", showSourceOptions);
  showSourceOptions();
  source.addEventListener("change", () => {
    if (source.value === "" || !selectableWatchfaceElementIds.has(Number(source.value))) return;
    layerMediaLoads.delete(item);
    item.type = Number(source.value);
    if (!watchfaceImageElementIds.has(item.type)) delete item.media;
    item.w = Math.max(item.w, watchfaceLayerMinWidth(item.type));
    item.x = Math.min(item.x, size - item.w);
    if (item.fontId && !supportsWatchfaceFont(fontById.get(item.fontId), item.type, item.w, item.h)) {
      delete item.fontId;
    }
    changed(true);
  });
  const description = definition && elementDescription(definition);
  const usage = definition && elementUsage(item.type, definition.group, locale, item.media?.frames.length);
  const typeField = element("div");
  typeField.className = "field";
  const typeLabel = element("span", t("显示元素类型 (disp)") + (definition ? " · " + definition.name : ""));
  typeLabel.id = "element-type-label";
  if (description) typeLabel.title = description;
  typeField.setAttribute("role", "group");
  typeField.setAttribute("aria-labelledby", typeLabel.id);
  sourceFields.append(category, source);
  typeField.append(typeLabel, sourceFields);
  inspector.append(typeField);
  if (usage) {
    const details = element("details");
    details.className = "element-usage";
    details.open = elementUsageExpanded;
    details.ontoggle = () => { if (details.isConnected) elementUsageExpanded = details.open; };
    details.append(element("summary", usage.title), element("p", usage.source));
    if (usage.frames) {
      const frames = element("dl");
      frames.append(element("dt", usage.framesLabel), element("dd", usage.frames),
        element("dt", usage.orderLabel), element("dd", usage.order));
      details.append(frames);
      details.append(element("p", usage.importHint));
    } else if (usage.file) {
      details.append(element("p", usage.file));
    }
    if (usage.note) details.append(element("p", usage.note));
    inspector.append(details);
  }
  const imageElement = watchfaceImageElementIds.has(item.type);
  const properties = element("div");
  properties.className = "element-properties";
  const nativeFont = fontById.get(item.fontId);
  if (!imageElement) {
    const fonts = element("select");
    fonts.setAttribute("aria-label", t("设备字体"));
    fonts.append(selectOption(0, "自动字号"));
    const available = factoryFonts
      .filter(font => supportsWatchfaceFont(font, item.type, item.w, item.h))
      .sort((a,b) => a.id - b.id);
    for (const font of available) {
      const option = element("option", labelFont(font) + (font.preview ? "" : " · " + t("近似预览")));
      option.value = font.id;
      fonts.append(option);
    }
    fonts.value = String(item.fontId || 0);
    fonts.addEventListener("change", () => {
      if (fonts.value === "0") delete item.fontId;
      else item.fontId = Number(fonts.value);
      changed(true);
    });
    field("字体选择 (font)", fonts, inspector);
    const simulation = element("input");
    simulation.placeholder = t("默认显示：{text}", { text: layerText(item.type, byId("simulation").value) || definition?.name || "" });
    simulation.maxLength = 128;
    simulation.value = layerPreviewTexts.get(item) ?? "";
    simulation.oninput = () => {
      layerPreviewTexts.set(item, simulation.value);
      void drawPreviews();
    };
    field("模拟显示数据（不导出）", simulation, inspector);
    const height = nativeFont?.h ?? fitWatchfaceFont(item.type, item.w, item.h)?.glyphHeight ?? 5;
    const fontSize = layerNumberInput(height, 1, item.h, value => {
      const closest = available.reduce((best, font) =>
        !best || Math.abs(font.h - value) < Math.abs(best.h - value) ? font : best, nativeFont);
      if (closest) item.fontId = closest.id;
      changed(true);
    });
    field("字体大小 (size)", fontSize, properties);
  }
  const minWidth = watchfaceLayerMinWidth(item.type, nativeFont?.w);
  const ranges = {
    x:[0, size - item.w], y:[0, size - item.h],
    w:[minWidth, size - item.x], h:[Math.max(8, nativeFont?.h || 0), size - item.y],
  };
  for (const [key, label] of [["x","横坐标 (x)"],["y","纵坐标 (y)"],["w","宽度 (w)"],["h","高度 (h)"]]) {
    const input = layerNumberInput(item[key], ...ranges[key], value => {
      item[key] = value;
      changed(true);
    });
    input.dataset.geometry = key;
    field(label, input, properties);
  }
  if (!imageElement) {
    const align = element("select");
    align.append(selectOption(4, "左对齐 (4)"), selectOption(5, "右对齐 (5)"), selectOption(3, "居中 (3)"));
    align.value = String(item.align ?? 3);
    align.onchange = () => { item.align = Number(align.value); changed(); };
    field("对齐方式 (alig)", align, properties);
    const spacingField = element("div");
    spacingField.className = "field";
    const spacing = element("div");
    spacing.className = "element-spacing";
    const slider = element("input");
    slider.type = "range";
    slider.min = -20;
    slider.max = 127;
    slider.value = item.spacing ?? 1;
    slider.setAttribute("aria-label", t("字符间距 (sep)"));
    const number = layerNumberInput(item.spacing ?? 1, -20, 127, value => {
      item.spacing = value;
      slider.value = value;
      changed();
    });
    number.setAttribute("aria-label", t("字符间距 (sep)"));
    slider.oninput = () => {
      number.value = number.defaultValue = slider.value;
      item.spacing = slider.valueAsNumber;
      changed();
    };
    spacing.append(number, slider);
    spacingField.append(element("span", t("字符间距 (sep)")), spacing);
    properties.append(spacingField);
  }
  const opacity = layerNumberInput(item.opacity ?? 100, 0, 100, value => {
    item.opacity = value;
    changed();
  });
  field("预览透明度 (transp)", opacity, properties);
  if (!imageElement) {
    properties.append(elementPalette("前景色 (color_1)", item.color, value => {
      item.color = value;
      changed();
    }, nativeFont?.type === 3));
    properties.append(elementPalette("背景色 (color_2)", item.backgroundColor ?? "#000000", value => {
      item.backgroundColor = value;
      changed();
    }));
  }
  inspector.append(properties);
  if (imageElement) {
    const picker = element("div");
    picker.className = "field";
    const input = element("input");
    input.type = "file";
    input.hidden = true;
    input.accept = ".jpg,.jpeg,.jfif,.gif,.png,.webp,.bmp,.avif,.ico,.svg";
    const choose = button(item.media ? "更换元素图像" : "选择元素图像", () => input.click());
    const message = element("span");
    message.setAttribute("role", "status");
    message.className = "element-image-message";
    let activeFile;
    input.addEventListener("change", async () => {
      const [file] = input.files;
      input.value = "";
      if (!file) return;
      activeFile = file;
      message.classList.remove("element-frame-warning");
      message.textContent = t("正在导入图片…");
      const error = await loadLayerMedia(item, file);
      if (activeFile !== file || !message.isConnected) return;
      message.classList.toggle("element-frame-warning", !!error);
      message.textContent = error ? t(error) : "";
    });
    picker.append(choose, input);
    if (item.media?.fileName) {
      const filename = element("span", item.media.fileName);
      filename.className = "element-image-message";
      picker.append(filename);
    }
    picker.append(message);
    inspector.append(picker);
    if (usage?.converted) inspector.append(element("p", usage.converted));
    if (usage?.frameWarning) {
      const warning = element("p", usage.frameWarning);
      warning.className = "element-frame-warning";
      inspector.append(warning);
    }
    if (item.media) inspector.append(button("清除文件", () => {
      layerMediaLoads.delete(item);
      delete item.media;
      changed(true);
    }));
  }
}

byId("delete-layer").onclick = () => {
  const layers = project.screens[index].layers;
  if (!layers[selected]) return;
  layers.splice(selected, 1);
  selected = Math.min(selected, layers.length - 1);
  changed(true);
};
byId("duplicate-layer").onclick = () => {
  const layers = project.screens[index].layers;
  if (layers.length >= layerLimit || !selectableWatchfaceElementIds.has(layers[selected]?.type)) return;
  const item = { ...layers[selected], itemId: nextItemId(layers) };
  item.x = Math.min(size - item.w, item.x + 4);
  item.y = Math.min(size - item.h, item.y + 4);
  layers.push(item);
  selected = layers.length - 1;
  changed(true);
};
for (const [id, step] of [["raise-layer", -1], ["lower-layer", 1]]) {
  byId(id).onclick = () => {
    const layers = project.screens[index].layers;
    const destination = selected + step;
    if (!layers[selected] || !layers[destination]) return;
    [layers[selected], layers[destination]] = [layers[destination], layers[selected]];
    selected = destination;
    changed(true);
  };
}

byId("add-layer").onclick = () => {
  const layers = project.screens[index].layers;
  if (layers.length >= layerLimit) return;
  layers.push({ ...layer(3), itemId: nextItemId(layers) });
  selected = layers.length - 1;
  changed(true);
  byId("element-category").focus();
};

async function decodeStudioImage(file) {
  if (file.size > 12 * 1024 * 1024) throw new Error("请选择 12 MiB 以内的图片");
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
    const svg = new DOMParser().parseFromString(await file.text(), "image/svg+xml").documentElement;
    if (svg.localName !== "svg" || svg.namespaceURI !== "http://www.w3.org/2000/svg") {
      throw new Error("SVG 文件无效");
    }
    const viewBox = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    const [, , width, height] = viewBox;
    if ((!svg.hasAttribute("width") || !svg.hasAttribute("height")) &&
        viewBox.length === 4 && viewBox.every(Number.isFinite) && width > 0 && height > 0) {
      const ratio = 512 / Math.max(width, height);
      svg.setAttribute("width", String(Math.max(1, Math.round(width * ratio))));
      svg.setAttribute("height", String(Math.max(1, Math.round(height * ratio))));
    }
    const picture = new Image();
    picture.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await picture.decode();
    return picture;
  }
  try { return await createImageBitmap(file); }
  catch { throw new Error("无法解码此图片，请选择 PNG、JPEG、WebP、BMP、GIF、AVIF、ICO 或 SVG"); }
}

async function encodeBackgroundPicture(picture, width, height, color) {
  const target = canvas();
  const context = target.getContext("2d", { alpha: false });
  const length = Math.min(width, height);
  context.fillStyle = color;
  context.fillRect(0, 0, size, size);
  context.drawImage(picture, (width - length) / 2, (height - length) / 2, length, length, 0, 0, size, size);
  return "data:image/jpeg;base64," + encodeBase64(await encodeDeviceBackground(target));
}

async function decodeGifBackground(file, color, isCurrent, elementId) {
  if (file.size > 12 * 1024 * 1024) throw new Error("请选择 12 MiB 以内的图片");
  const decoder = new ImageDecoder({ type: "image/gif", data: await file.arrayBuffer() });
  try {
    await decoder.tracks.ready;
    const total = decoder.tracks.selectedTrack?.frameCount;
    if (!total) throw new Error("无法读取 GIF 图片");
    const indexes = gifFrameIndexes(total, anykaAnimationFrameLimit, elementId);
    const frames = [];
    let duration = 0;
    for (const frameIndex of indexes) {
      if (!isCurrent()) return null;
      const { image } = await decoder.decode({ frameIndex });
      try {
        duration += (image.duration || 100000) / 1000;
        frames.push(await encodeBackgroundPicture(image, image.displayWidth, image.displayHeight, color));
      } finally { image.close(); }
    }
    // Type 31 has one delay for the whole animation.
    const count = indexes.length;
    const delay = Math.min(65535, Math.max(20, Math.round(duration * total / (count * count))));
    return { frames, delay };
  } finally { decoder.close(); }
}

async function loadLayerMedia(item, file) {
  const design = project;
  const operation = {};
  layerMediaLoads.set(item, operation);
  const isCurrent = () => layerMediaLoads.get(item) === operation &&
    designs.includes(design) && design.screens.some(screen => screen.layers.includes(item));
  try {
    let media;
    if (file.type === "image/gif" || /\.gif$/i.test(file.name)) {
      media = await decodeGifBackground(file, "#000000", isCurrent, item.type);
    } else {
      const picture = await decodeStudioImage(file);
      try {
        const frame = await encodeBackgroundPicture(picture, picture.width, picture.height, "#000000");
        media = { frames: [frame], delay: 1000 };
      } finally { picture.close?.(); }
    }
    if (!isCurrent() || !media) return;
    item.media = { ...media, fileName: file.name };
    if (design === project) changed(true);
    else void save();
  } catch (error) {
    if (isCurrent()) return error.message || "无法读取图片";
  } finally {
    if (layerMediaLoads.get(item) === operation) layerMediaLoads.delete(item);
  }
}

byId("add-image").onclick = () => byId("image-file").click();
byId("image-file").onchange = async (event) => {
  const [file] = event.target.files;
  const design = project;
  const wasSaved = designs.includes(design);
  const screen = design.screens[index];
  const screenNumber = index + 1;
  event.target.value = "";
  if (!file) return;
  const operation = {};
  backgroundLoads.set(screen, operation);
  const isCurrent = () => backgroundLoads.get(screen) === operation && (!wasSaved || designs.includes(design));
  try {
    let image;
    let animation;
    if (file.type === "image/gif" || /\.gif$/i.test(file.name)) {
      const decoded = await decodeGifBackground(file, screen.bg, isCurrent);
      if (!decoded) return;
      image = decoded.frames[0];
      if (decoded.frames.length > 1) animation = decoded;
    } else {
      const picture = await decodeStudioImage(file);
      try { image = await encodeBackgroundPicture(picture, picture.width, picture.height, screen.bg); }
      finally { picture.close?.(); }
    }
    if (!isCurrent()) return;
    screen.image = image;
    if (animation) screen.animation = animation;
    else delete screen.animation;
    delete screen.preset;
    if (design === project) changed(true);
    else {
      if (!designs.includes(design)) designs.push(design);
      showProjectList();
      void save();
    }
    byId("status").textContent = animation
      ? t("屏 {n} 已导入 {frames} 帧动画", { n: screenNumber, frames: animation.frames.length })
      : t("屏 {n} 底图已转换为基线 JPEG", { n: screenNumber });
  } catch (error) {
    if (backgroundLoads.get(screen) === operation) byId("status").textContent = t(error.message || "无法读取图片");
  } finally {
    if (backgroundLoads.get(screen) === operation) backgroundLoads.delete(screen);
  }
};

function showDesignFields() {
  byId("project-name").value = project.name;
  byId("description").value = studioDescription(project);
  byId("request-url").value = project.RequestUrlAddr ?? "";
  byId("request-time").value = project.RequestTime ?? "";
  byId("request-time").disabled = byId("request-url").value.trim() === "localrequest";
  appPreviewImage.hidden = true;
  appPreviewImage.removeAttribute("src");
  refreshAppPreview();
}

const appPreviewImage = byId("app-preview-image");
let appPreviewTimer;
let pendingAppPreview;

function currentAppPreview() {
  if (!pendingAppPreview) {
    const pending = renderPreview(project).then(encodeAppPreview).then(url => {
      if (pending === pendingAppPreview) {
        appPreviewImage.src = url;
        appPreviewImage.hidden = false;
        if (!busy && submissionDialog.open && submissionTarget?.design === project &&
            submissionTarget.state?.onlineAvailable) submissionPreview.src = url;
      }
      return url;
    }).catch(error => {
      if (pending === pendingAppPreview) {
        pendingAppPreview = undefined;
        appPreviewImage.hidden = true;
      }
      throw error;
    });
    pendingAppPreview = pending;
  }
  return pendingAppPreview;
}

function refreshAppPreview() {
  pendingAppPreview = undefined;
  clearTimeout(appPreviewTimer);
  appPreviewTimer = setTimeout(() => { currentAppPreview().catch(() => undefined); }, 120);
}

for (const [id, key] of [["project-name", "name"], ["description", "description"]]) {
  byId(id).oninput = (event) => {
    project[key] = event.target.value;
    if (key === "name") {
      const current = byId("current-design-name");
      if (current) current.textContent = project.name || "未命名表盘";
    }
    changed();
  };
}

byId("request-url").oninput = (event) => {
  project.RequestUrlAddr = event.target.value;
  byId("request-time").disabled = event.target.value.trim() === "localrequest";
  changed();
};
byId("request-time").oninput = (event) => {
  project.RequestTime = event.target.value;
  changed();
};

for (const id of ["zoom", "grid"]) byId(id).oninput = drawPreviews;
byId("simulation").oninput = () => {
  drawPreviews();
  refreshAppPreview();
};
byId("preview-toggle").onclick = () => {
  previewOnly = !previewOnly;
  byId("preview-toggle").setAttribute("aria-pressed", previewOnly);
  drawPreviews();
};
document.querySelectorAll("[data-close]").forEach((el) => {
  el.onclick = () => el.closest("dialog").close();
});
window.addEventListener("pagehide", save);

let view = "edit";

function showView(next) {
  view = next;
  for (const id of ["edit", "template", "uploads"]) {
    byId(id + "-page").hidden = id !== next;
    byId(id + "-view").setAttribute("aria-pressed", id === next);
  }
  byId("preview-toggle").disabled = next !== "edit";
  showDevice();
  if (next === "template") renderTemplates();
  if (next === "uploads") refreshUploads();
}

for (const id of ["edit", "template", "uploads"]) byId(id + "-view").onclick = () => {
  showView(id);
  if (id === "edit") void drawPreviews();
};

function displayProject(target) {
  project = target;
  index = 0;
  selected = project.screens[index].layers.length ? 0 : -1;
  showDesignFields();
  showPanels();
  drawPreviews();
}

function openProject(target, openButton) {
  if (!visibleDesigns().includes(target)) return;
  if (openButton) {
    const previous = byId("project-list").querySelector('button[aria-pressed="true"]');
    if (previous) markProjectButton(previous, false);
    markProjectButton(openButton, true);
  }
  displayProject(target);
  showView("edit");
  if (!openButton) showProjectList();
  void save();
}

function refreshDesignSelection(restore = false) {
  const available = visibleDesigns();
  if (restore || !available.includes(project)) displayProject(preferredDesign(available));
  showProjectList(available);
}

function selectDesignDevice(id) {
  if (designDeviceId === id) return;
  designDeviceId = id;
  refreshDesignSelection(true);
}

const pendingExports = new WeakSet();

function markProjectButton(open, selected) {
  open.setAttribute("aria-pressed", selected);
  const cover = open.querySelector("canvas");
  const name = open.querySelector("span");
  if (selected) {
    cover.id = "current-design-cover";
    name.id = "current-design-name";
  } else {
    cover.removeAttribute("id");
    name.removeAttribute("id");
  }
}

function showProjectList(available = visibleDesigns()) {
  byId("project-list").replaceChildren(...available.map(design => {
    const card = element("div");
    card.className = "design-card";
    const open = button("", () => openProject(design, open));
    const cover = canvas(320, 64);
    cover.setAttribute("aria-hidden", "true");
    const name = element("span", design.name || t("未命名表盘"));
    open.append(cover, name);
    markProjectButton(open, design === project);
    drawCover(cover, design).catch(() => undefined);
    const actions = element("div");
    actions.className = "section-actions";
    const exportButton = button("导出", async () => {
      if (pendingExports.has(design)) return;
      pendingExports.add(design);
      exportButton.disabled = true;
      try { await exportDesign(design, byId("status")); }
      finally {
        pendingExports.delete(design);
        const current = byId("project-list").querySelector('[data-export-design="' + CSS.escape(design.id) + '"]');
        if (current) current.disabled = false;
      }
    });
    exportButton.dataset.exportDesign = design.id;
    exportButton.disabled = pendingExports.has(design);
    actions.append(
      button("复制", () => promptDesignName("复制设计", (design.name || t("未命名表盘")) + " " + t("副本"), name => {
        addDesign(copyDesign(design, name));
      })),
      exportButton,
      button("删除", () => {
        if (busy) return;
        const clockId = Number(design.deviceClocks?.[designDeviceId] ?? 0);
        if (Object.keys(design.deviceClocks || {}).length &&
            (!device || String(device.deviceId) !== designDeviceId || !Number.isSafeInteger(clockId) || clockId <= 0)) {
          byId("status").textContent = t("请先连接此表盘绑定的设备。");
          return;
        }
        removableDesign = { design, current: device, clockId };
        byId("remove-design-title").textContent = t(clockId ? "删除" : "删除本地设计");
        byId("remove-design-message").textContent = t(clockId
          ? "确定删除设备 {deviceId} 的表盘「{name}」（#{clockId}）和电脑上的设计吗？删除后无法恢复。"
          : "确定删除电脑上的设计「{name}」吗？删除后无法恢复。",
          { name: design.name || t("未命名表盘"), deviceId: device?.deviceId, clockId });
        removeDialog.showModal();
      }),
    );
    card.append(open);
    const clockId = Number(design.deviceClocks?.[designDeviceId]);
    if (clockId > 0) card.append(button("审核记录", () => {
      if (busy || !device || !visibleDesigns().includes(design) || designClockId(device, design, true) !== clockId) return;
      if (design !== project) openProject(design);
      void openReview({ clockId }, device);
    }));
    card.append(actions);
    return card;
  }));
}

function addDesign(design) {
  designs.push(design);
  openProject(design);
}

function copyDesign(design, name) {
  return { id: crypto.randomUUID(), name, screens: structuredClone(design.screens), description: studioDescription(design),
    ...studioRequest(design) };
}

const namingDialog = byId("design-name");
const namingInput = byId("design-name-input");
let applyDesignName;
function promptDesignName(title, name, apply) {
  if (namingDialog.open) return;
  byId("design-name-title").textContent = t(title);
  namingInput.value = name.slice(0, 64);
  namingInput.setCustomValidity("");
  applyDesignName = apply;
  namingDialog.showModal();
  namingInput.select();
}
namingInput.oninput = () => namingInput.setCustomValidity("");
namingDialog.addEventListener("close", () => {
  if (!namingDialog.open) applyDesignName = undefined;
});
byId("design-name-form").onsubmit = (event) => {
  event.preventDefault();
  const name = namingInput.value.trim();
  if (!name) {
    namingInput.setCustomValidity(t("请先输入表盘名称"));
    namingInput.reportValidity();
    return;
  }
  const apply = applyDesignName;
  applyDesignName = undefined;
  namingDialog.close();
  apply?.(name);
};
byId("new-project").onclick = () => promptDesignName("新建表盘", "", name => {
  addDesign({ ...createProject(), name });
});

let removableDesign;
const removeDialog = byId("remove-design");
const confirmRemove = byId("confirm-remove-design");
removeDialog.oncancel = event => { if (confirmRemove.disabled) event.preventDefault(); };
confirmRemove.onclick = async () => {
  if (busy || !removeDialog.open) return;
  const { design, current, clockId } = removableDesign;
  if (!visibleDesigns().includes(design) || current !== device ||
      Number(design.deviceClocks?.[designDeviceId] ?? 0) !== clockId) {
    removeDialog.close();
    byId("status").textContent = t("选中的设备或表盘已变更，请重新打开确认框");
    return;
  }
  busy = true;
  confirmRemove.disabled = removeDialog.querySelector("[data-close]").disabled = true;
  showDevice();
  byId("status").textContent = "";
  try {
    if (clockId) {
      const { ip, deviceId } = current;
      const result = await api("/api/delete-watchface", { ip, deviceId, projectId: design.id, clockId });
      if (result.clockId !== clockId) throw new Error("服务器未确认删除结果。");
      if (syncingDevice === current) deletedDuringSync.add(clockId);
      delete uploadHistory[deviceId + ":" + clockId];
      try { localStorage.setItem(uploadsKey, JSON.stringify(uploadHistory)); }
      catch { byId("status").textContent = t("保存失败，存储空间不足"); }
    }
    preserveUploadBindings(design, clockId);
    const position = designs.indexOf(design);
    designs.splice(position, 1);
    if (!await save()) {
      designs.splice(position, 0, design);
      byId("status").textContent = t("保存失败，存储空间不足");
      return;
    }
    refreshDesignSelection();
  } catch (error) {
    byId("status").textContent = t("删除失败，已保留设计。{error}", { error: t(error.message) });
  } finally {
    removeDialog.close();
    busy = false;
    confirmRemove.disabled = removeDialog.querySelector("[data-close]").disabled = false;
    showDevice();
  }
};

async function importDesign(file) {
  const design = await readStudioDesign(file);
  for (const screen of design.screens) {
    if (screen.image) await getImage(screen.image);
    for (const item of screen.layers) {
      if (item.fontId && !supportsWatchfaceFont(fontById.get(item.fontId), item.type, item.w, item.h)) {
        delete item.fontId;
      }
    }
  }
  return design;
}

const importProjectButton = byId("import-project");
importProjectButton.onclick = () => byId("import-project-file").click();
byId("import-project-file").onchange = async (event) => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file || importProjectButton.disabled) return;
  const status = byId("status");
  importProjectButton.disabled = true;
  let progress = t("正在读取表盘…");
  status.textContent = progress;
  try {
    const design = await importDesign(file);
    if (document.querySelector("dialog[open]")) {
      progress = t("表盘已读取，等待当前窗口关闭…");
      status.textContent = progress;
      while (document.querySelector("dialog[open]")) {
        await new Promise(resolve => document.addEventListener("close", resolve, { capture: true, once: true }));
      }
    }
    if (status.textContent === progress) status.textContent = "";
    promptDesignName("导入表盘", design.name, name => addDesign({ ...design, name }));
  } catch (error) {
    status.textContent = t(error.message || "导入表盘失败");
  } finally {
    importProjectButton.disabled = false;
  }
};

let bundledTemplateRequest;
function readBundledTemplates() {
  bundledTemplateRequest ??= fetch("/studio-templates.json").then(response => {
    if (!response.ok) throw new Error("无法读取参考模板");
    return response.json();
  }).catch(error => {
    bundledTemplateRequest = undefined;
    throw error;
  });
  return bundledTemplateRequest;
}

let templateLoad = 0;
async function renderTemplates() {
  const revision = ++templateLoad;
  const list = byId("template-list");
  try {
    const [bundled, imported] = await Promise.all([readBundledTemplates(), readStudioTemplates()]);
    const templates = [...bundled, ...imported];
    if (revision !== templateLoad) return;
    byId("template-count").textContent = t("{n} 个模板", { n: templates.length });
    list.replaceChildren(...templates.map(template => {
      const row = element("article");
      row.className = "template-card";
      const thumbnail = canvas(640, 128);
      const name = locale.startsWith("zh") ? template.name : template.nameEn || template.name;
      thumbnail.setAttribute("aria-label", name);
      drawCover(thumbnail, template).catch(() => undefined);
      const usage = button("应用模板", () => promptDesignName("应用到我的设计", name, title => {
        addDesign(copyDesign(template, title));
      }));
      usage.className = "primary";
      row.append(thumbnail, element("h2", name));
      if (template.sourceClockId) row.append(element("p", t("参考表盘 #{id}", { id: template.sourceClockId })));
      const description = template.description ?? (locale.startsWith("zh") ? template.descriptionZh || template.descriptionEn
        : template.descriptionEn || template.descriptionZh);
      if (description) row.append(element("p", description));
      const actions = element("div");
      actions.className = "section-actions";
      actions.append(usage);
      if (template.sourceClockId && device?.supported) {
        actions.append(button("在设备显示原版", () => selectClock(template.sourceClockId, byId("template-status"))));
      }
      row.append(actions);
      return row;
    }));
    if (!templates.length) list.append(element("p", t("模板库为空，可导入 TimesGate 表盘 JSON 或 ZIP。")));
  } catch (error) {
    if (revision === templateLoad) byId("template-status").textContent = "模板库读取失败：" + error.message;
  }
}

byId("import-template").onclick = () => byId("import-template-file").click();
byId("import-template-file").onchange = async (event) => {
  const files = Array.from(event.target.files);
  event.target.value = "";
  if (!files.length) return;
  const importButton = byId("import-template");
  const status = byId("template-status");
  importButton.disabled = true;
  status.textContent = t("正在读取模板…");
  try {
    const templates = [];
    const errors = [];
    for (const file of files) {
      try { templates.push(await importDesign(file)); }
      catch (error) { errors.push(file.name + "（" + error.message + "）"); }
    }
    if (templates.length) await saveStudioTemplates(templates);
    status.textContent = t("已导入 {n} 个模板", { n: templates.length }) +
      (errors.length ? "，读取失败：" + errors.join("、") : "。");
    await renderTemplates();
  } catch (error) {
    status.textContent = "保存模板失败：" + error.message;
  } finally { importButton.disabled = false; }
};

async function api(path, args, binary = false) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error((await response.json()).error || "请求失败");
  return binary ? response.blob() : response.json();
}

function localUploadRecords() {
  const records = new Map(Object.entries(uploadHistory));
  for (const design of designs) {
    for (const [deviceId, clockId] of Object.entries(design.deviceClocks ?? {})) {
      if (!Number.isSafeInteger(clockId) || clockId < 1) continue;
      const key = deviceId + ":" + clockId;
      records.set(key, {
        ...records.get(key), clockId, deviceId, projectId: design.id, name: design.name,
      });
    }
  }
  return records;
}

function rememberUpload(record) {
  uploadHistory[record.deviceId + ":" + record.clockId] = record;
  try { localStorage.setItem(uploadsKey, JSON.stringify(uploadHistory)); }
  catch { byId("status").textContent = "本机存储已满，上传记录未能保存"; }
}

function preserveUploadBindings(design, removedClockId) {
  for (const record of localUploadRecords().values()) {
    if (record.deviceId === designDeviceId && record.clockId === removedClockId) continue;
    if (record.projectId === design.id) rememberUpload(record);
  }
}

const reviewStatuses = ["未公开", "等待用户回复", "等待管理员审核", "已上线", "审核未通过"];
function revisionText(value) {
  if (!Number.isFinite(value) || value <= 0) return "";
  const time = new Date(value < 1e12 ? value * 1000 : value);
  return Number.isNaN(time.getTime()) ? "" : time.toLocaleString(locale, { hour12: false });
}

function renderUploads(onlineById = new Map(), onDeviceById = null, current = device) {
  const records = [...localUploadRecords().values()].filter(record => current &&
    String(record.deviceId) === String(current.deviceId));
  const merged = new Map(records.map(record => [record.deviceId + ":" + record.clockId, record]));
  for (const [entries, flag] of [[onDeviceById, "onDevice"], [onlineById, "online"]]) {
    for (const entry of entries?.values() ?? []) {
      const deviceId = String(current.deviceId);
      const key = deviceId + ":" + entry.clockId;
      const design = designs.find(item => item.id === entry.projectId && studioDesignVisibleOn(item, deviceId));
      const saved = merged.get(key);
      merged.set(key, {
        ...saved, ...entry, deviceId,
        name: entry.name || design?.name || saved?.name, projectId: entry.projectId || saved?.projectId,
        [flag]: true,
      });
    }
  }

  const childKeys = new Set([...merged.values()].flatMap(record =>
    (record.clockSubIds ?? []).map(id => record.deviceId + ":" + id)));
  const rows = [...merged.entries()].filter(([key]) => !childKeys.has(key)).map(([, record]) => record)
    .sort((a, b) => (b.revision || 0) - (a.revision || 0) || a.clockId - b.clockId);
  byId("uploads-list").replaceChildren(...rows.map(record => {
    const row = element("article");
    row.className = "upload-row";
    const detail = element("div");
    const name = element("h2", record.name || t("表盘 #{id}", { id: record.clockId }));
    const origin = t(record.online ? reviewStatuses[record.status ?? -1] || "服务器表盘"
      : record.onDevice ? "已在设备上" : "本机上传记录");
    const date = revisionText(record.revision);
    detail.append(name, element("p", [
      "ClockId " + record.clockId, t("设备") + " " + record.deviceId, origin, date,
    ].filter(Boolean).join(" · ")));
    if (record.coverUrl) {
      const cover = element("img");
      cover.className = "upload-cover";
      cover.alt = t("横版封面");
      cover.loading = "lazy";
      cover.referrerPolicy = "no-referrer";
      cover.addEventListener("error", () => cover.remove(), { once: true });
      cover.src = record.coverUrl;
      detail.append(cover);
    }
    row.append(detail);
    const actions = element("div");
    actions.className = "section-actions";
    const design = designs.find(item => item.id === record.projectId && studioDesignVisibleOn(item, designDeviceId));
    if (design) actions.append(button("打开设计", () => openProject(design)));
    if (current?.supported && (record.online || record.onDevice || !onDeviceById)) {
      actions.append(button("在设备显示", () => selectClock(record.clockId, byId("uploads-status"))));
    }
    if (record.online) actions.append(button("审核记录", () => openReview(record, current)));
    row.append(actions);
    return row;
  }));
  return rows.length;
}

let uploadListRevision = 0;
async function refreshUploads() {
  const token = ++uploadListRevision;
  const current = device;
  const status = byId("uploads-status");
  const cached = renderUploads();
  if (!current) {
    status.textContent = t(cached ? "当前显示本机记录。连接设备后可查询该设备和服务器。"
      : "连接 LAN 设备后查看已上传表盘。");
    return;
  }
  status.textContent = t("正在查询设备和服务器上的表盘…");
  try {
    const result = await api("/api/uploads", { ip: current.ip, deviceId: current.deviceId });
    if (token !== uploadListRevision || current !== device) return;
    const online = new Map(result.online.map(row => [row.clockId, row]));
    const local = result.local && new Map(result.local.map(row => [row.clockId, row]));
    const total = renderUploads(online, local, current);
    const message = [];
    if (!local) message.push("当前固件只提供本机登记的设备上传记录");
    if (!result.onlineAvailable) message.push("服务器列表暂时无法读取");
    if (!total) message.push("暂无已上传表盘");
    status.textContent = message.length ? message.map(value => t(value)).join(" · ") : t("{n} 个表盘", { n: total });
  } catch (error) {
    if (token === uploadListRevision) status.textContent = "刷新失败：" + error.message;
  }
}

byId("refresh-uploads").onclick = refreshUploads;

function designClockId(current, design, includeOnline = false) {
  if (!current || !studioDesignVisibleOn(design, current.deviceId)) return 0;
  const found = Number(current.localClockList?.find(row => row?.ToolProjectId === design.id)?.ClockId);
  const known = Number(design.deviceClocks?.[current.deviceId]);
  if (includeOnline && known > 0) return known;
  return found > 0 ? found : current.localClockList === null && known > 0 ? known : 0;
}

const submissionDialog = byId("device-submission");
const submissionPublic = byId("submission-public");
const submissionPreview = byId("submission-preview-image");
const submissionMessage = byId("submission-message");
const submissionSubmit = byId("submission-submit");
const submissionClose = byId("submission-close");

function showSubmissionStatus(message) {
  byId("submission-status").textContent = message;
  byId("submission-status").hidden = !message;
}

function refreshSubmissionOptions() {
  if (!submissionTarget) return;
  const { state, finished, mode } = submissionTarget;
  const canShare = state?.onlineAvailable === true;
  const locked = busy || finished;
  submissionPublic.disabled = locked || !canShare;
  submissionMessage.disabled = locked;
  submissionSubmit.disabled = locked || !state || (mode === "review" && (!canShare || !state.online));
  submissionClose.disabled = busy;
  byId("submission-preview-field").hidden = !canShare;
  byId("submission-message-field").hidden = !state?.online;
  submissionMessage.required = !!state?.online;
  const note = !state ? "正在检查设备是否支持分享…"
    : !state.supportsShare ? "这台设备的固件暂不支持分享。"
    : !canShare ? "服务器暂不可用，本次仅保存到设备。"
    : submissionPublic.checked ? "表盘将提交到「用户原创作品」分类，审核通过后其他用户可见。"
    : "同步到服务器，仅自己可用。";
  byId("submission-note").textContent = t(note);
}

async function openDeviceSubmission(mode) {
  if (busy || !device?.supported || submissionDialog.open || !visibleDesigns().includes(project)) return;
  if (mode === "apply" && byId("apply-device-config").disabled) return;
  const creating = mode === "create";
  const target = { current: device, design: project, mode };
  const name = project.name.trim();
  if (!name) {
    byId("status").textContent = t("请先输入表盘名称");
    byId("project-name").focus();
    return;
  }
  submissionTarget = target;
  const title = creating ? "在设备上创建新表盘" : mode === "review" ? "重新提交表盘" : "应用表盘配置";
  const body = creating ? "将使用当前保存的名称「{name}」在设备上创建新表盘，是否继续？"
    : mode === "review" ? "将更新服务器上的「{name}」表盘。" : "将把「{name}」的当前配置应用到设备，是否继续？";
  byId("submission-title").textContent = t(title);
  byId("submission-body").textContent = t(body, { name });
  submissionSubmit.textContent = t(creating ? "创建并下发" : mode === "review" ? "确认提交" : "应用配置");
  submissionClose.textContent = t("取消");
  submissionPublic.checked = false;
  submissionPreview.removeAttribute("src");
  submissionMessage.value = "";
  submissionMessage.setCustomValidity("");
  showSubmissionStatus("");
  refreshSubmissionOptions();
  submissionDialog.showModal();
  try {
    const { current, design } = target;
    checkSubmissionElements(design, current.protocol);
    const state = await api("/api/watchface-submission-state", {
      ip: current.ip, deviceId: current.deviceId, projectId: design.id, knownClockId: designClockId(current, design, true),
    });
    if (submissionTarget !== target || !submissionDialog.open) return;
    if (current !== device || design !== project) {
      throw new Error("选中的设备或表盘已变更，请重新打开确认框");
    }
    if (creating === (state.clockId > 0)) {
      const observed = await api("/api/probe", { ip: current.ip });
      if (submissionTarget !== target || !submissionDialog.open) return;
      if (device === current && Number(observed.deviceId) === Number(current.deviceId)) {
        Object.assign(current, observed);
        showDevice();
      }
      throw new Error("选中的设备或表盘已变更，请重新打开确认框");
    }
    if (state.onlineAvailable) {
      const cover = await currentAppPreview();
      if (submissionTarget !== target || !submissionDialog.open) return;
      submissionPreview.src = cover;
    }
    target.state = state;
    submissionPublic.checked = state.online?.status > 0;
    refreshSubmissionOptions();
  } catch (error) {
    if (submissionTarget === target && submissionDialog.open) {
      byId("submission-note").textContent = "";
      showSubmissionStatus(t(error.message));
    }
  }
}

submissionPublic.onchange = refreshSubmissionOptions;
submissionMessage.oninput = () => submissionMessage.setCustomValidity("");
submissionDialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
submissionDialog.addEventListener("close", () => {
  if (!submissionDialog.open) submissionTarget = null;
});
byId("create-on-device").onclick = () => openDeviceSubmission("create");
byId("apply-device-config").onclick = () => openDeviceSubmission("apply");

byId("submission-form").onsubmit = async event => {
  event.preventDefault();
  if (!submissionTarget || busy || submissionSubmit.disabled) return;
  const target = submissionTarget;
  const { current, design, state } = target;
  if (current !== device || design !== project) return;
  const messageInfo = submissionMessage.value.trim();
  if (state.online && !messageInfo) {
    submissionMessage.setCustomValidity(t("请填写 1 至 500 字的更新说明"));
    submissionMessage.reportValidity();
    return;
  }
  const shareToOthers = submissionPublic.checked && state.onlineAvailable;
  busy = true;
  refreshSubmissionOptions();
  showDevice();
  showSubmissionStatus(t("正在应用配置并同步表盘…"));
  let closeOnSuccess = false;
  try {
    const snapshot = structuredClone(design);
    const itemIds = submissionItemIds(snapshot);
    const configHash = await watchfaceConfigHash(snapshot, itemIds);
    const appPreview = state.onlineAvailable ? encodeAppPreview(await renderPreview(snapshot)) : undefined;
    if (appPreview) submissionPreview.src = appPreview;
    const request = {
      ip: current.ip, deviceId: current.deviceId, projectId: snapshot.id,
      clockId: state.clockId, knownClockId: designClockId(current, design, true), expectedOnline: state.online,
      packet: await packetFor(snapshot), appPreview, name: snapshot.name, messageInfo, shareToOthers,
      description: studioDescription(snapshot),
      ...studioRequest(snapshot),
      itemIds,
    };
    if (!await save()) throw new Error("保存失败，存储空间不足");
    const result = await api("/api/submit-watchface", request);
    const saved = await rememberDesignUpload(result, snapshot, current, configHash);
    const info = result.status > 0 ? "表盘 #{id} 已提交审核。"
      : result.status === 0 ? "表盘 #{id} 已同步，仅自己可用。" : "表盘 #{id} 已保存到设备。";
    const message = t(info, { id: result.clockId });
    byId("status").textContent = message;
    const warnings = [
      result.syncError && t("服务器同步失败：{error}", { error: t(result.syncError) }),
      !saved && t("设备配置已应用，但本机设计保存失败。"),
    ].filter(Boolean);
    if (warnings.length) {
      target.finished = true;
      submissionClose.textContent = t("关闭");
      showSubmissionStatus([message, ...warnings].join(" "));
    } else {
      closeOnSuccess = true;
    }
    if (view === "uploads") void refreshUploads();
  } catch (error) {
    showSubmissionStatus(t(error.message));
  } finally {
    busy = false;
    refreshSubmissionOptions();
    showDevice();
    if (closeOnSuccess && submissionTarget === target) submissionDialog.close();
  }
};

byId("review-toggle").onclick = () => {
  const clockId = designClockId(device, project, true);
  if (clockId) void openReview({ clockId }, device);
};

let reviewToken = 0;
async function openReview(record, current) {
  const dialog = byId("review");
  const refresh = byId("review-refresh");
  const status = byId("review-status");
  const list = byId("review-list");
  const resubmit = byId("review-resubmit");
  const token = ++reviewToken;
  const target = view === "edit" ? project : null;
  const isCurrent = () => dialog.open && device === current && token === reviewToken &&
    (!target || (target === project && designClockId(current, target, true) === record.clockId));
  byId("review-target").textContent = t("表盘 #{id}", { id: record.clockId }) + " · " + t("设备") + " " + current.deviceId;
  refresh.onclick = () => openReview(record, current);
  resubmit.hidden = view !== "edit" || current.protocol < 4 || designClockId(current, project) !== record.clockId;
  resubmit.disabled = true;
  resubmit.onclick = () => {
    dialog.close();
    void openDeviceSubmission("review");
  };
  refresh.disabled = true;
  list.replaceChildren();
  status.textContent = t("正在查询表盘 #{id} 的审核记录…", { id: record.clockId });
  if (!dialog.open) dialog.showModal();
  try {
    const result = await api("/api/review", {
      ip: current.ip, deviceId: current.deviceId, clockId: record.clockId,
    });
    if (!isCurrent()) return;
    resubmit.disabled = result.status === null || !!result.statusError;
    status.textContent = [
      result.statusError ? t("状态读取失败：{error}", { error: t(result.statusError) })
        : t(reviewStatuses[result.status ?? -1] || "状态未知"),
      result.historyError ? t("获取审核记录失败：{error}", { error: t(result.historyError) })
        : result.rows.length ? "" : t("暂无审核留言"),
    ].filter(Boolean).join(" · ");
    list.replaceChildren(...result.rows.map(entry => {
      const row = element("div");
      const actor = entry.actor === 1 ? "用户" : entry.actor === 0 ? "管理员" : "审核留言";
      row.append(element("strong", [t(actor), revisionText(entry.revision)].filter(Boolean).join(" · ")),
        element("p", entry.description));
      return row;
    }));
  } catch (error) {
    if (isCurrent()) status.textContent = t("获取审核记录失败：{error}", { error: t(error.message) });
  } finally {
    if (isCurrent()) refresh.disabled = false;
  }
}

const deviceSelect = byId("lan-device");
const refreshDevicesButton = byId("refresh-devices");
const deviceStatus = byId("device-status");

function refreshApplyButton(available, clockId) {
  const button = byId("apply-device-config");
  button.disabled = true;
  button.title = "";
  if (!available || !clockId) {
    if (applyCheck && (applyCheck.device !== device || applyCheck.design !== project)) applyCheck = undefined;
    return;
  }
  const record = uploadHistory[device.deviceId + ":" + clockId];
  const revision = Number(device.localClockList?.find(row => Number(row.ClockId) === clockId)?.UpdateTime ??
    (device.localClockList === null ? record?.revision : 0)) || 0;
  const baseline = record?.projectId === project.id && record.revision === revision ? record : undefined;
  if (baseline?.syncError) {
    button.disabled = false;
    return;
  }
  if (applyCheck?.device !== device || applyCheck.design !== project || applyCheck.clockId !== clockId ||
      applyCheck.revision !== revision || applyCheck.baseline !== baseline) {
    const check = applyCheck = { device, design: project, clockId, revision, baseline };
    void checkDeviceConfig(check);
  }
  button.disabled = applyCheck.changed !== true;
  if (applyCheck.failed) button.title = t("无法核对设备上的表盘配置，请刷新设备。");
  else if (applyCheck.changed === false) button.title = t("表盘配置没有变更");
}

async function checkDeviceConfig(check) {
  const { device: current, design, clockId, revision, baseline } = check;
  try {
    if (baseline?.configHash) {
      check.changed = await watchfaceConfigHash(design) !== baseline.configHash;
    } else {
      if (!downloadedDeviceConfigs.has(current)) downloadedDeviceConfigs.set(current, new Map());
      const downloads = downloadedDeviceConfigs.get(current);
      const key = clockId + ":" + revision;
      if (!downloads.has(key)) {
        downloads.set(key, api("/api/device-design", { ip: current.ip, deviceId: current.deviceId, clockId })
          .catch(error => { downloads.delete(key); throw error; }));
      }
      const source = await downloads.get(key);
      if (applyCheck !== check) return;
      check.changed = !await matchesDeviceConfig(design, source);
      if (!check.changed) {
        const configHash = await watchfaceConfigHash(design);
        if (applyCheck === check) rememberUpload({
          ...baseline, clockId, revision, configHash, deviceId: String(current.deviceId), projectId: design.id, name: design.name,
        });
      }
    }
  } catch {
    check.failed = true;
  }
  if (applyCheck === check) showDevice();
}

function showDevice() {
  deviceSelect.disabled = busy || connecting || refreshingDevices || !lanDevices.size;
  refreshDevicesButton.disabled = busy || connecting || refreshingDevices;
  const editing = view === "edit";
  const available = editing && !busy && !connecting && !!device?.supported && visibleDesigns().includes(project);
  const bound = designClockId(device, project);
  const visible = designClockId(device, project, true);
  byId("create-on-device").disabled = !available || !!bound;
  refreshApplyButton(available, bound);
  byId("review-toggle").disabled = !editing || busy || !visible;
  const show = byId("show-current-clock");
  show.hidden = !editing || !visible;
  show.disabled = !available;
}

const deletedDuringSync = new Set();

async function syncDeviceDesigns(current) {
  if (syncingDevice === current) return;
  syncingDevice = current;
  deletedDuringSync.clear();
  deviceStatus.textContent = t("正在同步设备表盘…");
  deviceStatus.title = "";
  const args = { ip: current.ip, deviceId: current.deviceId };
  let imported = 0;
  let bound = false;
  const hasDesign = ({ clockId, projectId }) => {
    if (deletedDuringSync.has(clockId)) return true;
    const known = designs.find(design => Number(design.deviceClocks?.[current.deviceId]) === clockId ||
      (projectId && design.id === projectId && studioDesignVisibleOn(design, current.deviceId)));
    if (!known) return false;
    if (Number(known.deviceClocks?.[current.deviceId]) !== clockId) {
      (known.deviceClocks ??= {})[current.deviceId] = clockId;
      bound = true;
    }
    return true;
  };
  try {
    const result = await api("/api/device-designs", args);
    const failures = result.failed.map(clockId => "#" + clockId);
    for (const entry of result.designs) {
      if (device !== current) break;
      if (hasDesign(entry)) continue;
      try {
        const source = await api("/api/device-design", { ...args, clockId: entry.clockId, localOnly: entry.localOnly });
        if (device !== current) break;
        if (hasDesign(entry)) continue;
        const previousName = uploadHistory[current.deviceId + ":" + entry.clockId]?.name;
        const design = normalizeStudioDesign(source, previousName || t("表盘 #{id}", { id: entry.clockId }));
        if (entry.projectId) design.id = entry.projectId;
        design.deviceClocks = { [current.deviceId]: entry.clockId };
        designs.push(design);
        imported += 1;
      } catch (error) {
        failures.push("#" + entry.clockId + " " + t(error.message));
      }
    }
    if (imported || bound) {
      if (device === current) {
        refreshDesignSelection();
        showDevice();
      }
      if (!await save()) throw new Error("保存失败，存储空间不足");
      if (device === current && view === "uploads") void refreshUploads();
    }
    if (device !== current) return;
    const message = [];
    if (imported) message.push(t("已下载 {n} 套表盘到我的设计", { n: imported }));
    else if (!failures.length && result.onlineAvailable) message.push(t("我的设计已同步"));
    if (failures.length) message.push(t("{n} 套表盘未能下载", { n: failures.length }));
    if (!result.onlineAvailable) message.push(t("服务器列表暂时无法读取"));
    if (!current.supported) message.push(t("五屏上传需要升级设备固件"));
    deviceStatus.textContent = message.join(" · ");
    deviceStatus.title = failures.join("\n");
  } catch (error) {
    if (device === current) deviceStatus.textContent = t("同步设备表盘失败：{error}", { error: t(error.message) });
  } finally {
    if (syncingDevice === current) syncingDevice = undefined;
  }
}

function refreshDeviceView() {
  showDevice();
  if (view === "uploads") void refreshUploads();
  if (view === "template") void renderTemplates();
}

async function selectLanDevice(id) {
  const row = lanDevices.get(id);
  device = undefined;
  deviceStatus.title = "";
  connecting = !!row;
  selectDesignDevice("");
  refreshDeviceView();
  if (row) {
    deviceStatus.textContent = t("正在连接 {ip}", { ip: row.ip });
    try {
      const current = await api("/api/probe", { ip: row.ip });
      if (Number(current.deviceId) !== row.deviceId) throw new Error("设备已变化，请重新连接设备");
      device = current;
      selectDesignDevice(id);
    } catch (error) {
      deviceSelect.value = "";
      selectDesignDevice("");
      deviceStatus.textContent = t("连接设备失败") + " · " + row.ip;
      deviceStatus.title = t(error.message);
    }
  } else {
    deviceStatus.textContent = "";
  }
  try { localStorage.setItem(selectedDeviceKey, JSON.stringify(device ? id : "")); }
  catch { /* Device selection still works without local storage. */ }
  connecting = false;
  refreshDeviceView();
  if (device) void syncDeviceDesigns(device);
}

async function refreshLanDevices() {
  if (refreshingDevices || connecting || busy) return;
  refreshingDevices = true;
  showDevice();
  deviceStatus.textContent = t("正在刷新 LAN 设备…");
  deviceStatus.title = "";
  try {
    const rows = await api("/api/lan-devices", {});
    lanDevices = new Map(rows.map(row => [String(row.deviceId), row]));
    deviceSelect.replaceChildren(selectOption("", rows.length ? "选择 LAN 设备" : "未发现 TimesGate 设备"),
      ...[...lanDevices].map(([id, row]) => selectOption(id, row.name + " (" + row.ip + ")")));
    const savedId = device ? String(device.deviceId) : stored(selectedDeviceKey, "");
    deviceSelect.value = lanDevices.has(savedId) ? savedId : "";
    await selectLanDevice(deviceSelect.value);
    if (!rows.length) deviceStatus.textContent = t("未发现 TimesGate 设备，请确认电脑和设备在同一局域网。");
  } catch (error) {
    deviceStatus.textContent = t("无法刷新 LAN 设备列表");
    deviceStatus.title = t(error.message);
  } finally {
    refreshingDevices = false;
    showDevice();
  }
}

deviceSelect.onchange = () => selectLanDevice(deviceSelect.value);
refreshDevicesButton.onclick = refreshLanDevices;

byId("lan-diagnostics").onclick = async () => {
  const selected = lanDevices.get(deviceSelect.value);
  const summary = JSON.stringify({
    tool: "TimesGate Studio", discovered: lanDevices.size, ip: device?.ip ?? selected?.ip,
    hardware: selected?.hardware, deviceId: device?.deviceId, protocol: device?.protocol,
    clockId: designClockId(device, project, true) || undefined,
    status: deviceStatus.textContent, error: deviceStatus.title || undefined,
  }, null, 2);
  try {
    if (window.desktopClipboard) await window.desktopClipboard.writeText(summary);
    else await navigator.clipboard.writeText(summary);
    byId("status").textContent = t("已复制 LAN 诊断到剪贴板");
  } catch (error) {
    byId("status").textContent = t("复制 LAN 诊断失败") + " · " + error.message;
  }
};

byId("about-toggle").onclick = async () => {
  const state = await window.desktopUpdates?.getState().catch(() => null);
  byId("about-version").textContent = state?.currentVersion ? t("版本 {version}", { version: state.currentVersion }) : "TimesGate Studio";
  if (!byId("about").open) byId("about").showModal();
};

async function encodeDeviceBackground(frame) {
  for (const quality of [.91, .84, .74, .6, .45, .25]) {
    const image = await new Promise(resolve => frame.toBlob(resolve, "image/jpeg", quality));
    if (!image) continue;
    const bytes = new Uint8Array(await image.arrayBuffer());
    if (isAnykaBackground(bytes)) return bytes;
  }
  throw new Error("无法生成设备要求的 128×128 基线 JPEG（最大 20 KiB）");
}

async function encodeScreen(screen) {
  const bytes = decodeAnykaJpeg(screen.image);
  if (bytes) return bytes;
  const frame = canvas();
  await draw(frame, screen, {});
  return encodeDeviceBackground(frame);
}

function encodeBase64(bytes) {
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    text += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(text);
}

function layerLabel(screen, index, type) {
  return watchfaceLayerLabel(screen, index, type, t("屏 {n}", { n: screen + 1 }), elementsById.get(type)?.name);
}

function missingLayerImages(design) {
  return design.screens.flatMap((screen, i) => screen.layers.flatMap((item, j) =>
    watchfaceImageElementIds.has(item.type) && !item.media ? [layerLabel(i, j, item.type)] : []));
}

function checkSubmissionElements(design, protocol) {
  if (protocol < 7 && hasCustomTextSettings(design.screens)) {
    throw new Error(t("下发自定义对齐、间距或背景色需要 TimesGate 固件协议 7。"));
  }
  if (protocol < 6 && unsupportedLanElements(design.screens).length) {
    throw new Error(t("此表盘需要支持完整元素目录的 TimesGate 固件（协议 6）。"));
  }
  const missing = missingLayerImages(design);
  if (missing.length) {
    throw new Error(t("请为这些图像元素选择文件：{items}", { items: missing.join("、") }));
  }
}

async function encodeLayerAsset(item) {
  const { frames, delay, width = size, height = size } = item.media;
  const packed = [];
  for (const frame of frames) {
    const target = canvas();
    const context = target.getContext("2d", { alpha: false });
    context.drawImage(await getImage(frame), 0, 0, width, height, 0, 0, item.w, item.h);
    packed.push(await encodeDeviceBackground(target));
  }
  return packAnykaBackgroundAsset(packed, delay);
}

function submissionItemIds(design) {
  return design.screens.map(screen => {
    const items = screen.layers.map(({ itemId }) => ({ itemId }));
    return items.map(item => item.itemId ||= nextItemId(items));
  });
}

function layerDeviceFields(item) {
  const { type, x, y, w, h } = item;
  const font = watchfaceImageElementIds.has(type) ? 0 : item.fontId || fitWatchfaceFont(type, w, h)?.id;
  return [type, x, y, w, h, item.color.toLowerCase(), font, item.align ?? 3, item.spacing ?? 1,
    item.backgroundColor?.toLowerCase() ?? "#000000"];
}

const sameConfig = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const animationFields = ({ frames, delay }) => [frames, frames.length > 1 ? delay : 0];

async function watchfaceConfigHash(design, ids = submissionItemIds(design)) {
  const screens = design.screens.map((screen, slot) => [
    screen.animation ? animationFields(screen.animation) : screen.image || screen.preset || screen.bg.toLowerCase(),
    screen.layers.map((item, index) => [
      layerDeviceFields(item), ids[slot][index], item.opacity ?? 100,
      item.media ? [animationFields(item.media), item.media.width ?? size, item.media.height ?? size] : null,
    ]),
  ]);
  const config = [design.name.trim(), studioDescription(design), screens];
  const request = studioRequest(design);
  if (request.RequestUrlAddr) config.push(request);
  const data = new TextEncoder().encode(JSON.stringify(config));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function matchesDeviceConfig(design, source) {
  if (!sameConfig(studioRequest(design), studioRequest(source))) return false;
  if ((typeof source.name === "string" && design.name.trim() !== source.name.trim()) ||
      ([source.description, source.descriptionZh, source.descriptionEn].some(value => typeof value === "string") &&
        studioDescription(design).trim() !== studioDescription(source).trim())) return false;
  for (const [slot, screen] of design.screens.entries()) {
    const deployed = source.screens[slot];
    if (!sameConfig(screen.layers.map(layerDeviceFields), deployed.layers.map(layerDeviceFields))) return false;
    if (screen.animation || deployed.animation) {
      if (!screen.animation || !deployed.animation ||
          !sameConfig(animationFields(screen.animation), animationFields(deployed.animation))) return false;
    } else if (deployed.image) {
      if (screen.image !== deployed.image &&
          "data:image/jpeg;base64," + encodeBase64(await encodeScreen(screen)) !== deployed.image) return false;
    } else if (screen.image || screen.preset || screen.bg.toLowerCase() !== deployed.bg.toLowerCase()) {
      return false;
    }
    for (const [index, item] of screen.layers.entries()) {
      const { media } = deployed.layers[index];
      if (!item.media || !media) {
        if (item.media || media) return false;
        continue;
      }
      if ((item.media.width ?? size) === media.width && (item.media.height ?? size) === media.height &&
          sameConfig(animationFields(item.media), animationFields(media))) continue;
      const asset = readAnykaBackgroundAsset(await encodeLayerAsset(item));
      const frames = asset.frames.map(frame => "data:image/jpeg;base64," + encodeBase64(frame));
      if (!sameConfig(animationFields({ ...asset, frames }), animationFields(media))) return false;
    }
  }
  return true;
}

async function packetFor(snapshot) {
  const styled = hasCustomTextSettings(snapshot.screens);
  const extended = styled || unsupportedLanElements(snapshot.screens).length > 0;
  const packed = extended || snapshot.screens.some(screen => screen.animation);
  const explicit = packed || snapshot.screens.some(screen => screen.layers.some(item => item.fontId));
  const chunks = [new TextEncoder().encode(styled ? "TGW5" : extended ? "TGW4" : packed ? "TGW3" : explicit ? "TGW2" : "TGW1")];
  const pictures = await Promise.all(snapshot.screens.map(async screen => {
    if (screen.animation) {
      const { frames, delay } = screen.animation;
      return packAnykaBackgroundAsset(frames.map(decodeAnykaJpeg), delay);
    }
    const jpeg = await encodeScreen(screen);
    return packed ? packAnykaBackgroundAsset([jpeg]) : jpeg;
  }));
  for (const [i, screen] of snapshot.screens.entries()) {
    const bytes = pictures[i];
    const head = new Uint8Array(5);
    new DataView(head.buffer).setUint32(0, bytes.length);
    head[4] = screen.layers.length;
    chunks.push(head);
    for (const [j, item] of screen.layers.entries()) {
      const rgb = Number.parseInt(item.color.slice(1), 16);
      const fields = [...(extended ? [item.type >> 8] : []),item.type,item.x,item.y,item.w,item.h,rgb >> 16,rgb >> 8,rgb];
      if (explicit) {
        const fontId = item.fontId || 0;
        if (fontId && !supportsWatchfaceFont(fontById.get(fontId), item.type, item.w, item.h)) {
          throw new Error(layerLabel(i, j, item.type) + " · 字体与内容或图层框不兼容");
        }
        fields.push(fontId >> 8, fontId);
      }
      if (styled) {
        const bg = Number.parseInt((item.backgroundColor ?? "#000000").slice(1), 16);
        fields.push(item.align ?? 3, item.spacing ?? 1, bg >> 16, bg >> 8, bg);
      }
      chunks.push(Uint8Array.from(fields));
      if (extended) {
        const media = item.media ? await encodeLayerAsset(item) : null;
        const length = new Uint8Array(4);
        new DataView(length.buffer).setUint32(0, media?.length ?? 0);
        chunks.push(length);
        if (media) chunks.push(media);
      }
    }
    chunks.push(bytes);
  }
  const result = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return encodeBase64(result);
}

async function renderPreview(snapshot) {
  const cover = canvas(size * count, size);
  const ctx = cover.getContext("2d");
  const time = byId("simulation").value;
  await Promise.all(snapshot.screens.map(async (screen, i) => {
    const frame = canvas();
    await draw(frame, screen, { time, animationTime: 0 });
    ctx.drawImage(frame, size * i, 0);
  }));
  return cover;
}

function encodeAppPreview(panorama) {
  const cover = canvas(studioCoverWidth, studioCoverHeight);
  const frameSize = cover.height;
  const gap = (cover.width - count * frameSize) / (count - 1);
  const ctx = cover.getContext("2d", { alpha: false });
  ctx.fillStyle = "#191f29";
  ctx.fillRect(0, 0, cover.width, cover.height);
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < count; i++) {
    ctx.drawImage(panorama, size * i, 0, size, size, i * (frameSize + gap), 0, frameSize, frameSize);
  }
  const url = cover.toDataURL("image/webp", .9);
  const bytes = Uint8Array.from(atob(url.split(",", 2)[1] || ""), char => char.charCodeAt(0));
  if (!isStudioCover(bytes)) throw new Error("无法生成横版预览图");
  return url;
}

async function writeStudioZip(snapshot, packet) {
  const panorama = await renderPreview(snapshot);
  const preview = panorama.toDataURL("image/png").split(",")[1];
  snapshot.appPreview = encodeAppPreview(panorama);
  snapshot.description = studioDescription(snapshot);
  delete snapshot.descriptionZh;
  delete snapshot.descriptionEn;
  for (const screen of snapshot.screens) {
    for (const item of screen.layers) if (item.media) delete item.media.fileName;
  }
  const file = await api("/api/export", { project: snapshot, packet, preview }, true);
  const link = element("a");
  link.href = URL.createObjectURL(file);
  link.download = (snapshot.name.trim() || "TimesGate") + ".zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

async function exportDesign(design, message) {
  message.textContent = t("正在生成 ZIP…");
  try {
    const snapshot = structuredClone(design);
    const projectOnly = missingLayerImages(snapshot).length > 0;
    await writeStudioZip(snapshot, projectOnly ? undefined : await packetFor(snapshot));
    message.textContent = t(projectOnly ? "表盘工程 ZIP 已导出。" : "整套服务器 ZIP 已导出。");
  } catch (error) { message.textContent = t(error.message); }
}

async function rememberDesignUpload(result, snapshot, selectedDevice, configHash) {
  const design = designs.find(item => item.id === snapshot.id && studioDesignVisibleOn(item, selectedDevice.deviceId));
  if (selectedDevice.localClockList) {
    selectedDevice.localClockList = selectedDevice.localClockList.filter(row => row?.ToolProjectId !== snapshot.id &&
      Number(row?.ClockId) !== result.clockId);
    selectedDevice.localClockList.push({
      ClockId: result.clockId, ToolProjectId: snapshot.id, UpdateTime: result.revision, ClockSubList: result.clockSubIds,
    });
  }
  if (!design) return false;
  (design.deviceClocks ??= {})[selectedDevice.deviceId] = result.clockId;
  refreshDesignSelection();
  if (!await save()) return false;
  rememberUpload({ ...result, deviceId: String(selectedDevice.deviceId), projectId: snapshot.id, name: snapshot.name,
    configHash: result.syncError ? undefined : configHash });
  return true;
}

const selectionErrors = {
  5: "找不到表盘配置，或设备未能从服务器下载",
  6: "该 ID 没有完整的五屏配置",
  7: "素材下载或解码失败",
  8: "显示暂不可用",
};

async function selectClock(clockId, message) {
  if (busy || !device?.supported) return;
  const { ip, deviceId } = device;
  busy = true;
  showDevice();
  message.textContent = t("正在准备表盘 #{id}，设备会下载缺失的资源…", { id: clockId });
  try {
    const { jobId, port } = await api("/api/select", { ip, deviceId, clockId });
    const deadline = Date.now() + 180000;
    while (true) {
      const state = await api("/api/select-state", { ip, clockId, jobId, port });
      if (state.State === "ready") {
        message.textContent = t("已切换到 #{id}，下载配置 {configs} 项，素材 {images} 项。", {
          id: clockId, configs: state.DownloadedConfigs, images: state.DownloadedImages,
        });
        if (message !== byId("status")) byId("status").textContent = "当前整套表盘 #" + clockId + " · " + ip;
        break;
      }
      if (state.State === "failed") {
        const failed = selectionErrors[state.Error] || "切换失败";
        throw new Error(failed + (state.MissingClockId ? "（ID " + state.MissingClockId + "）" : ""));
      }
      if (Date.now() >= deadline) throw new Error("设备仍在准备表盘，请稍后检查。");
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  } catch (error) {
    message.textContent = error.message;
  } finally {
    busy = false;
    showDevice();
  }
}

byId("show-current-clock").onclick = () => selectClock(designClockId(device, project, true), byId("status"));

const fontDescriptions = {
  0: "点阵字体。使用元素的字色，适合较小的显示区域。",
  1: "图像字形。每个字符使用独立图像，使用元素的字色。",
  2: "原厂整屏动画字体。由固件按整屏动画播放。",
  3: "彩色字形。使用资源自带的颜色。",
};
const fontPreviewInput = byId("font-preview-text");
const fontAnimationPreview = byId("font-animation-preview");
const fontAnimationFiles = new Map();
let activeFont;
let fontPreviewRevision = 0;

function showFontLibrary() {
  const query = byId("font-search").value.trim().toLowerCase();
  const matches = factoryFonts.filter(font => labelFont(font).toLowerCase().includes(query));
  const previous = activeFont;
  if (!matches.includes(activeFont)) activeFont = matches[0];
  const list = byId("font-list");
  list.replaceChildren(...matches.map(font => {
    const row = button(labelFont(font), () => chooseFont(font), font === activeFont);
    row.dataset.fontId = font.id;
    return row;
  }));
  if (!matches.length) list.append(element("p", t("未找到匹配字体")));
  chooseFont(activeFont, activeFont !== previous);
}

function chooseFont(font, resetText = true) {
  activeFont = font;
  byId("font-detail").hidden = !font;
  const item = project.screens[index].layers[selected];
  byId("apply-font").disabled = !item || !supportsWatchfaceFont(font, item.type, item.w, item.h);
  if (!font) {
    fontPreviewRevision++;
    return;
  }
  byId("font-list").querySelectorAll("button").forEach(row =>
    row.setAttribute("aria-pressed", Number(row.dataset.fontId) === font.id));
  byId("font-detail-title").textContent = labelFont(font);
  byId("font-detail-description").textContent = t(fontDescriptions[font.type] ?? "");
  byId("font-detail-characters").textContent = font.table ? t("字符集 {chars}", { chars: font.table }) : "";
  if (resetText) {
    fontPreviewInput.value = font.type === 2 ? (font.table[0] || "0")
      : font.digits ? "0836" : font.weekdays ? "FRI" : font.table.slice(0, 6);
  }
  drawFontPreview();
}

async function findAnimationGlyph(fontId, char) {
  if (!fontAnimationFiles.has(fontId)) {
    fontAnimationFiles.set(fontId, fetch("/fonts/raw/" + fontId + ".bin")
      .then(async response => response.ok ? new Uint8Array(await response.arrayBuffer()) : null)
      .catch(() => null));
  }
  const bytes = await fontAnimationFiles.get(fontId);
  if (!bytes || bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 6)) !== "DivGif") return null;
  const count = bytes[6];
  const headerEnd = 7 + count * 5;
  if (headerEnd > bytes.length) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let index = 0; index < count; index++) {
    const offset = 7 + index * 5;
    if (bytes[offset] !== char?.charCodeAt(0)) continue;
    const start = view.getUint32(offset + 1, true);
    const end = index === count - 1 ? bytes.length : view.getUint32(offset + 6, true);
    if (start < headerEnd || end > bytes.length || end - start < 6) return null;
    const signature = String.fromCharCode(...bytes.subarray(start, start + 6));
    if (signature !== "GIF87a" && signature !== "GIF89a") return null;
    return "data:image/gif;base64," + encodeBase64(bytes.subarray(start, end));
  }
  return null;
}

async function drawFontPreview() {
  const revision = ++fontPreviewRevision;
  const font = activeFont;
  if (!font) return;
  const text = [...fontPreviewInput.value].slice(0, 24).join("");
  const preview = byId("font-preview-canvas");
  const status = byId("font-preview-status");
  fontAnimationPreview.hidden = true;
  fontAnimationPreview.removeAttribute("src");
  preview.hidden = false;
  if (font.type === 2) {
    preview.hidden = true;
    const char = [...text.trim()][0];
    const animation = char ? await findAnimationGlyph(font.id, char) : null;
    if (revision !== fontPreviewRevision) return;
    if (animation) {
      fontAnimationPreview.src = animation;
      fontAnimationPreview.hidden = false;
      status.textContent = t("正在预览原厂动画字形 {char}", { char });
    } else {
      status.textContent = t(char ? "当前字符没有可预览的整屏动画。" : "输入一个字符查看动画。");
    }
    return;
  }
  const frame = canvas(Math.max(1, text.length * (font.w + 1) - 1), font.h);
  const ink = frame.getContext("2d");
  const glyphs = font.preview ? await readGlyphs(font.id) : null;
  if (revision !== fontPreviewRevision) return;
  const destination = preview.getContext("2d");
  destination.fillStyle = "#19252f";
  destination.fillRect(0, 0, preview.width, preview.height);
  if (!text.trim()) {
    status.textContent = "";
    return;
  }
  const missing = [...new Set([...text].filter(char => char !== " " && (glyphs ? !glyphs[char] : font.table && !font.table.includes(char))))];
  let exact = false;
  if (glyphs && !missing.length) {
    exact = true;
    for (const [position, char] of [...text].entries()) {
      if (char === " ") continue;
      await drawGlyphs(ink, char, font, {
        x: position * (font.w + 1), y: 0, w: font.w, h: font.h, color: "#f3f6fa",
      });
    }
  }
  if (revision !== fontPreviewRevision) return;
  if (!exact) {
    ink.font = "700 " + Math.max(5, Math.round(font.h * .95)) + "px monospace";
    ink.textAlign = "center";
    ink.textBaseline = "middle";
    ink.fillStyle = "#f3f6fa";
    ink.fillText(text, frame.width / 2, frame.height / 2, frame.width);
  }
  const scale = Math.min(7, (preview.width - 22) / frame.width, (preview.height - 18) / frame.height);
  const width = Math.max(1, Math.round(frame.width * scale));
  const height = Math.max(1, Math.round(frame.height * scale));
  destination.imageSmoothingEnabled = false;
  destination.drawImage(frame, Math.floor((preview.width - width) / 2),
    Math.floor((preview.height - height) / 2), width, height);
  status.textContent = missing.length ? t("缺少字形 {chars} · 近似预览", { chars: missing.join(" ") })
    : t(exact ? "设备字形" : "预览为近似效果");
}

byId("font-library-toggle").onclick = async () => {
  const action = byId("font-library-toggle");
  action.disabled = true;
  try {
    const response = await fetch("/fonts/catalog.json", { cache: "no-store" });
    if (!response.ok) throw new Error(t("TimesGate 字库加载失败"));
    const fonts = await response.json();
    if (!Array.isArray(fonts) || !fonts.length) throw new Error(t("TimesGate 字库加载失败"));
    factoryFonts.splice(0, factoryFonts.length, ...fonts);
    fontById.clear();
    fonts.forEach(font => fontById.set(font.id, font));
    glyphsById.clear();
    fontAnimationFiles.clear();
    showPanels();
    void drawPreviews();
  } catch (error) {
    byId("status").textContent = error.message;
    return;
  } finally { action.disabled = false; }
  const usable = factoryFonts.filter(font => font.type !== 2 && (font.digits || font.weekdays)).length;
  byId("font-summary").textContent = t("出厂字库 {all} 项 · 当前元素类型可使用 {usable} 项", { all: factoryFonts.length, usable });
  byId("font-search").value = "";
  const item = project.screens[index].layers[selected];
  activeFont = fontById.get(item?.fontId || fitWatchfaceFont(item?.type, item?.w, item?.h)?.id) ?? factoryFonts[0];
  fontPreviewInput.value = "";
  showFontLibrary();
  chooseFont(activeFont);
  byId("font-library").showModal();
};
byId("font-search").oninput = showFontLibrary;
fontPreviewInput.oninput = drawFontPreview;
byId("apply-font").onclick = () => {
  const item = project.screens[index].layers[selected];
  if (!item || !supportsWatchfaceFont(activeFont, item.type, item.w, item.h)) return;
  item.fontId = activeFont.id;
  byId("font-library").close();
  changed(true);
};
const languageSelect = byId("studio-language");
languageSelect.append(...studioLanguages.map(([code, label]) => selectOption(code, label)));
languageSelect.value = locale;
languageSelect.onchange = async () => {
  if (!await save()) { languageSelect.value = locale; return; }
  localStorage.setItem(languageKey, JSON.stringify(languageSelect.value));
  location.reload();
};
showDesignFields();
showProjectList();
showPanels();
showDevice();
drawPreviews();
void save();
void refreshLanDevices();

