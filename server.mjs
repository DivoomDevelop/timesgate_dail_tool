import { deflateRawSync, crc32 } from "node:zlib";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  anykaBackgroundAssetLimit, anykaBackgroundLimit, fitWatchfaceFont, isAnykaBackground,
  lanWatchfaceElementIds, packAnykaBackgroundAsset, readAnykaBackgroundAsset, supportsWatchfaceFont,
  watchfaceElementIds, watchfaceImageElementIds, watchfaceLayerLabel, watchfacePositionIssue,
} from "./timesgate-format.mjs";
import { isStudioCover, normalizeStudioDesign, studioCoverHeight, studioCoverWidth, studioRequest } from "./studio-library.mjs";
const factoryFonts = new Map(JSON.parse(await readFile(new URL("./fonts/catalog.json", import.meta.url), "utf8"))
  .map(font => [font.id, font]));

const media = "application/vnd.divoom.timesgate-watchface";
const selectMedia = "application/vnd.divoom.timesgate-clock-id";
const sameLanDevicesUrl = "https://app.divoom-gz.com/Device/ReturnSameLANDevice";
const timesGateHardware = new Set([400, 402, 403]);
const timesGatePlatforms = new Set(["Anyka", "ESP32-S3", "Allwinner"]);
const cloudOrigin = "https://appchina.divoom-gz.com";
const fileOrigin = "https://f.divoom-gz.com";
const shareUploadConfig = { DeviceType: 1 };
const userCreationsClassifyId = 62;
const shareAttempts = new Map();
const deviceWrites = new Set();
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const limit = 12 * 1024 * 1024;

function isPrivateIp(ip) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip ?? "");
  if (!match) return false;
  const [a, b, c, d] = match.slice(1).map(Number);
  return [a, b, c, d].join(".") === ip && [a,b,c,d].every(n => n <= 255) &&
    (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
}

async function deviceRequest(ip, path, init, port = 9000, timeout = 15000) {
  if (!isPrivateIp(ip)) throw new Error("请输入设备的局域网 IPv4 地址");
  const response = await fetch("http://" + ip + ":" + port + path, {
    ...init,
    signal: AbortSignal.timeout(timeout),
    redirect: "error",
  });
  if (!response.ok && !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("设备返回 HTTP " + response.status);
  }
  const result = await response.json();
  if (!response.ok || result.ReturnCode !== 0) {
    throw new Error(result.ReturnMessage || "设备返回错误");
  }
  return result;
}

async function listLanDevices() {
  const response = await fetch(sameLanDevicesUrl, {
    cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "error",
  });
  if (!response.ok) throw new Error("无法刷新 LAN 设备列表");
  const result = await response.json();
  if (Number(result.ReturnCode) !== 0 || !Array.isArray(result.DeviceList)) {
    throw new Error("无法刷新 LAN 设备列表");
  }
  const devices = new Map();
  for (const row of result.DeviceList) {
    const hardware = Number(row?.Hardware);
    const deviceId = Number(row?.DeviceId);
    const ip = row?.DevicePrivateIP;
    if (!timesGateHardware.has(hardware) || !isPrivateIp(ip) ||
        !Number.isSafeInteger(deviceId) || deviceId < 1) continue;
    const name = typeof row.DeviceName === "string" ? row.DeviceName.trim().slice(0, 100) : "";
    devices.set(deviceId, { deviceId, name: name || "TimesGate", ip, hardware });
  }
  return [...devices.values()];
}

async function probe(ip) {
  let port = 9000;
  let capability = await deviceRequest(ip, "/timesgate_watchface", undefined, port, 2500).catch(() => null);
  if (!capability) {
    const esp = await deviceRequest(ip, "/timesgate_watchface", undefined, 80, 2500).catch(() => null);
    if (esp?.Product === "TimesGate" && esp.Platform === "ESP32-S3") {
      capability = esp;
      port = 80;
    }
  }
  const platform = capability?.Platform;
  const supported = capability?.Product === "TimesGate" && timesGatePlatforms.has(platform) &&
    capability.WatchfaceProtocol >= 2 && capability.ScreenCount === 5 && capability.ScreenSize === 128;
  let id = capability;
  if (!supported || !Number.isSafeInteger(Number(id.DeviceId)) || Number(id.DeviceId) <= 0) {
    id = await deviceRequest(ip, "/divoom_api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ Command: "Channel/GetClockInfo" }),
    }, port);
    if (id.Command !== "Channel/GetClockInfo" || !id.DeviceId) {
      throw new Error("设备未返回有效的表盘信息");
    }
  }
  return {
    ip, port, platform, deviceId: Number(id.DeviceId), deviceType: id.DeviceType || "LCD",
    protocol: Number(capability?.WatchfaceProtocol) || 0,
    localClockList: Array.isArray(capability?.LocalClockList) ? capability.LocalClockList : null,
    supported,
  };
}

