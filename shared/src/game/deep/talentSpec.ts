// talent（藝人經紀事務所）的事業規格：開辦費、資產（練習室、錄音室）、報酬倍率、事件。每日收支在 talentRules.ts 的 talentDay（深度模擬呼叫）。
// 註冊時 registerSpec 會把開辦費與資產單價放大（×scale），資產上限 ×capMult；規則表自己的金額已經 vScale。
import { calendarDay } from "../calendar";
import type { VentureSpec } from "../ventureKit";
import { SPECIALTY_NAME, TALENT, artistsOf, talentOf, roomsOf, studiosOf } from "./talentRules";

export const TALENT_SPEC: VentureSpec = {
  kind: "talent",
  name: "藝人經紀事務所",
  icon: "🎤",
  blurb: "簽下歌手或聲優，用課程把素質養成實力，排檔接現場、錄音與通告賺錢。人氣、體力、士氣、忠誠四個數值要一起顧：衝太兇會倒下、士氣低會被挖角。先選一個專攻領域，之後才有第二專攻。",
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
  ],
  metrics: [
    { id: "roster", label: "所屬藝人", fmt: "int" },
    { id: "pop", label: "平均人氣", fmt: "dec1" },
    { id: "stamina", label: "平均體力", fmt: "dec1" },
    { id: "morale", label: "平均士氣", fmt: "dec1" },
    { id: "busy", label: "接案率", fmt: "pct" },
    { id: "payroll", label: "藝人底薪（日）", fmt: "yen" },
    { id: "fans", label: "粉絲數", fmt: "int" },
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
      id: "voice", icon: "🤒", title: "主力藝人聲音嘶啞", text: "醫生說再硬撐下去可能傷到聲帶。", defaultOption: "push",
      options: [
        { id: "rest", label: "全部通告往後延", hint: "花 0.7 天成本", costDays: 0.7 },
        { id: "push", label: "吃藥硬撐", hint: "不花錢，但 45% 機率狀況惡化、接下來 5 天營收 7 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.7, days: 5 } },
      ],
    },
    {
      id: "festival", icon: "🎪", title: "音樂祭主辦方臨時邀約", text: "有團體臨時退出，主辦方問你們能不能補位。", defaultOption: "take",
      options: [
        { id: "take", label: "接下補位", hint: "花 0.4 天成本，90% 機率接下來 3 天營收 +20%", costDays: 0.4, risk: { p: 0.9, effect: "boost", value: 1.2, days: 3 } },
        { id: "pass", label: "婉拒", hint: "不花錢，不變", costDays: 0 },
      ],
    },
  ],
  activeLines: (v) => {
    const a = talentOf(v).area;
    return a && artistsOf(v).length > 0 ? [a] : [];
  },
  /** 純函式的固定開銷估算；真正的每日收支由深度模擬（talentDay）算，這裡營收為 0 */
  day: (v, c) => ({
    day: c.day,
    revenue: 0,
    cost: TALENT.fixedDay + roomsOf(v) * TALENT.roomDay + studiosOf(v) * TALENT.studioDay,
    m: {},
  }),
  season: (day) =>
    ({ 1: "新番季：動畫配音開案", 4: "新年度・新番季：動畫配音開案", 7: "夏祭季＋新番季：音樂祭、動畫", 8: "夏祭季：音樂祭最旺", 10: "新番季：動畫配音開案", 12: "年末音樂祭：歌手最忙" } as Record<number, string>)[calendarDay(day).m] ?? "平常月份",
  tips: [
    `選專攻：${SPECIALTY_NAME.singer}靠現場與專輯、體力吃重；${SPECIALTY_NAME.voice}案子偏長、要錄音室，穩定但起步慢。`,
    "素質（pot）是實力的上限，徵選時看得到；課程只能把實力養到素質為止。",
    "體力低於 8 就會倒下、案子中斷；連續衝刺會拉低士氣，士氣低、忠誠就掉，忠誠 30 以下會被挖角。",
    "開啟「自動排檔」：閒置的藝人自動接最划算的案子、體力低自動休養，適合離線時間長的玩家；但課程與徵選要自己安排。",
    "合約 360 天，到期不續就離開；續約費是簽約金的 8 成。",
  ],
};
