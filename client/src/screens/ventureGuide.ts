// 各事業主畫面的「下一步」：依序的起步步驟，第一個還沒做到的就是現在該做的事。純邏輯（可測）。
import { clinicsOf, fcOf, hubsOf, keibaSiteOf, labsOf, lockersOf, lotsOf, ordersOf, outletsOf, plantsOf, RAIL, shelvesOf, storesOf, towersOf, type GState } from "@coidle/shared";

export interface Step {
  label: string;
  /** 做這一步要到哪個分頁 */
  tab: string;
  done: boolean;
  /** 已經下單／施工中：現在不用再叫玩家做，等到貨 */
  wait?: Wait;
}

export interface Wait {
  text: string;
  /** 到貨／完工的遊戲日 */
  due: number;
}

const asset = (v: GState, id: string): number => v.assets?.[id] ?? 0;
const deep = <T,>(v: GState, kind: string): T | undefined => (v.deep as Record<string, unknown> | undefined)?.[kind] as T | undefined;
const step = (label: string, tab: string, done: boolean, wait?: Wait): Step => ({ label, tab, done, ...(!done && wait ? { wait } : {}) });

/** 最快到的那一筆；沒有就是 undefined */
const soonest = (text: string, dues: number[]): Wait | undefined => (dues.length ? { text, due: Math.min(...dues) } : undefined);
/** 下單中（slot 完全相符，或以「:」結尾時比對前綴） */
const ordered = (v: GState, text: string, ...slots: string[]): Wait | undefined =>
  soonest(text, ordersOf(v).filter((o) => slots.some((s) => (s.endsWith(":") ? o.slot.startsWith(s) : o.slot === s))).map((o) => o.due));

