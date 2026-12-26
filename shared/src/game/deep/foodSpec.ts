// food（外食・食品）的事業規格：開辦費、資產（食品工廠、通路櫃位、外食分店）、品牌價格倍率、事件。每日收支在 foodRules.ts 的 foodDay（深度模擬呼叫）。
// 註冊時 registerSpec 會把開辦費與資產單價放大（×scale），資產上限 ×capMult；規則表自己的金額已經 vScale。
import { calendarDay } from "../calendar";
import { VENTURE } from "../economy";
import type { GCtx, GState, VentureSpec } from "../ventureKit";
import { FOOD, foodOf, outletsOf, plantsOf, recallScore, shelvesOf } from "./foodRules";

export const FOOD_SPEC: VentureSpec = {
  kind: "food",
  name: "外食・食品",
  icon: "🍱",
  blurb:
    "在自己的研發室開發自有品牌：工廠量產、賣給超市與百貨，也開外食連鎖把它端上餐桌。但量產會把配方變得越來越普通——稀有度掉了，價值就跟著掉，要回研發室改良才補得回來。展店要挑車站，開太快會稀釋品牌、供貨跟不上；品管鬆了，食安召回會一次吃掉好幾天的利潤。",
  cost: FOOD.openCost,
  minLevel: FOOD.minLevel,
  assets: [
    { id: "plant", name: "食品工廠", icon: "🏭", unit: "座", cost: FOOD.assetCost.plant, refund: 0.3, max: (l) => Math.max(1, Math.min(3, l - 5)), hint: "每座一天最多做 1,200 份（加班 ×1.25）；產量越大，配方稀有度掉得越快（一座專供一個品牌約 30 天掉一級）" },
    { id: "shelf", name: "通路櫃位", icon: "🛒", unit: "個", cost: FOOD.assetCost.shelf, refund: 0.3, max: (l) => Math.max(1, Math.min(3, l - 5)), hint: "超市與百貨的專櫃：每個一天最多消化 500 份，年末禮盒、假日更好賣；知名度越高賣得越多" },
    { id: "outlet", name: "外食分店", icon: "🍜", unit: "間", cost: FOOD.assetCost.outlet, refund: 0.3, max: () => 4, hint: "在車站前開連鎖店（每集團最多 12 家、每站 1 家；單價依站分級）；每間一天用掉 90 份自有品牌，開太多會稀釋品牌" },
    // registerSpec 會把上限 ×capMult，這裡先除掉，實際上限固定為 labMax
    { id: "lab", name: "研發中心", icon: "🔬", unit: "級", cost: FOOD.assetCost.lab, refund: 0.3, max: () => FOOD.labMax / VENTURE.capMult, hint: "每級品牌上限 +1（3 → 10）、研發出來的品質較高；每 3 級多一條研發線" },
  ],
  prices: [{ id: "brand", label: "品牌價格倍率", hint: "批發價與外食客單一起動：高於 ×1 客人減少得很快，低於 ×1 多賣一些；最佳通常在 ×1 附近" }],
  lines: [
    { id: "brand", name: "自有品牌" },
    { id: "chain", name: "外食連鎖" },
  ],
  metrics: [
    { id: "plants", label: "食品工廠", fmt: "int" },
    { id: "shelves", label: "通路櫃位", fmt: "int" },
    { id: "outlets", label: "外食分店", fmt: "int" },
    { id: "brands", label: "自有品牌", fmt: "int" },
    { id: "produced", label: "產量（份）", fmt: "int" },
    { id: "toOutlets", label: "供外食（份）", fmt: "int" },
    { id: "toShelf", label: "供通路（份）", fmt: "int" },
    { id: "fill", label: "外食供貨滿足率", fmt: "pct" },
    { id: "outletRev", label: "外食營收（日）", fmt: "yen" },
    { id: "aw", label: "知名度", fmt: "int" },
    { id: "rep", label: "口碑", fmt: "int" },
    { id: "rarity", label: "平均稀有度", fmt: "int" },
  ],
  eventPct: 6,
  events: [
    {
      id: "recall", icon: "🚨", title: "食安疑慮：一批產品被通報異物", text: "消費者中心接到通報，一批出貨的產品疑似混入異物。電視台已經在門口了。", defaultOption: "wait",
      when: (_c: GCtx, v?: GState) => !!v && (foodOf(v).brands?.length ?? 0) > 0 && recallScore(v) >= 2,
      options: [
        { id: "recall", label: "立刻自主召回、公告", hint: "花 3 天成本（召回與銷毀），口碑小受損但事件平息", costDays: 3 },
        { id: "wait", label: "先查原因、暫不公告", hint: "不花錢，但 60% 機率被媒體揭發、接下來 6 天營收 7 折", costDays: 0, risk: { p: 0.6, effect: "slump", value: 0.7, days: 6 } },
      ],
    },
    {
      id: "gift_season", icon: "🎁", title: "禮盒檔期，百貨催貨", text: "年末（或中元）的禮盒檔期，百貨的採購一直來電話要增量。", defaultOption: "normal",
      when: (c: GCtx, v?: GState) => {
        const m = calendarDay(c.day).m;
        return !!v && shelvesOf(v) > 0 && (m === 12 || m === 7 || m === 2);
      },
      options: [
        { id: "surge", label: "趕工補貨、加印禮盒包裝", hint: "花 0.7 天成本，85% 機率接下來 4 天營收 +25%", costDays: 0.7, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "normal", label: "照原本的量供貨", hint: "不花錢，但 35% 機率被別家擠下專櫃、接下來 3 天營收 9 折", costDays: 0, risk: { p: 0.35, effect: "slump", value: 0.9, days: 3 } },
      ],
    },
    {
      id: "ingredient_spike", icon: "🌾", title: "原料行情飆漲", text: "歉收與運費上漲，進貨價突然跳了一截。", defaultOption: "absorb",
      when: (_c: GCtx, v?: GState) => !!v && plantsOf(v) > 0,
      options: [
        { id: "contract", label: "簽三個月長約鎖價", hint: "花 0.5 天成本，價格穩住", costDays: 0.5 },
        { id: "absorb", label: "自己吸收成本", hint: "不花錢，但 40% 機率利潤被吃掉、接下來 4 天營收 9 折", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.9, days: 4 } },
      ],
    },
    {
      id: "chain_rumor", icon: "📣", title: "社群瘋傳分店衛生問題", text: "有客人貼出照片說某間分店的廚房不乾淨，轉貼數在漲。", defaultOption: "ignore",
      when: (_c: GCtx, v?: GState) => !!v && outletsOf(v).length >= 3,
      options: [
        { id: "audit", label: "公開稽核並請第三方檢查", hint: "花 0.6 天成本，口碑保住", costDays: 0.6 },
        { id: "ignore", label: "不回應，等風頭過去", hint: "不花錢，但 45% 機率客人流失、接下來 4 天營收 85 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.85, days: 4 } },
      ],
    },
  ],
  activeLines: (v) => [plantsOf(v) + shelvesOf(v) > 0 ? "brand" : "", outletsOf(v).length > 0 ? "chain" : ""].filter(Boolean),
  /** 純函式的固定開銷估算；真正的每日收支由深度模擬（foodDay）算，這裡營收為 0 */
  day: (v, c) => ({
    day: c.day,
    revenue: 0,
    cost: plantsOf(v) + shelvesOf(v) + outletsOf(v).length > 0 ? FOOD.fixedDay + plantsOf(v) * FOOD.plantDay + shelvesOf(v) * FOOD.shelfDay : 0,
    m: {},
  }),
  season: (day) =>
    ({
      1: "新年福袋與初賣；年菜的尾聲",
      2: "情人節：甜點與巧克力的檔期",
      3: "新生活與畢業季；賞花便當",
      4: "新年度開始；黃金週前備貨",
      5: "黃金週：外食與旅遊便當的旺季",
      6: "梅雨：宅配與冷凍食品",
      7: "中元禮盒；夏季冷麵與飲料",
      8: "盂蘭盆：外食人潮、冷飲大賣",
      9: "秋天新品與月見",
      10: "萬聖節與秋季限定",
      11: "年菜預購開跑",
      12: "年末禮盒與年菜：全年最大檔期",
    } as Record<number, string>)[calendarDay(day).m] ?? "平常月份",
  tips: [
    "自有品牌在研發室開發（選餐飲業態、取名字）：研發中心級數越高，品質越好、能養的品牌越多。一座工廠專供一個品牌，標準量產約 30 天掉一級稀有度；產量越大掉越快，稀有度低了批發價與客單都跟著掉。",
    "稀有度要靠研發室改良才補得回來（改良越多次越貴）；工廠停產不會自動恢復。同時養幾個品牌，把產量分攤，比把最好的配方做到爛划算。",
    "外食分店要先有自有品牌供貨才開得了門；每間一天用掉 90 份，工廠供不上時客人嫌缺貨、口碑掉。分店越多，每間的客流被稀釋（每多一家 −3.5%，最低 −40%），開幕後有 60 天的爬坡期。",
    "通路（超市、百貨）賣的是批發價，知名度越高越好賣，年末禮盒、假日更旺；知名度靠賣出去的量、行銷和商場食品類店的曝光慢慢養。",
    "供貨給自家商場：有品牌、商場有食品類店，食品進貨價 −3%（折扣的 70% 由事業負擔）；不收貨款。",
    "自有品牌可以進駐集團持股的商場：在事業畫面上方的自家店面列向商場經營者提出租金與抽成，談妥後付裝潢費開店，每天拿營業額扣掉食材、人事、營運費、租金與抽成後的淨額；知名度和品質越高賺越多。",
    "品管 0 級又加班生產，食安召回風險最高；冷鏈倉庫（物流事業）、品管 2 級都能降低。電子看板（廣告）讓知名度成長 ×1.15、客房（飯店）有旅館供貨、私鐵沿線的分店客流 +4%。",
  ],
};
