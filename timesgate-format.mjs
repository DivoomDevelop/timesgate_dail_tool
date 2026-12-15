// Keep these factory-font dimensions in sync with divoom_timesgate_watchface.c.
const digits = [
  [538,54,77], [234,24,45], [312,30,37], [644,21,29], [232,11,20], [302,10,12], [34,5,5],
];
const weekdays = [[536,16,17], [646,16,13], [34,5,5]];

export function supportsWatchfaceFont(font, type, width, height) {
  if (!font || ![0, 1, 3].includes(font.type) || watchfaceImageElementIds.has(type)) return false;
  if (!lanWatchfaceElementIds.has(type)) return font.w <= width && font.h <= height;
  const weekday = type === 37;
  return (weekday ? font.weekdays : font.digits) && watchfaceLayerMinWidth(type, font.w) <= width && font.h <= height;
}

export function fitWatchfaceFont(type, width, height) {
  if (!lanWatchfaceElementIds.has(type)) return { id: 34, glyphWidth: 5, glyphHeight: 5 };
  const fonts = type === 37 ? weekdays : digits;
  const font = fonts.find(([,w,h]) => watchfaceLayerMinWidth(type, w) <= width && h <= height);
  if (!font) return null;
  const [id, glyphWidth, glyphHeight] = font;
  return { id, glyphWidth, glyphHeight };
}

