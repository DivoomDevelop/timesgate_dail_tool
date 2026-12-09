// Frame positions follow divoom_disp_clock.c in the TimesGate Anyka firmware.
const temperatureFrameCounts = [5, 7, 15, 21];
const imageGroups = [
  [[13, 46, 47, 48, 78, 173, 174, 175], "1–30", 1, "playback"],
  [[18, 55, 63, 64, 81, 85, 89, 93, 124, 163], "10 / 20 / 30", 10, "weather"],
  [[57, 183], "12 / 24", 12, "hours"],
  [[58, 184], "12 / 24", 12, "minutes"],
  [[59, 60, 61, 62, 69, 70, 71, 72], "10 / 20 / 30", 10, "digits"],
  [[66, 171, 179, 258, 259, 260], "7 / 14 / 21 / 28", 7, "weekdays"],
  [[67, 107], "1–30", 3, "onHour"],
  [[68], "12 / 24", 12, "seconds"],
  [[73], "2–30 (2 × n)", 2, "amPm"],
  [[74], "3–30 (3 × n)", 3, "signal"],
  [[79], "12 / 24", 12, "months"],
  [[98, 185, 186, 187, 188, 189, 190], "1–30", 10, "levels"],
  [[105, 192], "2–30 (2 × n)", 2, "dayNight"],
  [[108], "1–30", 3, "onFiveMinutes"],
  [[144, 145], "10", 10, "digits"],
  [[172], "2", 2, "units"],
  [[181], temperatureFrameCounts.join(" / "), 7, "temperature"],
  [[182], "2", 2, "alarm"],
  [[206, 218], "2", 2, "sun"],
  [[207, 209, 210], "30", 30, "lunarDays"],
  [[208, 211, 212, 217], "8", 8, "moon"],
];
export const elementImageRules = new Map(imageGroups.flatMap(([ids, frames, exampleFrames, order]) =>
  ids.map(id => [id, { frames, exampleFrames, order }])));

// For these formats the firmware divides the frame array into equally sized state groups.
const frameGroupCounts = { weather: 10, hours: 12, minutes: 12, seconds: 12, digits: 10,
  weekdays: 7, months: 12, amPm: 2, dayNight: 2, signal: 3 };
const fixedFrameIds = new Set([144, 145, 172, 182, 206, 207, 208, 209, 210, 211, 212, 217, 218]);

export function gifFrameIndexes(total, limit, elementId) {
  const rule = elementImageRules.get(elementId);
  if (total <= limit) return Array.from({ length: total }, (_, index) => index);
  if (fixedFrameIds.has(elementId)) return Array.from({ length: rule.exampleFrames }, (_, index) => index);

  const groups = frameGroupCounts[rule?.order] ?? 1;
  const sourcePerGroup = Math.floor(total / groups);
  const available = rule?.order === "temperature"
    ? temperatureFrameCounts.filter(count => count <= limit).at(-1) ?? limit
    : limit;
  const targetPerGroup = Math.floor(available / groups);
  return Array.from({ length: groups * targetPerGroup }, (_, index) => {
    const position = index % targetPerGroup;
    const offset = targetPerGroup === 1 ? 0 : Math.round(position * (sourcePerGroup - 1) / (targetPerGroup - 1));
    return Math.floor(index / targetPerGroup) * sourcePerGroup + offset;
  });
}

const weather = new Set([54, 82, 83, 86, 87, 90, 91, 94, 95, 96, 97, 111, 147, 148, 149, 157, 164,
  176, 177, 181, 191, 204, 205, 206, 218, 237, 238, 261, 271, 272, 274]);
const audio = new Set([19, 33, 34, 50, 98, 106, 144, 145, 146, 160, 161, 166, 185, 186, 187, 188, 189, 190]);
const lunarImages = new Set([207, 208, 209, 210, 211, 212, 217]);
const timers = new Set([51, 52, 109, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 198, 199, 200, 201, 202, 203]);
const messages = new Set([49, 56, 154, 155]);

export function elementUsageSource(id, group) {
  if (id === 0) return "rejected";
  if (id >= 75 && id <= 77) return "world";
  if (id >= 125 && id <= 133) return "lcd";
  if (audio.has(id)) return "audio";
  if (weather.has(id) || elementImageRules.get(id)?.order === "weather" || group === "天气") return "weather";
  if (lunarImages.has(id) || group === "农历") return "lunar";
  if (timers.has(id)) return "timer";
  if (group === "网络数据" || messages.has(id) || id === 10 || id === 11) return "app";
  return "local";
}

