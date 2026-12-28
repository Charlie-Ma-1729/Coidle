import { calendarDay } from "./calendar";
import { KEIBA_SPEC } from "./deep/keibaSpec";
import { BASEBALL_SPEC, SOCCER_SPEC } from "./deep/sportsSpec";
import { priceFactor } from "./facilityOps";
import { weatherAt } from "./weather";
import { RAIL_SPEC } from "./rail";
import { ESTATE_SPEC } from "./estate";
import { TALENT_SPEC } from "./deep/talentSpec";
import { PHARMA_SPEC } from "./deep/pharmaSpec";
import { TECH_SPEC } from "./deep/techSpec";
import { FOOD_SPEC } from "./deep/foodSpec";
import { FINANCE_SPEC } from "./deep/financeSpec";
import { VENTURE_DEFS, type VentureDef, type VentureKind } from "./ventures";
import { assetOf, lineMult, multiLineFee, priceOf, registerSpec, type GCtx, type GDay, type GState, type VentureSpec } from "./ventureKit";

// ───────── 階段 4 的四個事業規格 ─────────
// 數字是暫定值，用 server/src/bots/ventsweep2.ts 掃描調過（結論在 balance-report.md）。
// 每個事業都對照「深度與可玩性」七項：日常決策、事件與風險、成長與專精、與商場互相牽動、取捨、互動、可讀的成果，
// 設計說明在 docs/ventures-stage4.md。

const r = (n: number): number => Math.round(n);
const r1 = (n: number): number => Math.round(n * 10) / 10;
const scaleOf = (c: GCtx): number => 1 + 0.03 * Math.max(0, c.shops - 5);
const monthOf = (day: number): number => calendarDay(day).m;
const stormHours = (c: GCtx): number => c.weather?.hours.storm ?? 0;
const rainHours = (c: GCtx): number => c.weather?.hours.rain ?? 0;
const hash = (a: number, b: number): number => {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};

// ───────── 4.1 物流・宅配・倉儲 ─────────
/** 貨運旺季：年末年始最忙，三月搬家季、七月中元、十一月年終檔期 */
export const freightSeason = (day: number): number => ({ 12: 1.55, 3: 1.2, 7: 1.1, 11: 1.15, 1: 0.9 } as Record<number, number>)[monthOf(day)] ?? 1;