// IDs and enum names come from Anyka timegate/divoom_light/include/divoom_disp_clock.h.
// Each entry is [firmware ID, UI label, suffix of DIVOOM_CLOCK_DISP_SUPPORT_].
const anykaElements = [
  { label: "时间", items: [
    [1, "秒", "SECOND"],
    [2, "分钟", "MIN"],
    [3, "小时", "HOUR"],
    [4, "小时：分钟", "HOUR_MIN"],
    [5, "小时：分钟：秒", "HOUR_MIN_SEC"],
    [15, "上午／下午（12 小时制）", "TIME_AM_PM"],
    [75, "世界时间·小时", "SINGLE_WORLD_TIME_HOUR"],
    [76, "世界时间·分钟", "SINGLE_WORLD_TIME_MIN"],
    [77, "世界时间·城市", "SINGLE_WORLD_TIME_CITY"],
    [273, "上午／下午（大写）", "AM_PM_BIG"],
  ] },
  { label: "日期与星期", items: [
    [6, "星期（英文两字母）", "ENG_WEEK"],
    [7, "年份（数字）", "YEAR"],
    [8, "日（数字）", "DAY"],
    [9, "月（数字）", "MON"],
    [12, "星期（中文）", "CHINA_WEEK"],
    [27, "月份（英文缩写）", "ENG_MON"],
    [31, "星期（英文全拼）", "ENG_WEEK_ALL"],
    [36, "月－年（数字）", "MON_YEAR"],
    [37, "星期（英文三字母）", "ENG_WEEK_THREE"],
    [39, "英文月份·日", "ENG_MONTH_DOT_DAY"],
    [53, "日－英文月份－年", "DATE_WEEK_YEAR"],
    [153, "年／月／日", "YEAR_MON_DAY"],
    [156, "月／日（数字）", "MON_DAY"],
    [158, "年·英文月份缩写", "YEAR_MONTH_ACRONYM"],
    [159, "日·星期缩写", "DAY_WEEK_ACRONYM"],
    [167, "明天星期", "SECOND_DAY_WEEK"],
    [168, "后天星期", "THIRD_DAY_WEEK"],
    [169, "今天标记", "FIRST_DAY_WEEK"],
    [170, "星期（大小写）", "SMALL_WEEK_DAT"],
    [178, "日历表", "CALENDAR_WATCH"],
    [180, "月份（英文全拼）", "ENG_MON_ALL"],
    [193, "月／日／年（两位年份）", "MONTH_DAY_YEAR"],
    [194, "月份（大小写缩写）", "MONTH_ABBREVIATIONS"],
    [195, "星期（大小写两字母）", "WEEK_ABBREVIATIONS"],
    [196, "年份（两位数字）", "YEAR_TWO_DIGITS"],
    [213, "明天星期（英文三字母大写）", "SECOND_DAY_WEEK_CAP"],
    [214, "后天星期（英文三字母大写）", "THIRD_DAY_WEEK_CAP"],
    [215, "明天日期（数字）", "SECOND_DAY"],
    [216, "后天日期（数字）", "THIRD_DAY"],
  ] },
  { label: "天气与环境", items: [
    [18, "天气图标 16×16", "WEATHER_GIF16"],
    [32, "温度（数字）", "TEMP_DIGIT"],
    [54, "天气文字", "WEATHER_WORD"],
    [55, "天气图标 32×32", "WEATHER_GIF32"],
    [63, "天气图标 64×64", "WEATHER_GIF64"],
    [64, "天气图标 8×8", "WEATHER_GIF8"],
    [80, "明天星期（英文两字母）", "TOMMOROW_WEEK_TWO"],
    [81, "明天的天气", "TOMMOROW_WEATHER"],
    [82, "明天的最高气温", "TOMMOROW_MAX_TEMP"],
    [83, "明天的最低气温", "TOMMOROW_MIN_TEMP"],
    [84, "后天星期（英文两字母）", "AFTER_TOM_WEEK_TWO"],
    [85, "后天的天气", "AFTER_TOM_WEATHER"],
    [86, "后天最高温度", "AFTER_TOM_MAX_TEMP"],
    [87, "后天最低温度", "AFTER_TOM_MIN_TEMP"],
    [88, "三天后星期（英文两字母）", "THREE_DAY_WEEK_TWO"],
    [89, "三天后天气", "THREE_DAY_WEATHER"],
    [90, "三天后最高气温", "THREE_DAY_MAX_TEMP"],
    [91, "三天后最低气温", "THREE_DAY_MIN_TEMP"],
    [92, "四天后星期（英文两字母）", "FOUR_DAY_WEEK_TWO"],
    [93, "四天后天气", "FOUR_DAY_WEATHER"],
    [94, "四天后最低气温", "FOUR_DAY_MIN_TEMP"],
    [95, "四天后最高气温", "FOUR_DAY_MAX_TEMP"],
    [96, "当天最高气温", "TODAY_MAX_TEMP"],
    [97, "当天最低气温", "TODAY_MIN_TEMP"],
    [105, "白天黑夜模式", "DAY_NIGHT_FLAG"],
    [111, "本地天气 GIF", "WEATHER_LOCAL_GIF"],
    [124, "自定义天气图像", "WEATHER_GIF_CUSTOM"],
    [147, "风速", "WIND_SPEED"],
    [148, "可见度", "VISIBILITY"],
    [149, "室外湿度", "NOISE_HUMI_OUT"],
    [157, "当日最低至最高气温", "TODAY_LOWEST_TEMP_TO_HIGHEST_TEMP"],
    [163, "滚动天气", "WEATHER_ROLL"],
    [164, "滚动温度", "TEMP_ROLL"],
    [172, "摄氏／华氏图像", "TEMP_PIC"],
    [181, "温度梯度图像", "TEMP_GRAD_PIC"],
    [192, "昼夜模式 2", "DAY_NIGHT_FLAG2"],
    [237, "温度（仅度数符号）", "TEMP_DIGIT_FAHRENHEIT"],
    [238, "温度（带 ℃／℉）", "TEMP_DIGIT_UNIT"],
    [261, "风速（m/s）", "WIND_SPEED_WITH_UNIT"],
    [271, "能见度（无单位）", "VISIBILITY_UNITLESS"],
    [272, "风速（无单位）", "WIND_SPEED_UNITLESS"],
    [274, "天气文字（大写）", "WEATHER_WORD_CAP"],
  ] },
  { label: "农历与天文", items: [
    [20, "农历日 天干地支", "CHINA_DAY"],
    [21, "农历年 天干地支", "CHINA_YEAR"],
    [22, "农历月  天干地支", "CHINA_MON"],
    [23, "农历节气", "CHINA_JIEQI"],
    [24, "农历宜做", "CHINA_GOOD"],
    [25, "农历忌", "CHINA_BAD"],
    [26, "星座", "CHINA_CONST"],
    [28, "农历月(正月，腊月)", "CHINA_MON_2"],
    [29, "农历日(初一，十五)", "CHINA_DAY_2"],
    [30, "农历年(牛年)", "CHINA_YEAR_2"],
    [101, "农历年月日与生肖", "CHINA_Y_M_D_S"],
    [102, "农历宜忌", "CHINA_Y_J_INFO"],
    [103, "农历月日", "CHINA_M_D_S"],
    [176, "日出时间", "SUNRISE_TIME"],
    [177, "日落时间", "SUNSET_TIME"],
    [191, "潮汐曲线", "TIDAL_MOMENT"],
    [204, "下次日出／日落时间", "SUNRISE_SUNSET_TIME"],
    [205, "日出／日落倒计时", "SUNRISE_SUNSET_COUNT_DOWN_TIME"],
    [206, "日出／日落图像 1", "SUNRISE_SUNSET_PIC"],
    [207, "月相图", "PHASE_MOON"],
    [208, "月相名称", "PHASE_MOON_NAME"],
    [209, "明天月相图", "PHASE_MOON2"],
    [210, "后天月相图", "PHASE_MOON3"],
    [211, "明天月相名称", "PHASE_MOON_NAME2"],
    [212, "后天月相名称", "PHASE_MOON_NAME3"],
    [217, "今天月相名称", "PHASE_MOON_NAME1"],
    [218, "日出／日落图像 2", "SUNRISE_SUNSET_PIC2"],
  ] },
  { label: "图片与动画", items: [
    [10, "推荐图库 16×16", "DIVOOM_HOT16"],
    [11, "推荐图库 32×32", "DIVOOM_HOT32"],
    [46, "左侧图片 16×16", "LEFT16_PICTRUE"],
    [47, "右侧图片 16×16", "RIGHT16_PICTRUE"],
    [48, "中间图片 32×32", "MID32_PICTRUE"],
    [57, "小时图像", "HOUR_IMAGE"],
    [58, "分钟图像", "MIN_IMAGE"],
    [59, "时间小时十位图像", "HOUR_DECADE_IMAGE"],
    [60, "时间小时个位图像", "HOUR_UNIT_IMAGE"],
    [61, "时间分钟十位图像", "MIN_DECADE_IMAGE"],
    [62, "时间分钟个位图像", "MIN_UNIT_IMAGE"],
    [66, "星期图像", "WEEK_GIF"],
    [67, "整点报时", "HOUR_ACTIVE_GIF"],
    [68, "时间秒图像", "SECOND_GIF"],
    [69, "时间月十位图像", "MON_DECADE_IMAGE"],
    [70, "时间月个位图像", "MON_UNIT_IMAGE"],
    [71, "时间日十位图像", "MDAY_DECADE_IMAGE"],
    [72, "时间日个位图像", "MDAY_UNIT_IMAGE"],
    [73, "上午／下午图像", "AM_PM_IMAGE"],
    [78, "用户头像", "DIVOOM_USER_HEAD_IMG"],
    [79, "日期月的图像", "MON_ALL_IMAGE"],
    [107, "整点报时（隐藏时间）", "HOUR_ACTIVE_GIF_NO_TIME"],
    [108, "五分钟间隔动画", "FIVE_MIN_ACTIVE_GIF"],
    [162, "滚动星期", "WEEK_ROLL"],
    [171, "自定义星期图像", "WEEK_GIF_CUSTOM"],
    [179, "移动星期图像", "MOVE_WEEK_PIC"],
    [183, "小时 GIF", "HOUR_GIF"],
    [184, "分钟 GIF", "MIN_GIF"],
    [258, "今天星期图像", "WEEK_TODAY_GIF"],
    [259, "明天星期图像", "WEEK_TOMORROW_GIF"],
    [260, "后天星期图像", "WEEK_THIRD_DAY_GIF"],
  ] },
  { label: "音乐与声音", items: [
    [19, "噪音", "NOISE"],
    [33, "噪音数字显示", "NOISE_DIGIT"],
    [34, "噪音图像显示", "NOISE_IMAGE"],
    [50, "EQ效果", "EQ_EFFECT"],
    [98, "Spotify 音乐 EQ", "SPOTIFY_EQ_INFO"],
    [106, "小区域EQ效果", "SMALL_EQ_EFFECT"],
    [144, "噪音十位", "NOISE_DB_DECADE"],
    [145, "噪音个位", "NOISE_DB_UNIT"],
    [146, "噪音符号", "NOISE_DB_FLAG"],
    [160, "未来风第 1 屏 EQ", "FUTURE_STYLE1_EQ"],
    [161, "未来风第 5 屏 EQ", "FUTURE_STYLE2_EQ"],
    [166, "噪音（dB）", "NOISE_DB"],
    [185, "区域 EQ 1", "AREA_EQ_GIF1"],
    [186, "区域 EQ 2", "AREA_EQ_GIF2"],
    [187, "区域 EQ 3", "AREA_EQ_GIF3"],
    [188, "区域 EQ 4", "AREA_EQ_GIF4"],
    [189, "区域 EQ 5", "AREA_EQ_GIF5"],
    [190, "区域 EQ 6", "AREA_EQ_GIF6"],
  ] },
  { label: "网络与应用", items: [
    [0, "应用数据项标题 2（保留）", "APP_ITEM_NAME2"],
    [13, "网络图库 1", "NET_PIC"],
    [14, "应用图片与数据", "APP_PIC_DATA"],
    [16, "应用数据项 1", "APP_ITEM_DATA1"],
    [17, "应用数据项标题 1", "APP_ITEM_NAME1"],
    [35, "应用标题", "APP_TITLE"],
    [38, "应用数据项 2", "APP_ITEM_DATA2"],
    [40, "应用数据项 3", "APP_ITEM_DATA3"],
    [41, "应用数据项 4", "APP_ITEM_DATA4"],
    [42, "应用数据轮播 1", "APP_CON_DATA"],
    [43, "应用数据项标题 3（保留）", "APP_ITEM_NAME3"],
    [45, "应用图片 1", "APP_PICTRUE"],
    [65, "股票曲线", "STOCK_LINE"],
    [74, "Wi-Fi 信号强度", "WIFI_SIGNAL_IMAGE"],
    [99, "应用数据项 5", "APP_ITEM_DATA5"],
    [100, "应用数据项 6", "APP_ITEM_DATA6"],
    [104, "RSS 新闻", "RSS_NEWS_INFO"],
    [110, "二维码", "QR_CODE_PIC"],
    [112, "应用数据项 7", "APP_ITEM_DATA7"],
    [113, "应用数据项 8", "APP_ITEM_DATA8"],
    [114, "应用数据项 9", "APP_ITEM_DATA9"],
    [115, "应用数据项 10", "APP_ITEM_DATA10"],
    [116, "应用数据项 11", "APP_ITEM_DATA11"],
    [117, "应用数据项 12", "APP_ITEM_DATA12"],
    [118, "应用网络数据 1", "APP_NET_DATA1"],
    [119, "应用网络数据 2", "APP_NET_DATA2"],
    [120, "应用网络数据 3", "APP_NET_DATA3"],
    [121, "应用网络数据 4", "APP_NET_DATA4"],
    [122, "应用网络数据 5", "APP_NET_DATA5"],
    [123, "应用网络数据 6", "APP_NET_DATA6"],
    [150, "应用图片 2", "APP_PICTRUE2"],
    [151, "应用图片 3", "APP_PICTRUE3"],
    [152, "应用图片 4", "APP_PICTRUE4"],
    [154, "网络文本", "NET_TEXT_MESSAGE"],
    [165, "应用数据轮播 2", "APP_CON_DATA2"],
    [173, "网络图库 2", "NET2_PIC"],
    [174, "网络图库 3", "NET3_PIC"],
    [175, "网络图库 4", "NET4_PIC"],
  ] },
  { label: "文本与计时", items: [
    [49, "文字提醒", "TEXT_MESSAGE"],
    [51, "倒计时天数", "COUNT_DOWN_DAY"],
    [52, "游戏等级", "GAME_LEVEL"],
    [56, "多行文字提醒", "MUL_TEXT_MESSAGE"],
    [109, "新年倒计时", "NEW_YEAR_COUNT_DOWN_DAY"],
    [134, "计分板红队十位分数", "RED_SCORE_DECADE"],
    [135, "计分板红队个位分数", "RED_SCORE_UNIT"],
    [136, "计分板蓝队十位分数", "BLUE_SCORE_DECADE"],
    [137, "计分板蓝队个位分数", "BLUE_SCORE_UNIT"],
    [138, "倒计时小时", "COUNTDOWN_HOUR"],
    [139, "倒计时分钟", "COUNTDOWN_MIN"],
    [140, "倒计时秒", "COUNTDOWN_SEC"],
    [141, "计时小时", "WATCH_HOUR"],
    [142, "计时分钟", "WATCH_MIN"],
    [143, "计时秒", "WATCH_SEC"],
    [155, "自定义文本", "USER_TEXT_MESSAGE"],
    [182, "闹钟图标", "ALARM_ICON"],
    [198, "恋爱天数", "DAYS_OF_LOVE"],
    [199, "恋爱小时", "HOUR_OF_LOVE"],
    [200, "恋爱分钟", "MIN_OF_LOVE"],
    [201, "恋爱秒", "SEC_OF_LOVE"],
    [202, "万圣节倒计时", "HALLOW_DAY"],
    [203, "圣诞节倒计时", "CHRISTMAS_DAY"],
  ] },
  { label: "LCD 数字部件", items: [
    [125, "LCD字体小时十位", "LCD_HOUR_DECADE"],
    [126, "LCD字体小时个位", "LCD_HOUR_UNIT"],
    [127, "LCD 时间分隔符", "LCD_TIME_SEP"],
    [128, "LCD字体分钟十位", "LCD_MIN_DECADE"],
    [129, "LCD字体分钟个位", "LCD_MIN_UNIT"],
    [130, "LCD字体月份十位", "LCD_MONTH_DECADE"],
    [131, "LCD字体月份个位", "LCD_MONTH_UNIT"],
    [132, "LCD字体年月日的日十位", "LCD_DAY_DECADE"],
    [133, "LCD字体年月日的日个位", "LCD_DAY_UNIT"],
  ] },
];

