import assert from "node:assert/strict";
import { test } from "node:test";
import { handleDesktopApi } from "./server.mjs";
import { packAnykaBackgroundAsset, readAnykaBackgroundAsset, selectableWatchfaceElementIds, watchfaceElementGroups, watchfaceElementIds, watchfaceImageElementIds } from "./timesgate-format.mjs";
import { normalizeStudioDesign, readStudioDesign, splitStudioBindings, studioDesignVisibleOn } from "./studio-library.mjs";
import { studioLanguages } from "./studio-i18n.mjs";
import { elementImageRules, elementUsage, gifFrameIndexes } from "./element-usage.mjs";

const projectId = "88e8ace0-1526-4f3f-92e1-833fe42dc141";
const ip = "192.168.1.25";
const deviceId = 300426474;
const clockId = 8100;
const childIds = [8101, 8102, 8103, 8104, 8105];

// Minimal structural image headers for the packet validators. No images are uploaded to a real server.
const frame = Buffer.alloc(19);
frame.set([0xff, 0xc0, 0, 17, 8, 0, 128, 0, 128, 3]);
const scan = Buffer.alloc(14);
scan.set([0xff, 0xda, 0, 12, 3]);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), frame, scan, Buffer.from([0, 0xff, 0xd9])]);
const screenHeader = Buffer.alloc(5);
screenHeader.writeUInt32BE(jpeg.length);
const screen = Buffer.concat([screenHeader, jpeg]);
const packet = Buffer.concat([Buffer.from("TGW2"), ...Array(5).fill(screen)]).toString("base64");
const cover = Buffer.alloc(30);
cover.write("RIFF", 0);
cover.writeUInt32LE(22, 4);
cover.write("WEBPVP8X", 8);
cover.writeUInt32LE(10, 16);
cover.writeUIntLE(1449, 24, 3);
cover.writeUIntLE(265, 27, 3);
const appPreview = "data:image/webp;base64," + cover.toString("base64");

test("old multi-device projects keep the firmware ID and independent content", () => {
  const [a, b] = splitStudioBindings({ id: projectId, screens: [{ layers: [] }], deviceClocks: { 11: 300, 22: 400 } });
  assert.equal(a.id, b.id);
  a.screens[0].layers.push({ type: 2 });
  assert.deepEqual(b.screens[0].layers, []);
  assert.equal(studioDesignVisibleOn(a, 22), false);
  assert.equal(studioDesignVisibleOn(b, 11), false);
  assert.equal(studioDesignVisibleOn(b, 22), true);
});

test("only drafts and designs bound to the selected device are visible", () => {
  const otherDevice = 310000001;
  for (const selected of [deviceId, otherDevice, ""]) {
    assert.equal(studioDesignVisibleOn({}, selected), true);
    assert.equal(studioDesignVisibleOn({ deviceClocks: { [deviceId]: 0 } }, selected), true);
    assert.equal(studioDesignVisibleOn({ deviceClocks: { [deviceId]: clockId } }, selected), selected === deviceId);
  }
  assert.equal(studioDesignVisibleOn({ deviceClocks: { [deviceId]: clockId, [otherDevice]: 42 } }, otherDevice), true);
});

test("the project editor accepts every catalog ID, including values above one byte", () => {
  for (const type of watchfaceElementIds) {
    const layer = { type, x: 16, y: 26, w: 96, h: 70, color: "#76ffc6" };
    const screens = Array.from({ length: 5 }, () => ({ bg: "#101629", layers: [layer] }));
    assert.deepEqual(normalizeStudioDesign({ screens }, "Catalog test").screens[0].layers, [layer]);
  }
});

test("the hardware filter limits new layer choices without removing older project element types", () => {
  assert.equal(selectableWatchfaceElementIds.size, 179);
  assert.ok([...selectableWatchfaceElementIds].every(id => watchfaceElementIds.has(id)));
  for (const id of [3, 16, 17, 35, 38, 40, 41, 42, 99, 100, 112, 113, 114, 115, 116, 117]) {
    assert.ok(selectableWatchfaceElementIds.has(id));
  }
  for (const id of [0, 20, 81, 93]) {
    assert.ok(watchfaceElementIds.has(id));
    assert.ok(!selectableWatchfaceElementIds.has(id));
  }
});

test("the element guide covers each type and provides localized guidance and image rules", () => {
  assert.deepEqual(new Set(elementImageRules.keys()), watchfaceImageElementIds);
  for (const [locale] of studioLanguages) {
    const guide = elementUsage(68, "时间图像", locale);
    if (locale !== "en-US") assert.notEqual(guide.title, elementUsage(68, "时间图像", "en-US").title);
    assert.match(guide.note, /30/);
    assert.match(elementUsage(120, "网络数据", locale).note, /7/);
    assert.ok(elementUsage(66, "时间图像", locale, 1).frameWarning);
    assert.equal(elementUsage(66, "时间图像", locale, 28).frameWarning, "");
    assert.ok(elementUsage(182, "图像", locale, 3).frameWarning);
    assert.equal(elementUsage(182, "图像", locale, 2).frameWarning, "");
    assert.ok(elementUsage(181, "天气图像", locale, 30).frameWarning);
    assert.equal(elementUsage(181, "天气图像", locale, 21).frameWarning, "");
    for (const { label, items } of watchfaceElementGroups) {
      for (const [id] of items) {
        const usage = elementUsage(id, label, locale);
        assert.ok(usage.title && usage.source);
        if (watchfaceImageElementIds.has(id)) assert.ok(usage.frames && usage.order && !usage.file);
        else assert.equal(usage.frames, "");
      }
    }
  }
});