// Each locale supplies its own labels, data sources and frame annotations.
const keys = [
  "title", "frames", "order", "noFile", "local", "app", "weather", "world", "lunar", "audio", "timer", "lcd", "rejected",
  "onHour", "onFiveMinutes", "dayNight", "alarm", "sun", "signal", "weatherStates", "lunarDays", "levels",
  "amPm", "secondsLimit", "sequence",
];
const text = {
  "zh-CN": [
    "元素用法与素材", "建议帧数", "帧顺序", "无需上传本地文件。", "使用设备时钟、设置或所选素材。", "需要对应应用、订阅或消息数据。", "需要设备天气或环境数据。", "使用表盘配置的世界时区，未配置时固件默认伦敦。", "需要设备农历数据。", "使用麦克风或音乐律动输入。", "使用设备对应计时、日期或计分功能的数据。", "用于设备的 LCD 数字表盘模式。", "协议 7 设备拒绝这个编号。", "整点播放", "每逢 5 分钟播放", "白天（06:00–18:00）→ 夜间", "有闹钟 → 无闹钟", "等日出 → 等日落", "强 → 中 → 弱", "晴 → 多云 → 雨 → 雪 → 雾。先白天五组，再夜间五组。", "农历初一 → 三十", "音量档位从低到高", "上午 → 下午。设备需设为 12 小时制。", "当前工具最多 30 帧，支持每 5 秒一组。逐秒切换需 60 帧。", "按文件顺序播放",
  ],
  "zh-TW": [
    "元素用法與素材", "建議影格數", "影格順序", "無需上傳本機檔案。", "使用裝置時鐘、設定或所選素材。", "需要對應的應用程式、訂閱或訊息資料。", "需要裝置天氣或環境資料。", "使用錶盤設定的世界時區，未設定時韌體預設倫敦。", "需要裝置農曆資料。", "使用麥克風或音樂律動輸入。", "使用裝置對應計時、日期或計分功能的資料。", "用於裝置的 LCD 數字錶盤模式。", "協定 7 裝置拒絕此編號。", "整點播放", "每逢 5 分鐘播放", "白天（06:00–18:00）→ 夜間", "有鬧鐘 → 無鬧鐘", "等日出 → 等日落", "強 → 中 → 弱", "晴 → 多雲 → 雨 → 雪 → 霧。先白天五組，再夜間五組。", "農曆初一 → 三十", "音量級別由低到高", "上午 → 下午。裝置需設為 12 小時制。", "目前工具最多 30 影格，支援每 5 秒一組。逐秒切換需 60 影格。", "依檔案順序播放",
  ],
  "en-US": [
    "Element usage and assets", "Recommended frames", "Frame order", "No local file needed.", "Uses the device clock, settings, or selected asset.", "Requires data from the associated app, feed, or message.", "Requires weather or environmental data on the device.", "Uses the watchface’s world time zone. The firmware defaults to London.", "Requires a lunar calendar feed on the device.", "Uses the microphone or music visualizer input.", "Uses the device’s timer, date, or score feature.", "Designed for the device’s LCD digit watchface mode.", "Protocol 7 rejects this element ID.", "Plays on the hour", "Plays every five minutes", "Day (06:00–18:00) → night", "Alarm set → no alarm", "Waiting for sunrise → waiting for sunset", "Strong → medium → weak", "Clear → cloudy → rain → snow → fog. Five daytime groups, then five nighttime groups.", "Lunar day 1 → 30", "Lowest to highest audio level", "AM → PM. Set the device to 12-hour mode.", "The tool’s 30-frame limit supports five-second groups. One group per second requires 60 frames.", "Plays in file order",
  ],
  "ja-JP": [
    "要素と素材の使い方", "推奨フレーム数", "フレーム順", "ローカルファイルは不要です。", "デバイスの時計、設定、または選択した素材を使います。", "対応するアプリ、フィード、メッセージのデータが必要です。", "デバイスの天気または環境データが必要です。", "文字盤に設定したタイムゾーンを使います。既定はロンドンです。", "デバイスの旧暦データが必要です。", "マイクまたは音楽ビジュアライザーの入力を使います。", "デバイスのタイマー、日付、スコア機能を使います。", "デバイスの LCD 数字文字盤モード用です。", "プロトコル 7 はこの要素 ID を拒否します。", "毎正時に再生", "5 分ごとに再生", "昼（06:00–18:00）→ 夜", "アラームあり → なし", "日の出待ち → 日の入り待ち", "強 → 中 → 弱", "晴れ → 曇り → 雨 → 雪 → 霧。昼の 5 組、次に夜の 5 組。", "旧暦の 1 日 → 30 日", "音量レベルの低い順", "午前 → 午後。デバイスを 12 時間制に設定します。", "上限 30 フレームでは 5 秒単位です。毎秒の切り替えには 60 フレームが必要です。", "ファイル順に再生",
  ],
  "ko-KR": [
    "요소 및 이미지 사용법", "권장 프레임 수", "프레임 순서", "로컬 파일이 필요하지 않습니다.", "기기의 시계, 설정 또는 선택한 이미지를 사용합니다.", "관련 앱, 피드 또는 메시지 데이터가 필요합니다.", "기기의 날씨 또는 환경 데이터가 필요합니다.", "시계 화면의 세계 시간대를 사용하며 기본값은 런던입니다.", "기기의 음력 데이터가 필요합니다.", "마이크 또는 음악 시각화 입력을 사용합니다.", "기기의 타이머, 날짜 또는 점수 기능을 사용합니다.", "기기의 LCD 숫자 시계 화면 모드용입니다.", "프로토콜 7에서 이 요소 ID를 거부합니다.", "정각에 재생", "5분마다 재생", "낮 (06:00–18:00) → 밤", "알람 설정 → 알람 없음", "일출 대기 → 일몰 대기", "강함 → 보통 → 약함", "맑음 → 흐림 → 비 → 눈 → 안개. 낮 5개 그룹 다음에 밤 5개 그룹.", "음력 1일 → 30일", "낮은 소리 레벨부터 높은 레벨까지", "오전 → 오후. 기기를 12시간제로 설정하세요.", "30프레임 한도에서는 5초 단위 그룹을 지원합니다. 매초 바꾸려면 60프레임이 필요합니다.", "파일 순서대로 재생",
  ],
  "fr-FR": [
    "Utilisation et ressources", "Images recommandées", "Ordre des images", "Aucun fichier local requis.", "Utilise l’horloge, les réglages ou la ressource choisie.", "Nécessite les données de l’application, du flux ou du message associé.", "Nécessite des données météo ou environnementales sur l’appareil.", "Utilise le fuseau du cadran. Londres est le fuseau par défaut.", "Nécessite les données du calendrier lunaire.", "Utilise le microphone ou les données de visualisation musicale.", "Utilise la fonction de minuterie, de date ou de score.", "Prévu pour le mode de cadran numérique LCD.", "Le protocole 7 refuse cet identifiant.", "Lecture à chaque heure pile", "Lecture toutes les cinq minutes", "Jour (06:00–18:00) → nuit", "Alarme réglée → aucune alarme", "Attente du lever → attente du coucher du soleil", "Fort → moyen → faible", "Clair → nuageux → pluie → neige → brouillard. Cinq groupes de jour puis cinq de nuit.", "Jour lunaire 1 → 30", "Niveaux sonores croissants", "AM → PM. Réglez l’appareil sur 12 heures.", "La limite de 30 images permet des groupes de cinq secondes. Il en faut 60 pour un groupe par seconde.", "Lecture dans l’ordre du fichier",
  ],
  "es-ES": [
    "Uso y recursos del elemento", "Fotogramas recomendados", "Orden de fotogramas", "No requiere un archivo local.", "Usa el reloj, los ajustes o el recurso seleccionado.", "Requiere datos de la aplicación, fuente o mensaje asociado.", "Requiere datos meteorológicos o ambientales del dispositivo.", "Usa la zona horaria de la esfera. La predeterminada es Londres.", "Requiere datos del calendario lunar.", "Usa el micrófono o el visualizador musical.", "Usa la función de temporizador, fecha o puntuación del dispositivo.", "Para el modo de esfera de dígitos LCD.", "El protocolo 7 rechaza este identificador.", "Se reproduce a cada hora en punto", "Se reproduce cada cinco minutos", "Día (06:00–18:00) → noche", "Alarma configurada → sin alarma", "En espera del amanecer → del atardecer", "Fuerte → media → débil", "Despejado → nublado → lluvia → nieve → niebla. Cinco grupos de día y cinco de noche.", "Día lunar 1 → 30", "Niveles de sonido de menor a mayor", "AM → PM. Configura el modo de 12 horas.", "Con el límite de 30 fotogramas se usan grupos de cinco segundos. Para un grupo por segundo hacen falta 60.", "Se reproduce en el orden del archivo",
  ],
  "de-DE": [
    "Elemente und Bildmaterial", "Empfohlene Einzelbilder", "Bildreihenfolge", "Keine lokale Datei erforderlich.", "Verwendet die Uhr, Einstellungen oder das ausgewählte Bildmaterial.", "Benötigt Daten aus der zugehörigen App, dem Feed oder einer Nachricht.", "Benötigt Wetter- oder Umgebungsdaten auf dem Gerät.", "Verwendet die Zeitzone des Zifferblatts. Standard ist London.", "Benötigt Mondkalenderdaten.", "Verwendet das Mikrofon oder die Musikvisualisierung.", "Verwendet Timer-, Datums- oder Punktedaten des Geräts.", "Für den LCD-Ziffernmodus des Geräts vorgesehen.", "Protokoll 7 lehnt diese Element-ID ab.", "Wiedergabe zur vollen Stunde", "Wiedergabe alle fünf Minuten", "Tag (06:00–18:00) → Nacht", "Wecker gestellt → kein Wecker", "Warten auf Sonnenaufgang → Sonnenuntergang", "Stark → mittel → schwach", "Klar → bewölkt → Regen → Schnee → Nebel. Fünf Tagesgruppen, dann fünf Nachtgruppen.", "Mondkalendertag 1 → 30", "Tonpegel von niedrig bis hoch", "AM → PM. Am Gerät das 12-Stunden-Format wählen.", "Mit höchstens 30 Bildern sind Fünf-Sekunden-Gruppen möglich. Eine Gruppe pro Sekunde erfordert 60 Bilder.", "Wiedergabe in Dateireihenfolge",
  ],
  "it-IT": [
    "Uso e risorse dell’elemento", "Fotogrammi consigliati", "Ordine dei fotogrammi", "Non serve un file locale.", "Usa l’orologio, le impostazioni o la risorsa selezionata.", "Richiede dati dall’app, dal feed o dal messaggio associato.", "Richiede dati meteo o ambientali sul dispositivo.", "Usa il fuso orario del quadrante. Il predefinito è Londra.", "Richiede i dati del calendario lunare.", "Usa il microfono o il visualizzatore musicale.", "Usa il timer, la data o il punteggio del dispositivo.", "Per la modalità del quadrante a cifre LCD.", "Il protocollo 7 rifiuta questo ID.", "Riproduzione a ogni ora esatta", "Riproduzione ogni cinque minuti", "Giorno (06:00–18:00) → notte", "Sveglia impostata → nessuna sveglia", "Attesa dell’alba → del tramonto", "Forte → medio → debole", "Sereno → nuvoloso → pioggia → neve → nebbia. Cinque gruppi diurni, poi cinque notturni.", "Giorno lunare 1 → 30", "Livelli audio dal più basso al più alto", "AM → PM. Imposta il dispositivo su 12 ore.", "Il limite di 30 fotogrammi consente gruppi di cinque secondi. Per un gruppo al secondo servono 60 fotogrammi.", "Riproduzione nell’ordine del file",
  ],
  "pt-PT": [
    "Utilização e recursos do elemento", "Fotogramas recomendados", "Ordem dos fotogramas", "Não é necessário um ficheiro local.", "Usa o relógio, as definições ou o recurso selecionado.", "Requer dados da aplicação, do feed ou da mensagem associados.", "Requer dados meteorológicos ou ambientais no dispositivo.", "Usa o fuso horário do mostrador. O predefinido é Londres.", "Requer dados do calendário lunar.", "Usa o microfone ou o visualizador de música.", "Usa o temporizador, a data ou a pontuação do dispositivo.", "Para o modo de mostrador LCD numérico.", "O protocolo 7 rejeita este ID.", "Reproduz à hora certa", "Reproduz a cada cinco minutos", "Dia (06:00–18:00) → noite", "Alarme definido → sem alarme", "À espera do nascer → do pôr do sol", "Forte → médio → fraco", "Céu limpo → nublado → chuva → neve → nevoeiro. Cinco grupos diurnos e depois cinco noturnos.", "Dia lunar 1 → 30", "Níveis sonoros do mais baixo ao mais alto", "AM → PM. Configure o dispositivo para 12 horas.", "O limite de 30 fotogramas admite grupos de cinco segundos. Um grupo por segundo requer 60 fotogramas.", "Reproduz pela ordem do ficheiro",
  ],
  "th-TH": [
    "วิธีใช้และไฟล์ขององค์ประกอบ", "จำนวนเฟรมที่แนะนำ", "ลำดับเฟรม", "ไม่ต้องใช้ไฟล์ในเครื่อง", "ใช้เวลาจากอุปกรณ์ การตั้งค่า หรือรูปที่เลือก", "ต้องมีข้อมูลจากแอป ฟีด หรือข้อความที่เกี่ยวข้อง", "ต้องมีข้อมูลอากาศหรือสภาพแวดล้อมบนอุปกรณ์", "ใช้เขตเวลาของหน้าปัด ค่าเริ่มต้นคือลอนดอน", "ต้องมีข้อมูลปฏิทินจันทรคติ", "ใช้สัญญาณจากไมโครโฟนหรือการแสดงเสียงเพลง", "ใช้ตัวจับเวลา วันที่ หรือคะแนนบนอุปกรณ์", "ใช้กับโหมดหน้าปัดตัวเลข LCD", "โปรโตคอล 7 ไม่รับรหัสองค์ประกอบนี้", "เล่นทุกต้นชั่วโมง", "เล่นทุก 5 นาที", "กลางวัน (06:00–18:00) → กลางคืน", "ตั้งปลุก → ไม่ได้ตั้งปลุก", "รอพระอาทิตย์ขึ้น → รอพระอาทิตย์ตก", "แรง → ปานกลาง → อ่อน", "ฟ้าใส → เมฆมาก → ฝน → หิมะ → หมอก กลางวัน 5 กลุ่ม แล้วตามด้วยกลางคืน 5 กลุ่ม", "วันจันทรคติ 1 → 30", "เรียงระดับเสียงจากต่ำไปสูง", "ก่อนเที่ยง → หลังเที่ยง ตั้งอุปกรณ์เป็นระบบ 12 ชั่วโมง", "ขีดจำกัด 30 เฟรมรองรับกลุ่มละ 5 วินาที หากเปลี่ยนทุกวินาทีต้องใช้ 60 เฟรม", "เล่นตามลำดับในไฟล์",
  ],
  "vi-VN": [
    "Cách dùng và tệp của thành phần", "Số khung hình đề xuất", "Thứ tự khung hình", "Không cần tệp cục bộ.", "Dùng đồng hồ, cài đặt hoặc hình đã chọn.", "Cần dữ liệu từ ứng dụng, nguồn cấp hoặc tin nhắn tương ứng.", "Cần dữ liệu thời tiết hoặc môi trường trên thiết bị.", "Dùng múi giờ của mặt đồng hồ. Mặc định là Luân Đôn.", "Cần dữ liệu âm lịch trên thiết bị.", "Dùng tín hiệu micrô hoặc trình hiển thị nhạc.", "Dùng tính năng hẹn giờ, ngày tháng hoặc điểm số của thiết bị.", "Dành cho chế độ mặt đồng hồ chữ số LCD.", "Giao thức 7 từ chối mã thành phần này.", "Phát vào đầu mỗi giờ", "Phát mỗi 5 phút", "Ngày (06:00–18:00) → đêm", "Có báo thức → không có báo thức", "Chờ bình minh → chờ hoàng hôn", "Mạnh → vừa → yếu", "Quang đãng → nhiều mây → mưa → tuyết → sương mù. Năm nhóm ban ngày rồi đến năm nhóm ban đêm.", "Ngày âm lịch 1 → 30", "Mức âm thanh từ thấp đến cao", "SA → CH. Đặt thiết bị ở chế độ 12 giờ.", "Giới hạn 30 khung hình hỗ trợ nhóm 5 giây. Một nhóm mỗi giây cần 60 khung hình.", "Phát theo thứ tự trong tệp",
  ],
  "ru-RU": [
    "Использование элемента и файлов", "Рекомендуемое число кадров", "Порядок кадров", "Локальный файл не нужен.", "Использует часы, настройки или выбранный материал.", "Нужны данные связанного приложения, ленты или сообщения.", "Нужны данные о погоде или окружающей среде на устройстве.", "Использует часовой пояс циферблата. По умолчанию — Лондон.", "Нужны данные лунного календаря.", "Использует микрофон или визуализацию музыки.", "Использует таймер, дату или счёт на устройстве.", "Предназначен для режима цифрового ЖК-циферблата.", "Протокол 7 отклоняет этот код элемента.", "Воспроизведение в начале часа", "Воспроизведение каждые 5 минут", "День (06:00–18:00) → ночь", "Будильник включён → будильника нет", "До восхода → до заката", "Сильный → средний → слабый", "Ясно → облачно → дождь → снег → туман. Пять дневных групп, затем пять ночных.", "Лунный день 1 → 30", "Уровни звука от низкого до высокого", "AM → PM. Включите 12-часовой формат.", "При лимите в 30 кадров доступны группы по 5 секунд. Для группы на каждую секунду нужно 60 кадров.", "Воспроизведение в порядке кадров файла",
  ],
  "sv-SE": [
    "Användning och bildmaterial", "Rekommenderat antal bildrutor", "Bildrutornas ordning", "Ingen lokal fil behövs.", "Använder klockan, inställningarna eller den valda bilden.", "Kräver data från tillhörande app, flöde eller meddelande.", "Kräver väder- eller miljödata på enheten.", "Använder urtavlans tidszon. Standard är London.", "Kräver data från en månkalender.", "Använder mikrofonen eller musikvisualiseringen.", "Använder enhetens timer, datum eller poängfunktion.", "Avsett för enhetens LCD-sifferläge.", "Protokoll 7 avvisar det här element-ID:t.", "Spelas varje hel timme", "Spelas var femte minut", "Dag (06:00–18:00) → natt", "Alarm inställt → inget alarm", "Väntar på soluppgång → solnedgång", "Stark → medel → svag", "Klart → mulet → regn → snö → dimma. Fem daggrupper följda av fem nattgrupper.", "Månkalenderns dag 1 → 30", "Ljudnivåer från låg till hög", "AM → PM. Välj 12-timmarsformat på enheten.", "Gränsen på 30 rutor räcker för grupper om fem sekunder. En grupp per sekund kräver 60 rutor.", "Spelas i filens ordning",
  ],
  "uk-UA": [
    "Використання елемента та файлів", "Рекомендована кількість кадрів", "Порядок кадрів", "Локальний файл не потрібен.", "Використовує годинник, параметри або вибраний матеріал.", "Потрібні дані пов’язаної програми, стрічки або повідомлення.", "Потрібні дані погоди чи довкілля на пристрої.", "Використовує часовий пояс циферблата. Типово — Лондон.", "Потрібні дані місячного календаря.", "Використовує мікрофон або візуалізацію музики.", "Використовує таймер, дату або рахунок на пристрої.", "Для режиму цифрового LCD-циферблата.", "Протокол 7 відхиляє цей ідентифікатор.", "Відтворення на початку години", "Відтворення кожні 5 хвилин", "День (06:00–18:00) → ніч", "Будильник встановлено → будильника немає", "Очікування сходу → заходу сонця", "Сильний → середній → слабкий", "Ясно → хмарно → дощ → сніг → туман. П’ять денних груп, потім п’ять нічних.", "День місячного календаря 1 → 30", "Рівні звуку від найнижчого до найвищого", "AM → PM. Увімкніть 12-годинний формат.", "Ліміт 30 кадрів дозволяє п’ятисекундні групи. Для групи на кожну секунду потрібно 60 кадрів.", "Відтворення в порядку кадрів у файлі",
  ],
  "da-DK": [
    "Brug og billedmateriale", "Anbefalet antal billeder", "Billedrækkefølge", "Ingen lokal fil påkrævet.", "Bruger uret, indstillingerne eller det valgte materiale.", "Kræver data fra den tilknyttede app, feedet eller beskeden.", "Kræver vejr- eller miljødata på enheden.", "Bruger urskivens tidszone. Standard er London.", "Kræver data fra en månekalender.", "Bruger mikrofonen eller musikvisualiseringen.", "Bruger enhedens timer, dato eller pointfunktion.", "Til enhedens LCD-cifferfunktion.", "Protokol 7 afviser dette element-id.", "Afspilles hver hele time", "Afspilles hvert femte minut", "Dag (06:00–18:00) → nat", "Alarm indstillet → ingen alarm", "Venter på solopgang → solnedgang", "Stærk → middel → svag", "Klart → overskyet → regn → sne → tåge. Fem daggrupper, derefter fem natgrupper.", "Månekalenderens dag 1 → 30", "Lydniveau fra lavt til højt", "AM → PM. Vælg 12-timersformat på enheden.", "Grænsen på 30 billeder giver grupper på fem sekunder. Én gruppe pr. sekund kræver 60 billeder.", "Afspilles i filens rækkefølge",
  ],
  "tr-TR": [
    "Öğe kullanımı ve görseller", "Önerilen kare sayısı", "Kare sırası", "Yerel dosya gerekmez.", "Cihazın saatini, ayarlarını veya seçilen görseli kullanır.", "İlgili uygulamadan, beslemeden veya mesajdan veri gerekir.", "Cihazda hava durumu veya ortam verisi gerekir.", "Saat kadranının saat dilimini kullanır. Varsayılan Londra’dır.", "Ay takvimi verisi gerekir.", "Mikrofonu veya müzik görselleştiricisini kullanır.", "Cihazın zamanlayıcı, tarih veya skor özelliğini kullanır.", "LCD rakamlı saat kadranı modu içindir.", "Protokol 7 bu öğe kimliğini reddeder.", "Saat başında oynatılır", "Her 5 dakikada oynatılır", "Gündüz (06:00–18:00) → gece", "Alarm kurulu → alarm yok", "Gün doğumu bekleniyor → gün batımı", "Güçlü → orta → zayıf", "Açık → bulutlu → yağmur → kar → sis. Önce beş gündüz, sonra beş gece grubu.", "Ay takvimi günü 1 → 30", "Ses seviyesi düşükten yükseğe", "ÖÖ → ÖS. Cihazı 12 saat biçimine ayarlayın.", "30 kare sınırı 5 saniyelik gruplara izin verir. Saniye başına bir grup için 60 kare gerekir.", "Dosyadaki sıraya göre oynatılır",
  ],
  "id-ID": [
    "Penggunaan elemen dan aset", "Jumlah bingkai yang disarankan", "Urutan bingkai", "Tidak perlu berkas lokal.", "Menggunakan jam, pengaturan, atau aset yang dipilih.", "Memerlukan data dari aplikasi, umpan, atau pesan terkait.", "Memerlukan data cuaca atau lingkungan pada perangkat.", "Menggunakan zona waktu tampilan jam. Bawaannya London.", "Memerlukan data kalender lunar.", "Menggunakan mikrofon atau visualisator musik.", "Menggunakan fitur pengatur waktu, tanggal, atau skor pada perangkat.", "Untuk mode tampilan jam angka LCD.", "Protokol 7 menolak ID elemen ini.", "Diputar setiap awal jam", "Diputar setiap lima menit", "Siang (06.00–18.00) → malam", "Alarm diatur → tanpa alarm", "Menunggu matahari terbit → terbenam", "Kuat → sedang → lemah", "Cerah → berawan → hujan → salju → kabut. Lima kelompok siang, lalu lima kelompok malam.", "Hari kalender lunar 1 → 30", "Tingkat suara dari rendah ke tinggi", "AM → PM. Gunakan format 12 jam di perangkat.", "Batas 30 bingkai mendukung kelompok lima detik. Satu kelompok tiap detik memerlukan 60 bingkai.", "Diputar sesuai urutan dalam berkas",
  ],
};

