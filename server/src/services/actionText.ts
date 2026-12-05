import { CATEGORY_BY_ID, FACILITY_BY_KIND, PERSONAS, STATION_BY_ID, TECH_BY_ID, ZONES, specOfKey, stockGroupOf } from "@coidle/shared";

// 追蹤器的參數 JSON → 一句中文。只挑看得懂的欄位；認不得的不顯示（原始 JSON 在匯出檔）。

export interface NameLookup {
  shop(mallId: number | null, shopId: string): string | undefined;
  user(id: number): string | undefined;
  mall(id: number): string | undefined;
}

const num = (v: unknown) => Number(v).toLocaleString("en-US");
const yen = (v: unknown) => `¥${num(v)}`;
const onOff = (v: unknown) => (v ? "開" : "關");

export function detailText(detail: string, mallId: number | null, names: NameLookup): string {
  let body: Record<string, unknown>;
  try {
    body = ((JSON.parse(detail) as { body?: Record<string, unknown> }).body ?? {}) as Record<string, unknown>;
  } catch {
    return "";
  }
  const type = String(body.type ?? "");
  const out: string[] = [];
  const add = (label: string, v: string | undefined) => v !== undefined && v !== "" && out.push(`${label} ${v}`);
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined || v === null || v === "***") continue;
    const s = String(v);
    if (k === "shopId") add("店鋪", names.shop(mallId, s));
    else if (k === "category") add("業態", CATEGORY_BY_ID[s]?.name);
    else if (k === "station") add("車站", STATION_BY_ID[s]?.name);
    else if (k === "zone") add("區域", ZONES.find((z) => z.id === s)?.name);
    else if (k === "persona") add("客群", PERSONAS.find((p) => p.id === s)?.name);
    else if (k === "kind") add("對象", FACILITY_BY_KIND[s]?.name ?? specOfKey(s)?.name);
    else if (k === "company") add("標的", (stockGroupOf(s) as { name?: string } | undefined)?.name);
    else if (k === "id" && type.endsWith("Tech")) add("科技", TECH_BY_ID[s]?.name);
    else if (k === "userId") add("玩家", names.user(Number(v)));
    else if (k === "mallId") add("商場", names.mall(Number(v)));
    else if (k === "price") add("價格", yen(v));
    else if (k === "amount") add("金額", yen(v));
    else if (k === "capital") add("出資", yen(v));
    else if (k === "qty") add("數量", num(v));
    else if (k === "shares") typeof v === "number" && add("股數", num(v));
    else if (k === "units") add("口數", num(v));
    else if (k === "pct") add("參考價的", `${s}%`);
    else if (k === "level") add("等級", s);
    else if (k === "days") add("天數", s);
    else if (k === "slot") add("店面格位", s);
    else if (k === "open" && type === "setHours") add("開店時間", `${s} 點`);
    else if (k === "close" && type === "setHours") add("打烊時間", `${s} 點`);
    else if (k === "name" || k === "displayName") add("名稱", s);
    else if (k === "text") add("內容", s);
    else if (k === "side") add("方向", v === "buy" ? "買進" : v === "sell" ? "賣出" : undefined);
    else if (k === "paused") add("暫停", onOff(v));
    else if (k === "on" || k === "enabled" || k === "accept") typeof v === "boolean" && add(k === "accept" ? "接受" : "開關", k === "accept" ? (v ? "是" : "否") : onOff(v));
    else if (k === "rent") add("租金", yen(v));
    else if (k === "rush" && v) out.push("急件");
  }
  return out.join("・");
}