test("the GIF transcoder keeps indexed image groups in order when reducing frame count", () => {
  assert.deepEqual(gifFrameIndexes(12, 30, 68), Array.from({ length: 12 }, (_, frame) => frame));
  assert.deepEqual(gifFrameIndexes(42, 30, 66).slice(0, 8), [0, 2, 3, 5, 6, 8, 9, 11]);
  assert.equal(gifFrameIndexes(42, 30, 66).length, 28);
  assert.deepEqual(gifFrameIndexes(60, 30, 68).slice(0, 6), [0, 4, 5, 9, 10, 14]);
  assert.equal(gifFrameIndexes(60, 30, 68).length, 24);
  assert.deepEqual(gifFrameIndexes(45, 30, 181).slice(0, 2), [0, 2]);
  assert.equal(gifFrameIndexes(45, 30, 181).length, 21);
  assert.deepEqual(gifFrameIndexes(32, 30, 182), [0, 1]);
});

test("position warnings identify the screen and zero-based row and allow flush edges", async () => {
  const screens = Array.from({ length: 5 }, () => ({ bg: "#101629", layers: [] }));
  const layer = { type: 2, x: 88, y: 77, w: 40, h: 51, color: "#ffffff" };
  screens[2].layers.push(layer, { ...layer });
  const project = { name: "Bounds", screens };
  assert.doesNotThrow(() => normalizeStudioDesign(project));
  const second = screens[2].layers[1];
  second.y++;
  const warning = /屏 3 · #1 · 分钟 · Y 78 → 77 px · 超出范围 1 px/;
  assert.throws(() => normalizeStudioDesign(project), warning);
  second.y--;
  second.x = -1;
  assert.throws(() => normalizeStudioDesign(project), /#1 · 分钟 · X -1 → 0 px/);
  second.x = 0;
  second.w = 129;
  assert.throws(() => normalizeStudioDesign(project), /#1 · 分钟 · 宽度 129 px 超过画布 128 px/);
  second.w = 40;

  const header = Buffer.from(screenHeader);
  header[4] = 2;
  const bytes = y => Buffer.from([2, 88, y, 40, 51, 255, 255, 255, 0, 0]);
  const invalid = Buffer.concat([Buffer.from("TGW2"), screen, screen, header, bytes(77), bytes(78), jpeg, screen, screen]);
  const result = await call("/api/export", { project, packet: invalid.toString("base64") });
  assert.match(result.body.error, warning);
});

test("a draft project ZIP preserves external requests and image slots awaiting a file", async () => {
  const layers = [1, 13, 273].map(type => ({ type, x: 16, y: 26, w: 96, h: 70, color: "#76ffc6" }));
  const screens = Array.from({ length: 5 }, () => ({ bg: "#101629", layers }));
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47);
  png.writeUInt32BE(640, 16);
  png.writeUInt32BE(128, 20);
  const response = await handleDesktopApi(new Request("timesgate://app/api/export", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "timesgate://app" },
    body: JSON.stringify({
      project: { name: "Catalog test", screens, appPreview, RequestUrlAddr: "localrequest", RequestTime: 9 },
      preview: png.toString("base64"),
    }),
  }), "/api/export");
  assert.equal(response.status, 200);
  const restored = await readStudioDesign(new File([await response.arrayBuffer()], "Catalog test.zip"));
  assert.deepEqual(restored.screens, screens);
  assert.equal(restored.appPreview, appPreview);
  assert.equal(restored.RequestUrlAddr, "localrequest");
  assert.equal(restored.RequestTime, 1800);
});

async function call(route, data = {}) {
  const request = new Request("timesgate://app" + route, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "timesgate://app" },
    body: JSON.stringify({ ip, deviceId, projectId, clockId, ...data }),
  });
  const result = await handleDesktopApi(request, route);
  return { status: result.status, body: await result.json() };
}