const forecastCaution = {
  "zh-CN": "协议 7 测试机启用 #81 后显示服务重启。同类预报图像需验证固件后再使用。",
  "zh-TW": "協定 7 測試機啟用 #81 後顯示服務重新啟動。同類預報影像請先驗證韌體再使用。",
  "en-US": "The display service restarted when element #81 was applied on the protocol 7 test device. Verify the firmware before using these forecast images.",
  "ja-JP": "プロトコル 7 の試験機で #81 を適用すると表示サービスが再起動しました。この種の予報画像を使う前にファームウェアを確認してください。",
  "th-TH": "บริการแสดงผลเริ่มใหม่เมื่อใช้ #81 บนอุปกรณ์ทดสอบโปรโตคอล 7 ตรวจสอบเฟิร์มแวร์ก่อนใช้ภาพพยากรณ์กลุ่มนี้",
  "fr-FR": "Le service d’affichage a redémarré à l’application de l’élément #81 sur l’appareil de test en protocole 7. Vérifiez le micrologiciel avant d’utiliser ces images de prévision.",
  "it-IT": "Il servizio di visualizzazione si è riavviato applicando #81 sul dispositivo di prova con protocollo 7. Verifica il firmware prima di usare queste immagini di previsione.",
  "vi-VN": "Dịch vụ hiển thị đã khởi động lại khi áp dụng #81 trên thiết bị thử nghiệm giao thức 7. Hãy kiểm tra firmware trước khi dùng các hình dự báo này.",
  "es-ES": "El servicio de pantalla se reinició al aplicar #81 en el dispositivo de prueba con protocolo 7. Verifica el firmware antes de usar estas imágenes de pronóstico.",
  "de-DE": "Beim Anwenden von #81 startete der Anzeigedienst auf dem Testgerät mit Protokoll 7 neu. Prüfen Sie die Firmware, bevor Sie diese Vorhersagebilder verwenden.",
  "ru-RU": "Служба отображения перезапустилась при применении #81 на тестовом устройстве с протоколом 7. Проверьте прошивку перед использованием этих изображений прогноза.",
  "pt-PT": "O serviço de visualização reiniciou ao aplicar #81 no dispositivo de teste com protocolo 7. Verifique o firmware antes de usar estas imagens de previsão.",
  "ko-KR": "프로토콜 7 테스트 기기에서 #81 적용 시 표시 서비스가 재시작되었습니다. 이 예보 이미지를 사용하기 전에 펌웨어를 확인하세요.",
  "sv-SE": "Visningstjänsten startade om när #81 tillämpades på testenheten med protokoll 7. Kontrollera den fasta programvaran innan du använder prognosbilderna.",
  "uk-UA": "Служба відображення перезапустилася після застосування #81 на тестовому пристрої з протоколом 7. Перевірте прошивку перед використанням цих зображень прогнозу.",
  "da-DK": "Visningstjenesten genstartede, da #81 blev anvendt på testenheden med protokol 7. Kontrollér firmwaren, før du bruger prognosebillederne.",
  "tr-TR": "Protokol 7 test cihazında #81 uygulandığında ekran hizmeti yeniden başladı. Bu tahmin görsellerini kullanmadan önce donanım yazılımını doğrulayın.",
  "id-ID": "Layanan tampilan dimulai ulang saat #81 diterapkan pada perangkat uji protokol 7. Periksa firmware sebelum menggunakan gambar prakiraan ini.",
};
const forecastImageIds = new Set([81, 85, 89, 93, 163]);
const interruptedOnDevice = new Set([81, 85, 89, 118, 120, 122, 163]);
const interruptionWarning = {
  "zh-CN": "协议 7 真机测试中，应用此元素时设备服务中断。",
  "zh-TW": "協定 7 實機測試中，套用此元素時裝置服務中斷。",
  "en-US": "Applying this element interrupted the device service in protocol 7 hardware testing.",
  "ja-JP": "プロトコル 7 の実機試験で、この要素を適用するとデバイスのサービスが中断しました。",
  "th-TH": "การใช้องค์ประกอบนี้ทำให้บริการของอุปกรณ์หยุดชั่วคราวในการทดสอบโปรโตคอล 7 บนเครื่องจริง",
  "fr-FR": "L’application de cet élément a interrompu le service de l’appareil lors du test matériel en protocole 7.",
  "it-IT": "L’applicazione di questo elemento ha interrotto il servizio del dispositivo nel test con protocollo 7.",
  "vi-VN": "Việc áp dụng thành phần này đã làm gián đoạn dịch vụ trong thử nghiệm thiết bị giao thức 7.",
  "es-ES": "Al aplicar este elemento se interrumpió el servicio del dispositivo durante la prueba con protocolo 7.",
  "de-DE": "Beim Anwenden dieses Elements wurde der Gerätedienst im Hardwaretest mit Protokoll 7 unterbrochen.",
  "ru-RU": "Применение этого элемента прервало работу службы устройства при испытании протокола 7.",
  "pt-PT": "A aplicação deste elemento interrompeu o serviço do dispositivo no teste com o protocolo 7.",
  "ko-KR": "프로토콜 7 실기기 테스트에서 이 요소를 적용하자 기기 서비스가 중단되었습니다.",
  "sv-SE": "När elementet tillämpades avbröts enhetens tjänst i hårdvarutestet med protokoll 7.",
  "uk-UA": "Застосування цього елемента перервало роботу служби пристрою під час випробування протоколу 7.",
  "da-DK": "Anvendelse af elementet afbrød enhedens tjeneste under testen med protokol 7.",
  "tr-TR": "Bu öğeyi uygulamak, protokol 7 donanım testinde cihaz hizmetini kesintiye uğrattı.",
  "id-ID": "Penerapan elemen ini mengganggu layanan perangkat saat pengujian perangkat keras protokol 7.",
};