export const LOGISTICS: VentureSpec = {
  kind: "logistics",
  name: "物流・宅配・倉儲",
  icon: "🚚",
  blurb: "車隊接貨運與宅配，倉庫出租給別人也留一部分自己用。進貨運費與囤貨損耗會因此降一點（有上限），但車與倉庫閒置照樣付錢，颱風與油價是日常風險。",
  cost: 20_000_000,
  minLevel: 5,
  assets: [
    { id: "trucks", name: "貨車", icon: "🚚", unit: "輛", cost: 2_400_000, refund: 0.35, max: (l) => Math.min(30, 4 + 4 * Math.max(0, l - 4)), hint: "一輛一天跑 3 趟；沒貨可跑也要付司機與油錢" },
    { id: "cold", name: "冷鏈倉庫", icon: "🧊", unit: "座", cost: 7_000_000, refund: 0.3, max: (l) => Math.max(0, Math.min(3, l - 3)), hint: "出租儲位賺租金，也讓商場囤貨更不容易壞（有上限）" },
  ],
  prices: [
    { id: "freight", label: "運價倍率", hint: "約 ×1.2 內客人接受，再高貨主改找別家" },
    { id: "rent", label: "倉儲租金倍率", hint: "同樣約 ×1.2 為上限" },
  ],
  lines: [
    { id: "freight", name: "貨運宅配" },
    { id: "storage", name: "倉儲出租" },
  ],
  metrics: [
    { id: "demand", label: "貨運需求（趟）", fmt: "dec1" },
    { id: "placed", label: "成交（趟）", fmt: "dec1" },
    { id: "util", label: "車隊利用率", fmt: "pct" },
    { id: "pallets", label: "出租儲位", fmt: "int" },
  ],
  eventPct: 7,
  events: [
    {
      id: "typhoon", icon: "🌀", title: "颱風逼近，貨車能不能上路？", text: "風雨很大，路上不安全，但貨主在催。", defaultOption: "brave",
      when: (c) => stormHours(c) >= 2 || rainHours(c) >= 8,
      options: [
        { id: "park", label: "車隊避難停駛", hint: "花 0.3 天成本做安置，不冒險", costDays: 0.3 },
        { id: "brave", label: "硬著頭皮上路", hint: "不花錢，但 50% 機率出事故（賠約 3 天成本）", costDays: 0, risk: { p: 0.5, effect: "fine", value: 3 } },
      ],
    },
    {
      id: "fuel_spike", icon: "⛽", title: "油價飆漲", text: "國際油價突然拉高，運費成本跟著跳。", defaultOption: "absorb",
      options: [
        { id: "hedge", label: "鎖定油價", hint: "花 0.5 天成本簽避險", costDays: 0.5 },
        { id: "absorb", label: "照市價吃下", hint: "不花錢，但這陣子多付約 1.2 天成本", costDays: 0, risk: { p: 1, effect: "fine", value: 1.2 } },
      ],
    },
    {
      id: "driver_short", icon: "🧑‍✈️", title: "司機人手不足", text: "幾位司機請辭，剩下的人排不出班表。", defaultOption: "stretch",
      options: [
        { id: "raise", label: "加薪留人", hint: "花 0.8 天成本，班表穩住", costDays: 0.8 },
        { id: "stretch", label: "硬撐排班", hint: "不花錢，60% 機率接下來 3 天出車變少（營收 85 折）", costDays: 0, risk: { p: 0.6, effect: "slump", value: 0.85, days: 3 } },
      ],
    },
    {
      id: "big_shipper", icon: "🏭", title: "大貨主來談長期合約", text: "一家製造商想把一整批貨長期交給你運，但要配合他們的出貨時間。", defaultOption: "decline",
      options: [
        { id: "accept", label: "接下合約", hint: "花 0.3 天成本調度，85% 機率接下來 4 天營收 +25%", costDays: 0.3, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "decline", label: "婉拒", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "warehouse_fire", icon: "🔥", title: "倉庫消防查核", text: "消防隊來查冷鏈倉庫的電氣與逃生動線。", defaultOption: "ignore",
      when: (c) => c.level >= 5,
      options: [
        { id: "fix", label: "立刻整改", hint: "花 0.4 天成本，安全過關", costDays: 0.4 },
        { id: "ignore", label: "先不理", hint: "不花錢，但 25% 機率被罰並停用（約 6 天成本）", costDays: 0, risk: { p: 0.25, effect: "fine", value: 6 } },
      ],
    },
  ],
  activeLines: (v) => [assetOf(v, "trucks") > 0 ? "freight" : "", assetOf(v, "cold") > 0 ? "storage" : ""].filter(Boolean),
  day: (v, c): GDay => {
    const trucks = assetOf(v, "trucks");
    const cold = assetOf(v, "cold");
    const active = [trucks > 0 ? "freight" : "", cold > 0 ? "storage" : ""].filter(Boolean);
    const run = stormHours(c) >= 6 ? 0.4 : rainHours(c) >= 8 ? 0.92 : 1; // 颱風停駛、大雨慢
    const demand = 26 * freightSeason(c.day) * scaleOf(c) * priceFactor(priceOf(v, "freight"));
    const cap = trucks * 3 * run;
    const placed = Math.min(cap, demand);
    const freightRev = placed * 11_500 * priceOf(v, "freight") * lineMult(v, "freight", active);
    const palletDemand = 150 * (monthOf(c.day) === 12 ? 1.2 : 1) * scaleOf(c) * priceFactor(priceOf(v, "rent"));
    const pallets = Math.min(cold * 120, palletDemand);
    const storageRev = pallets * 520 * priceOf(v, "rent") * lineMult(v, "storage", active);
    const gross = freightRev + storageRev;
    const cost = trucks * 22_000 + cold * 38_000 + multiLineFee(active, gross);
    return { day: c.day, revenue: r(gross), cost: r(cost), m: { demand: r1(demand), placed: r1(placed), util: trucks > 0 ? Math.min(1, placed / (trucks * 3)) : 0, pallets: r(pallets) } };
  },
  fx: (v) => ({
    purchaseMult: 1 - Math.min(0.03, 0.03 * (1 - Math.exp(-assetOf(v, "trucks") / 8))),
    spoilMult: 1 - Math.min(0.4, 0.15 * assetOf(v, "cold")),
  }),
  season: (day) => ({ 12: "年末年始：貨運最忙", 3: "三月搬家季：貨運旺", 11: "年終檔期：宅配量大", 7: "中元：貨運小旺", 1: "年初：貨運回落" } as Record<number, string>)[monthOf(day)] ?? "平常月份",
  tips: ["車隊比貨運需求多就是浪費；需求不夠時，倉儲出租比再買車穩。", "進貨運費最多降 3%、囤貨損耗最多降 4 成——是商場的好處，不是印鈔機。"],
};

// ───────── 4.2 廣告媒體（看板網） ─────────
/** 景氣：廣告是景氣敏感——三月決算期與年末廣宣預算多，年初與盛夏縮手 */
export const adEconomy = (day: number): number => ({ 3: 1.15, 12: 1.2, 1: 0.85, 2: 0.88, 8: 0.92, 4: 1.05, 11: 1.08 } as Record<number, number>)[monthOf(day)] ?? 1;

export const ADS: VentureSpec = {
  kind: "ads",
  name: "廣告媒體",
  icon: "📺",
  blurb: "把商場的公共空間做成電子看板，租給品牌打廣告。收入跟著商場客流與景氣走；看板太多會讓在地客嫌吵，內容製作室能接高單價的形象廣告，但景氣一差最先被砍。",
  cost: 12_000_000,
  minLevel: 5,
  assets: [
    { id: "screens", name: "電子看板", icon: "📺", unit: "面", cost: 1_800_000, refund: 0.35, max: (l) => Math.min(24, 6 + 3 * Math.max(0, l - 4)), hint: "一面一天最多租給一個品牌；超過 6 面開始讓在地客嫌吵" },
    { id: "studio", name: "內容製作室", icon: "🎬", unit: "間", cost: 4_000_000, refund: 0.3, max: () => 2, hint: "一間能做 6 面看板的形象廣告，單價高但景氣敏感" },
  ],
  prices: [
    { id: "rate", label: "零售廣告刊例價", hint: "約 ×1.2 內品牌接受，再高會被砍預算" },
    { id: "premium", label: "形象廣告價", hint: "要有內容製作室才有這條" },
  ],
  lines: [
    { id: "retail", name: "零售促銷廣告" },
    { id: "premium", name: "形象品牌廣告" },
  ],
  metrics: [
    { id: "slots", label: "想買的版位", fmt: "dec1" },
    { id: "filled", label: "租出的看板", fmt: "dec1" },
    { id: "econ", label: "景氣", fmt: "x2" },
    { id: "premiumFilled", label: "其中形象廣告", fmt: "dec1" },
  ],
  eventPct: 7,
  events: [
    {
      id: "recession", icon: "📉", title: "景氣急凍，品牌砍預算", text: "幾個大品牌宣布縮減廣宣費，詢價變少了。", defaultOption: "hold",
      options: [
        { id: "discount", label: "降價挽留客戶", hint: "不花錢，接下來 3 天營收 92 折，但客戶留下", costDays: 0, risk: { p: 1, effect: "slump", value: 0.92, days: 3 } },
        { id: "hold", label: "維持刊例價", hint: "不花錢，60% 機率接下來 4 天營收只剩 75%", costDays: 0, risk: { p: 0.6, effect: "slump", value: 0.75, days: 4 } },
      ],
    },
    {
      id: "scandal", icon: "⚠️", title: "合作品牌爆出醜聞", text: "正在播的一個品牌被爆出問題，網路上有人要求撤下。", defaultOption: "keep",
      options: [
        { id: "pull", label: "撤下並道歉", hint: "花 0.6 天成本，保住商場聲譽", costDays: 0.6 },
        { id: "keep", label: "照播", hint: "不花錢，50% 機率被抵制（接下來 4 天營收 7 折）", costDays: 0, risk: { p: 0.5, effect: "slump", value: 0.7, days: 4 } },
      ],
    },
    {
      id: "breakdown", icon: "🔧", title: "看板故障", text: "好幾面螢幕閃爍黑屏，品牌在問何時修好。", defaultOption: "delay",
      options: [
        { id: "repair", label: "即時維修", hint: "花 0.4 天成本", costDays: 0.4 },
        { id: "delay", label: "拖著再修", hint: "不花錢，70% 機率接下來 3 天營收 9 折", costDays: 0, risk: { p: 0.7, effect: "slump", value: 0.9, days: 3 } },
      ],
    },
    {
      id: "sponsor", icon: "🎁", title: "大型贊助檔期", text: "一家品牌想包下一整檔期的看板，開出不錯的價碼，但要配合製作。", defaultOption: "decline",
      options: [
        { id: "accept", label: "接下贊助", hint: "花 0.3 天成本備製作，65% 機率檔期成功（接下來 3 天營收 +30%）", costDays: 0.3, risk: { p: 0.65, effect: "boost", value: 1.3, days: 3 } },
        { id: "decline", label: "婉拒", hint: "不花錢，不變", costDays: 0 },
      ],
    },
  ],
  activeLines: (v) => [assetOf(v, "screens") > 0 ? "retail" : "", assetOf(v, "screens") > 0 && assetOf(v, "studio") > 0 ? "premium" : ""].filter(Boolean),
  day: (v, c): GDay => {
    const screens = assetOf(v, "screens");
    const studio = assetOf(v, "studio");
    const econ = adEconomy(c.day);
    const active = [screens > 0 ? "retail" : "", screens > 0 && studio > 0 ? "premium" : ""].filter(Boolean);
    const slots = (c.groups / 420) * econ * (0.6 + 0.4 * Math.min(1.5, scaleOf(c) / 1.2));
    const premiumDemand = studio > 0 ? 0.35 * slots * priceFactor(priceOf(v, "premium")) * econ : 0;
    const premiumFilled = Math.min(studio * 6, premiumDemand, screens);
    const retailDemand = slots * 0.65 * priceFactor(priceOf(v, "rate"));
    const retailFilled = Math.min(screens - premiumFilled, retailDemand);
    const gross = retailFilled * 22_000 * priceOf(v, "rate") * lineMult(v, "retail", active) + premiumFilled * 36_000 * priceOf(v, "premium") * lineMult(v, "premium", active);
    const cost = screens * 9_500 + studio * 30_000 + multiLineFee(active, gross);
    return { day: c.day, revenue: r(gross), cost: r(cost), m: { slots: r1(slots), filled: r1(retailFilled + premiumFilled), econ: Math.round(econ * 100) / 100, premiumFilled: r1(premiumFilled) } };
  },
  fx: (v) => ({ localTraffic: 1 - Math.min(0.04, 0.004 * Math.max(0, assetOf(v, "screens") - 6)) }),
  season: (day) => ({ 3: "決算期：廣宣預算多", 12: "年末商戰：廣告旺", 1: "年初：預算保守", 2: "年初：預算保守", 8: "盛夏：廣告縮手" } as Record<number, string>)[monthOf(day)] ?? "平常月份",
  tips: ["看板多於想買的版位，多的那幾面就是空轉；超過 6 面還會讓在地客嫌吵。", "形象廣告單價高，但景氣差時最先被砍。"],
};

// ───────── 4.3 飯店溫泉 ─────────
export const travelSeason = (day: number): number => ({ 4: 1.1, 5: 1.35, 8: 1.5, 10: 1.2, 12: 1.5, 1: 1.3, 6: 0.7, 2: 0.9 } as Record<number, number>)[monthOf(day)] ?? 1;

export const HOTEL: VentureSpec = {
  kind: "hotel",
  name: "飯店溫泉",
  icon: "♨️",
  blurb: "蓋飯店接商務客，加溫泉做度假客。連假與溫泉旺季滿房，梅雨與颱風就空著，房間再空也要付清潔與人事。住客多了，商場的觀光客也會多一點。",
  cost: 18_000_000,
  minLevel: 5,
  assets: [
    { id: "rooms", name: "客房", icon: "🛏️", unit: "間", cost: 1_600_000, refund: 0.3, max: (l) => Math.min(80, 16 + 8 * Math.max(0, l - 4)), hint: "賣不出去也要付清潔、人事與維護" },
    { id: "onsen", name: "溫泉浴場", icon: "♨️", unit: "座", cost: 6_500_000, refund: 0.3, max: () => 3, hint: "每座讓約三分之一的客房升級成度假房，房價高、旺季更旺，但冬季才是主場" },
  ],
  prices: [{ id: "rate", label: "房價倍率", hint: "約 ×1.2 內客人接受，再高就改住別家" }],
  lines: [
    { id: "business", name: "商務住宿" },
    { id: "resort", name: "溫泉度假" },
  ],
  metrics: [
    { id: "soldBiz", label: "商務入住（間夜）", fmt: "dec1" },
    { id: "soldResort", label: "度假入住（間夜）", fmt: "dec1" },
    { id: "occ", label: "住房率", fmt: "pct" },
    { id: "travel", label: "旅遊旺度", fmt: "x2" },
  ],
  eventPct: 7,
  events: [
    {
      id: "food_safety", icon: "🍱", title: "客人投訴餐點不乾淨", text: "有住客在網路上說吃壞肚子，保健所可能會來。", defaultOption: "quiet",
      options: [
        { id: "apologize", label: "全館消毒並公開致歉", hint: "花 0.8 天成本，處理得體", costDays: 0.8 },
        { id: "quiet", label: "低調處理", hint: "不花錢，50% 機率擴大成口碑危機（接下來 5 天營收 7 折）", costDays: 0, risk: { p: 0.5, effect: "slump", value: 0.7, days: 5 } },
      ],
    },
    {
      id: "typhoon", icon: "🌀", title: "颱風來襲", text: "交通中斷，住客想提早退房，新訂單大量取消。", defaultOption: "open",
      when: (c) => stormHours(c) >= 2,
      options: [
        { id: "shelter", label: "開放避難並免費延住", hint: "花 0.5 天成本，換好口碑", costDays: 0.5 },
        { id: "open", label: "照常營業", hint: "不花錢，但接下來 2 天營收只剩 6 成", costDays: 0, risk: { p: 1, effect: "slump", value: 0.6, days: 2 } },
      ],
    },
    {
      id: "group", icon: "🚌", title: "旅行團想包下大半客房", text: "旅行社開出團體價，要的量很大。", defaultOption: "decline",
      options: [
        { id: "accept", label: "接下團客", hint: "花 0.2 天成本，90% 機率接下來 4 天營收 +25%（房價打折但客滿）", costDays: 0.2, risk: { p: 0.9, effect: "boost", value: 1.25, days: 4 } },
        { id: "decline", label: "婉拒", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "onsen_break", icon: "🛁", title: "溫泉設備故障", text: "泉質變濁，抽水幫浦出了問題。", defaultOption: "close",
      when: (c) => c.level >= 5,
      options: [
        { id: "fix", label: "緊急搶修", hint: "花 0.6 天成本", costDays: 0.6 },
        { id: "close", label: "暫停開放", hint: "不花錢，接下來 3 天營收 85 折", costDays: 0, risk: { p: 1, effect: "slump", value: 0.85, days: 3 } },
      ],
    },
  ],
  activeLines: (v) => [assetOf(v, "rooms") > 0 ? "business" : "", assetOf(v, "rooms") > 0 && assetOf(v, "onsen") > 0 ? "resort" : ""].filter(Boolean),
  day: (v, c): GDay => {
    const rooms = assetOf(v, "rooms");
    const onsen = assetOf(v, "onsen");
    const active = [rooms > 0 ? "business" : "", rooms > 0 && onsen > 0 ? "resort" : ""].filter(Boolean);
    const off = calendarDay(c.day).offDay;
    const temp = c.weather?.temp ?? 15;
    const weatherF = stormHours(c) >= 6 ? 0.4 : rainHours(c) >= 8 ? 0.9 : 1;
    const resortRooms = onsen > 0 ? Math.min(rooms, Math.round(rooms * Math.min(1, onsen * 0.34))) : 0;
    const bizRooms = rooms - resortRooms;
    const travel = travelSeason(c.day) * (off ? 1.15 : 1);
    const coldBonus = temp <= 5 ? 1.2 : temp >= 33 ? 0.85 : 1;
    const bizDemand = 18 * (off ? 0.55 : 1) * scaleOf(c) * priceFactor(priceOf(v, "rate")) * (stormHours(c) >= 6 ? 0.5 : 1);
    const resortDemand = resortRooms > 0 ? 20 * travel * weatherF * coldBonus * scaleOf(c) * priceFactor(priceOf(v, "rate")) : 0;
    const soldBiz = Math.min(bizRooms, bizDemand);
    const soldResort = Math.min(resortRooms, resortDemand);
    const gross = soldBiz * 11_500 * priceOf(v, "rate") * lineMult(v, "business", active) + soldResort * (15_500 + 1_500 * onsen) * priceOf(v, "rate") * lineMult(v, "resort", active);
    const cost = rooms * 5_000 + onsen * 55_000 + multiLineFee(active, gross);
    return { day: c.day, revenue: r(gross), cost: r(cost), m: { soldBiz: r1(soldBiz), soldResort: r1(soldResort), occ: rooms > 0 ? Math.min(1, (soldBiz + soldResort) / rooms) : 0, travel: Math.round(travel * 100) / 100 } };
  },
  fx: (v) => ({ touristTraffic: 1 + Math.min(0.025, 0.05 * (v.last?.m.occ ?? 0) * Math.min(1, assetOf(v, "rooms") / 40)) }),
  season: (day) => ({ 5: "黃金週：度假旺", 8: "盂蘭盆：全館滿房", 12: "年末年始：溫泉旺季", 1: "冬季：溫泉主場", 6: "梅雨：住房淡季", 10: "紅葉季：度假回升" } as Record<number, string>)[monthOf(day)] ?? "平常月份",
  tips: ["房間比需求多就是空著燒錢；溫泉讓旺季多賺，也讓淡季固定成本更重。", "住房率高時，商場的觀光客會多一點（旅館最多 +2.5%；和其他觀光加成合計最多 +4%）。"],
};

// ───────── 4.4 電力與再生能源 ─────────
/**
 * 電力市場價（日圓／度）：全服同價，只看日期（天氣是日期的決定性函式）。
 * 盛夏與寒冬偏貴，酷暑（≥33°C）與寒流（≤2°C）再跳，另有 ±12% 的日內雜訊。
 */
export function powerPrice(day: number): number {
  const w = weatherAt(day, 13);
  const m = monthOf(day);
  const base = m >= 7 && m <= 8 ? 1.12 : m === 12 || m <= 2 ? 1.12 : 1;
  const spike = w.temp >= 33 ? 0.3 : w.temp <= 2 ? 0.25 : 0;
  const noise = ((hash(day, 0x5a17) % 2001) / 1000 - 1) * 0.12;
  return Math.round(20 * (base + spike + noise) * 100) / 100;
}
/** PPA（長期購電契約）鎖定價：期望市價打 97 折——買到的是確定性，不是便宜 */
export const PPA_PRICE = 19.4;

export const ENERGY: VentureSpec = {
  kind: "energy",
  name: "電力與再生能源",
  icon: "⚡",
  blurb: "自建太陽能發電賣給電網，加蓄電池把電留到尖峰賣，簽長期購電契約（PPA）鎖住價格。回收期最長，靠天吃飯：晴天多發、酷暑寒流電價跳；避險降的是波動，不是期望值。",
  cost: 15_000_000,
  minLevel: 6,
  assets: [
    { id: "solar", name: "太陽能機組", icon: "☀️", unit: "組", cost: 4_000_000, refund: 0.3, max: (l) => Math.min(20, 5 + 3 * Math.max(0, l - 4)), hint: "一組一天約發 1,500 度（依天氣與季節）；也讓商場水電費降一點（有上限）" },
    { id: "battery", name: "蓄電池", icon: "🔋", unit: "組", cost: 4_000_000, refund: 0.3, max: (l) => Math.max(0, Math.min(6, l - 2)), hint: "把一部分電留到傍晚尖峰賣（單價 +60%；一組一天最多挪 1,000 度）" },
    { id: "ppa", name: "購電契約（PPA）", icon: "📝", unit: "份", cost: 800_000, refund: 0, max: () => 4, hint: "每份鎖定 25% 的發電量，以固定價賣出（約市價期望的 97%）" },
  ],
  prices: [],
  lines: [
    { id: "generation", name: "發電賣電" },
    { id: "trading", name: "蓄電調度" },
  ],
  metrics: [
    { id: "gen", label: "發電量（度）", fmt: "int" },
    { id: "spot", label: "今日市價（¥/度）", fmt: "dec1" },
    { id: "sun", label: "日照係數", fmt: "x2" },
    { id: "locked", label: "鎖價比例", fmt: "pct" },
  ],
  eventPct: 7,
  events: [
    {
      id: "heat_peak", icon: "🥵", title: "酷暑用電尖峰", text: "冷氣全開，電網喊缺電，市價衝高。", defaultOption: "usual",
      when: (c) => (c.weather?.temp ?? 0) >= 33,
      options: [
        { id: "dispatch", label: "加開尖峰調度", hint: "花 0.2 天成本，80% 機率接下來 2 天營收 +20%", costDays: 0.2, risk: { p: 0.8, effect: "boost", value: 1.2, days: 2 } },
        { id: "usual", label: "照常運轉", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "hail", icon: "🌩️", title: "冰雹與強風", text: "預報有強對流，面板可能受損。", defaultOption: "ignore",
      when: (c) => stormHours(c) >= 2,
      options: [
        { id: "insure", label: "加保並加固", hint: "花 0.3 天成本，安全過關", costDays: 0.3 },
        { id: "ignore", label: "不管", hint: "不花錢，40% 機率面板受損（修繕約 5 天成本）", costDays: 0, risk: { p: 0.4, effect: "fine", value: 5 } },
      ],
    },
    {
      id: "fit_cut", icon: "📜", title: "政府調降收購價", text: "能源政策調整，賣給電網的價格要下修一陣子。", defaultOption: "absorb",
      options: [
        { id: "switch", label: "改簽長期契約", hint: "花 0.5 天成本，價格不受影響", costDays: 0.5 },
        { id: "absorb", label: "吃下降價", hint: "不花錢，接下來 7 天營收 88 折", costDays: 0, risk: { p: 1, effect: "slump", value: 0.88, days: 7 } },
      ],
    },
    {
      id: "green_buyer", icon: "🌱", title: "企業想買綠電", text: "一家企業為了 ESG 報告，想直接向你買一段時間的綠電。", defaultOption: "decline",
      options: [
        { id: "accept", label: "簽下綠電合約", hint: "花 0.2 天成本辦手續，80% 機率接下來 5 天營收 +15%", costDays: 0.2, risk: { p: 0.8, effect: "boost", value: 1.15, days: 5 } },
        { id: "decline", label: "婉拒", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "inverter", icon: "🔌", title: "變流器故障", text: "有一批機組停止併網。", defaultOption: "wait",
      options: [
        { id: "repair", label: "立刻維修", hint: "花 0.4 天成本", costDays: 0.4 },
        { id: "wait", label: "等廠商排程", hint: "不花錢，60% 機率接下來 3 天營收 85 折", costDays: 0, risk: { p: 0.6, effect: "slump", value: 0.85, days: 3 } },
      ],
    },
  ],
  activeLines: (v) => [assetOf(v, "solar") > 0 ? "generation" : "", assetOf(v, "solar") > 0 && assetOf(v, "battery") > 0 ? "trading" : ""].filter(Boolean),
  day: (v, c): GDay => {
    const solar = assetOf(v, "solar");
    const battery = assetOf(v, "battery");
    const ppa = assetOf(v, "ppa");
    const active = [solar > 0 ? "generation" : "", solar > 0 && battery > 0 ? "trading" : ""].filter(Boolean);
    const h = c.weather?.hours;
    const total = h ? h.clear + h.cloudy + h.rain + h.storm : 0;
    const sun = h && total > 0 ? (h.clear * 1 + h.cloudy * 0.5 + h.rain * 0.25 + h.storm * 0.1) / total : 0.6;
    const m = monthOf(c.day);
    const seasonSun = m >= 5 && m <= 8 ? 1.15 : m === 11 || m <= 2 ? 0.75 : 1;
    const gen = solar * 1500 * sun * seasonSun;
    const spot = powerPrice(c.day);
    const lock = Math.min(1, ppa * 0.25);
    const genRev = gen * (lock * PPA_PRICE + (1 - lock) * spot) * lineMult(v, "generation", active);
    const shifted = Math.min(gen * (1 - lock) * 0.4, battery * 1000);
    const tradeRev = shifted * spot * 0.6 * lineMult(v, "trading", active);
    const gross = genRev + tradeRev;
    const cost = solar * 6_000 + battery * 6_000 + ppa * 3_000 + multiLineFee(active, gross);
    return { day: c.day, revenue: r(gross), cost: r(cost), m: { gen: r(gen), spot: r1(spot), sun: Math.round(sun * seasonSun * 100) / 100, locked: lock } };
  },
  fx: (v) => ({ utilityMult: 1 - Math.min(0.2, 0.012 * assetOf(v, "solar")) }),
  season: (day) => ({ 7: "盛夏：日照足、電價偏高", 8: "盛夏：日照足、電價偏高", 12: "寒冬：日照少、電價偏高", 1: "寒冬：日照少、電價偏高", 5: "初夏：日照最佳" } as Record<number, string>)[monthOf(day)] ?? "平常月份",
  tips: ["PPA 鎖價降低波動，期望值略低於市價（約 96%）。", "太陽能的回收期是四個事業裡最長的，適合吸走後期的大額資金。"],
};

for (const s of [LOGISTICS, ADS, HOTEL, ENERGY, RAIL_SPEC, ESTATE_SPEC, TALENT_SPEC, PHARMA_SPEC, TECH_SPEC, FOOD_SPEC, FINANCE_SPEC, KEIBA_SPEC, BASEBALL_SPEC, SOCCER_SPEC]) registerSpec(s);
export const NEW_SPECS: VentureSpec[] = [LOGISTICS, ADS, HOTEL, ENERGY, RAIL_SPEC, ESTATE_SPEC, TALENT_SPEC, PHARMA_SPEC, TECH_SPEC, FOOD_SPEC, FINANCE_SPEC, KEIBA_SPEC, BASEBALL_SPEC, SOCCER_SPEC];

/** 所有可以開辦的事業（含人力派遣・教育） */
export const ALL_VENTURE_DEFS: VentureDef[] = [
  ...VENTURE_DEFS,
  ...NEW_SPECS.map((s) => ({ kind: s.kind as VentureKind, name: s.name, icon: s.icon, cost: s.cost, minLevel: s.minLevel, blurb: s.blurb })),
];
export const ALL_VENTURE_BY_KIND: Record<string, VentureDef> = Object.fromEntries(ALL_VENTURE_DEFS.map((d) => [d.kind, d]));