function mockDevice(t, {
  status = 3, cloudChildren = childIds, returnedClockId = clockId, returnedChildIds = childIds,
  reviewFails = false, listFails = false, wrongOwner = false, protocol = 4,
  newProject = false, uploadFails = false, discardReviewNote = false,
  omitCloudMetadata = false, deleteCode = 0,
} = {}) {
  const attempts = { localWrites: 0, files: 0, cloudWrites: [], readReview: [], readLinks: 0 };
  const uploadedFiles = new Map();
  const reviewList = [
    { IsUser: 1, ReviewDesc: "Updated screen layout", UpdateTime: 700 },
    { IsUser: 0, ReviewDesc: "Please adjust the cover", UpdateTime: 701 },
  ];
  const rows = new Map(newProject ? [] : [
    [clockId, { ClockId: clockId, DialType: 0, Status: status, Classify: status ? 62 : 0,
      UpdateTime: 700, Name: "Existing", SubClockIds: cloudChildren }],
    ...childIds.map(id => [id, { ClockId: id, DialType: 1, Status: 0, UpdateTime: 700 }]),
  ]);
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === ip) {
      if (url.pathname === "/divoom_api") return Response.json({
        ReturnCode: 0, Command: "Channel/GetClockInfo", DeviceId: deviceId, DeviceType: "LCD",
      });
      assert.equal(url.pathname, "/timesgate_watchface");
      if (init.method === "POST") {
        assert.equal(init.headers["x-timesgate-project"], projectId);
        attempts.localWrites++;
        attempts.lastLocalPacket = init.body;
        attempts.lastLocalHeaders = init.headers;
        return Response.json({ ReturnCode: 0, ClockId: returnedClockId, UpdateTime: 701, ClockSubList: returnedChildIds });
      }
      return Response.json({
        ReturnCode: 0, Product: "TimesGate", Platform: "Anyka", WatchfaceProtocol: protocol, ScreenCount: 5, ScreenSize: 128,
        LocalClockList: newProject && !(omitCloudMetadata && attempts.localWrites) ? [] : [{ ClockId: clockId,
          UpdateTime: attempts.localWrites && omitCloudMetadata ? 701 : 700, ClockSubList: childIds,
          ToolProjectId: wrongOwner ? "deadbeef-0000-0000-0000-000000000000" : projectId }],
      });
    }
    if (omitCloudMetadata && url.hostname === "f.divoom-gz.com") {
      assert.ok(uploadedFiles.has(url.pathname));
      return new Response(uploadedFiles.get(url.pathname));
    }
    assert.equal(url.origin, "https://appchina.divoom-gz.com");
    if (url.pathname === "/Upload/UploadUserDialFile") {
      assert.equal(url.searchParams.get("DeviceId"), String(deviceId));
      assert.ok(init.body.get("upFile").size > 0);
      if (uploadFails) return Response.json({ ReturnCode: 8, ReturnMessage: "asset server offline" });
      const fileId = "group1/asset-" + ++attempts.files;
      if (omitCloudMetadata) uploadedFiles.set("/" + fileId, init.body.get("upFile"));
      return Response.json({ ReturnCode: 0, FileId: fileId });
    }
    const body = JSON.parse(init.body);
    assert.equal(body.DeviceId, deviceId);
    if (url.pathname === "/Channel/DelDeviceClockInfo") {
      assert.equal(init.method, "POST");
      attempts.cloudWrites.push(body);
      return Response.json({ ReturnCode: deleteCode });
    }
    if (url.pathname === "/Channel/GetDeviceClockInfo") {
      const list = [...rows.values()];
      const withoutMetadata = ({ GetRawDataUrl, RequestTime, Desc, UpdateTime, ...row }) => row;
      return listFails ? Response.json({ ReturnCode: 7, ReturnMessage: "status offline" })
        : Response.json({ ReturnCode: 0, ClockList: omitCloudMetadata ? list.map(withoutMetadata) : list });
    }
    if (url.pathname === "/Device/GetClockInfo") {
      attempts.readLinks++;
      if (omitCloudMetadata && childIds.includes(body.ClockId)) {
        return Response.json({ ReturnCode: 0, ClockId: body.ClockId, ClockType: 1, ItemList: [], AppList: [] });
      }
      return Response.json({ ReturnCode: 0, ClockId: clockId, ClockType: 0, ClockSubList: childIds });
    }
    if (url.pathname === "/Channel/GetUserClockReview") {
      attempts.readReview.push(body.ClockId);
      return reviewFails ? Response.json({ ReturnCode: 7, ReturnMessage: "history offline" }) : Response.json({
        ReturnCode: 0, ReviewList: body.ClockId === clockId ? reviewList : [],
      });
    }
    assert.equal(url.pathname, "/Channel/Upload_device_clock_info");
    attempts.cloudWrites.push(body);
    if (body.Status === 2 && body.ReviewDesc && !discardReviewNote) {
      assert.equal(body.ClockId, clockId);
      reviewList.push({ IsUser: 1, ReviewDesc: body.ReviewDesc, UpdateTime: 702 });
    }
    rows.set(body.ClockId, { ...body, UpdateTime: 702 });
    return Response.json({ ReturnCode: 0 });
  });
  return attempts;
}

const update = { packet, appPreview, expectedRevision: 700, expectedPublic: true, messageInfo: "  调整了五屏布局  " };

test("delete sends only the selected five-screen parent clock", async t => {
  const attempts = mockDevice(t);
  for (const id of [-1, 0, [clockId], childIds[0]]) {
    assert.equal((await call("/api/delete-watchface", { clockId: id })).status, 400);
  }
  assert.equal((await call("/api/delete-watchface", { deviceId: deviceId + 1 })).status, 400);
  assert.equal((await call("/api/delete-watchface")).status, 200);
  assert.equal(attempts.localWrites, 0);
  assert.deepEqual(attempts.cloudWrites.map(row => [row.Command, row.DeviceId, row.ClockId]),
    [["Channel/DelDeviceClockInfo", deviceId, clockId]]);
});

test("delete reports an unconfirmed server response", async t => {
  mockDevice(t, { deleteCode: null });
  assert.equal((await call("/api/delete-watchface")).status, 400);
});