const assetText = {
  "zh-CN": ["选择 JPG 或 GIF 后，工具会转成设备用的 JPEG 帧。", "已转码 {n} 帧"],
  "zh-TW": ["選擇 JPG 或 GIF 後，工具會轉成裝置使用的 JPEG 影格。", "已轉換 {n} 影格"],
  "en-US": ["Choose a JPG or GIF. The editor converts it to JPEG frames for the device.", "{n} converted frames"],
  "ja-JP": ["JPG または GIF を選ぶと、デバイス用の JPEG フレームに変換します。", "{n} フレーム変換済み"],
  "th-TH": ["เลือก JPG หรือ GIF เครื่องมือจะแปลงเป็นเฟรม JPEG สำหรับอุปกรณ์", "แปลงแล้ว {n} เฟรม"],
  "fr-FR": ["Choisissez un JPG ou un GIF. L’éditeur le convertit en images JPEG pour l’appareil.", "{n} images converties"],
  "it-IT": ["Scegli un JPG o un GIF. L’editor lo converte in fotogrammi JPEG per il dispositivo.", "{n} fotogrammi convertiti"],
  "vi-VN": ["Chọn JPG hoặc GIF. Trình chỉnh sửa sẽ chuyển thành các khung JPEG cho thiết bị.", "Đã chuyển {n} khung hình"],
  "es-ES": ["Elige un JPG o GIF. El editor lo convierte en fotogramas JPEG para el dispositivo.", "{n} fotogramas convertidos"],
  "de-DE": ["Wählen Sie JPG oder GIF. Der Editor wandelt die Datei in JPEG-Bilder für das Gerät um.", "{n} Bilder konvertiert"],
  "ru-RU": ["Выберите JPG или GIF. Редактор преобразует файл в JPEG-кадры для устройства.", "Преобразовано кадров: {n}"],
  "pt-PT": ["Escolha um JPG ou GIF. O editor converte-o em fotogramas JPEG para o dispositivo.", "{n} fotogramas convertidos"],
  "ko-KR": ["JPG 또는 GIF를 선택하면 편집기가 기기용 JPEG 프레임으로 변환합니다.", "{n}프레임 변환 완료"],
  "sv-SE": ["Välj JPG eller GIF. Redigeraren omvandlar filen till JPEG-rutor för enheten.", "{n} bildrutor omvandlade"],
  "uk-UA": ["Виберіть JPG або GIF. Редактор перетворить файл на JPEG-кадри для пристрою.", "Перетворено кадрів: {n}"],
  "da-DK": ["Vælg JPG eller GIF. Editorens konvertering giver JPEG-billeder til enheden.", "{n} billeder konverteret"],
  "tr-TR": ["JPG veya GIF seçin. Düzenleyici, dosyayı cihaz için JPEG karelerine dönüştürür.", "{n} kare dönüştürüldü"],
  "id-ID": ["Pilih JPG atau GIF. Editor mengubahnya menjadi bingkai JPEG untuk perangkat.", "{n} bingkai dikonversi"],
};
const frameMismatchText = {
  "zh-CN": "当前帧数与该元素的帧顺序不匹配。请按建议帧数准备素材。",
  "zh-TW": "目前影格數與此元素的影格順序不符。請按建議影格數準備素材。",
  "en-US": "This frame count does not match the element’s frame order. Follow the recommended frame count.",
  "ja-JP": "現在のフレーム数は、この要素の並びに合いません。推奨フレーム数に従ってください。",
  "th-TH": "จำนวนเฟรมปัจจุบันไม่ตรงกับลำดับเฟรมขององค์ประกอบนี้ ให้ใช้จำนวนเฟรมที่แนะนำ",
  "fr-FR": "Ce nombre d’images ne correspond pas à l’ordre prévu pour cet élément. Suivez le nombre recommandé.",
  "it-IT": "Il numero di fotogrammi non corrisponde all’ordine previsto per l’elemento. Segui il numero consigliato.",
  "vi-VN": "Số khung hình hiện tại không khớp thứ tự của thành phần. Hãy dùng số khung hình đề xuất.",
  "es-ES": "La cantidad de fotogramas no coincide con el orden del elemento. Usa la cantidad recomendada.",
  "de-DE": "Die Bildanzahl passt nicht zur Reihenfolge dieses Elements. Verwenden Sie die empfohlene Anzahl.",
  "ru-RU": "Число кадров не соответствует порядку для этого элемента. Используйте рекомендуемое число кадров.",
  "pt-PT": "O número de fotogramas não corresponde à ordem do elemento. Use o número recomendado.",
  "ko-KR": "현재 프레임 수가 이 요소의 프레임 순서와 맞지 않습니다. 권장 프레임 수를 사용하세요.",
  "sv-SE": "Antalet bildrutor passar inte elementets ordning. Använd det rekommenderade antalet.",
  "uk-UA": "Кількість кадрів не відповідає порядку для цього елемента. Використайте рекомендовану кількість.",
  "da-DK": "Antallet af billeder passer ikke til elementets rækkefølge. Brug det anbefalede antal.",
  "tr-TR": "Kare sayısı bu öğenin kare sırasına uymuyor. Önerilen kare sayısını kullanın.",
  "id-ID": "Jumlah bingkai tidak sesuai dengan urutan bingkai elemen. Gunakan jumlah yang disarankan.",
};

