// 各事業主畫面的「下一步」：依序的起步步驟，第一個還沒做到的就是現在該做的事。純邏輯（可測）。
import { clinicsOf, fcOf, hubsOf, keibaSiteOf, lockersOf, lotsOf, outletsOf, plantsOf, shelvesOf, storesOf, towersOf, type GState } from "@coidle/shared";

export interface Step {
  label: string;
  /** 做這一步要到哪個分頁 */
  tab: string;
  done: boolean;
}

const asset = (v: GState, id: string): number => v.assets?.[id] ?? 0;
const deep = <T,>(v: GState, kind: string): T | undefined => (v.deep as Record<string, unknown> | undefined)?.[kind] as T | undefined;
const step = (label: string, tab: string, done: boolean): Step => ({ label, tab, done });

export function stepsOf(kind: string, v: GState): Step[] {
  switch (kind) {
    case "logistics":
      return [
        { label: "買第一輛貨車", tab: "fleet", done: (v.assets.trucks ?? 0) > 0 },
        { label: "到貨單板接單、跑出第一筆營收", tab: "board", done: (v.last?.revenue ?? 0) > 0 },
        { label: "蓋冷藏倉接低溫貨", tab: "wh", done: (v.assets.cold ?? 0) > 0 },
      ];
    case "hotel":
      return [
        { label: "在地圖上選第一個館址", tab: "geo", done: !!(v.deep?.hotel as { site?: string } | undefined)?.site },
        { label: "備好客房、開始接客", tab: "revenue", done: (v.assets.rooms ?? 0) > 0 && (v.last?.revenue ?? 0) > 0 },
        { label: "加開溫泉", tab: "ops", done: (v.assets.onsen ?? 0) > 0 },
      ];
    case "staffing": {
      const s = v as unknown as { workers?: number; classes?: number };
      return [step("招募第一批派遣人員", "disp", (s.workers ?? 0) > 0), step("開第一個補習班級", "class", (s.classes ?? 0) > 0)];
    }
    case "finance":
      return [step("開第一間分行", "branch", (v.assets.branch ?? 0) > 0), step("設發卡中心", "card", (v.assets.center ?? 0) > 0)];
    case "food":
      return [
        step("蓋第一座中央廚房", "plant", plantsOf(v) > 0),
        step("拿到超市櫃位", "shelf", shelvesOf(v) > 0),
        step("研發第一個自有品牌", "brand", (deep<{ brands?: unknown[] }>(v, "food")?.brands?.length ?? 0) > 0),
        step("開第一間外食分店", "sales", outletsOf(v).length > 0),
      ];
    case "pharma":
      return [
        step("開第一家藥妝店", "store", storesOf(v) > 0),
        step("取得診所許可、開診所", "clinic", clinicsOf(v) > 0),
        step("投入第一個製藥研發", "rnd", (deep<{ rnd?: { projects?: unknown[] } }>(v, "pharma")?.rnd?.projects?.length ?? 0) > 0),
      ];
    case "tech":
      return [
        step("蓋第一座物流中心", "fc", fcOf(v) > 0),
        step("裝取貨置物櫃", "locker", lockersOf(v) > 0),
        step("建支付據點", "pay", hubsOf(v) > 0),
        step("蓋基地台", "data", towersOf(v) > 0),
      ];
    case "keiba":
      return [step("選定賽馬場用地", "map", !!keibaSiteOf(v)), step("蓋好跑道與場地", "map", asset(v, "course") > 0), step("蓋第一區看台", "stand", asset(v, "stand") > 0), step("蓋廄舍收寄養馬", "stable", asset(v, "stable") > 0)];
    case "estate":
      return [step("在地圖上買第一塊地", "geo", lotsOf(v).length > 0)];
    case "rail":
      return [step("鋪第一段軌道", "ops", asset(v, "tracks") > 0), step("蓋兩座車站", "ops", asset(v, "stations") >= 2), step("買第一列車", "ops", asset(v, "trains") > 0)];
    case "ads":
      return [step("簽下第一個廣告主", "report", (deep<{ contracts?: unknown[] }>(v, "ads")?.contracts?.length ?? 0) > 0)];
    case "energy":
      return [step("申請第一個發電場址", "report", (deep<{ sites?: unknown[] }>(v, "energy")?.sites?.length ?? 0) > 0)];
    default:
      return [];
  }
}

export function nextOf(kind: string, v: GState, scene: string): { text: string; tab: string; tag: string; urgent?: boolean } {
  if (v.event) return { text: "有突發事件等你決定", tab: "sum", tag: "下一步", urgent: true };
  const steps = stepsOf(kind, v);
  const i = steps.findIndex((s) => !s.done);
  if (i >= 0) return { text: steps[i]!.label, tab: steps[i]!.tab, tag: `新手 ${i + 1}/${steps.length}` };
  const net = v.last ? v.last.revenue - v.last.cost : 0;
  if (net < 0) return { text: "昨天虧錢了，看看總覽哪裡花太多", tab: "sum", tag: "下一步" };
  return { text: "一切順利，回場景看看現場", tab: scene, tag: "下一步" };
}
