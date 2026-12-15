import {
  anykaAnimationFrameLimit, decodeAnykaJpeg, validAnykaFrameDelay, watchfaceElementIds, watchfaceImageElementIds,
  watchfaceLayerLabel, watchfaceLayerMinWidth, watchfacePositionIssue,
} from "./timesgate-format.mjs";

const maxImportBytes = 12 * 1024 * 1024;
const colorPattern = /^#[0-9a-f]{6}$/i;
const backgroundPattern = /^data:image\/(?:png|jpeg);base64,[a-z0-9+/]+={0,2}$/i;
const previewPattern = /^data:image\/webp;base64,[a-z0-9+/]+={0,2}$/i;
export const studioCoverWidth = 1450;
export const studioCoverHeight = 266;

export function isStudioCover(bytes) {
  if (bytes.length < 25) return false;
  const tag = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tag(0) !== "RIFF" || tag(8) !== "WEBP" || view.getUint32(4, true) + 8 !== bytes.length) return false;
  const size = view.getUint32(16, true);
  if (size > bytes.length - 20) return false;
  const expected = (w, h) => w === studioCoverWidth && h === studioCoverHeight;
  switch (tag(12)) {
    case "VP8X": {
      if (size < 10) return false;
      const uint24 = offset => bytes[offset] | bytes[offset + 1] << 8 | bytes[offset + 2] << 16;
      return expected(uint24(24) + 1, uint24(27) + 1);
    }
    case "VP8L":
      if (size < 5 || bytes[20] !== 0x2f) return false;
      return expected((view.getUint16(21, true) & 0x3fff) + 1, ((view.getUint32(21, true) >>> 14) & 0x3fff) + 1);
    case "VP8 ":
      if (size < 10 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return false;
      return expected(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    default:
      return false;
  }
}

async function extractProject(bytes) {
  const view = new DataView(bytes);
  if (view.byteLength < 30 || view.getUint32(0, true) !== 0x04034b50) throw new Error("表盘 ZIP 文件无效");
  const flags = view.getUint16(6, true);
  const method = view.getUint16(8, true);
  const packedSize = view.getUint32(18, true);
  const outputSize = view.getUint32(22, true);
  const nameLength = view.getUint16(26, true);
  const offset = 30 + nameLength + view.getUint16(28, true);
  if (flags & 9 || offset + packedSize > bytes.byteLength || !outputSize || outputSize > maxImportBytes) {
    throw new Error("表盘 ZIP 文件无效或配置过大");
  }
  const name = new TextDecoder().decode(bytes.slice(30, 30 + nameLength));
  if (name !== "project.json") throw new Error("请选择 TimesGate Studio 导出的 ZIP");
  const packed = bytes.slice(offset, offset + packedSize);
  if (method === 0 && packedSize === outputSize) return new TextDecoder().decode(packed);
  if (method !== 8) throw new Error("表盘 ZIP 压缩方式无效");

  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const output = new Uint8Array(outputSize);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > output.length) {
        await reader.cancel();
        throw new Error("ZIP 内的表盘配置长度无效");
      }
      output.set(value, length);
      length += value.length;
    }
  } finally { reader.releaseLock(); }
  if (length !== output.length) throw new Error("ZIP 内的表盘配置不完整");
  return new TextDecoder().decode(output);
}

function normalizeScreen(source, index) {
  if (!source || !colorPattern.test(source.bg) || !Array.isArray(source.layers) || source.layers.length > 4) {
    throw new Error("屏 " + (index + 1) + " 的底色或元素列表无效");
  }
  const screen = { bg: source.bg, layers: [] };
  if (Number.isInteger(source.preset) && source.preset >= 1 && source.preset <= 5) screen.preset = source.preset;
  if (source.image && typeof source.image === "string" && backgroundPattern.test(source.image)) screen.image = source.image;
  if (source.image && !screen.image) throw new Error("屏 " + (index + 1) + " 的底图数据无效");
  if (source.animation !== undefined) {
    const { delay, frames } = source.animation ?? {};
    if (!validAnykaFrameDelay(delay) || !Array.isArray(frames) || frames.length < 2 ||
        frames.length > anykaAnimationFrameLimit || !frames.every(decodeAnykaJpeg)) {
      throw new Error("屏 " + (index + 1) + " 的动画底图无效");
    }
    screen.animation = { delay, frames };
    screen.image = frames[0];
    delete screen.preset;
  }
  for (const [layerIndex, layer] of source.layers.entries()) {
    const label = watchfaceLayerLabel(index, layerIndex, layer?.type);
    if (!layer) throw new Error(label + " · 元素数据无效");
    const { type, x, y, w, h, color, fontId } = layer;
    if (!watchfaceElementIds.has(type) || ![x, y, w, h].every(Number.isInteger) ||
        w < watchfaceLayerMinWidth(type) || h < 8 || !colorPattern.test(color)) {
      throw new Error(label + " · 元素类型、尺寸、位置或字色无效");
    }
    const issue = watchfacePositionIssue(x, y, w, h);
    if (issue) throw new Error(label + " · " + issue);
    const normalized = { type, x, y, w, h, color };
    if (Number.isInteger(fontId) && fontId > 0 && fontId <= 65535) normalized.fontId = fontId;
    if (typeof layer.itemId === "string" && layer.itemId.trim()) normalized.itemId = layer.itemId.trim().slice(0, 64);
    if ([3, 4, 5].includes(layer.align)) normalized.align = layer.align;
    if (Number.isInteger(layer.spacing) && layer.spacing >= -20 && layer.spacing <= 127) normalized.spacing = layer.spacing;
    if (Number.isInteger(layer.opacity) && layer.opacity >= 0 && layer.opacity <= 100) normalized.opacity = layer.opacity;
    if (typeof layer.backgroundColor === "string" && colorPattern.test(layer.backgroundColor)) {
      normalized.backgroundColor = layer.backgroundColor.toLowerCase();
    }
    if (layer.media !== undefined) {
      const { delay, frames } = layer.media ?? {};
      if (!watchfaceImageElementIds.has(type) || !validAnykaFrameDelay(delay) || !Array.isArray(frames) ||
          frames.length < 1 || frames.length > anykaAnimationFrameLimit || !frames.every(decodeAnykaJpeg)) {
        throw new Error(label + " · 显示元素的图像素材无效");
      }
      normalized.media = { delay, frames };
      if (layer.media.width !== undefined || layer.media.height !== undefined) {
        const { width, height } = layer.media;
        if (![width, height].every(value => Number.isInteger(value) && value >= 8 && value <= 128)) {
          throw new Error(label + " · 显示元素的图像素材无效");
        }
        Object.assign(normalized.media, { width, height });
      }
    }
    screen.layers.push(normalized);
  }
  return screen;
}