function frameCountMatches(id, rule, frameCount) {
  if (!rule || !frameCount) return true;
  if (fixedFrameIds.has(id)) return frameCount === rule.exampleFrames;
  if (rule.order === "temperature") return temperatureFrameCounts.includes(frameCount);
  const groups = frameGroupCounts[rule.order] ?? 1;
  return frameCount % groups === 0;
}

function frameOrder(order, locale, labels) {
  const weekdays = () => {
    const format = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    return Array.from({ length: 7 }, (_, index) => format.format(Date.UTC(2026, 0, 4 + index))).join(" → ");
  };
  switch (order) {
    case "weather": return labels.weatherStates;
    case "hours": return "0 (= 12) → 1 → … → 11";
    case "minutes": return "00 → 05 → … → 55 min";
    case "seconds": return "00 → 05 → … → 55 s";
    case "digits": return "0 → 1 → … → 9";
    case "weekdays": return weekdays();
    case "months": return "01 → 02 → … → 12";
    case "units": return "°C → °F";
    case "temperature": return "−35 °C → <70 °C";
    case "moon": return "🌑 → 🌒 → 🌓 → 🌔 → 🌕 → 🌖 → 🌗 → 🌘";
    case "playback": return labels.sequence;
    default: return labels[order] ?? "";
  }
}

export function elementUsage(id, group, locale, frameCount = 0) {
  const labels = Object.fromEntries(keys.map((key, index) => [key, (text[locale] ?? text["en-US"])[index]]));
  const source = elementUsageSource(id, group);
  const image = elementImageRules.get(id);
  const [importHint, converted] = assetText[locale] ?? assetText["en-US"];
  return {
    title: labels.title,
    source: labels[source],
    file: image || source === "rejected" ? "" : labels.noFile,
    framesLabel: labels.frames,
    frames: image?.frames ?? "",
    orderLabel: labels.order,
    order: image ? frameOrder(image.order, locale, labels) : "",
    importHint: image ? importHint : "",
    converted: image && frameCount ? converted.replace("{n}", new Intl.NumberFormat(locale).format(frameCount)) : "",
    frameWarning: frameCountMatches(id, image, frameCount) ? "" : frameMismatchText[locale] ?? frameMismatchText["en-US"],
    note: interruptedOnDevice.has(id) ? interruptionWarning[locale] ?? interruptionWarning["en-US"]
      : forecastImageIds.has(id) ? forecastCaution[locale] ?? forecastCaution["en-US"]
      : image?.order === "seconds" ? labels.secondsLimit : "",
  };
}
