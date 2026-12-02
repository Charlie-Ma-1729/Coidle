// tech（科技・電商支付）的事業規格：開辦費、資產（物流中心、取貨櫃站、支付營運中心）、電商價格倍率、事件。每日收支在 techRules.ts 的 techDay（深度模擬呼叫）。
// 註冊時 registerSpec 會把開辦費與資產單價放大（×scale），資產上限 ×capMult；規則表自己的金額已經 vScale。
import { calendarDay } from "../calendar";
import { chipCycle } from "../market/signals";
import type { GCtx, GState, VentureSpec } from "../ventureKit";
import { TECH, buysOf, fcOf, hubsOf, lockerTrafficOf, lockersOf, techOf, towersOf, wifiOf, wifiTrafficOf } from "./techRules";

export const TECH_SPEC: VentureSpec = {
  kind: "tech",
  name: "科技・電商支付",
  icon: "📱",
  blurb:
    "開一個線上商城和自家支付：會員在網路下單、從物流中心出貨，或約在商場的取貨櫃站拿；支付則向店家收手續費、付一筆處理費給外部網路。點數還元能把客人留住，但發出去的點數就是欠客人的負債。資安不夠，個資外洩和被盜刷會一次吃掉好幾天的利潤。",
  cost: TECH.openCost,
  minLevel: TECH.minLevel,
  assets: [
    { id: "fc", name: "物流中心", icon: "🏭", unit: "座", cost: TECH.assetCost.fc, refund: 0.3, max: (l) => Math.max(1, Math.min(3, l - 4)), hint: "一天能出 500 單，也決定會員人數的上限；出不去的單會變成晚到、傷口碑、讓會員流失" },
    { id: "locker", name: "取貨櫃站", icon: "📦", unit: "座", cost: TECH.assetCost.locker, refund: 0.3, max: (l) => Math.max(1, Math.min(3, l - 4)), hint: "設在商場裡的店內取貨：每單配送成本從 220 降到 120；商場有店才能全速運作，取貨的人還會順便逛商場（站前客流 +0.4%／座）" },
    { id: "hub", name: "支付營運中心", icon: "🏧", unit: "座", cost: TECH.assetCost.hub, refund: 0.3, max: (l) => Math.max(1, Math.min(2, l - 4)), hint: "自家支付要有營運中心才開得了：支撐 150 間外部加盟店，商場自己的店也算免費加盟" },
    { id: "tower", name: "基地台", icon: "📡", unit: "座", cost: TECH.assetCost.tower, refund: 0.3, max: (l) => Math.max(1, Math.min(2, l - 3)), hint: "每座最多 2,500 位訂閱戶，每天往上限慢慢長；每戶每日 ¥32，付給漫遊與回程網路 25%" },
    { id: "wifi", name: "館內網路節點", icon: "📶", unit: "個", cost: TECH.assetCost.wifi, refund: 0.3, max: (l) => Math.max(1, Math.min(2, l - 4)), hint: "涵蓋商場 8 間店，向被涵蓋的店收網路服務費，也讓站前客流 +0.3%／個；沒開分析的話就只是網路；有了它才能開大數據客流分析" },
    { id: "buy", name: "採購中心", icon: "🧩", unit: "座", cost: TECH.assetCost.buy, refund: 0.3, max: (l) => Math.max(1, Math.min(2, l - 4)), hint: "向半導體與機器人廠商批量議價：自己集團商場的科技研發費打折（遞減、上限 20%、和物流採購折扣共用上限），另有一點元件貿易收入" },
  ],
  prices: [{ id: "ec", label: "電商售價倍率", hint: "網購比實體敏感：標價高一成訂單掉將近兩成，低一成只多五成；平台抽成按成交額算" }],
  lines: [
    { id: "ec", name: "電商" },
    { id: "pay", name: "支付" },
    { id: "net", name: "通信" },
    { id: "supply", name: "元件貿易" },
  ],
  metrics: [
    { id: "fc", label: "物流中心", fmt: "int" },
    { id: "lockers", label: "取貨櫃站", fmt: "int" },
    { id: "hubs", label: "支付營運中心", fmt: "int" },
    { id: "orders", label: "出貨單數", fmt: "int" },
    { id: "users", label: "會員", fmt: "int" },
    { id: "late", label: "出不去的訂單比例", fmt: "pct" },
    { id: "pickup", label: "店內取貨比例", fmt: "pct" },
    { id: "merchants", label: "加盟店（含商場）", fmt: "int" },
    { id: "payVol", label: "支付額（日）", fmt: "yen" },
    { id: "fraudYen", label: "被盜刷損失（日）", fmt: "yen" },
    { id: "ptsLiab", label: "未兌換點數（負債）", fmt: "yen" },
    { id: "rep", label: "口碑", fmt: "int" },
    { id: "towers", label: "基地台", fmt: "int" },
    { id: "wifi", label: "館內網路節點", fmt: "int" },
    { id: "buys", label: "採購中心", fmt: "int" },
    { id: "subs", label: "通信訂閱戶", fmt: "int" },
    { id: "covered", label: "被涵蓋的店", fmt: "int" },
  ],
  eventPct: 6,
  events: [
    {
      id: "shopping_fest", icon: "🛍️", title: "購物節開跑，訂單暴增", text: "競爭對手都在衝檔期，客人一早就在搶限量品。物流中心能不能撐住？", defaultOption: "normal",
      when: (c: GCtx, v?: GState) => {
        const m = calendarDay(c.day).m;
        return !!v && fcOf(v) > 0 && (m === 11 || m === 12 || m === 6);
      },
      options: [
        { id: "surge", label: "加開臨時班、備足包材", hint: "花 0.8 天成本，85% 機率接下來 4 天營收 +25%", costDays: 0.8, risk: { p: 0.85, effect: "boost", value: 1.25, days: 4 } },
        { id: "normal", label: "維持原本的班表", hint: "不花錢，但 35% 機率客人嫌慢轉去別家、接下來 3 天營收 9 折", costDays: 0, risk: { p: 0.35, effect: "slump", value: 0.9, days: 3 } },
      ],
    },
    {
      id: "breach", icon: "🔓", title: "疑似個資外洩", text: "資安公司通報：有一批會員資料出現在暗網。記者還沒發現，但時間不多。", defaultOption: "hide",
      when: (_c: GCtx, v?: GState) => !!v && fcOf(v) > 0 && (techOf(v).users ?? 0) >= 10_000 && (techOf(v).sec ?? 0) < 2,
      options: [
        { id: "disclose", label: "立刻公告、通知會員並補償", hint: "花 3 天成本，口碑小受損但事件平息", costDays: 3 },
        { id: "hide", label: "先壓著、內部調查", hint: "不花錢，但 55% 機率被媒體揭發、接下來 6 天營收 75 折", costDays: 0, risk: { p: 0.55, effect: "slump", value: 0.75, days: 6 } },
      ],
    },
    {
      id: "outage", icon: "🖥️", title: "系統當機，結帳頁一片空白", text: "促銷高峰伺服器撐不住，客人在社群上直接開罵。", defaultOption: "wait",
      when: (_c: GCtx, v?: GState) => !!v && fcOf(v) > 0,
      options: [
        { id: "scale", label: "緊急擴充雲端機器", hint: "花 0.6 天成本，快速恢復", costDays: 0.6 },
        { id: "wait", label: "等工程師慢慢修", hint: "不花錢，但 45% 機率拖很久、接下來 3 天營收 8 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.8, days: 3 } },
      ],
    },
    {
      id: "fraud_ring", icon: "🕵️", title: "詐欺集團盯上支付", text: "一批盜來的信用卡在加盟店密集刷小額，風控系統亮紅燈。", defaultOption: "ignore",
      when: (_c: GCtx, v?: GState) => !!v && hubsOf(v) > 0,
      options: [
        { id: "block", label: "凍結異常帳號、加強審核", hint: "花 0.6 天成本，損失有限", costDays: 0.6 },
        { id: "ignore", label: "先不處理，月底再對帳", hint: "不花錢，但 50% 機率被刷走一大筆、接下來 4 天營收 85 折", costDays: 0, risk: { p: 0.5, effect: "slump", value: 0.85, days: 4 } },
      ],
    },
    {
      id: "fsa_audit", icon: "📋", title: "金融廳登記檢查（資金決済法）", text: "預付式支付工具要向財務局登記，檢查官來看發行餘額、客戶資金保全與反洗錢制度。", defaultOption: "careless",
      when: (_c: GCtx, v?: GState) => !!v && hubsOf(v) > 0,
      options: [
        { id: "comply", label: "補齊保全文件、做完教育訓練", hint: "花 0.5 天成本，安全過關", costDays: 0.5 },
        { id: "careless", label: "照現況應付", hint: "不花錢，但 45% 機率被命令改善、接下來 4 天營收 8 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.8, days: 4 } },
      ],
    },
    {
      id: "rival_subsidy", icon: "💸", title: "對手電商砸錢補貼搶客", text: "大型平台全館免運加三倍點數，你的會員在比價。", defaultOption: "hold",
      when: (_c: GCtx, v?: GState) => !!v && fcOf(v) > 0,
      options: [
        { id: "match", label: "跟進限時加碼點數", hint: "花 0.5 天成本，客人留下", costDays: 0.5 },
        { id: "hold", label: "不打補貼戰", hint: "不花錢，但 35% 機率會員流失、接下來 5 天營收 9 折", costDays: 0, risk: { p: 0.35, effect: "slump", value: 0.9, days: 5 } },
      ],
    },
    {
      id: "tower_outage", icon: "📵", title: "基地台大規模斷訊", text: "暴雨與停電讓一整區的基地台失聯，客服電話被打爆。", defaultOption: "wait",
      when: (_c: GCtx, v?: GState) => !!v && towersOf(v) > 0,
      options: [
        { id: "genset", label: "派出發電車與維修隊", hint: "花 0.7 天成本，盡快恢復", costDays: 0.7 },
        { id: "wait", label: "等電力公司復電", hint: "不花錢，但 45% 機率拖很久、接下來 3 天營收 85 折", costDays: 0, risk: { p: 0.45, effect: "slump", value: 0.85, days: 3 } },
      ],
    },
    {
      id: "chip_shortage", icon: "🧩", title: "半導體缺貨，交期延後", text: "晶圓廠產能吃緊，機器人與感測器的元件價格飆升。", defaultOption: "spot",
      when: (c: GCtx, v?: GState) => !!v && buysOf(v) > 0 && chipCycle(c.day) > 0.25,
      options: [
        { id: "contract", label: "簽長約鎖定供貨", hint: "花 0.6 天成本，價格穩定", costDays: 0.6 },
        { id: "spot", label: "走現貨市場", hint: "不花錢，但 40% 機率買貴、接下來 4 天營收 9 折", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.9, days: 4 } },
      ],
    },
  ],
  activeLines: (v) => [fcOf(v) > 0 ? "ec" : "", hubsOf(v) > 0 ? "pay" : "", towersOf(v) + wifiOf(v) > 0 ? "net" : "", buysOf(v) > 0 ? "supply" : ""].filter(Boolean),
  /** 純函式的固定開銷估算；真正的每日收支由深度模擬（techDay）算，這裡營收為 0 */
  day: (v, c) => ({
    day: c.day,
    revenue: 0,
    cost:
      fcOf(v) + lockersOf(v) + hubsOf(v) + towersOf(v) + wifiOf(v) + buysOf(v) > 0
        ? TECH.fixedDay + fcOf(v) * TECH.fcDay + lockersOf(v) * TECH.lockerDay + hubsOf(v) * TECH.hubDay + towersOf(v) * TECH.towerDay + wifiOf(v) * TECH.wifiDay + buysOf(v) * TECH.buyDay
        : 0,
    m: {},
  }),
  // 取貨櫃站（+0.4%／座，上限 +1.2%）與館內網路（+0.3%／個，上限 +0.9%，進階分析 ×1.4）讓站前客流上升（merge 之後再夾 +4%）；口碑太差就沒有
  fx: (v) => {
    const t = lockerTrafficOf(lockersOf(v)) + wifiTrafficOf(wifiOf(v), wifiOf(v) > 0 ? (techOf(v).ana ?? 0) : 0);
    return t > 0 && (techOf(v).rep ?? 50) >= 40 ? { stationTraffic: 1 + t } : {};
  },
  season: (day) =>
    ({
      1: "新年福袋與初賣；寒假網購多",
      2: "情人節；日本國內物流平穩",
      3: "新生活開學季：家電與寢具",
      4: "新年度開始；黃金週前備貨",
      5: "黃金週：宅配壓力大、旅行用品",
      6: "年中慶；母親節後的中元禮盒",
      7: "夏季折扣；中元送禮",
      8: "盂蘭盆：物流量下滑、手機遊戲儲值多",
      9: "換季；新機發表",
      10: "萬聖節與秋季折扣；準備雙 11",
      11: "雙 11、黑色星期五：全年最大檔期，訂單與支付額都暴增",
      12: "年末商戰、聖誕禮物與歲末大掃除",
    } as Record<number, string>)[calendarDay(day).m] ?? "平常月份",
  tips: [
    "電商的訂單是「會員 × 下單機率 × 旺季」，上限看物流中心的出貨量；出不去的訂單會變成晚到，口碑掉、會員也流失得更快。",
    "店內取貨走商場的取貨櫃站：成本比宅配低，商場有店才能全速運作，還會順便帶來站前客流。取貨櫃站不夠，多的單照樣宅配。",
    "支付要蓋營運中心才開得了；商場自己的店算免費加盟，外部加盟店要靠開拓團隊慢慢談。手續費 3%、付給外部網路 1.8%，被盜刷的損失靠資安壓低。",
    "點數還元是負債：發出去的點數沒兌換前都算你欠客人的；失效率約 20%、每天約兌換掉 4%。還元越高訂單越多、會員越不容易流失，但電商的毛利很薄，大約 2 級最划算、3 級反而吃掉利潤。",
    "價格：網購比實體敏感，標價高一成訂單掉將近兩成。配送費方案和促銷是成長與毛利的調節旋鈕。",
    "資安 1 級讓被盜刷降到六成、2 級降到三成半，也不會再發生個資外洩事件；但每天要付固定的費用。",
    "基地台是穩定的訂閱收入，但要花時間把訂閱戶養起來（每天往上限靠 3%）；館內網路向商場的店收服務費，涵蓋的店數看商場有幾間店。",
    "大數據客流分析只量測「已經發生」的商場客流，不會預測明天；基本版誤差約 ±12%、進階版 ±5%，每天要付分析費，換來向店家收報告費和更好的動線（站前客流加成 ×1.15／×1.4）。",
    "半導體景氣有循環（和股市裡東海セミコン、黒潮ロボティクス的景氣訊號是同一條）：景氣熱時元件貿易多賺、但也容易缺貨；景氣冷時貿易變薄。",
    "採購中心讓自己集團商場的科技研發費打折：第 1–3 座每座 5%，之後遞減，最多 20%，並和物流事業的採購折扣共用這個上限。研發費是一次性的，不要為了折扣而多蓋。",
  ],
};
