// 物流的技術樹（12 項）與長約（A5）。純資料與純函式。設計見 docs/venture-logistics.md §C、§A。
import { ROUTE_BY_ID, SHIPPERS, type ShipperDef } from "./logisticsData";
import type { LogisticsExt } from "./logisticsTypes";
import { vScale } from "../economy";

export interface TechDef {
  id: string;
  branch: "fleet" | "wh" | "digital";
  name: string;
  cost: number;
  days: number;
  /** 需要的許可階 */
  permit?: number;
  desc: string;
}
/** 每次只能研發一項（`techUntil`）。效果寫在 logisticsSim.ts；沒有立即數字效果的在說明裡寫清楚。 */
export const TECHS: TechDef[] = [
  { id: "recorder", branch: "fleet", name: "行車記錄器", cost: vScale(1_500_000), days: 16, desc: "事故機率 −15%" },
  { id: "eco", branch: "fleet", name: "エコドライブ教育", cost: vScale(2_000_000), days: 24, desc: "全車隊油耗 −10%" },
  { id: "ev", branch: "fleet", name: "電動化（EV）", cost: vScale(4_000_000), days: 40, desc: "輕バン與 2t 的油耗 −45%（改吃電）" },
  { id: "backhaul", branch: "fleet", name: "回程貨媒合", cost: vScale(3_000_000), days: 48, desc: "長途（L／XL）幹線耗運力 −8%（只跑近距離線的玩家用不到）" },
  { id: "wms", branch: "wh", name: "倉庫管理系統（WMS）", cost: vScale(2_500_000), days: 32, desc: "儲位使用率上限 +8 點" },
  { id: "coldchain", branch: "wh", name: "冷鏈強化", cost: vScale(3_000_000), days: 40, desc: "冷鏈貨損 −50%、冷鏈貨主市占 +3%" },
  { id: "autowh", branch: "wh", name: "自動倉庫", cost: vScale(12_000_000), days: 64, permit: 7, desc: "儲位 ×1.4、倉庫人事與維運成本 −15%" },
  { id: "app", branch: "digital", name: "配車アプリ", cost: vScale(2_500_000), days: 24, desc: "貨單與路線板顯示每條路線的利潤預估；派車微調 +1% 運價" },
  { id: "gps", branch: "digital", name: "動態管理（GPS）", cost: vScale(4_000_000), days: 32, desc: "準點率 +2 點" },
  { id: "forecast", branch: "digital", name: "需要予測", cost: vScale(4_000_000), days: 40, desc: "更準的備貨：全路線市占 +6%" },
  { id: "portal", branch: "digital", name: "荷主ポータル", cost: vScale(3_000_000), days: 32, desc: "貨主更放心：全路線市占 +5%，信用上升速度 ×1.25" },
  { id: "aidispatch", branch: "digital", name: "AI 配車", cost: vScale(18_000_000), days: 56, permit: 7, desc: "派車效率 +7%（耗運力 ×0.93）" },
];
export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));
export const hasTech = (st: Pick<LogisticsExt, "tech">, id: string): boolean => !!st.tech?.includes(id);

// ── 長約（A5）
export interface ContractOffer {
  id: string;
  entity: string;
  route: string;
  /** 每天保證幾趟 */
  jobs: number;
  /** 長約價（公開價倍率，固定） */
  price: number;
  /** 需要的信用 */
  minRep: number;
}
export interface Contract {
  id: string;
  entity: string;
  route: string;
  jobs: number;
  price: number;
  /** 到期日（遊戲日） */
  until: number;
  since: number;
}
/** 長約張數上限（依許可階）：P2 起 2 張，之後每階 +1，P6 滿 6 張 */
export const contractCap = (permit: number): number => (permit < 2 ? 0 : Math.min(6, permit));
export const CONTRACT_DAYS = [30, 60, 90] as const;
/** 長約價：比最佳公開價（約 ×1.2）略低，換保證趟數與固定客戶 */
export const CONTRACT_PRICE = 1.1;
/** 固定客戶不用等貨與揀貨：耗運力 ×0.9 */
export const CONTRACT_SLOTS = 0.9;
/** 違約：保證趟數沒做到的部分，每趟賠運價的 30% */
export const CONTRACT_PENALTY = 0.3;

/** 目前可簽的長約：貨主解鎖且路線已開通；趟數＝貨主日量的 45%（至少 1）；純函式（不隨日期變，簽約後才固定） */
export function contractOffers(st: LogisticsExt, unlocked: (sh: ShipperDef) => boolean, routeOk: (routeId: string) => boolean): ContractOffer[] {
  const out: ContractOffer[] = [];
  for (const sh of SHIPPERS) {
    if (!unlocked(sh)) continue;
    for (const [rid, w] of sh.routes) {
      if (!ROUTE_BY_ID[rid] || !routeOk(rid) || !st.routes[rid]?.open) continue;
      const jobs = Math.max(1, Math.floor(sh.baseJobs * w * 0.45));
      out.push({ id: `${sh.entity}|${rid}`, entity: sh.entity, route: rid, jobs, price: CONTRACT_PRICE, minRep: Math.max(sh.minRep, 40) });
    }
  }
  return out;
}