async function cloudRequest(command, device, fields = {}) {
  const response = await fetch(cloudOrigin + "/" + command, {
    method: "POST",
    headers: { "content-type": "application/json;charset=UTF-8" },
    body: JSON.stringify({
      Command: command, ReturnCode: 0, ReturnMessage: "", DeviceType: device.deviceType,
      DeviceId: Number(device.deviceId), PacketFlag: 1, ...fields,
    }),
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  const result = await response.json();
  if (!response.ok || Number(result.ReturnCode) !== 0) {
    throw new Error(result.ReturnMessage || "服务器查询失败");
  }
  return result;
}

function clockSubIds(clockId, list) {
  if (!Array.isArray(list) || list.length !== 5 || new Set(list).size !== 5 ||
      list.some(id => !Number.isSafeInteger(id) || id < 1 || id > 2147483647 || id === clockId)) {
    return undefined;
  }
  return list;
}

function isClockId(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= 2147483647;
}

function clockStatus(row) {
  const value = row?.Status;
  const status = Number(value);
  return (typeof value !== "number" && typeof value !== "string") || value === "" ||
    !Number.isInteger(status) || status < 0 || status > 4 ? null : status;
}

function clockRevision(row) {
  const revision = Number(row?.UpdateTime);
  return Number.isSafeInteger(revision) && revision > 0 ? revision : 0;
}

async function readDeviceClocks(device) {
  const result = await cloudRequest("Channel/GetDeviceClockInfo", device);
  if (!Array.isArray(result.ClockList)) throw new Error("服务器返回的表盘列表格式无效");
  return result.ClockList;
}

function cloudMediaUrl(ref) {
  if (typeof ref !== "string" || !ref) return undefined;
  try {
    const url = new URL(ref, fileOrigin);
    if (url.origin === fileOrigin && !url.username && !url.password &&
        !url.search && !url.hash && /^\/group\d+\/[\w./-]+$/.test(url.pathname)) {
      return url.href;
    }
  } catch {
    // Invalid references have no preview or reusable asset.
  }
}

async function readCloudClock(device, clockId, slot) {
  const detail = await cloudRequest("Device/GetClockInfo", device, {
    ClockId: clockId, LcdIndex: slot ?? 0, LcdIndependence: slot === undefined ? 0 : 1, IsAppCommand: 0,
  });
  if (Number(detail.ClockId) !== clockId) throw new Error("服务器返回了不同的表盘 ID");
  return detail;
}

function listedClockSubIds(row) {
  const ids = row.ClockSubList ?? row.SubClockIds;
  return clockSubIds(Number(row.ClockId), Array.isArray(ids) ? ids.map(Number) : ids);
}

async function listDeviceDesigns(device) {
  const cloudRows = await readDeviceClocks(device).catch(() => null);
  const online = new Map((cloudRows ?? [])
    .filter(row => isClockId(Number(row?.ClockId))).map(row => [Number(row.ClockId), row]));
  const localRows = device.supported ? device.localClockList ?? [] : [];
  const local = new Map(localRows.filter(row => isClockId(Number(row?.ClockId))).map(row => [Number(row.ClockId), row]));
  const childIds = new Set([...online.values(), ...local.values()].flatMap(row => listedClockSubIds(row) ?? []));
  const candidates = [...online].filter(([clockId, row]) =>
    !local.has(clockId) && !childIds.has(clockId) && Number(row.DialType ?? row.ClockType) !== 1);
  const designs = [...local].map(([clockId, row]) => ({
    clockId, localOnly: !online.has(clockId),
    projectId: typeof row.ToolProjectId === "string" && uuid.test(row.ToolProjectId) ? row.ToolProjectId : "",
  }));
  const failed = [];
  for (let start = 0; start < candidates.length; start += 6) {
    await Promise.all(candidates.slice(start, start + 6).map(async ([clockId, row]) => {
      try {
        const detail = listedClockSubIds(row) ? row : await readCloudClock(device, clockId);
        if (Number(detail.ClockType ?? detail.DialType) === 1) return;
        if (!listedClockSubIds(detail)) throw new Error("服务器未返回完整的五屏关联");
        designs.push({ clockId });
      } catch {
        failed.push(clockId);
      }
    }));
  }
  designs.sort((a, b) => a.clockId - b.clockId);
  failed.sort((a, b) => a - b);
  return { designs, failed, onlineAvailable: !!cloudRows };
}

async function readClockAsset(ref, maxBytes) {
  const url = cloudMediaUrl(ref);
  if (!url) throw new Error("表盘素材地址无效");
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: "error" });
  if (!response.ok) throw new Error("无法下载表盘素材");
  const bytes = await readBody(response, maxBytes);
  traceWatchfaceAsset("download", url, bytes);
  return bytes;
}

async function restoreClockLayer(raw, readItemAsset) {
  const [x, y, w, h, disp, align, sep, font, color, background, imageId, imageAddr] = raw.split(",");
  const layer = { type: Number(disp), x: Number(x), y: Number(y), w: Number(w), h: Number(h), color: "#" + color };
  const image = watchfaceImageElementIds.has(layer.type);
  const alignment = Number(align);
  const spacing = Number(sep);
  if (!watchfaceElementIds.has(layer.type) || ![3, 4, 5].includes(alignment) || !Number.isInteger(spacing) ||
      spacing < -20 || spacing > 127 || !/^[0-9a-f]{1,6}$/i.test(background) ||
      (!image && (Number(imageId) || imageAddr ||
        !supportsWatchfaceFont(factoryFonts.get(Number(font)), layer.type, layer.w, layer.h)))) {
    throw new Error("表盘图层超出当前编辑器支持范围");
  }
  if (image && (Number(imageId) || imageAddr)) {
    const media = readAnykaBackgroundAsset(await readItemAsset(Number(imageId), imageAddr));
    if (!media) throw new Error("显示元素的图像素材无效");
    layer.media = { delay: media.delay, frames: media.frames.map(jpeg => "data:image/jpeg;base64," + Buffer.from(jpeg).toString("base64")),
      width: layer.w, height: layer.h };
  }
  if (!image) layer.fontId = Number(font);
  if (alignment !== 3) layer.align = alignment;
  if (spacing !== 1) layer.spacing = spacing;
  const backgroundColor = background.toLowerCase().padStart(6, "0");
  if (backgroundColor !== "000000") layer.backgroundColor = "#" + backgroundColor;
  return layer;
}

async function restoreClockScreen(child, asset, readItemAsset) {
  if (Number(child.ClockType) !== 1 || !Array.isArray(child.ItemList)) throw new Error("子表盘格式无效");
  const layers = await Promise.all(child.ItemList.map(raw => restoreClockLayer(raw, readItemAsset)));
  const screen = { bg: "#101629", layers };
  if (asset) {
    const background = readAnykaBackgroundAsset(asset);
    if (!background && !isAnykaBackground(asset)) throw new Error("表盘底图超出当前编辑器支持范围");
    const frames = (background?.frames ?? [asset]).map(jpeg => "data:image/jpeg;base64," + jpeg.toString("base64"));
    screen.image = frames[0];
    if (frames.length > 1) screen.animation = { delay: background.delay, frames };
  }
  return screen;
}