test("the request address and interval travel with the five-screen upload and the private copy", async t => {
  const attempts = mockDevice(t, { protocol: 8, newProject: true });
  const fields = { RequestUrlAddr: "http://192.168.1.20/status.json?unit=1", RequestTime: 10 };
  const result = await call("/api/submit-watchface", { clockId: 0, expectedOnline: null, packet, appPreview, ...fields });
  assert.equal(result.status, 200);
  assert.equal(result.body.status, 0);
  assert.equal(attempts.lastLocalHeaders["x-timesgate-request-url"], fields.RequestUrlAddr);
  assert.equal(attempts.lastLocalHeaders["x-timesgate-request-time"], "10");
  assert.equal(attempts.cloudWrites.length, 6);
  for (const row of attempts.cloudWrites) {
    assert.equal(row.GetRawDataUrl, fields.RequestUrlAddr);
    assert.equal(row.RequestTime, 10);
  }
  const push = await call("/api/upload", { packet, RequestUrlAddr: "localrequest" });
  assert.equal(push.status, 200);
  assert.equal(attempts.lastLocalHeaders["x-timesgate-request-url"], "localrequest");
  assert.equal((await call("/api/upload", { packet })).status, 200);
  assert.equal(attempts.lastLocalHeaders["x-timesgate-request-url"], undefined);
});

test("a private copy downloads from the cloud when its record omits the revision and request settings", async t => {
  mockDevice(t, { protocol: 8, newProject: true, omitCloudMetadata: true });
  const fields = { RequestUrlAddr: "https://example.com/weather", RequestTime: 17 };
  const saved = await call("/api/submit-watchface", { clockId: 0, expectedOnline: null, packet, appPreview,
    name: "Cloud round trip", description: "五屏回读", ...fields });
  assert.equal(saved.body.status, 0);
  assert.equal(saved.body.onlineRevision, 0);
  const downloaded = await call("/api/device-design");
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.body.name, "Cloud round trip");
  assert.equal(downloaded.body.descriptionZh, "五屏回读");
  assert.equal(downloaded.body.RequestUrlAddr, fields.RequestUrlAddr);
  assert.equal(downloaded.body.RequestTime, fields.RequestTime);
  assert.equal(downloaded.body.screens.length, 5);
});

test("an unsupported device and invalid external request settings receive no writes", async t => {
  const attempts = mockDevice(t, { protocol: 7 });
  for (const fields of [
    { RequestUrlAddr: "localrequest" },
    { RequestUrlAddr: "https://example.com/data", RequestTime: 9 },
    { RequestUrlAddr: "https://user:secret@example.com/data" },
  ]) {
    assert.equal((await call("/api/upload", { packet, ...fields })).status, 400);
  }
  assert.equal(attempts.localWrites, 0);
});

for (const shareToOthers of [false, true]) {
  test("create synchronizes the parent as " + (shareToOthers ? "pending review" : "private"), async t => {
    const attempts = mockDevice(t, { newProject: true });
    const state = await call("/api/watchface-submission-state", { knownClockId: 0 });
    assert.deepEqual(state.body, { clockId: 0, supportsShare: true, online: null, onlineAvailable: true });
    const result = await call("/api/submit-watchface", { clockId: 0, expectedOnline: null, packet, appPreview, shareToOthers });
    assert.equal(result.status, 200);
    assert.equal(result.body.status, shareToOthers ? 2 : 0);
    assert.equal(attempts.localWrites, 1);
    assert.deepEqual(attempts.cloudWrites.slice(0, 5).map(row => row.Status), [0, 0, 0, 0, 0]);
    assert.equal(attempts.cloudWrites.at(-1).ClassifyId, shareToOthers ? 62 : 0);
    assert.deepEqual(attempts.cloudWrites.at(-1).SubClockIds, childIds);
  });
}

test("apply requires fresh status and review notes and publishes the new five-screen bank", async t => {
  const rotated = [8301, 8302, 8303, 8304, 8305];
  const attempts = mockDevice(t, { returnedChildIds: rotated });
  const parameters = { packet, appPreview, shareToOthers: true, expectedOnline: { status: 3, revision: 700 } };
  assert.equal((await call("/api/submit-watchface", { ...parameters, expectedOnline: null })).status, 400);
  assert.equal((await call("/api/submit-watchface", parameters)).status, 400);
  assert.equal(attempts.localWrites + attempts.cloudWrites.length, 0);
  const messageInfo = "五屏改版\n更新第 5 屏";
  const result = await call("/api/submit-watchface", { ...parameters, messageInfo });
  assert.equal(result.status, 200);
  assert.equal(result.body.status, 2);
  assert.equal(result.body.syncError, undefined);
  assert.deepEqual(result.body.clockSubIds, rotated);
  assert.equal(attempts.localWrites, 1);
  assert.deepEqual(attempts.cloudWrites.slice(0, 5).map(row => row.ClockId), rotated);
  assert.equal(attempts.cloudWrites.at(-1).ClockId, clockId);
  assert.equal(attempts.cloudWrites.at(-1).ReviewDesc, messageInfo);
  assert.deepEqual(attempts.readReview, [clockId, clockId]);
  const review = await call("/api/review");
  assert.deepEqual(review.body.rows[0], { actor: 1, description: messageInfo, revision: 702 });
});

