// finance（金融業）的事業規格：開辦費、資產（分行）、手續費倍率、事件。每日收支在 financeRules.ts 的 financeDay。
// 註冊時 registerSpec 會把開辦費與資產單價放大（×scale），資產上限 ×capMult；規則表自己的金額已經 vScale。
import { assetOf, type GCtx, type GDay, type GState, type VentureSpec } from "../ventureKit";
import { cardFx } from "./financeCard";
import { FIN, finBranchMax, finSeason, financeDay } from "./financeRules";

export const FINANCE_SPEC: VentureSpec = {
  kind: "finance",
  name: "金融業",
  icon: "🏦",
  blurb:
    "設立金融機構，在商場與街上開分行辦理匯款、帳戶與理財。金融業要求最嚴：集團、商場 Lv.7、鎖定一大筆準備金、12 個遊戲月沒有逾期與重整、稽查沒有重大違規。準備金鎖在事業帳上，不能撥走也不能當開辦費花掉；之後的信用卡點數、保險與證券都要靠它撐腰。",
  cost: FIN.openCost,
  minLevel: FIN.minLevel,
  assets: [
    { id: "center", name: "發卡中心", icon: "💳", unit: "座", cost: 5_000_000, refund: 0.3, max: (lv: number) => Math.max(0, lv - 6), hint: "每座撐 8,000 位卡友；要有發卡中心才收得到新卡友" },
    { id: "broker", name: "證券營業所", icon: "📈", unit: "間", cost: 3_000_000, refund: 0.3, max: finBranchMax, hint: "每間一天最多處理 150 筆委託；行情越熱委託越多、手續費越多，休市日只付固定費" },
    { id: "branch", name: "分行", icon: "🏦", unit: "間", cost: 3_000_000, refund: 0.3, max: finBranchMax, hint: "每間一天最多辦理 5 件業務；沒業務也要付行員與保全" }],
  prices: [{ id: "fee", label: "手續費倍率", hint: "約 ×1.2 內客人接受，再高就改去別家銀行" }],
  lines: [{ id: "retail", name: "零售金融" }],
  metrics: [
    { id: "demand", label: "業務需求（件）", fmt: "dec1" },
    { id: "cases", label: "辦理（件）", fmt: "dec1" },
    { id: "util", label: "分行利用率", fmt: "pct" },
    { id: "reserve", label: "鎖定準備金", fmt: "yen" },
    { id: "seasonX", label: "季節", fmt: "x2" },
    { id: "heat", label: "行情熱度", fmt: "x2" },
    { id: "orders", label: "證券委託（筆）", fmt: "dec1" },
    { id: "holders", label: "卡友（人）", fmt: "int" },
    { id: "spend", label: "刷卡額", fmt: "yen" },
    { id: "liab", label: "未兌換點數（負債）", fmt: "yen" },
    { id: "issued", label: "發行點數", fmt: "yen" },
  ],
  eventPct: 5,
  events: [
    {
      id: "bank_run", icon: "🏃", title: "網路謠言：分行要擠兌？", text: "社群上有人說這間銀行資金吃緊，櫃台前開始排隊。", defaultOption: "silent",
      when: (_c: GCtx, v?: GState) => !!v && assetOf(v, "branch") > 0,
      options: [
        { id: "announce", label: "公布準備金、延長營業時間", hint: "花 0.6 天成本，立刻平息", costDays: 0.6 },
        { id: "silent", label: "不回應", hint: "不花錢，但 50% 機率擴大、接下來 4 天營收 8 折", costDays: 0, risk: { p: 0.5, effect: "slump", value: 0.8, days: 4 } },
      ],
    },
    {
      id: "audit", icon: "🧾", title: "金融廳例行檢查", text: "金融廳派人來查帳與內控。", defaultOption: "ignore",
      options: [
        { id: "prepare", label: "全力備查", hint: "花 0.4 天成本，順利過關", costDays: 0.4 },
        { id: "ignore", label: "照常營業", hint: "不花錢，但 25% 機率被要求改善（罰約 4 天成本）", costDays: 0, risk: { p: 0.25, effect: "fine", value: 4 } },
      ],
    },
    {
      id: "fraud", icon: "🕵️", title: "詐騙集團盯上客戶", text: "有客人被詐騙集團騙走存款，投訴到分行。", defaultOption: "waive",
      when: (_c: GCtx, v?: GState) => !!v && assetOf(v, "branch") > 0,
      options: [
        { id: "refund", label: "先行補償並加強警示", hint: "花 0.5 天成本，口碑不受損", costDays: 0.5 },
        { id: "waive", label: "依規定不負責", hint: "不花錢，但 40% 機率被媒體報導、接下來 3 天營收 9 折", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.9, days: 3 } },
      ],
    },
  ],
  activeLines: (v: GState) => (assetOf(v, "branch") + assetOf(v, "broker") > 0 ? ["retail"] : []),
  day: (v: GState, c: GCtx): GDay => financeDay(v, c), // 集團卡（cardDay）在伺服器 daily 接上，因為要先讀商場當天的來客與會員
  fx: (v: GState) => cardFx(v),
  season: (day: number) => (finSeason(day) >= 1.15 ? "決算期／獎金季：手續費旺" : finSeason(day) < 1 ? "淡季：客戶縮手" : "平常月份"),
  tips: ["準備金鎖在事業帳上：它是門檻，也是之後承保、發卡的底氣；沒有它，新單一律停。", "8.0 只有分行的手續費收入；信用卡點數、保險、證券手續費與放款會一期一期加上去。"],
};
