// pharma（藥妝・醫療）的事業規格：開辦費、資產（藥妝店、診所、配送倉）、零售價倍率、事件。每日收支在 pharmaRules.ts 的 pharmaDay（深度模擬呼叫）。
// 註冊時 registerSpec 會把開辦費與資產單價放大（×scale），資產上限 ×capMult；規則表自己的金額已經 vScale。
import { calendarDay } from "../calendar";
import type { GCtx, GState, VentureSpec } from "../ventureKit";
import { PH, clinicsOf, depotsOf, fluIndex, labsOf, licenseOk, pharmaOf, pollenIndex, storesOf } from "./pharmaRules";
import { RND } from "./pharmaRnd";

const zoneOf = (v?: GState): string | undefined => (v ? pharmaOf(v).zone : undefined);

export const PHARMA_SPEC: VentureSpec = {
  kind: "pharma",
  name: "藥妝・醫療",
  icon: "💊",
  blurb:
    "開連鎖藥妝店賣感冒藥、花粉症藥、化粧品與日用品，再申請開診所看診、把處方帶回自己的藥局。流感與花粉看當地氣候區各自發生，但你只看得到「已經發生」的：備貨天數、價格、會員點數和醫師人數要自己抓。缺貨與看不完的病人都會傷口碑，囤太多又會過期。",
  cost: PH.openCost,
  minLevel: PH.minLevel,
  assets: [
    { id: "store", name: "藥妝店", icon: "🏪", unit: "間", cost: PH.assetCost.store, refund: 0.3, max: (l) => Math.max(1, Math.min(4, l - 3)), hint: "每間有四個品類的貨架；開越多，商圈越被稀釋（第 n 間的需求 −3%×(n−1)）" },
    { id: "clinic", name: "診所", icon: "🩺", unit: "間", cost: PH.assetCost.clinic, refund: 0.3, max: (l) => Math.max(1, Math.min(3, l - 4)), hint: "要先通過診所開設申報才能開；每間附 1 位醫師，一天最多看 36 位病人；處方會帶回自己的藥妝店" },
    { id: "depot", name: "配送倉", icon: "📦", unit: "座", cost: PH.assetCost.depot, refund: 0.3, max: (l) => Math.max(1, Math.min(2, l - 4)), hint: "集中採購讓進貨成本 −3%、貨架容量 +50%、耗損少一些（最多算 2 座）；店多了才划算" },
    { id: "lab", name: "研究所", icon: "🧪", unit: "間", cost: RND.assetCost, refund: 0.3, max: () => 1, hint: "每間研究所能同時進行 1 條研發（最多 3 條）；研發失敗的成本全沉沒，退不回來" },
  ],
  prices: [{ id: "retail", label: "藥妝零售價倍率", hint: "×1 左右最穩；調高一點每單賺更多但客人會變少，調低會多賣一些。診所的診療報酬是固定的（診療報酬點數表）" }],
  lines: [
    { id: "drug", name: "藥妝零售" },
    { id: "clinic", name: "診所" },
    { id: "rnd", name: "製藥研發" },
  ],
  metrics: [
    { id: "stores", label: "藥妝店", fmt: "int" },
    { id: "clinics", label: "診所", fmt: "int" },
    { id: "flu", label: "流感指數（當日）", fmt: "x2" },
    { id: "pollen", label: "花粉指數（當日）", fmt: "x2" },
    { id: "fill", label: "滿足率", fmt: "pct" },
    { id: "patients", label: "看診人數", fmt: "int" },
    { id: "turned", label: "被擋掉的病人", fmt: "int" },
    { id: "rep", label: "口碑", fmt: "int" },
    { id: "lostYen", label: "缺貨損失（日）", fmt: "yen" },
    { id: "spoil", label: "過期耗損（日）", fmt: "yen" },
    { id: "stockYen", label: "庫存成本價值", fmt: "yen" },
    { id: "rndRev", label: "自家產品營收（日）", fmt: "yen" },
    { id: "products", label: "上市產品", fmt: "int" },
    { id: "pipes", label: "進行中的研發", fmt: "int" },
  ],
  eventPct: 6,
  events: [
    {
      id: "flu_wave", icon: "🤧", title: "流感在當地擴散，藥局被問爆", text: "診所的候診區坐滿了人，隔壁藥局的退燒藥已經賣光。（流感是前幾天已經開始的，現在才傳到你這裡）", defaultOption: "normal",
      when: (c: GCtx, v?: GState) => fluIndex(c.day - 1, zoneOf(v)) >= 1.9,
      options: [
        { id: "rush", label: "緊急追加進貨，延長營業", hint: "花 0.8 天成本，85% 機率接下來 4 天營收 +25%", costDays: 0.8, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "normal", label: "照原本的節奏", hint: "不花錢，但 40% 機率客人被別家搶走、接下來 3 天營收 9 折", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.9, days: 3 } },
      ],
    },
    {
      id: "pollen_alert", icon: "🌼", title: "花粉大量飛散警報", text: "氣象台發布花粉飛散警報，口罩、眼藥水和過敏藥在店門口排成長龍。", defaultOption: "plain",
      when: (c: GCtx, v?: GState) => pollenIndex(c.day - 1, zoneOf(v)) >= 0.75,
      options: [
        { id: "display", label: "把過敏專區搬到入口", hint: "花 0.5 天成本，85% 機率接下來 4 天營收 +20%", costDays: 0.5, risk: { p: 0.85, effect: "boost", value: 1.2, days: 4 } },
        { id: "plain", label: "維持原本陳列", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "inspect", icon: "📋", title: "保健所突擊檢查", text: "藥機法的例行檢查：藥劑師在不在、第一類藥有沒有鎖櫃、有沒有賣過期品。", defaultOption: "careless",
      when: (_c: GCtx, v?: GState) => !!v && storesOf(v) > 0,
      options: [
        { id: "comply", label: "整頓並補齊文件", hint: "花 0.5 天成本，安全過關", costDays: 0.5 },
        { id: "careless", label: "照常營業，應付一下", hint: "不花錢，但 45% 機率被限期改善、接下來 4 天營收 8 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.8, days: 4 } },
      ],
    },
    {
      id: "shortage", icon: "📦", title: "常用感冒藥全國缺貨", text: "製造商的工廠停工，批發商說這個月只能配給三成。", defaultOption: "wait",
      when: (_c: GCtx, v?: GState) => !!v && storesOf(v) > 0,
      options: [
        { id: "source", label: "向別的批發商加價調貨", hint: "花 0.7 天成本", costDays: 0.7 },
        { id: "wait", label: "等配給", hint: "不花錢，但 50% 機率貨架空一陣子、接下來 4 天營收 85 折", costDays: 0, risk: { p: 0.5, effect: "slump", value: 0.85, days: 4 } },
      ],
    },
    {
      id: "viral_cosme", icon: "💄", title: "店裡的保養品在社群爆紅", text: "網紅的短影音一夜之間把一款乳液推上排行榜。", defaultOption: "ride",
      when: (_c: GCtx, v?: GState) => !!v && storesOf(v) > 0,
      options: [
        { id: "ride", label: "趁勢做限量陳列", hint: "花 0.4 天成本，85% 機率接下來 4 天營收 +25%", costDays: 0.4, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "calm", label: "不特別處理", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "adverse", icon: "⚠️", title: "自家藥品出現副作用通報", text: "有醫師通報服用後出現異常，真的是藥的問題嗎？還要再確認，但記者已經在問。", defaultOption: "watch",
      when: (_c: GCtx, v?: GState) => !!v && (pharmaOf(v).rnd?.products.length ?? 0) > 0,
      options: [
        { id: "voluntary", label: "主動暫停出貨並說明", hint: "花 1 天成本，口碑保住", costDays: 1 },
        { id: "watch", label: "先觀察、不回應", hint: "不花錢，但 45% 機率擴大成輿論風波、接下來 5 天營收 8 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.8, days: 5 } },
      ],
    },
    {
      id: "online_rx", icon: "🛒", title: "網路藥局打折搶客", text: "大型電商開始賣一般用藥，日用品價格比你低一成。", defaultOption: "hold",
      when: (_c: GCtx, v?: GState) => !!v && storesOf(v) > 0,
      options: [
        { id: "match", label: "會員日促銷跟進", hint: "花 0.5 天成本，客人留下", costDays: 0.5 },
        { id: "hold", label: "不打價格戰", hint: "不花錢，但 35% 機率客人流失、接下來 5 天營收 9 折", costDays: 0, risk: { p: 0.35, effect: "slump", value: 0.9, days: 5 } },
      ],
    },
  ],
  activeLines: (v) => {
    const d = pharmaOf(v);
    return [storesOf(v) > 0 ? "drug" : "", clinicsOf(v) > 0 && licenseOk(d) ? "clinic" : "", (d.rnd?.products.length ?? 0) > 0 ? "rnd" : ""].filter(Boolean);
  },
  /** 純函式的固定開銷估算；真正的每日收支由深度模擬（pharmaDay）算，這裡營收為 0 */
  day: (v, c) => ({
    day: c.day,
    revenue: 0,
    cost: storesOf(v) + clinicsOf(v) + depotsOf(v) + labsOf(v) > 0 ? PH.fixedDay + storesOf(v) * PH.storeDay + clinicsOf(v) * PH.clinicDay + depotsOf(v) * PH.depotDay + labsOf(v) * RND.labDay : 0,
    m: {},
  }),
  fx: (v) => {
    const d = pharmaOf(v);
    // 診所帶來的人流：有診所、口碑好，站前客流 +0.5%／間（上限 +1.5%；merge 之後再夾 +4%）
    return clinicsOf(v) > 0 && licenseOk(d) && (d.rep ?? 0) >= 60 ? { stationTraffic: 1 + Math.min(0.015, 0.005 * clinicsOf(v)) } : {};
  },
  season: (day) =>
    ({
      1: "流感季高峰：感冒藥、口罩最好賣；九州已經有花粉",
      2: "流感季尾聲、花粉要開始了（九州先起）",
      3: "花粉季：過敏藥、眼藥水大賣；新生活用品",
      4: "花粉季尾聲（東北、北陸才到高峰）；新年度日用品",
      5: "紫外線強：防曬與保養；北海道才是花粉季",
      6: "梅雨：除濕與腳氣藥；防曬賣得多",
      7: "夏季：防曬、止汗；流感最少",
      8: "盂蘭盆：旅行用品；流感最少",
      9: "換季：保養品開始動；流感慢慢回來",
      10: "秋天：感冒藥開始動；保濕產品",
      11: "流感季開始：疫苗、口罩；乾燥保養",
      12: "流感季：感冒藥大賣；年末禮盒",
    } as Record<number, string>)[calendarDay(day).m] ?? "平常月份",
  tips: [
    "流感與花粉是「已發生」的訊號：畫面只給你昨天以前的指數，今天的需求才是實際值。流行波是各氣候區自己發生的，別人的波不是你的波。",
    "備貨天數＝目標庫存是「近期日均需求」的幾倍：太少遇到流行波就缺貨（口碑掉）、太多又會過期；配送倉讓你囤得多也不太壞。",
    "診所要先申請開設許可（約 14 天審查），通過後才能開；醫師不夠，病人被擋掉也會傷口碑。診所的處方會把病人帶回自己的藥妝店。",
    "商場裡有藥妝、美容、診所類的店，會讓你的客流多一點（每間 +2.5%，最多 +12%）。",
    "研發是賭局：藥要過一期、二期、三期與上市審查，每一關都可能失敗，失敗已投入的成本全沉沒；題目有「穩健」「中等」「豪賭」三種，期望報酬差不多，只是變異不同。商場裡的診所與牙科會幫忙收集受試者（二、三期成本最多 −15%）。",
    "專利期間（約 330 天）賣得最好，過期後學名藥會把銷量侵蝕到 25%；上市產品有召回風險，品管等級能降低機率，召回要付回收費與賠償並停售 20 天。",
    "自家供貨：上市 1／2 項產品後，商場的藥妝、美容、診所、牙科、美容院等店進貨 −2%／−4%，事業負擔其中 70%。上市的器材也會讓自家診所每位病人多收 6%。",
    "會員點數 1 級大致打平、2 級不划算——它主要是穩住口碑，不是賺錢工具。",
  ],
};