test("apply reports an unconfirmed note even when the same text is already in review history", async t => {
  mockDevice(t, { discardReviewNote: true });
  const result = await call("/api/submit-watchface", {
    packet, appPreview, shareToOthers: true, expectedOnline: { status: 3, revision: 700 },
    messageInfo: "Updated screen layout",
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.clockId, clockId);
  assert.equal(result.body.status, undefined);
  assert.equal(result.body.syncError, "审核记录尚未确认收到本次更新说明");
});

test("cloud upload failure still returns the successfully saved device binding", async t => {
  const attempts = mockDevice(t, { uploadFails: true });
  const result = await call("/api/submit-watchface", {
    packet, appPreview, expectedOnline: { status: 3, revision: 700 }, messageInfo: "应用布局",
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.clockId, clockId);
  assert.equal(result.body.syncError, "asset server offline");
  assert.equal(attempts.localWrites, 1);
  assert.equal(attempts.cloudWrites.length, 0);
});

function animationPacket(asset) {
  const record = (bytes) => {
    const header = Buffer.alloc(5);
    header.writeUInt32BE(bytes.length);
    return Buffer.concat([header, bytes]);
  };
  return Buffer.concat([Buffer.from("TGW3"), record(asset),
    ...Array(4).fill(record(packAnykaBackgroundAsset([jpeg])))]).toString("base64");
}

test("Type 31 retains 30 JPEGs and rejects an excess, truncated or trailing frame", () => {
  const asset = packAnykaBackgroundAsset(Array(30).fill(jpeg), 80);
  const decoded = readAnykaBackgroundAsset(asset);
  assert.equal(decoded.delay, 80);
  assert.equal(decoded.frames.length, 30);
  assert.deepEqual(Buffer.from(decoded.frames[29]), jpeg);
  assert.throws(() => packAnykaBackgroundAsset(Array(31).fill(jpeg), 80));
  assert.equal(readAnykaBackgroundAsset(asset.subarray(0, -1)), null);
  assert.equal(readAnykaBackgroundAsset(Buffer.concat([asset, Buffer.of(0)])), null);
});

test("protocol 6 forwards 16-bit element IDs and uploads only the image element's file", async t => {
  const attempts = mockDevice(t, { protocol: 6, newProject: true });
  const asset = Buffer.from(packAnykaBackgroundAsset([jpeg, jpeg], 75));
  const background = Buffer.from(packAnykaBackgroundAsset([jpeg]));
  const item = (type, media) => {
    const record = Buffer.alloc(15);
    record.writeUInt16BE(type);
    record.set([16, 16, 38, 28, 255, 255, 255], 2);
    record.writeUInt32BE(media?.length ?? 0, 11);
    return media ? Buffer.concat([record, media]) : record;
  };
  const header = (layers) => {
    const bytes = Buffer.alloc(5);
    bytes.writeUInt32BE(background.length);
    bytes[4] = layers;
    return bytes;
  };
  const empty = Buffer.concat([header(0), background]);
  const packet = Buffer.concat([Buffer.from("TGW4"), header(2), item(273), item(13, asset), background,
    empty, empty, empty, empty]).toString("base64");
  const result = await call("/api/submit-watchface", { clockId: 0, expectedOnline: null, packet, appPreview });
  assert.equal(result.status, 200);
  assert.equal(attempts.localWrites, 1);
  assert.equal(attempts.files, 7);
  const submitted = attempts.cloudWrites.find(row => row.ClockId === childIds[0]);
  assert.deepEqual(submitted.ItemList.map(({ disp, image_addr }) => [disp, Boolean(image_addr)]), [[273, false], [13, true]]);
});

test("protocol 7 forwards native alignment, signed spacing, and background color", async t => {
  const attempts = mockDevice(t, { protocol: 7, newProject: true });
  const background = Buffer.from(packAnykaBackgroundAsset([jpeg]));
  const head = Buffer.alloc(5);
  head.writeUInt32BE(background.length);
  const empty = Buffer.concat([head, background]);
  head[4] = 1;
  const layer = Buffer.from([0,3,16,24,96,60,255,255,255,0,234,4,0xfe,0x12,0x34,0x56,0,0,0,0]);
  const packet = Buffer.concat([Buffer.from("TGW5"), head, layer, background, empty, empty, empty, empty]).toString("base64");
  const result = await call("/api/submit-watchface", {
    clockId: 0, expectedOnline: null, packet, appPreview, itemIds: [["local-hours"]],
  });
  assert.equal(result.status, 200);
  assert.deepEqual(attempts.lastLocalPacket, Buffer.from(packet, "base64"));
  const [submitted] = attempts.cloudWrites.find(row => row.ClockId === childIds[0]).ItemList;
  assert.deepEqual([submitted.alig, submitted.sep, submitted.color_2, submitted.item_id], [4, -2, "#123456", "local-hours"]);
});

test("TGW3 animation is forwarded intact to capable devices and malformed assets are rejected", async t => {
  const attempts = mockDevice(t, { protocol: 5 });
  const asset = packAnykaBackgroundAsset(Array(30).fill(jpeg), 75);
  const animatedPacket = animationPacket(asset);
  assert.equal((await call("/api/upload", { packet: animatedPacket })).status, 200);
  assert.deepEqual(attempts.lastLocalPacket, Buffer.from(animatedPacket, "base64"));
  asset[1] = 31;
  assert.equal((await call("/api/upload", { packet: animationPacket(asset) })).status, 400);
  assert.equal(attempts.localWrites, 1);
});

test("static firmware receives no writes when selected for an animated TGW3 project", async t => {
  const attempts = mockDevice(t);
  const animatedPacket = animationPacket(packAnykaBackgroundAsset([jpeg, jpeg], 75));
  const result = await call("/api/upload", { packet: animatedPacket });
  assert.equal(result.status, 400);
  assert.match(result.body.error, /未支持动画底图/);
  assert.equal(attempts.localWrites, 0);
});

test("online status recovers a design on the device without a locally saved clock ID", async t => {
  const attempts = mockDevice(t, { cloudChildren: null });
  // An absent list from the device-clock endpoint requires the detail endpoint.
  const result = await call("/api/online-clock", { clockId: null });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { clockId, status: 3, revision: 700, canUpdate: true });
  assert.equal(attempts.readLinks, 1);
  assert.equal(attempts.localWrites + attempts.files + attempts.cloudWrites.length, 0);
});

test("uploaded watchfaces hide old private child screens after switching banks", async t => {
  const replacement = [8201, 8202, 8203, 8204, 8205];
  mockDevice(t, { returnedChildIds: replacement });
  const updated = await call("/api/submit-watchface", {
    ...update, expectedOnline: { status: 3, revision: 700 }, shareToOthers: true,
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  const uploaded = await call("/api/uploads");
  assert.equal(uploaded.status, 200);
  assert.deepEqual(uploaded.body.online.map(row => row.clockId), [clockId]);
  assert.deepEqual(uploaded.body.online[0].clockSubIds, replacement);
});

test("updates a public parent in its existing category and keeps the five linked child records private", async t => {
  const attempts = mockDevice(t);
  const result = await call("/api/update-online", update);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body.clockSubIds, childIds);
  assert.equal(result.body.clockId, clockId);
  assert.equal(result.body.status, 2);
  assert.equal(result.body.onlineRevision, 702);
  assert.equal(attempts.localWrites, 1);
  assert.equal(attempts.files, 6);
  assert.deepEqual(attempts.cloudWrites.map(row => row.ClockId), [...childIds, clockId]);
  for (const child of attempts.cloudWrites.slice(0, -1)) {
    assert.equal(child.Status, 0);
    assert.equal(child.ReviewDesc, "");
  }
  const parent = attempts.cloudWrites.at(-1);
  assert.equal(parent.Status, 2);
  assert.equal(parent.ClassifyId, 62);
  assert.equal(parent.ReviewDesc, "调整了五屏布局");
  assert.equal(parent.MessageInfo, undefined);
  assert.deepEqual(parent.SubClockIds, childIds);
});

test("updating a private parent preserves private visibility and submits update notes", async t => {
  const attempts = mockDevice(t, { status: 0 });
  const result = await call("/api/update-online", { ...update, expectedPublic: false });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.status, 0);
  assert.equal(attempts.cloudWrites.at(-1).ClassifyId, 0);
  assert.equal(attempts.cloudWrites.at(-1).ReviewDesc, "调整了五屏布局");
  assert.deepEqual(attempts.readReview, []);
});

test("stale versions, blank update notes, and different clock IDs are rejected before writes", async t => {
  const attempts = mockDevice(t);
  for (const [parameters, message] of [
    [{ expectedRevision: 699 }, /线上版本已变化/],
    [{ expectedPublic: false }, /线上版本已变化/],
    [{ messageInfo: " " }, /更新说明/],
    [{ clockId: 9100 }, /没有这条线上表盘/],
  ]) {
    const result = await call("/api/update-online", { ...update, ...parameters });
    assert.equal(result.status, 400);
    assert.match(result.body.error, message);
  }
  assert.equal(attempts.localWrites + attempts.files + attempts.cloudWrites.length, 0);
});

test("an unrelated local project cannot replace the online version", async t => {
  const attempts = mockDevice(t, { wrongOwner: true });
  const result = await call("/api/update-online", update);
  assert.equal(result.status, 400);
  assert.match(result.body.error, /绑定/);
  assert.equal(attempts.localWrites + attempts.files + attempts.cloudWrites.length, 0);
});

test("unexpected device IDs after saving prevent all cloud writes", async t => {
  const attempts = mockDevice(t, { returnedClockId: 9100 });
  const result = await call("/api/update-online", update);
  assert.equal(result.status, 400);
  assert.match(result.body.error, /不同的表盘 ID/);
  assert.equal(attempts.localWrites, 1);
  assert.equal(attempts.files + attempts.cloudWrites.length, 0);
});

test("review history fetches the latest status and keeps newest notes and author roles", async t => {
  const attempts = mockDevice(t, { status: 4 });
  const result = await call("/api/review");
  assert.equal(result.status, 200);
  assert.deepEqual(attempts.readReview, [clockId]);
  assert.equal(result.body.status, 4);
  assert.deepEqual(result.body.rows.map(row => [row.actor, row.revision]), [[0, 701], [1, 700]]);
});

test("review status remains visible when history retrieval fails", async t => {
  mockDevice(t, { reviewFails: true });
  const result = await call("/api/review");
  assert.equal(result.status, 200);
  assert.equal(result.body.status, 3);
  assert.equal(result.body.historyError, "history offline");
});

test("review comments remain visible if the status endpoint fails", async t => {
  mockDevice(t, { listFails: true });
  const result = await call("/api/review");
  assert.equal(result.status, 200);
  assert.equal(result.body.status, null);
  assert.equal(result.body.statusError, "status offline");
  assert.equal(result.body.rows.length, 2);
});

test("LAN discovery accepts only TimesGate hardware and valid local addresses", async t => {
  const rows = [
    { Hardware: 400, DeviceId: 1, DevicePrivateIP: ip, DeviceName: "Gate A" },
    { Hardware: "402", DeviceId: "2", DevicePrivateIP: "10.0.0.2" },
    { Hardware: 403, DeviceId: 3, DevicePrivateIP: "172.16.0.3" },
    { Hardware: 530, DeviceId: 4, DevicePrivateIP: ip },
    { Hardware: 402, DeviceId: 5, DevicePrivateIP: "1.1.1.1" },
  ];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    assert.equal(input, "https://app.divoom-gz.com/Device/ReturnSameLANDevice");
    assert.equal(init.redirect, "error");
    return Response.json({ ReturnCode: 0, DeviceList: rows });
  });
  const result = await call("/api/lan-devices");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.map(row => row.hardware), [400, 402, 403]);
  assert.equal(result.body[1].deviceId, 2);
  assert.equal(result.body[0].name, "Gate A");
});