// IDs backed by gdivoom_disp_image_item_table in Anyka divoom_clock_manage.c.
export const watchfaceImageElementIds = new Set([
  13,18,46,47,48,55,57,58,59,60,61,62,63,64,66,67,68,69,70,71,72,73,74,78,79,81,85,89,93,98,
  105,107,108,124,144,145,163,171,172,173,174,175,179,181,182,183,184,185,186,187,188,189,190,
  192,206,207,208,209,210,211,212,217,218,258,259,260,
]);

const astroTooGroups = [
  ["时间信息", [1,2,3,4,5,6,7,8,9,12,15,27,31,36,37,39,51,53,80,84,88,92,109,153,156,158,159,167,168,170,176,177]],
  ["图像", [13,173,174,175,46,47,48,78,182]],
  ["天气", [19,32,33,54,82,83,86,87,90,91,94,95,96,97,147,148,149,157,261,271,272,274]],
  ["网络数据", [16,17,35,38,40,41,42,99,100,112,113,114,115,116,117]],
  ["时间图像", [57,58,59,60,61,62,66,67,68,69,70,71,72,73,79,105,107,108,171,179,183,184,192,206,207,208,209,210,211,212,217,218,258,259,260]],
  ["天气图像", [18,55,63,64,81,85,89,93,124,163,172,181]],
  ["农历", [20,21,22,23,24,25,28,29,30,101,102,103]],
  ["音乐律动", [98,144,145,185,186,187,188,189,190]],
  ["杂项", [49,56,74]],
  ["推荐图", [10,11]],
];
const remainingCategories = new Map([
  ["时间", "时间信息"], ["日期与星期", "时间信息"], ["天气与环境", "天气"], ["农历与天文", "农历"],
  ["图片与动画", "图像"], ["音乐与声音", "音乐律动"], ["网络与应用", "网络数据"], ["LCD 数字部件", "时间信息"],
]);
const categoryById = new Map(astroTooGroups.flatMap(([label, ids]) => ids.map(id => [id, label])));
const categorizedElements = new Map(astroTooGroups.map(([label]) => [label, []]));
for (const { label, items } of anykaElements) {
  for (const item of items) {
    categorizedElements.get(categoryById.get(item[0]) ?? remainingCategories.get(label) ?? "杂项").push(item);
  }
}
export const watchfaceElementGroups = [...categorizedElements].map(([label, items]) => ({
  label, items: items.sort(([first], [second]) => first - second),
}));
const elementNames = new Map(watchfaceElementGroups.flatMap(group => group.items.map(([id, name]) => [id, name])));
export const watchfaceElementIds = new Set(elementNames.keys());

