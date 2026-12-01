// talent（藝人經紀事務所）的事業規格：開辦費、資產（練習室、錄音室）、報酬倍率、事件。每日收支在 talentRules.ts 的 talentDay（深度模擬呼叫）。
// 註冊時 registerSpec 會把開辦費與資產單價放大（×scale），資產上限 ×capMult；規則表自己的金額已經 vScale。
import { calendarDay } from "../calendar";
import type { GCtx, GState, VentureSpec } from "../ventureKit";
import { SPECIALTY_NAME, TALENT, type Specialty, areasOf, artistsOf, talentOf, roomsOf, studiosOf } from "./talentRules";

/** 事件只在事務所有這些領域的藝人時才出現 */
const has = (...areas: Specialty[]) => (_c: GCtx, v?: GState): boolean => !!v && artistsOf(v).some((x) => areas.includes(x.area));

export const TALENT_SPEC: VentureSpec = {
  kind: "talent",
  name: "藝人經紀事務所",
  icon: "🎤",
  blurb: "簽下歌手、聲優、偶像、樂團、搞笑藝人、模特兒、舞台劇演員或主持人，用課程把素質養成實力，排檔接現場、錄音與通告賺錢。人氣、體力、士氣、忠誠四個數值要一起顧：衝太兇會倒下、士氣低會被挖角。先選一個專攻領域，之後才有第二專攻。",
  cost: TALENT.openCost,
  minLevel: TALENT.minLevel,
  assets: [
    { id: "rehearsal", name: "練習室", icon: "🪞", unit: "間", cost: 5_000_000, refund: 0.3, max: (l) => Math.max(1, Math.min(3, l - 5)), hint: "同時最多 2 位藝人上課；每間讓事務所多收 2 位藝人（基本 3 位）" },
    { id: "studio", name: "錄音室", icon: "🎙️", unit: "間", cost: 10_000_000, refund: 0.3, max: (l) => Math.max(1, Math.min(2, l - 5)), hint: "專輯、主題曲、配音都要用；每間同時 3 個錄音案，也讓成品品質小幅加成" },
  ],
  prices: [{ id: "fee", label: "通告報酬倍率", hint: `客戶接受的行情；×1 左右最穩，過了 1 客戶開始砍案子，×${TALENT.feeCap} 以上沒有增益` }],
  lines: [
    { id: "singer", name: "歌手" },
    { id: "voice", name: "聲優" },
    { id: "idol", name: "偶像" },
    { id: "band", name: "樂團" },
    { id: "comedian", name: "搞笑藝人" },
    { id: "model", name: "模特兒" },
    { id: "stage", name: "舞台劇演員" },
    { id: "host", name: "主持人" },
  ],
  metrics: [
    { id: "roster", label: "所屬藝人", fmt: "int" },
    { id: "pop", label: "平均人氣", fmt: "dec1" },
    { id: "stamina", label: "平均體力", fmt: "dec1" },
    { id: "morale", label: "平均士氣", fmt: "dec1" },
    { id: "busy", label: "接案率", fmt: "pct" },
    { id: "payroll", label: "藝人底薪（日）", fmt: "yen" },
    { id: "fans", label: "粉絲數", fmt: "int" },
    { id: "royalty", label: "周邊授權金（日）", fmt: "yen" },
    { id: "gigs", label: "累計完成案件", fmt: "int" },
  ],
  eventPct: 6,
  events: [
    {
      id: "scandal", icon: "📰", title: "週刊爆出藝人的緋聞", text: "記者在事務所門口守了三天，明天就要見報。", defaultOption: "silence",
      options: [
        { id: "press", label: "先開記者會說明", hint: "花 0.8 天成本，風波很快過去", costDays: 0.8 },
        { id: "silence", label: "保持沉默", hint: "不花錢，但 40% 機率贊助商撤案、接下來 5 天營收 75 折", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.75, days: 5 } },
      ],
    },
    {
      id: "viral", icon: "🔥", title: "旗下作品在網路上爆紅", text: "短影音帶起一波話題，問案子的電話停不下來。", defaultOption: "ride",
      options: [
        { id: "ride", label: "趁勢加開宣傳", hint: "花 0.5 天成本，85% 機率接下來 4 天營收 +25%", costDays: 0.5, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "calm", label: "維持原本節奏", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "poach", icon: "💼", title: "他社想挖角你的人氣藝人", text: "對方開出的條件讓經紀人很不安。", defaultOption: "ignore",
      options: [
        { id: "raise", label: "加薪留人", hint: "花 0.6 天成本", costDays: 0.6 },
        { id: "ignore", label: "相信交情", hint: "不花錢，但 35% 機率談判破局、接下來 4 天營收 8 折", costDays: 0, risk: { p: 0.35, effect: "slump", value: 0.8, days: 4 } },
      ],
    },
    {
      id: "voice", icon: "🤒", title: "主力藝人聲音嘶啞", text: "醫生說再硬撐下去可能傷到聲帶。", defaultOption: "push", when: has("singer", "voice", "idol", "band", "host"),
      options: [
        { id: "rest", label: "全部通告往後延", hint: "花 0.7 天成本", costDays: 0.7 },
        { id: "push", label: "吃藥硬撐", hint: "不花錢，但 45% 機率狀況惡化、接下來 5 天營收 7 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.7, days: 5 } },
      ],
    },
    {
      id: "festival", icon: "🎪", title: "音樂祭主辦方臨時邀約", text: "有團體臨時退出，主辦方問你們能不能補位。", defaultOption: "take", when: has("singer", "idol", "band"),
      options: [
        { id: "take", label: "接下補位", hint: "花 0.4 天成本，90% 機率接下來 3 天營收 +20%", costDays: 0.4, risk: { p: 0.9, effect: "boost", value: 1.2, days: 3 } },
        { id: "pass", label: "婉拒", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    // 搞笑藝人
    {
      id: "cbflop", icon: "🥶", title: "段子在電視上冷場、被網友截圖嘲笑", text: "昨晚的橋段被剪成迷因，留言兩極。", defaultOption: "laugh", when: has("comedian"),
      options: [
        { id: "laugh", label: "自己下場自嘲", hint: "花 0.4 天成本，80% 機率反而加分、接下來 3 天營收 +15%", costDays: 0.4, risk: { p: 0.8, effect: "boost", value: 1.15, days: 3 } },
        { id: "ignore", label: "裝沒看到", hint: "不花錢，但 35% 機率話題發酵、接下來 4 天營收 85 折", costDays: 0, risk: { p: 0.35, effect: "slump", value: 0.85, days: 4 } },
      ],
    },
    {
      id: "cbcatch", icon: "🗣️", title: "口頭禪爆紅、全國小孩都在學", text: "電視台問能不能做成周邊與限定單元。", defaultOption: "ride",
      when: has("comedian"),
      options: [
        { id: "ride", label: "快速接下所有邀約", hint: "花 0.6 天成本，85% 機率接下來 5 天營收 +25%", costDays: 0.6, risk: { p: 0.85, effect: "boost", value: 1.25, days: 5 } },
        { id: "keep", label: "只挑兩個好案子", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    // 模特兒
    {
      id: "mdpull", icon: "🗞️", title: "品牌臨時撤掉封面", text: "雜誌換了主題，之前談好的專題整個取消。", defaultOption: "accept",
      when: has("model"),
      options: [
        { id: "negotiate", label: "談違約補償", hint: "花 0.5 天成本，75% 機率拿到補償、接下來 3 天營收 +15%", costDays: 0.5, risk: { p: 0.75, effect: "boost", value: 1.15, days: 3 } },
        { id: "accept", label: "默默吞下", hint: "不花錢，但 40% 機率贊助商也跟著離開、接下來 4 天營收 85 折", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.85, days: 4 } },
      ],
    },
    {
      id: "mdsns", icon: "📱", title: "一張街拍照在社群爆紅", text: "追蹤人數一夜翻倍，品牌紛紛來問檔期。", defaultOption: "ride",
      when: has("model"),
      options: [
        { id: "ride", label: "開放更多合作", hint: "花 0.5 天成本，85% 機率接下來 4 天營收 +25%", costDays: 0.5, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "keep", label: "維持高端路線", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    // 舞台劇演員
    {
      id: "stinjury", icon: "🩹", title: "主演在排練時扭傷腳踝", text: "再兩週就是首演，劇團問你要不要換人。", defaultOption: "push",
      when: has("stage"),
      options: [
        { id: "understudy", label: "安排替補、讓他養傷", hint: "花 0.7 天成本", costDays: 0.7 },
        { id: "push", label: "打針硬上", hint: "不花錢，但 45% 機率傷勢惡化、接下來 5 天營收 7 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.7, days: 5 } },
      ],
    },
    {
      id: "stfull", icon: "🎟️", title: "公演票房暴漲、加場呼聲很高", text: "劇場問能不能加演兩場。", defaultOption: "extra",
      when: has("stage"),
      options: [
        { id: "extra", label: "同意加演", hint: "花 0.4 天成本，85% 機率接下來 4 天營收 +25%", costDays: 0.4, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "rest", label: "維持原定場次", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    // 主持人
    {
      id: "hsslip", icon: "🎙️", title: "直播中講錯話、被觀眾投訴", text: "電視台要求書面說明。", defaultOption: "apologize",
      when: has("host"),
      options: [
        { id: "apologize", label: "立刻公開道歉", hint: "花 0.5 天成本，風波很快過去", costDays: 0.5 },
        { id: "wait", label: "等熱度過去", hint: "不花錢，但 40% 機率贊助商撤案、接下來 5 天營收 75 折", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.75, days: 5 } },
      ],
    },
    {
      id: "hsoffer", icon: "📡", title: "電視台指名你的主持人接新節目", text: "黃金時段的帶狀節目，檔期很緊。", defaultOption: "take",
      when: has("host"),
      options: [
        { id: "take", label: "接下新節目", hint: "花 0.6 天成本，85% 機率接下來 5 天營收 +20%", costDays: 0.6, risk: { p: 0.85, effect: "boost", value: 1.2, days: 5 } },
        { id: "pass", label: "婉拒、保留檔期", hint: "不花錢，不變", costDays: 0 },
      ],
    },
  ],
  activeLines: (v) => {
    const t = talentOf(v);
    return areasOf(t).filter((x) => artistsOf(v).some((a) => a.area === x));
  },
  /** 純函式的固定開銷估算；真正的每日收支由深度模擬（talentDay）算，這裡營收為 0 */
  day: (v, c) => ({
    day: c.day,
    revenue: 0,
    cost: TALENT.fixedDay + roomsOf(v) * TALENT.roomDay + studiosOf(v) * TALENT.studioDay,
    m: {},
  }),
  season: (day) =>
    ({
      1: "新番季：動畫配音開案",
      2: "冬季賽事：主持人轉播開案",
      3: "時裝週：模特兒最忙",
      4: "新年度・新番季：動畫配音開案；舞台劇公演季開始",
      5: "舞台劇公演季",
      7: "夏祭季＋新番季：音樂祭、動畫；夏季賽事轉播",
      8: "夏祭季：音樂祭最旺；夏季賽事轉播",
      9: "時裝週：模特兒最忙；舞台劇公演季",
      10: "新番季：動畫配音開案；舞台劇公演季",
      11: "秋季賽事轉播；舞台劇公演季",
      12: "年末音樂祭、年度漫才大賽：歌手與搞笑藝人最忙",
    } as Record<number, string>)[calendarDay(day).m] ?? "平常月份",
  tips: [
    `選專攻：${SPECIALTY_NAME.singer}靠現場與專輯、體力吃重；${SPECIALTY_NAME.voice}案子偏長、要錄音室，穩定但起步慢。`,
    "素質（pot）是實力的上限，徵選時看得到；課程只能把實力養到素質為止。",
    "體力低於 8 就會倒下、案子中斷；連續衝刺會拉低士氣，士氣低、忠誠就掉，忠誠 30 以下會被挖角。",
    "開啟「自動排檔」：閒置的藝人自動接最划算的案子、體力低自動休養，適合離線時間長的玩家；但課程與徵選要自己安排。",
    "合約 360 天，到期不續就離開；續約要談判（出價高、忠誠與士氣高比較容易），費用約簽約金的 8 成。",
    "他社會寄挖角邀約（人氣 35 以上、忠誠低更容易）：3 天內花慰留金留人；忠誠 75 以上的藝人自己會拒絕。",
    `畢業：人氣 ${TALENT.gradPop}、完成 ${TALENT.gradDone} 案以上的藝人可以風光畢業，畢業生越多，徵選越便宜、候選人越好。`,
    "八個領域各有節奏：搞笑與主持體力負擔輕、案子偏長；模特兒靠時裝週與廣告；舞台劇吃實力、演技課效果最好；歌手與樂團最累但音樂祭報酬高。事件只在你有對應領域的藝人時才出現。",
    `偶像與樂團可以組團（商場 Lv${TALENT.groupMinLevel}、${TALENT.groupMin}–${TALENT.groupMax} 人）：團體案子全員同時開案、報酬吃默契與編成平衡（偶像要有中心位、樂團要有主唱與鼓手）；團體有默契後可簽周邊授權，商場有夾娃娃機或動漫周邊店還有加成。`,
    `商場 Lv${TALENT.secondMinLevel} 起可以開第二專攻槽；兩個領域都有藝人時，沒專攻的那邊單價打 94 折、再收 2.5% 管理費，專精度也會分散。`,
  ],
};