async function downloadCloudDesign(device, clockId, local) {
  const rows = new Map((await readDeviceClocks(device)).filter(row => row).map(row => [Number(row.ClockId), row]));
  const row = rows.get(clockId);
  if (!row) throw new Error("所选设备没有该云端表盘");
  const parent = await readCloudClock(device, clockId);
  const childIds = listedClockSubIds(parent);
  if (Number(parent.ClockType) !== 0 || !childIds) throw new Error("服务器未返回完整的五屏关联");
  const name = [row.NameCn, row.Name, parent.NameCn, parent.NameEn].find(value =>
    typeof value === "string" && value.trim());
  const metadata = { name, descriptionZh: row.Desc, descriptionEn: row.DescEn };
  const localChildren = local && listedClockSubIds(local);
  if (localChildren && !sameClockSubIds(localChildren, childIds)) {
    traceWatchfaceFallback(clockId, "local and cloud child IDs differ");
    return { ...metadata, ...await downloadLanDesign(device, local) };
  }
  const coverRef = row.AppImageUrl || row.PreviewImageUrl;
  const cover = coverRef ? await readClockAsset(coverRef, limit) : null;
  const coverInfo = cover && readCoverInfo(cover, clockId, childIds);
  metadata.descriptionZh ??= coverInfo?.description;
  const cloudRevision = Math.max(clockRevision(parent), clockRevision(row), coverInfo?.revision ?? 0);
  if (local && clockRevision(local) > cloudRevision) {
    traceWatchfaceFallback(clockId, `local revision ${clockRevision(local)} exceeds cloud revision ${cloudRevision}`);
    return { ...metadata, ...await downloadLanDesign(device, local) };
  }
  const children = await Promise.all(childIds.map(async (childId, slot) => {
    const child = await readCloudClock(device, childId, slot);
    const listed = rows.get(childId);
    const imageRef = listed?.DeviceImageId || child.DeviceImageUrl;
    const asset = imageRef ? await readClockAsset(imageRef, anykaBackgroundAssetLimit) : null;
    const screen = await restoreClockScreen(child, asset, (_id, ref) => readClockAsset(ref, anykaBackgroundAssetLimit));
    if (listed?.ItemList?.length === screen.layers.length) {
      for (const [index, layer] of screen.layers.entries()) {
        const itemId = listed.ItemList[index]?.item_id;
        if (typeof itemId === "string" && itemId.trim()) layer.itemId = itemId.trim().slice(0, 64);
      }
    }
    return { child, screen };
  }));
  const request = [parent, ...children.map(entry => entry.child)].map(config => {
    const app = config.AppList?.find(item => Number(item.DivoomAppType) === 33);
    return app?.UrlInfo ? studioRequest({ RequestUrlAddr: app.UrlInfo, RequestTime: app.UpdateTime }) : undefined;
  }).find(Boolean) ?? studioRequest({ RequestUrlAddr: row.GetRawDataUrl || coverInfo?.RequestUrlAddr,
    RequestTime: row.GetRawDataUrl ? row.RequestTime : coverInfo?.RequestTime });
  return { ...metadata, ...request, screens: children.map(entry => entry.screen),
    appPreview: cover && isStudioCover(cover) ? "data:image/webp;base64," + cover.toString("base64") : undefined };
}

async function downloadLanDesign(device, local) {
  const clockId = Number(local.ClockId);
  const revision = clockRevision(local);
  async function getFile(path, maxBytes) {
    const response = await fetch("http://" + device.ip + ":" + device.port + path, {
      cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "error",
    });
    if (!response.ok) throw new Error("无法读取设备上的表盘文件");
    return readBody(response, maxBytes);
  }
  const legacyPaths = device.platform === "Anyka";
  const fileRoute = "/timesgate_watchface_file?id=";
  async function getConfig(id) {
    const path = legacyPaths ? "/mnt/write/timesgate_watchface/" + id + ".cfg" : fileRoute + id;
    const config = JSON.parse((await getFile(path, 32768)).toString("utf8"));
    if (Number(config.ClockId) !== id || !revision || clockRevision(config) !== revision) {
      throw new Error("设备表盘在下载时已变化，请刷新设备重试");
    }
    return config;
  }
  const parent = await getConfig(clockId);
  const childIds = listedClockSubIds(parent);
  if (Number(parent.ClockType) !== 0 || !childIds || parent.ToolProjectId !== local.ToolProjectId ||
      (local.ClockSubList && !sameClockSubIds(childIds, local.ClockSubList))) {
    throw new Error("设备返回的五屏关联无效");
  }
  const screens = [];
  for (const id of childIds) {
    const backgroundPath = legacyPaths ? "/mnt/write/divoom/31/" + (id * 25) + ".bin"
      : fileRoute + id + "&slot=0";
    const child = await getConfig(id);
    const asset = await getFile(backgroundPath, anykaBackgroundAssetLimit);
    screens.push(await restoreClockScreen(child, asset, (marker, ref) => {
      if (ref || !Number.isInteger(marker) || marker > -1 || marker < -4) throw new Error("设备图像元素 ID 无效");
      const path = legacyPaths ? "/mnt/write/divoom/45/" + ((id * 128 + 124 - marker - 1) * 25) + ".bin"
        : fileRoute + id + "&slot=" + -marker;
      return getFile(path, anykaBackgroundAssetLimit);
    }));
  }
  const confirmed = await getConfig(clockId);
  if (confirmed.ToolProjectId !== parent.ToolProjectId || !sameClockSubIds(childIds, listedClockSubIds(confirmed))) {
    throw new Error("设备表盘在下载时已变化，请刷新设备重试");
  }
  return { screens, ...studioRequest(parent) };
}

async function downloadDeviceDesign(device, clockId, localOnly) {
  if (!isClockId(clockId)) throw new Error("表盘 ID 无效");
  const local = device.supported && device.localClockList?.find(row => Number(row?.ClockId) === clockId);
  if (local && localOnly) return downloadLanDesign(device, local);
  try { return await downloadCloudDesign(device, clockId, local); }
  catch (error) {
    if (!local) throw error;
    traceWatchfaceFallback(clockId, error.message);
    return downloadLanDesign(device, local);
  }
}

async function readWholeClockLinks(device, clockId) {
  const detail = await readCloudClock(device, clockId).catch(() => null);
  return Number(detail?.ClockType ?? detail?.DialType) === 0 ? listedClockSubIds(detail) : undefined;
}

function findProjectBinding(device, projectId) {
  const rows = device.localClockList?.filter(row => row?.ToolProjectId === projectId && isClockId(Number(row.ClockId)));
  return rows?.length === 1 ? rows[0] : null;
}

async function readSubmissionState(device, projectId, knownClockId) {
  const bound = Number(findProjectBinding(device, projectId)?.ClockId);
  const clockId = isClockId(bound) ? bound : device.localClockList === null && isClockId(knownClockId) ? knownClockId : 0;
  const supportsShare = device.protocol >= 4;
  const rows = supportsShare ? await readDeviceClocks(device).catch(() => null) : null;
  const existing = rows && new Map(rows.filter(Boolean).map(row => [Number(row.ClockId), row]));
  const parent = existing?.get(clockId);
  const status = clockStatus(parent);
  if (parent && status === null) throw new Error("服务器未返回有效的表盘审核状态");
  return { clockId, supportsShare, existing, online: parent ? { status, revision: clockRevision(parent) } : null };
}

async function readOnlineProject(device, projectId, clockId) {
  const local = findProjectBinding(device, projectId);
  const localId = Number(local?.ClockId);
  const id = isClockId(clockId) ? clockId : localId;
  if (!isClockId(id)) return null;
  const existing = new Map((await readDeviceClocks(device)).map(row => [Number(row.ClockId), row]));
  const parent = existing.get(id);
  if (!parent || Number(parent.DialType ?? parent.ClockType) === 1) return null;
  const status = clockStatus(parent);
  const classifyId = [parent.ClassifyId, parent.Classify].map(Number)
    .find(value => Number.isSafeInteger(value) && value > 0) ?? 0;
  let childIds = localId === id ? clockSubIds(id, local.ClockSubList) : undefined;
  if (childIds) {
    const links = parent.SubClockIds ?? parent.ClockSubList ?? await readWholeClockLinks(device, id);
    if (!sameClockSubIds(childIds, links) || childIds.some(id => !privateStatus(existing.get(id)))) {
      childIds = undefined;
    }
  }
  return { clockId: id, status, revision: clockRevision(parent), classifyId, childIds, existing,
    canUpdate: device.supported && device.protocol >= 4 && !!childIds && status !== null &&
      (status === 0 || classifyId > 0) };
}

