// 合資事業與事業出售的「設施以外的價值」：藝人名冊、食品品牌、藥妝研發成品、科技會員。
// 清算與出售都要算進去，否則經營者可以把現金換成這些東西再解散／出售，少付夥伴（見 docs/venture-jv.md）。純函式、決定性。
import { vScale } from "./economy";
import { ESTATE, buildCostOf, lotCostOf, type EstateLot } from "./estate";
import { APPRAISAL_RATE, askOf, type TalentDeep } from "./deep/talentRules";
import { qualityMult, type FoodDeep } from "./deep/foodRules";
import type { CardState } from "./deep/financeCard";
import type { InsDeep } from "./deep/financeIns";
import { lendOutstanding, type LendDeep } from "./deep/financeLend";
import { jvAssetValue } from "./jv";
import { ordersOf } from "./orders";
import type { GState } from "./ventureKit";
import { specOfKey } from "./ventureKit";

/** 每個食品品牌的基準價值、每個藥妝研發成品、每位科技會員（都 ×vScale，隨單位價值放大） */
export const JV_DEEP = {
  brand: 2_000_000,
  /** 品牌累計生產份數到這個數才算「做出口碑」（工坊作品啟用品牌不用錢，沒有生產紀錄的品牌價值按比例打折） */
  brandMade: 12_000,
  drugProduct: 8_000_000,
  techUser: 300,
} as const;

const ORDER_BACK = 0.3;

/**
 * 設施清算價值（撤退、合資解散、出售、估值共用）。不動產要照每塊地實際的縣價與工程款算，
 * 用規格單價會讓便宜縣份「買進、撤退」套利。
 */
export function ventureAssetValue(key: string, v: GState): number {
  const spec = specOfKey(key);
  if (!spec) return 0;
  const lots = spec.kind === "estate" ? (v.deep?.estate as { lots?: EstateLot[] } | undefined)?.lots : undefined;
  if (!lots) {
    // 下單中的也是資產：有對應規格的照回收率，其他照付款的三成
    const coming = ordersOf(v).reduce((n, o) => {
      const a = spec.assets.find((x) => `a:${x.id}` === o.slot);
      return n + (a ? a.cost * a.refund * o.n : o.paid * ORDER_BACK);
    }, 0);
    return Math.round(jvAssetValue(spec.assets, v.assets ?? {}) + coming);
  }
  const back = (id: string): number => spec.assets.find((a) => a.id === id)?.refund ?? 0;
  return Math.round(
    lots.reduce((n, l) => {
      let x = lotCostOf(l.district, l.pref) * ESTATE.landSale;
      if (l.building) x += buildCostOf(l.building, l.pref) * back(l.building === "housing" ? "housing" : "offices");
      if (l.build) x += buildCostOf(l.build.kind, l.pref) * ESTATE.cancelRefund;
      return n + x;
    }, 0),
  );
}

/** 事業除了設施以外的價值（真實円）。沒有這類資產的種類回傳 0；資料缺欄位一律當 0（舊存檔安全） */
export function jvDeepValue(kind: string, v: GState): number {
  const deep = (v.deep ?? {}) as Record<string, unknown>;
  switch (kind.split("#")[0]) {
    case "talent": {
      const arts = (deep.talent as TalentDeep | undefined)?.artists ?? [];
      return Math.round(arts.reduce((n, a) => n + askOf(a.pop, a.pot) * APPRAISAL_RATE, 0));
    }
    case "food": {
      const brands = (deep.food as FoodDeep | undefined)?.brands ?? [];
      return Math.round(brands.reduce((n, b) => n + vScale(JV_DEEP.brand) * (b.rarity / 100) * qualityMult(b.q) * Math.min(1, (b.made ?? 0) / JV_DEEP.brandMade), 0));
    }
    case "pharma": {
      const products = (deep.pharma as { rnd?: { products?: unknown[] } } | undefined)?.rnd?.products ?? [];
      return products.length * vScale(JV_DEEP.drugProduct);
    }
    case "tech": {
      const users = (deep.tech as { users?: number } | undefined)?.users ?? 0;
      return Math.round(Math.max(0, users) * vScale(JV_DEEP.techUser));
    }
    default:
      return 0;
  }
}

/**
 * 集團估值裡的一個事業：事業現金（含鎖定準備金）＋資產清算價值＋設施以外的價值；
 * 金融業再加放出去的款、扣掉未兌換點數與系統墊付（都是欠人的錢）。合資事業只算自己的那一份。
 */
export function ventureBookValue(v: GState, key: string): number {
  let n = (v.cash ?? 0) + ventureAssetValue(key, v) + jvDeepValue(key, v);
  const fin = (v.deep as { finance?: { card?: CardState; ins?: InsDeep; lend?: LendDeep } } | undefined)?.finance;
  if (fin) n += (fin.lend ? lendOutstanding(fin.lend) : 0) - (fin.card?.liab ?? 0) - (fin.ins?.advance ?? 0);
  return Math.round(n * (1 - (v.jv?.share ?? 0)));
}