export function watchfaceLayerLabel(screen, index, type, screenName = "屏 " + (screen + 1), name = elementNames.get(type)) {
  return `${screenName} · #${index}` + (name ? " · " + name : "");
}

export function watchfacePositionIssue(x, y, w, h) {
  const issues = [];
  for (const [axis, position, span] of [["X", x, w], ["Y", y, h]]) {
    const max = anykaScreenSize - span;
    if (max < 0) {
      issues.push(`${axis === "X" ? "宽度" : "高度"} ${span} px 超过画布 ${anykaScreenSize} px`);
      continue;
    }
    const target = Math.max(0, Math.min(max, position));
    if (position !== target) issues.push(`${axis} ${position} → ${target} px · 超出范围 ${Math.abs(position - target)} px (0–${max})`);
  }
  return issues.join(" · ");
}

// Elements available in the picker, including the text slots used by external requests.
export const selectableWatchfaceElementIds = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 16, 17, 18, 19, 27, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42,
  50, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 66, 68, 69, 70, 71, 72, 73, 74,
  75, 76, 77, 78, 79, 80, 82, 83, 84, 86, 87, 88, 90, 91, 92, 94, 95, 96, 97, 98, 99, 100,
  102, 105, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133,
  134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149,
  153, 156, 157, 158, 159, 160, 161, 162, 164, 166, 167, 168, 169, 170, 171, 172,
  173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188,
  189, 190, 192, 193, 194, 195, 196, 199, 200, 201, 202, 203, 204, 205, 206, 207,
  208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 237, 238, 258, 259, 260,
  261, 271, 272, 273, 274,
]);