async function listUploadedWatchfaces(device) {
  const local = device.localClockList?.flatMap(row => {
    const clockId = Number(row?.ClockId);
    if (!Number.isSafeInteger(clockId) || clockId < 1) return [];
    return [{ clockId, revision: Number(row.UpdateTime) || 0,
      projectId: typeof row.ToolProjectId === "string" && uuid.test(row.ToolProjectId) ? row.ToolProjectId : "",
      clockSubIds: clockSubIds(clockId, row.ClockSubList) }];
  }) ?? null;
  try {
    const online = await Promise.all((await readDeviceClocks(device)).filter(row =>
      isClockId(Number(row?.ClockId)) && Number(row.DialType ?? row.ClockType) !== 1).map(async row => {
      const clockId = Number(row.ClockId);
      const coverUrl = cloudMediaUrl(row.AppImageUrl || row.PreviewImageUrl);
      let childIds = clockSubIds(clockId, row.SubClockIds ?? row.ClockSubList);
      if (!childIds && coverUrl && !row.DeviceImageId && device.deviceType === "LCD") {
        childIds = await readWholeClockLinks(device, clockId);
      }
      return {
        clockId, name: [row.NameCn, row.Name, row.NameEn].find(value => typeof value === "string" && value.trim())?.slice(0, 100),
        status: clockStatus(row), revision: clockRevision(row),
        clockSubIds: childIds, coverUrl,
      };
    }));
    return { local, online, onlineAvailable: true };
  } catch {
    return { local, online: [], onlineAvailable: false };
  }
}

async function fetchReviewHistory(device, clockId) {
  const result = await cloudRequest("Channel/GetUserClockReview", device, { ClockId: clockId });
  if (!Array.isArray(result.ReviewList)) throw new Error("服务器返回的审核记录格式无效");
  return result.ReviewList.map(row => ({
    actor: row?.IsUser == null ? null : Number(row.IsUser),
    description: String(row?.ReviewDesc || "").slice(0, 1000),
    revision: Number(row?.UpdateTime) || 0,
  })).sort((a, b) => b.revision - a.revision);
}

async function readReview(device, clockId) {
  if (!isClockId(clockId)) throw new Error("无效的表盘 ID");
  const [clocks, history] = await Promise.allSettled([
    readDeviceClocks(device),
    fetchReviewHistory(device, clockId),
  ]);
  const clock = clocks.status === "fulfilled" && clocks.value.find(row => Number(row.ClockId) === clockId);
  if (clocks.status === "fulfilled" && !clock) throw new Error("当前设备没有这条线上表盘记录");
  return {
    status: clockStatus(clock),
    statusError: clocks.status === "rejected" ? clocks.reason.message : "",
    rows: history.status === "fulfilled" ? history.value : [],
    historyError: history.status === "rejected" ? history.reason.message : "",
  };
}

async function beginSelection(device, clockId) {
  if (!Number.isInteger(clockId) || clockId < 1 || clockId > 2147483647) {
    throw new Error("请输入有效的主表盘 ID");
  }
  const body = Buffer.alloc(4);
  body.writeUInt32BE(clockId);
  return deviceRequest(device.ip, "/timesgate_watchface_select", {
    method: "POST", headers: { "content-type": selectMedia }, body,
  }, device.port);
}

async function readBody(request, maxBytes = limit) {
  const parts = [];
  let length = 0;
  for await (const value of request.body ?? []) {
    const part = Buffer.from(value);
    length += part.length;
    if (length > maxBytes) throw new Error(maxBytes === limit ? "请求超过 12 MiB" : "表盘素材超出大小限制");
    parts.push(part);
  }
  return Buffer.concat(parts, length);
}

function decodePacket(encoded) {
  if (typeof encoded !== "string" || encoded.length > limit) {
    throw new Error("整套表盘数据无效");
  }
  const data = Buffer.from(encoded, "base64");
  const format = data.subarray(0, 4).toString();
  if (!["TGW1", "TGW2", "TGW3", "TGW4", "TGW5"].includes(format)) throw new Error("整套表盘版本无效");
  const styled = format === "TGW5";
  const extended = styled || format === "TGW4";
  const isPacked = extended || format === "TGW3";
  const assetLimit = isPacked ? anykaBackgroundAssetLimit : anykaBackgroundLimit;
  const itemBytes = styled ? 20 : extended ? 15 : format === "TGW1" ? 8 : 10;
  const screens = [];
  let offset = 4;
  for (let i = 0; i < 5; i++) {
    if (offset + 5 > data.length) throw new Error("五屏数据不完整");
    const length = data.readUInt32BE(offset);
    const count = data[offset + 4];
    offset += 5;
    if (!length || length > assetLimit || count > 4 || offset + count * itemBytes + length > data.length) {
      throw new Error("屏 " + (i + 1) + " 素材或图层无效");
    }
    const items = [];
    const itemAssets = extended ? new Map() : null;
    for (let j = 0; j < count; j++) {
      if (offset + itemBytes > data.length) throw new Error("五屏数据不完整");
      const type = extended ? data.readUInt16BE(offset) : data[offset];
      const geometry = offset + (extended ? 2 : 1);
      const [x,y,w,h,r,g,b] = data.subarray(geometry, geometry + 7);
      const label = watchfaceLayerLabel(i, j, type);
      if (!(extended ? watchfaceElementIds : lanWatchfaceElementIds).has(type) || w < 8 || h < 8) {
        throw new Error(label + " · 图层尺寸或类型无效");
      }
      const issue = watchfacePositionIssue(x, y, w, h);
      if (issue) throw new Error(label + " · " + issue);
      const color = Buffer.from([r,g,b]).toString("hex");
      const selected = itemBytes > 8 ? data.readUInt16BE(geometry + 7) : 0;
      const align = styled ? data[offset + 11] : 3;
      const spacing = styled ? data.readInt8(offset + 12) : 1;
      const background = styled ? data.subarray(offset + 13, offset + 16).toString("hex") : "000000";
      if (![3, 4, 5].includes(align) || spacing < -20) throw new Error(label + " · 表盘元素的对齐方式或间距无效");
      const mediaSize = extended ? data.readUInt32BE(offset + itemBytes - 4) : 0;
      const needsImage = extended && watchfaceImageElementIds.has(type);
      const fontId = needsImage ? 0 : selected || fitWatchfaceFont(type, w, h)?.id;
      if (needsImage ? selected !== 0 : !fontId || (selected && !supportsWatchfaceFont(factoryFonts.get(selected), type, w, h))) {
        throw new Error(label + " · 字体与图层框或字符不兼容");
      }
      offset += itemBytes;
      if (!!mediaSize !== needsImage || mediaSize > anykaBackgroundAssetLimit || mediaSize > data.length - offset) {
        throw new Error(label + " · 显示元素的图像素材无效");
      }
      if (mediaSize) {
        const elementAsset = data.subarray(offset, offset + mediaSize);
        if (!readAnykaBackgroundAsset(elementAsset)) throw new Error(label + " · 显示元素的图像素材无效");
        itemAssets.set(j, elementAsset);
        offset += mediaSize;
      }
      items.push([x,y,w,h,type,align,spacing,fontId,color,background,0,""].join(","));
    }
    if (offset + length > data.length) throw new Error("五屏数据不完整");
    const asset = data.subarray(offset, offset + length);
    const background = isPacked ? readAnykaBackgroundAsset(asset) : null;
    if (isPacked ? !background : !isAnykaBackground(asset)) throw new Error("屏 " + (i + 1) + " 的底图格式无效");
    screens.push({ jpeg: background?.frames[0] ?? asset, items,
      itemAssets,
      animation: background?.frames.length > 1 ? { asset, frames: background.frames.length, delay: background.delay } : null });
    offset += length;
  }
  if (offset !== data.length) throw new Error("整套表盘有多余数据");
  return { data, format, screens };
}