export function stepsOf(kind: string, v: GState): Step[] {
  switch (kind) {
    case "logistics": {
      const truck = ordered(v, "貨車交車中", "a:trucks", "fleet:");
      const trucks = (v.assets.trucks ?? 0) > 0;
      return [
        step("買第一輛貨車", "fleet", trucks, truck),
        step("到貨單板接單、跑出第一筆營收", "board", (v.last?.revenue ?? 0) > 0, trucks ? undefined : truck),
        step("蓋冷藏倉接低溫貨", "wh", (v.assets.cold ?? 0) > 0, ordered(v, "冷藏倉庫施工中", "a:cold", "wh:cold")),
      ];
    }
    case "hotel": {
      const h = deep<{ site?: string; baths?: Record<string, number> }>(v, "hotel");
      const rooms = (v.assets.rooms ?? 0) > 0;
      return [
        step("在地圖上選第一個館址", "geo", !!h?.site),
        step("備好客房、開始接客", "revenue", rooms && (v.last?.revenue ?? 0) > 0, rooms ? undefined : ordered(v, "客房施工中", "a:rooms", "room:")),
        step("加開溫泉", "ops", (v.assets.onsen ?? 0) > 0 || Object.values(h?.baths ?? {}).some((n) => n > 0), ordered(v, "溫泉浴場施工中", "a:onsen", "bath:")),
      ];
    }
    case "staffing": {
      const s = v as unknown as { workers?: number; classes?: number };
      return [
        step("招募第一批派遣人員", "disp", (s.workers ?? 0) > 0, ordered(v, "派遣人員招募中", "w:workers")),
        step("開第一個補習班級", "class", (s.classes ?? 0) > 0, ordered(v, "補習班級開班準備中", "w:classes")),
      ];
    }
    case "finance":
      return [
        step("開第一間分行", "branch", (v.assets.branch ?? 0) > 0, ordered(v, "分行施工中", "a:branch")),
        step("設發卡中心", "card", (v.assets.center ?? 0) > 0, ordered(v, "發卡中心施工中", "a:center")),
      ];
    case "food": {
      const d = deep<{ brands?: unknown[]; rnd?: { done: number }[] }>(v, "food");
      const branded = (d?.brands?.length ?? 0) > 0;
      const brandWait = soonest("自有品牌研發中", (d?.rnd ?? []).map((r) => r.done)) ?? ((v.assets.lab ?? 0) > 0 ? undefined : ordered(v, "研發室施工中", "a:lab"));
      return [
        step("蓋第一座中央廚房", "plant", plantsOf(v) > 0, ordered(v, "食品工廠施工中", "a:plant")),
        step("拿到超市櫃位", "shelf", shelvesOf(v) > 0, ordered(v, "超市櫃位簽約中", "a:shelf")),
        step("研發第一個自有品牌", "brand", branded, brandWait),
        // 沒有品牌開不了分店：研發中就等研發
        step("開第一間外食分店", "sales", outletsOf(v).length > 0, ordered(v, "外食分店裝潢中", "outlet:") ?? (branded ? undefined : brandWait)),
      ];
    }
    case "pharma": {
      const d = deep<{ rnd?: { projects?: unknown[] }; lic?: { state: string; due?: number } }>(v, "pharma");
      const licence = d?.lic?.state === "pending" && d.lic.due !== undefined ? soonest("診所開設許可審查中", [d.lic.due]) : undefined;
      return [
        step("開第一家藥妝店", "store", storesOf(v) > 0, ordered(v, "藥妝店裝潢中", "a:store")),
        step("取得診所許可、開診所", "clinic", clinicsOf(v) > 0, ordered(v, "診所施工中", "a:clinic") ?? licence),
        step("投入第一個製藥研發", "rnd", (d?.rnd?.projects?.length ?? 0) > 0, labsOf(v) > 0 ? undefined : ordered(v, "研究所施工中", "a:lab")),
      ];
    }
    case "tech":
      return [
        step("蓋第一座物流中心", "fc", fcOf(v) > 0, ordered(v, "物流中心施工中", "a:fc")),
        step("裝取貨置物櫃", "locker", lockersOf(v) > 0, ordered(v, "取貨櫃施工中", "a:locker")),
        step("建支付據點", "pay", hubsOf(v) > 0, ordered(v, "支付據點施工中", "a:hub")),
        step("蓋基地台", "data", towersOf(v) > 0, ordered(v, "基地台施工中", "a:tower")),
      ];
    case "keiba":
      return [
        step("選定賽馬場用地", "map", !!keibaSiteOf(v)),
        step("蓋好跑道與場地", "map", asset(v, "course") > 0, ordered(v, "跑道與場地施工中", "a:course")),
        step("蓋第一區看台", "stand", asset(v, "stand") > 0, ordered(v, "看台施工中", "a:stand")),
        step("蓋廄舍收寄養馬", "stable", asset(v, "stable") > 0, ordered(v, "廄舍施工中", "a:stable")),
      ];
    case "estate":
      return [step("在地圖上買第一塊地", "geo", lotsOf(v).length > 0)];
    case "rail": {
      // 私鐵的工期在自己的工程佇列裡；同時施工滿 3 件時也只能等
      const queue = deep<{ queue?: { asset: string; due: number }[] }>(v, "rail")?.queue ?? [];
      const building = (id: string, n: number, text: string): Wait | undefined => {
        const mine = queue.filter((q) => q.asset === id);
        if (asset(v, id) + mine.length >= n) return soonest(text, mine.map((q) => q.due));
        return queue.length >= RAIL.maxQueue ? soonest("工程排滿了", queue.map((q) => q.due)) : undefined;
      };
      return [
        step("鋪第一段軌道", "ops", asset(v, "tracks") > 0, building("tracks", 1, "軌道施工中")),
        step("蓋兩座車站", "ops", asset(v, "stations") >= 2, building("stations", 2, "車站施工中")),
        step("買第一列車", "ops", asset(v, "trains") > 0, building("trains", 1, "列車製造中")),
      ];
    }
    case "ads":
      return [step("簽下第一個廣告主", "report", (deep<{ contracts?: unknown[] }>(v, "ads")?.contracts?.length ?? 0) > 0, asset(v, "screens") > 0 ? undefined : ordered(v, "電子看板安裝中", "a:screens"))];
    case "energy":
      return [step("申請第一個發電場址", "report", (deep<{ sites?: unknown[] }>(v, "energy")?.sites?.length ?? 0) > 0)];
    default:
      return [];
  }
}

/** today 是遊戲日，用來算「剩幾天」 */
export function nextOf(kind: string, v: GState, scene: string, today: number): { text: string; tab: string; tag: string; urgent?: boolean } {
  if (v.event) return { text: "有突發事件等你決定", tab: "sum", tag: "下一步", urgent: true };
  const steps = stepsOf(kind, v);
  const tag = (i: number): string => `新手 ${i + 1}/${steps.length}`;
  const i = steps.findIndex((s) => !s.done && !s.wait);
  if (i >= 0) return { text: steps[i]!.label, tab: steps[i]!.tab, tag: tag(i) };
  const w = steps.findIndex((s) => !s.done);
  if (w >= 0) return { text: `${steps[w]!.wait!.text}，剩 ${Math.max(0, steps[w]!.wait!.due - today)} 天`, tab: scene, tag: tag(w) };
  const net = v.last ? v.last.revenue - v.last.cost : 0;
  if (net < 0) return { text: "昨天虧錢了，看看總覽哪裡花太多", tab: "sum", tag: "下一步" };
  return { text: "一切順利，回場景看看現場", tab: scene, tag: "下一步" };
}