// The TGW1–3 packet formats accepted by protocol versions 2–5 only support these legacy types.
export const lanWatchfaceElementIds = new Set([2, 3, 8, 37]);

export function watchfaceLayerMinWidth(type, glyphWidth = 5) {
  if (!lanWatchfaceElementIds.has(type)) return 8;
  const characters = type === 37 ? 3 : 2;
  return characters * glyphWidth + characters - 1;
}

export function unsupportedLanElements(screens) {
  return [...new Set(screens.flatMap(screen => screen.layers.map(layer => layer.type)
    .filter(type => !lanWatchfaceElementIds.has(type))))];
}

export function hasCustomTextSettings(screens) {
  return screens.some(screen => screen.layers.some(item => !watchfaceImageElementIds.has(item.type) &&
    ((item.align ?? 3) !== 3 || (item.spacing ?? 1) !== 1 ||
     (item.backgroundColor ?? "#000000").toLowerCase() !== "#000000")));
}

export const anykaScreenSize = 128;
export const anykaBackgroundLimit = 20 * 1024;
export const anykaAnimationFrameLimit = 30;
const anykaAnimationHeader = 6;
const anykaImageType = 31;
export const anykaBackgroundAssetLimit = anykaAnimationHeader + anykaAnimationFrameLimit * (4 + anykaBackgroundLimit);