function zip(files) {
  const records = [];
  const directory = [];
  let offset = 0;
  for (const [name, data] of files) {
    const fileName = Buffer.from(name);
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(packed.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4, 28);
    entry.writeUInt32LE(offset, 42);
    records.push(header, fileName, packed);
    directory.push(entry, fileName);
    offset += header.length + fileName.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.reduce((total, entry) => total + entry.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...records, ...directory, end]);
}

const jsonFile = (data) => Buffer.from(JSON.stringify(data, null, 2) + "\n");

function readCover(dataUrl) {
  const prefix = "data:image/webp;base64,";
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(prefix)) return null;
  const bytes = Buffer.from(dataUrl.slice(prefix.length), "base64");
  if (!isStudioCover(bytes)) throw new Error("整套预览图须先裁剪为 1450×266 WebP");
  return bytes;
}

// Some cloud responses omit fields from Upload_device_clock_info. Keep the
// editor's copy in a WebP application chunk so it travels with the preview.
const coverInfoTag = "TGMD";
function coverChunks(cover) {
  if (!isStudioCover(cover)) return null;
  const chunks = [];
  for (let offset = 12; offset < cover.length;) {
    if (offset + 8 > cover.length) return null;
    const size = cover.readUInt32LE(offset + 4);
    const next = offset + 8 + size + (size & 1);
    if (next > cover.length) return null;
    chunks.push({ tag: cover.toString("ascii", offset, offset + 4),
      bytes: cover.subarray(offset, next), payload: cover.subarray(offset + 8, offset + 8 + size) });
    offset = next;
  }
  return chunks;
}

function writeCoverInfo(cover, info) {
  const chunks = coverChunks(cover);
  if (!chunks) throw new Error("整套预览图 WebP 数据不完整");
  const parts = chunks.filter(chunk => chunk.tag !== coverInfoTag).map(chunk => chunk.bytes);
  if (chunks[0].tag !== "VP8X") {
    const extended = Buffer.alloc(18);
    extended.write("VP8X");
    extended.writeUInt32LE(10, 4);
    // VP8L stores whether the image uses alpha in bit 28 of its header.
    if (chunks[0].tag === "VP8L" && (cover.readUInt32LE(21) & (1 << 28))) extended[8] = 0x10;
    extended.writeUIntLE(studioCoverWidth - 1, 12, 3);
    extended.writeUIntLE(studioCoverHeight - 1, 15, 3);
    parts.unshift(extended);
  }
  const payload = Buffer.from(JSON.stringify(info));
  const chunk = Buffer.alloc(8 + payload.length + (payload.length & 1));
  chunk.write(coverInfoTag);
  chunk.writeUInt32LE(payload.length, 4);
  payload.copy(chunk, 8);
  const result = Buffer.concat([cover.subarray(0, 12), ...parts, chunk]);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}

function readCoverInfo(cover, clockId, childIds) {
  const payload = coverChunks(cover)?.find(chunk => chunk.tag === coverInfoTag)?.payload;
  if (!payload || payload.length > 8192) return null;
  try {
    const info = JSON.parse(payload.toString("utf8"));
    if (info?.clockId !== clockId || !sameClockSubIds(childIds, info.childIds) || !clockRevision({ UpdateTime: info.revision })) return null;
    return { revision: Number(info.revision), description: typeof info.description === "string" ? info.description.slice(0, 1000) : undefined,
      ...studioRequest(info) };
  } catch {
    return null;
  }
}

function shareLayer(raw, index) {
  const [x, y, w, h, disp, align, sep, font, color, background, imageId, imageAddr] = raw.split(",");
  return {
    x: Number(x), y: Number(y), w: Number(w), h: Number(h), disp: Number(disp),
    alig: Number(align), sep: Number(sep), size: Number(h), font: Number(font),
    color_1: "#" + color, color_2: "#" + background, item_id: "T" + (index + 1),
    image_id: Number(imageId), image_addr: imageAddr, id: index + 1, transp: 100, angle: 0, hier: index,
  };
}