test("restores cloud and LAN-only five-screen designs while skipping orphaned children", async t => {
  const orphanId = 8812;
  const localClockId = 9200;
  const localChildIds = [9201, 9202, 9203, 9204, 9205];
  const localProjectId = "676e7a70-e233-4ae7-9e19-db4ee962afeb";
  const layer = "15,29,47,28,3,3,1,232,1bd2e7,000000,0,";
  const wrapped = Buffer.alloc(10 + jpeg.length);
  wrapped.set([31, 1, 3, 232, 8, 0]);
  wrapped.writeUInt32BE(jpeg.length, 6);
  jpeg.copy(wrapped, 10);
  const mediaRequests = [];
  let cloudAvailable = true;
  let staleCloud = false;
  let changed = false;
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === ip) {
      if (url.pathname === "/divoom_api") return Response.json({
        ReturnCode: 0, Command: "Channel/GetClockInfo", DeviceId: deviceId, DeviceType: "LCD",
      });
      if (url.pathname === "/mnt/write/timesgate_watchface/9200.cfg") return Response.json({
        ClockId: localClockId, ClockType: 0, UpdateTime: 701, ToolProjectId: localProjectId, ClockSubList: localChildIds,
      });
      for (const id of localChildIds) {
        if (url.pathname === "/mnt/write/timesgate_watchface/" + id + ".cfg") {
          return Response.json({ ClockId: id, ClockType: 1, UpdateTime: changed ? 702 : 701, ItemList: [layer] });
        }
        if (url.pathname === "/mnt/write/divoom/31/" + (id * 25) + ".bin") return new Response(wrapped);
      }
      assert.equal(url.pathname, "/timesgate_watchface");
      assert.notEqual(init.method, "POST");
      return Response.json({ ReturnCode: 0, Product: "TimesGate", Platform: "Anyka", WatchfaceProtocol: 4,
        ScreenCount: 5, ScreenSize: 128, LocalClockList: [
          { ClockId: clockId, ToolProjectId: projectId, ClockSubList: childIds },
          { ClockId: localClockId, UpdateTime: 701, ToolProjectId: localProjectId, ClockSubList: localChildIds },
        ] });
    }
    if (url.hostname === "f.divoom-gz.com") {
      mediaRequests.push(url.pathname);
      return new Response(url.pathname.endsWith(".webp") ? cover : wrapped);
    }
    assert.equal(url.origin, "https://appchina.divoom-gz.com");
    const body = JSON.parse(init.body);
    assert.equal(body.DeviceId, deviceId);
    if (url.pathname === "/Channel/GetDeviceClockInfo") return Response.json(cloudAvailable ? {
      ReturnCode: 0, ClockList: [
        { ClockId: clockId, Name: "Five screens", PreviewImageUrl: "group1/cover.webp" },
        ...(staleCloud ? [{ ClockId: localClockId, Name: "Cloud name", Desc: "Cloud description", UpdateTime: 700 }] : []),
        ...[...childIds, orphanId].map(id => ({
          ClockId: id, DeviceImageId: "group1/" + id + ".bin",
        })),
      ],
    } : { ReturnCode: 1 });
    assert.equal(url.pathname, "/Device/GetClockInfo");
    if (body.ClockId === clockId || (staleCloud && body.ClockId === localClockId)) {
      return Response.json({ ReturnCode: 0, ClockId: body.ClockId, ClockType: 0, ClockSubList: childIds });
    }
    if (body.ClockId !== orphanId) {
      assert.equal(body.LcdIndex, childIds.indexOf(body.ClockId));
      assert.equal(body.LcdIndependence, 1);
    }
    return Response.json({ ReturnCode: 0, ClockId: body.ClockId, ClockType: 1,
      ItemList: [layer] });
  });
  const list = await call("/api/device-designs");
  assert.deepEqual(list, { status: 200, body: { designs: [
    { clockId, projectId, localOnly: false }, { clockId: localClockId, projectId: localProjectId, localOnly: true },
  ], failed: [], onlineAvailable: true } });
  assert.equal(mediaRequests.length, 0);
  const downloaded = await call("/api/device-design");
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.body.name, "Five screens");
  assert.equal(downloaded.body.appPreview, appPreview);
  assert.deepEqual(downloaded.body.screens, Array.from({ length: 5 }, () => ({
    bg: "#101629", layers: [{ type: 3, x: 15, y: 29, w: 47, h: 28, color: "#1bd2e7", fontId: 232 }],
    image: "data:image/jpeg;base64," + jpeg.toString("base64"),
  })));
  assert.equal(mediaRequests.length, 6);
  assert.equal((await call("/api/device-design", { clockId: orphanId })).status, 400);
  staleCloud = true;
  const newer = await call("/api/device-design", { clockId: localClockId });
  assert.equal(newer.status, 200);
  assert.equal(newer.body.name, "Cloud name");
  assert.equal(newer.body.descriptionZh, "Cloud description");
  assert.deepEqual(newer.body.screens, downloaded.body.screens);
  assert.equal(mediaRequests.length, 6);
  cloudAvailable = false;
  assert.equal((await call("/api/device-designs")).body.onlineAvailable, false);
  const local = await call("/api/device-design", { clockId: localClockId, localOnly: true });
  assert.deepEqual(local, { status: 200, body: { screens: downloaded.body.screens } });
  changed = true;
  const inconsistent = await call("/api/device-design", { clockId: localClockId, localOnly: true });
  assert.equal(inconsistent.status, 400);
  assert.match(inconsistent.body.error, /下载时已变化/);
});