// Mirror check_jpeg() in Anyka net/ctrl/divoom_timesgate_watchface.c.
export function isAnykaBackground(bytes) {
  const size = bytes.length;
  if (size < 4 || size > anykaBackgroundLimit || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes[size - 2] !== 0xff || bytes[size - 1] !== 0xd9) return false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, size);
  let offset = 2;
  let baseline = false;
  while (offset + 4 <= size) {
    if (bytes[offset++] !== 0xff) return false;
    const marker = bytes[offset++];
    const length = view.getUint16(offset);
    if (length < 2 || length > size - offset) return false;
    if (marker === 0xc0) {
      if (baseline || length !== 17 || bytes[offset + 2] !== 8 ||
          view.getUint16(offset + 3) !== anykaScreenSize || view.getUint16(offset + 5) !== anykaScreenSize ||
          bytes[offset + 7] !== 3) return false;
      baseline = true;
    } else if (marker === 0xda) {
      return baseline && length === 12 && bytes[offset + 2] === 3 && offset + length < size - 2;
    } else if (!(marker >= 0xe0 && marker <= 0xef) && ![0xfe, 0xdb, 0xc4, 0xdd].includes(marker)) {
      return false;
    }
    offset += length;
  }
  return false;
}

export function validAnykaFrameDelay(delay) {
  return Number.isInteger(delay) && delay > 0 && delay <= 65535;
}