function traceWatchfaceAsset(action, url, bytes, name) {
  if (process.env.TIMESGATE_WATCHFACE_TRACE !== "1") return;
  console.info("[TimesGate watchface]", JSON.stringify({ action, name, url, bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex") }));
}

function traceWatchfaceFallback(clockId, reason) {
  if (process.env.TIMESGATE_WATCHFACE_TRACE !== "1") return;
  console.info("[TimesGate watchface]", JSON.stringify({ action: "lan-fallback", clockId, reason }));
}

async function uploadShareFile(device, name, bytes, previousId) {
  const previousUrl = cloudMediaUrl(previousId);
  if (previousUrl) {
    try {
      const previous = await fetch(previousUrl, { signal: AbortSignal.timeout(10000), redirect: "error" });
      if (previous.ok && bytes.equals(Buffer.from(await previous.arrayBuffer()))) {
        traceWatchfaceAsset("reuse", previousUrl, bytes, name);
        return previousId;
      }
    } catch {
      // Upload the current bytes when the existing file cannot be verified.
    }
  }
  const url = new URL("/Upload/UploadUserDialFile", cloudOrigin);
  url.searchParams.set("DeviceId", device.deviceId);
  const form = new FormData();
  form.set("upFile", new Blob([bytes], { type: "application/octet-stream" }), name);
  const response = await fetch(url, {
    method: "POST", body: form, signal: AbortSignal.timeout(20000), redirect: "error",
  });
  const result = await response.json();
  if (!response.ok || Number(result.ReturnCode) !== 0 || !result.FileId) {
    throw new Error(result.ReturnMessage || "服务器未确认素材上传");
  }
  traceWatchfaceAsset("upload", cloudMediaUrl(result.FileId), bytes, name);
  return result.FileId;
}

const privateStatus = (row) => row?.Status === 0 || row?.Status === "0";

export async function publishPrivateWatchface(device, binding, screens, cover, name, description = "") {
  const existing = new Map((await readDeviceClocks(device)).map(row => [Number(row.ClockId), row]));
  if ([binding.clockId, ...(binding.clockSubIds ?? [])].some(id => existing.has(id) && !privateStatus(existing.get(id)))) {
    throw new Error("这组表盘已有公开或审核记录，无法覆盖为私密分享");
  }
  return publishWatchface(device, binding, screens, cover, name, description, existing);
}

async function publishWatchface(device, binding, screens, cover, name, description, existing, update) {
  const { clockId, revision } = binding;
  const requestFields = { GetRawDataUrl: binding.RequestUrlAddr ?? "", RequestTime: binding.RequestTime ?? 0 };
  const childIds = clockSubIds(clockId, binding.clockSubIds);
  if (!childIds) throw new Error("设备未返回五个有效子表盘 ID");
  const parentStatus = update?.status > 0 ? 2 : 0;
  const classifyId = parentStatus ? update.classifyId : 0;
  const reviewDesc = update?.messageInfo ?? "";
  const readMatchingNotes = async () => (await fetchReviewHistory(device, clockId))
    .filter(row => row.actor === 1 && row.description === reviewDesc);
  const previousNotes = parentStatus && reviewDesc ? await readMatchingNotes() : null;
  const cloudCover = writeCoverInfo(cover, { clockId, childIds, revision, description,
    RequestUrlAddr: binding.RequestUrlAddr, RequestTime: binding.RequestTime });
  const [coverId, ...imageIds] = await Promise.all([
    uploadShareFile(device, "cover.webp", cloudCover, existing.get(clockId)?.PreviewImageUrl),
    ...screens.map(({ jpeg, animation }, slot) => uploadShareFile(
      device, "screen-" + (slot + 1) + ".bin", animation?.asset ?? Buffer.from(packAnykaBackgroundAsset([jpeg])),
      existing.get(childIds[slot])?.DeviceImageId,
    )),
  ]);
  const common = {
    ...shareUploadConfig, AppId: 0, Status: 0, ReviewDesc: "", Classify: 0,
    ...requestFields, Desc: description,
  };
  const upload = (row) => cloudRequest("Channel/Upload_device_clock_info", device, { ...common, ...row });
  for (const [slot, id] of childIds.entries()) {
    await upload({
      ClockId: id, Name: name + " · " + (slot + 1), DialType: 1, SubClockIds: [],
      AppImageUrl: "", DeviceImageId: imageIds[slot], PreviewImageUrl: "",
      ItemList: await Promise.all(screens[slot].items.map(async (raw, index) => {
        const item = shareLayer(raw, index);
        const itemId = update?.itemIds?.[slot]?.[index];
        if (typeof itemId === "string" && itemId.trim()) item.item_id = itemId.trim().slice(0, 64);
        const asset = screens[slot].itemAssets?.get(index);
        if (asset) item.image_addr = await uploadShareFile(device, "screen-" + (slot + 1) + "-item-" + (index + 1) + ".bin", asset);
        return item;
      })),
    });
  }
  await upload({
    ClockId: clockId, Name: name, DialType: 0, SubClockIds: childIds,
    AppImageUrl: coverId, DeviceImageId: "", PreviewImageUrl: coverId, ItemList: [],
    ...(update ? { Status: parentStatus, Classify: classifyId, ClassifyId: classifyId, ReviewDesc: reviewDesc } : {}),
  });

  const published = new Map((await readDeviceClocks(device)).map(row => [Number(row.ClockId), row]));
  const parent = published.get(clockId);
  if (clockStatus(parent) !== parentStatus || parent.PreviewImageUrl !== coverId ||
      childIds.some((id, slot) => !privateStatus(published.get(id)) ||
        published.get(id).DeviceImageId !== imageIds[slot])) {
    throw new Error(update ? "服务器尚未确认线上版本和五屏素材，请刷新后重试"
      : "服务器列表尚未确认六条私密记录和素材，请重试");
  }
  const subIds = parent.SubClockIds ?? parent.ClockSubList;
  if (subIds !== undefined && !sameClockSubIds(childIds, subIds)) {
    throw new Error("服务器返回的五屏关联与设备不一致");
  }
  const linkVerified = subIds !== undefined || sameClockSubIds(childIds, await readWholeClockLinks(device, clockId));
  if (previousNotes) {
    let confirmed = false;
    for (const delay of [0, 400, 800]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const notes = await readMatchingNotes().catch(() => []);
      confirmed = notes.length > previousNotes.length || notes[0]?.revision > previousNotes[0]?.revision;
      if (confirmed) break;
    }
    if (!confirmed) throw new Error("审核记录尚未确认收到本次更新说明");
  }
  return { clockId, revision, clockSubIds: childIds, linkVerified,
    onlineRevision: clockRevision(parent), status: clockStatus(parent) };
}

function sameClockSubIds(expected, actual) {
  return Array.isArray(actual) && actual.length === expected.length &&
    expected.every((id, slot) => id === Number(actual[slot]));
}

async function saveDeviceWatchface(device, projectId, data, request) {
  const headers = { "content-type": media, "x-timesgate-project": projectId };
  if (request.RequestUrlAddr) {
    if (device.protocol < 8) throw new Error("所选设备的固件未支持表盘外部请求");
    headers["x-timesgate-request-url"] = request.RequestUrlAddr;
    headers["x-timesgate-request-time"] = String(request.RequestTime);
  }
  const result = await deviceRequest(device.ip, "/timesgate_watchface", {
    method: "POST", headers, body: data,
  }, device.port, 90000);
  if (!Number.isInteger(result.ClockId) || result.ClockId <= 0 ||
      !Number.isInteger(result.UpdateTime) || result.UpdateTime <= 0) {
    throw new Error("设备未确认提交结果");
  }
  return {
    clockId: result.ClockId, revision: result.UpdateTime,
    clockSubIds: clockSubIds(result.ClockId, result.ClockSubList),
    ...request,
  };
}

async function saveShareBinding(device, projectId, data, request) {
  const key = String(device.deviceId);
  const packetHash = createHash("sha256").update(data).update(JSON.stringify(request)).digest("hex");
  const previous = shareAttempts.get(key);
  const saved = findProjectBinding(device, projectId);
  const reuse = previous?.projectId === projectId && previous.packetHash === packetHash &&
    Number(saved?.ClockId) === previous.binding.clockId && Number(saved?.UpdateTime) === previous.binding.revision &&
    previous.binding.clockSubIds && sameClockSubIds(previous.binding.clockSubIds, saved.ClockSubList);
  const binding = reuse ? previous.binding : await saveDeviceWatchface(device, projectId, data, request);
  shareAttempts.set(key, { projectId, packetHash, binding });
  return binding;
}

async function updateOnlineWatchface(device, input, data, screens, cover, name, description) {
  const messageInfo = typeof input.messageInfo === "string" ? input.messageInfo.trim() : "";
  if (!messageInfo || messageInfo.length > 500) throw new Error("请填写 1 至 500 字的更新说明");
  if (!isClockId(input.clockId)) throw new Error("无效的表盘 ID");
  const online = await readOnlineProject(device, input.projectId, input.clockId);
  if (!online) throw new Error("当前设备没有这条线上表盘记录");
  if (!online.canUpdate) throw new Error("当前工程的五屏绑定或线上状态无法核对，请刷新后重试");
  if (online.revision !== input.expectedRevision || (online.status > 0) !== input.expectedPublic) {
    throw new Error("线上版本已变化，请刷新后重新提交");
  }
  const binding = await saveShareBinding(device, input.projectId, data, studioRequest(input));
  if (binding.clockId !== online.clockId || !sameClockSubIds(online.childIds, binding.clockSubIds)) {
    throw new Error("设备返回了不同的表盘 ID，线上版本未更新");
  }
  return publishWatchface(device, binding, screens, cover, name, description, online.existing,
    { status: online.status, classifyId: online.classifyId, messageInfo });
}

async function submitWatchface(device, input, data, screens) {
  const state = await readSubmissionState(device, input.projectId, input.knownClockId);
  if (state.clockId !== input.clockId) throw new Error("选中的设备或表盘已变更，请重新打开确认框");
  const publicShare = input.shareToOthers === true;
  if (publicShare && (!state.supportsShare || !state.existing)) throw new Error("当前无法提交公开审核");
  const expected = input.expectedOnline;
  if (state.existing && (state.online?.status !== expected?.status || state.online?.revision !== expected?.revision)) {
    throw new Error("线上版本已变化，请刷新后重新提交");
  }
  const messageInfo = typeof input.messageInfo === "string" ? input.messageInfo.trim() : "";
  if (state.online && (!messageInfo || messageInfo.length > 500)) throw new Error("请填写 1 至 500 字的更新说明");
  const cover = state.existing ? readCover(input.appPreview) : null;
  if (state.existing && !cover) throw new Error("无法生成横版预览图");
  const request = studioRequest(input);
  const binding = state.supportsShare ? await saveShareBinding(device, input.projectId, data, request)
    : await saveDeviceWatchface(device, input.projectId, data, request);
  if (state.clockId && binding.clockId !== state.clockId) throw new Error("设备返回了不同的表盘 ID，线上版本未更新");
  if (!state.supportsShare) return binding;
  try {
    if (!state.existing) throw new Error("服务器列表暂时无法读取");
    if ((!state.clockId && state.existing.has(binding.clockId)) || (binding.clockSubIds ?? [])
      .some(id => state.existing.has(id) && !privateStatus(state.existing.get(id)))) {
      throw new Error("表盘 ID 与已有线上记录冲突");
    }
    const name = String(input.name ?? "").trim().slice(0, 64) || "TimesGate";
    const description = String(input.description ?? "").slice(0, 1000);
    return await publishWatchface(device, binding, screens, cover, name, description, state.existing, {
      status: publicShare ? 2 : 0, classifyId: publicShare ? userCreationsClassifyId : 0, messageInfo, itemIds: input.itemIds,
    });
  } catch (error) {
    return { ...binding, syncError: error.message };
  }
}

function exportPackage(input) {
  if (!input.project || !Array.isArray(input.project.screens) || input.project.screens.length !== 5) {
    throw new Error("需要一个包含五个子屏位的工程");
  }
  const request = studioRequest(input.project);
  const projectOnly = input.packet === undefined;
  if (projectOnly && !normalizeStudioDesign(input.project).screens.some(screen =>
    screen.layers.some(item => watchfaceImageElementIds.has(item.type) && !item.media))) {
    throw new Error("整套表盘版本无效");
  }
  const screens = projectOnly ? null : decodePacket(input.packet).screens;
  const preview = Buffer.from(input.preview ?? "", "base64");
  if (preview.length < 24 || preview.readUInt32BE() !== 0x89504e47 ||
      preview.readUInt32BE(16) !== 640 || preview.readUInt32BE(20) !== 128) {
    throw new Error("整套预览图尺寸无效");
  }
  const files = new Map([
    ["project.json", jsonFile(input.project)], ["preview.png", preview],
  ]);
  const manifest = {
    schema: screens?.some(screen => screen.animation) ? 2 : 1,
    product: "TimesGate", target: projectOnly ? "TimesGate Studio" : "Anyka", width: 128, height: 128,
    name: String(input.project.name ?? "").slice(0, 64), project: "project.json", preview: "preview.png",
    ...request,
  };
  if (screens) Object.assign(manifest, {
    clockType: 0,
    uploadConfig: { ...shareUploadConfig, DialType: 0 },
    fontIds: [...new Set(screens.flatMap(screen => screen.items.map(item => Number(item.split(",")[7]))))].filter(Boolean).sort((a,b) => a-b),
    screens: screens.map(({ jpeg, items, itemAssets, animation }, index) => {
      const file = "assets/screen-" + (index + 1) + (animation ? ".bin" : ".jpg");
      const bytes = animation?.asset ?? jpeg;
      files.set(file, bytes);
      return {
        slot: index, clockType: 1, deviceType: 2, appNum: request.RequestUrlAddr ? 1 : 0, image: file, itemList: items.map((item, layer) => {
          const asset = itemAssets?.get(layer);
          if (!asset) return item;
          const file = "assets/screen-" + (index + 1) + "-item-" + (layer + 1) + ".bin";
          files.set(file, asset);
          return item + file;
        }),
        ...(animation && { frameCount: animation.frames, frameDelayMs: animation.delay }),
        uploadConfig: { ...shareUploadConfig, DialType: 1,
          ...(request.RequestUrlAddr && { GetRawDataUrl: request.RequestUrlAddr, RequestTime: request.RequestTime }) },
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
    }),
  });
  const cover = readCover(input.project.appPreview);
  if (cover) {
    manifest.appPreview = "app-preview.webp";
    files.set(manifest.appPreview, cover);
  }
  files.set("manifest.json", jsonFile(manifest));
  return zip(files);
}

const apiRoutes = new Set([
  "/api/lan-devices", "/api/device-designs", "/api/device-design", "/api/delete-watchface",
  "/api/probe", "/api/upload", "/api/export", "/api/select", "/api/select-state",
  "/api/uploads", "/api/review", "/api/share", "/api/online-clock", "/api/update-online",
  "/api/watchface-submission-state", "/api/submit-watchface",
]);

export async function handleDesktopApi(request, route) {
  try {
    if (request.method !== "POST" || !apiRoutes.has(route)) {
      return Response.json({ error: "入口不存在" }, { status: 404 });
    }
    const origin = request.headers.get("origin");
    if (origin && origin !== "timesgate://app") {
      return Response.json({ error: "请通过 TimesGate 桌面工具操作" }, { status: 403 });
    }
    if (request.headers.get("content-type") !== "application/json") {
      return Response.json({ error: "需要 JSON 请求" }, { status: 415 });
    }
    const input = JSON.parse((await readBody(request)).toString("utf8"));
    if (route === "/api/lan-devices") return Response.json(await listLanDevices());
    if (route === "/api/export") {
      const file = exportPackage(input);
      return new Response(file, { headers: { "content-type": "application/zip", "content-length": String(file.length) } });
    }
    if (route === "/api/select-state") {
      const port = input.port === 80 ? 80 : 9000;
      const state = await deviceRequest(input.ip, "/timesgate_watchface_select", undefined, port);
      if (state.JobId !== input.jobId || state.ClockId !== input.clockId) {
        throw new Error("设备已收到其他切换请求");
      }
      return Response.json(state);
    }
    const device = await probe(input.ip);
    if (route === "/api/probe") return Response.json(device);
    if (device.deviceId !== input.deviceId) throw new Error("设备已变化，请重新连接设备");
    if (route === "/api/delete-watchface") {
      const { clockId, projectId } = input;
      if (!isClockId(clockId) || !Number.isSafeInteger(device.deviceId) || device.deviceId <= 0) {
        throw new Error("无效的表盘 ID");
      }
      const bound = findProjectBinding(device, projectId);
      const owner = device.localClockList?.find(row => Number(row.ClockId) === clockId)?.ToolProjectId;
      if (!projectId || (bound && Number(bound.ClockId) !== clockId) || (owner && owner !== projectId)) {
        throw new Error("选中的设备或表盘已变更，请重新打开确认框");
      }
      const result = await cloudRequest("Channel/DelDeviceClockInfo", device, { ClockId: clockId });
      if (result.ReturnCode !== 0 && result.ReturnCode !== "0") throw new Error("服务器未确认删除结果。");
      return Response.json({ clockId });
    }
    if (route === "/api/device-designs") return Response.json(await listDeviceDesigns(device));
    if (route === "/api/device-design") return Response.json(await downloadDeviceDesign(device, input.clockId, input.localOnly === true));
    if (route === "/api/uploads") return Response.json(await listUploadedWatchfaces(device));
    if (route === "/api/review") return Response.json(await readReview(device, input.clockId));
    if (route === "/api/watchface-submission-state") {
      if (typeof input.projectId !== "string" || !uuid.test(input.projectId)) throw new Error("工程 ID 无效");
      const { clockId, supportsShare, online, existing } = await readSubmissionState(device, input.projectId, input.knownClockId);
      return Response.json({ clockId, supportsShare, online, onlineAvailable: !!existing });
    }
    if (route === "/api/online-clock") {
      if (typeof input.projectId !== "string" || !uuid.test(input.projectId)) throw new Error("工程 ID 无效");
      const online = await readOnlineProject(device, input.projectId, input.clockId);
      return Response.json(online ? { clockId: online.clockId, status: online.status,
        revision: online.revision, canUpdate: online.canUpdate } : null);
    }
    if (!device.supported) throw new Error("设备需要支持 TimesGate 五屏上传的固件");
    if (route === "/api/select") {
      return Response.json({ jobId: (await beginSelection(device, input.clockId)).JobId, port: device.port });
    }
    if (typeof input.projectId !== "string" || !uuid.test(input.projectId)) {
      throw new Error("工程 ID 无效");
    }
    const { data, format, screens } = decodePacket(input.packet);
    if (device.protocol < 7 && format === "TGW5") {
      throw new Error("下发自定义对齐、间距或背景色需要 TimesGate 固件协议 7。");
    }
    if (device.protocol < 6 && format === "TGW4") {
      throw new Error("此表盘需要支持完整元素目录的 TimesGate 固件（协议 6）。");
    }
    if (device.protocol < 5 && format === "TGW3") throw new Error("所选设备的固件未支持动画底图");
    if (device.protocol < 3 && format === "TGW2") {
      throw new Error("所选设备的固件未支持指定字体 ID，请升级固件或先使用自动字体");
    }
    const key = String(device.deviceId);
    if (deviceWrites.has(key)) throw new Error("正在上传此设备的表盘，请稍后重试");
    deviceWrites.add(key);
    try {
      if (route === "/api/upload") {
        return Response.json(await saveDeviceWatchface(device, input.projectId, data, studioRequest(input)));
      }
      if (route === "/api/submit-watchface") {
        return Response.json(await submitWatchface(device, input, data, screens));
      }
      if (device.protocol < 4) {
        throw new Error(route === "/api/update-online" ? "请升级固件后再更新线上版本" : "请升级固件后再使用五屏私密分享");
      }
      const cover = readCover(input.appPreview);
      if (!cover) throw new Error("请先在「整套预览图」中上传并裁剪横版封面。");
      const name = String(input.name ?? "").trim().slice(0, 64) || "TimesGate";
      const description = String(input.description ?? "").slice(0, 1000);
      if (route === "/api/update-online") {
        return Response.json(await updateOnlineWatchface(device, input, data, screens, cover, name, description));
      }
      const binding = await saveShareBinding(device, input.projectId, data, studioRequest(input));
      return Response.json(await publishPrivateWatchface(device, binding, screens, cover, name, description));
    } finally {
      deviceWrites.delete(key);
    }
  } catch (error) {
    return Response.json({ error: error.message === "fetch failed" ? "连接设备失败" : error.message }, { status: 400 });
  }
}