for (const [platform, port] of [["ESP32-S3", "80"], ["Allwinner", "9000"]]) {
  test(platform + " uses its firmware port for upload, selection and local readback", async t => {
    const background = Buffer.from(packAnykaBackgroundAsset([jpeg, jpeg], 75));
    const files = [];
    let uploaded = false;
    t.mock.method(globalThis, "fetch", async (input, init = {}) => {
      const url = new URL(input);
      assert.equal(url.hostname, ip);
      const actualPort = url.port || "80";
      if (actualPort !== port) {
        assert.equal(url.pathname, "/timesgate_watchface");
        assert.notEqual(init.method, "POST");
        return new Response(null, { status: 404 });
      }
      if (url.pathname === "/timesgate_watchface" && init.method === "POST") {
        assert.deepEqual(init.body, Buffer.from(packet, "base64"));
        assert.equal(init.headers["x-timesgate-project"], projectId);
        uploaded = true;
        return Response.json({ ReturnCode: 0, ClockId: clockId, UpdateTime: 701, ClockSubList: childIds });
      }
      if (url.pathname === "/timesgate_watchface") {
        return Response.json({
          ReturnCode: 0, Product: "TimesGate", Platform: platform, WatchfaceProtocol: 7,
          ScreenCount: 5, ScreenSize: 128, DeviceId: deviceId, DeviceType: "LCD",
          LocalClockList: uploaded ? [{ ClockId: clockId, UpdateTime: 701,
            ClockSubList: childIds, ToolProjectId: projectId }] : [],
        });
      }
      if (url.pathname === "/timesgate_watchface_select") {
        if (init.method === "POST") {
          assert.equal(init.body.readUInt32BE(), clockId);
          return Response.json({ ReturnCode: 0, JobId: 1 });
        }
        return Response.json({ ReturnCode: 0, JobId: 1, ClockId: clockId, State: "ready" });
      }
      assert.equal(url.pathname, "/timesgate_watchface_file");
      const id = Number(url.searchParams.get("id"));
      const slot = url.searchParams.get("slot");
      if (slot !== null) {
        files.push([id, Number(slot)]);
        return new Response(background);
      }
      return Response.json(id === clockId
        ? { ClockId: id, ClockType: 0, UpdateTime: 701, ToolProjectId: projectId, ClockSubList: childIds }
        : { ClockId: id, ClockType: 1, UpdateTime: 701, ItemList: ["16,16,64,64,13,3,1,0,ffffff,000000,-1,"] });
    });

    assert.equal((await call("/api/upload", { packet })).status, 200);
    const selection = await call("/api/select");
    assert.deepEqual(selection.body, { jobId: 1, port: Number(port) });
    assert.equal((await call("/api/select-state", selection.body)).body.State, "ready");
    const result = await call("/api/device-design", { localOnly: true });
    assert.equal(result.status, 200);
    assert.deepEqual(files, childIds.flatMap(id => [[id, 0], [id, 1]]));
    assert.deepEqual(result.body.screens.map(screen => [screen.animation.frames.length, screen.layers[0].media.frames.length]),
      Array(5).fill([2, 2]));
  });
}