export function decodeAnykaJpeg(dataUrl) {
  const prefix = "data:image/jpeg;base64,";
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(prefix) ||
      dataUrl.length > prefix.length + Math.ceil(anykaBackgroundLimit / 3) * 4) return null;
  try {
    const bytes = Uint8Array.from(atob(dataUrl.slice(prefix.length)), char => char.charCodeAt(0));
    return isAnykaBackground(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

export function readAnykaBackgroundAsset(bytes) {
  if (bytes.length < anykaAnimationHeader || bytes.length > anykaBackgroundAssetLimit ||
      bytes[0] !== anykaImageType || bytes[1] < 1 || bytes[1] > anykaAnimationFrameLimit ||
      bytes[4] !== anykaScreenSize / 16 || bytes[5] !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const delay = view.getUint16(2);
  if (!validAnykaFrameDelay(delay)) return null;
  const frames = [];
  let offset = anykaAnimationHeader;
  for (let frame = 0; frame < bytes[1]; frame++) {
    if (bytes.length - offset < 4) return null;
    const length = view.getUint32(offset);
    offset += 4;
    if (length > bytes.length - offset) return null;
    const jpeg = bytes.subarray(offset, offset + length);
    if (!isAnykaBackground(jpeg)) return null;
    frames.push(jpeg);
    offset += length;
  }
  return offset === bytes.length ? { delay, frames } : null;
}

export function packAnykaBackgroundAsset(frames, delay = 1000) {
  if (!frames.length || frames.length > anykaAnimationFrameLimit || !validAnykaFrameDelay(delay) ||
      !frames.every(frame => frame && isAnykaBackground(frame))) throw new Error("表盘动画帧无效");
  const bytes = new Uint8Array(anykaAnimationHeader + frames.reduce((size, frame) => size + 4 + frame.length, 0));
  bytes.set([anykaImageType, frames.length, 0, 0, anykaScreenSize / 16, 0]);
  const view = new DataView(bytes.buffer);
  view.setUint16(2, delay);
  let offset = anykaAnimationHeader;
  for (const frame of frames) {
    view.setUint32(offset, frame.length);
    bytes.set(frame, offset + 4);
    offset += 4 + frame.length;
  }
  return bytes;
}