export async function readStudioDesign(file) {
  if (file.size > maxImportBytes) throw new Error("表盘文件超过 12 MiB");
  const raw = file.name.toLowerCase().endsWith(".zip") ? await extractProject(await file.arrayBuffer()) : await file.text();
  let source;
  try { source = JSON.parse(raw); }
  catch { throw new Error("无法读取表盘 JSON"); }
  return normalizeStudioDesign(source, file.name.replace(/\.[^.]+$/, ""));
}

export function studioDescription(source) {
  if (typeof source.description === "string") return source.description;
  const legacy = [source.descriptionZh, source.descriptionEn].find(value => typeof value === "string" && value.trim());
  return legacy?.trim() ?? "";
}

export function studioRequest(source) {
  const raw = typeof source?.RequestUrlAddr === "string" ? source.RequestUrlAddr.trim() : "";
  if (!raw) return {};
  let url = raw;
  if (raw !== "localrequest") {
    const parsed = URL.canParse(raw) ? new URL(raw) : null;
    if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash) {
      throw new Error("请输入有效的 HTTP(S) 请求 URL 或 localrequest");
    }
    url = parsed.href;
    if (url.length > 512 || /[^\x21-\x7e]|["\\]/.test(url)) {
      throw new Error("请输入有效的 HTTP(S) 请求 URL 或 localrequest");
    }
  }
  const rawTime = source.RequestTime;
  const seconds = raw === "localrequest" || rawTime == null || rawTime === "" ? 1800 : Number(rawTime);
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 2147483647) {
    throw new Error("请求间隔须为至少 10 秒的整数");
  }
  return { RequestUrlAddr: url, RequestTime: seconds };
}

export function normalizeStudioDesign(source, fallbackName) {
  if (!Array.isArray(source?.screens) || source.screens.length !== 5) throw new Error("需要包含五块屏的 TimesGate 工程");
  const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
  const design = {
    id: crypto.randomUUID(),
    name: text(source.name, 64) || text(fallbackName, 64) || "未命名表盘",
    description: text(studioDescription(source), 1000),
    screens: source.screens.map(normalizeScreen),
    ...studioRequest(source),
  };
  if (typeof source.appPreview === "string" && previewPattern.test(source.appPreview)) design.appPreview = source.appPreview;
  return design;
}

function studioBindings(design) {
  return Object.entries(design.deviceClocks ?? {}).filter(([, clockId]) =>
    Number.isSafeInteger(Number(clockId)) && Number(clockId) > 0);
}

// ToolProjectId is part of the device protocol. Retain it on each device
// but give previously shared projects independent screens and edits.
export function splitStudioBindings(design) {
  const bindings = studioBindings(design);
  if (bindings.length < 2) return [design];
  return bindings.map(([deviceId, clockId]) => ({
    ...structuredClone(design), deviceClocks: { [deviceId]: Number(clockId) }
  }));
}

export function studioDesignVisibleOn(design, deviceId) {
  const bindings = studioBindings(design);
  return bindings.length === 0 || bindings.some(([id]) => id === String(deviceId));
}

let database;
function studioDb() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("timesgate-studio", 2);
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) request.result.createObjectStore("templates", { keyPath: "id" });
      request.result.createObjectStore("designs");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
  return database;
}

export async function readStudioDesigns() {
  const db = await studioDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("designs").objectStore("designs").get("library");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveStudioDesigns(designs) {
  const db = await studioDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("designs", "readwrite");
    transaction.objectStore("designs").put(designs, "library");
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function readStudioTemplates() {
  const db = await studioDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("templates").objectStore("templates").getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => a.name.localeCompare(b.name, "zh-CN")));
    request.onerror = () => reject(request.error);
  });
}

export async function saveStudioTemplates(templates) {
  const db = await studioDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("templates", "readwrite");
    const store = transaction.objectStore("templates");
    templates.forEach(template => store.put(template));
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}
