// 分店選址：建置指令帶 station 時記下站別、補收／退差額；收掉時把那一間的站別拿掉。
import { PLACE_ASSETS, placeCost, specOfKey, stationById, ordersOf, type GState, type MallState } from "@coidle/shared";
import { credit, walletOf } from "./wallet";

const total = (v: GState, asset: string): number => (v.assets[asset] ?? 0) + ordersOf(v).reduce((n, o) => (o.slot === `a:${asset}` ? n + o.n : n), 0);

export function withPlaces(s: MallState, key: string, station: unknown, run: () => string | null): string | null {
  const v = (s.ventures as unknown as Record<string, GState> | undefined)?.[key];
  if (!v) return run();
  const before = Object.fromEntries(PLACE_ASSETS.map((a) => [a, total(v, a)]));
  const st = typeof station === "string" ? stationById(station) : undefined;
  if (station !== undefined && !st) return "沒有這個車站";
  const cash = walletOf(s, v);
  const err = run();
  if (err) return err;
  for (const asset of PLACE_ASSETS) {
    const delta = total(v, asset) - before[asset]!;
    if (!delta) continue;
    const a = specOfKey(key)?.assets.find((x) => x.id === asset);
    const list = (v.places?.[asset] ?? []).slice(0, before[asset]);
    while (list.length < before[asset]!) list.push("");
    if (delta > 0) {
      if (st && delta === 1) {
        if (list.includes(st.id)) return "這一站已經有一間了";
        const extra = placeCost(a?.cost ?? 0, st.id) - (a?.cost ?? 0);
        // 原指令已經扣了基本價；大站另外補、小站退差額
        if (extra > 0 && walletOf(s, v) < extra) return `資金不足（${st.name}要 ${placeCost(a!.cost, st.id).toLocaleString("en-US")}）`;
        credit(s, v, -extra);
        v.profit -= extra;
        s.today.fixed += Math.min(extra, Math.max(0, cash));
        list.push(st.id);
      }
    } else {
      const at = st ? list.indexOf(st.id) : -1;
      const gone = list.splice(at >= 0 ? at : list.length - 1, 1)[0];
      // 退款跟著當初的站別（原指令按基本價退）
      const adj = Math.round((placeCost(a?.cost ?? 0, gone || undefined) - (a?.cost ?? 0)) * (a?.refund ?? 0));
      credit(s, v, adj);
      v.profit += adj;
    }
    if (list.some(Boolean)) (v.places ??= {})[asset] = list;
    else if (v.places) delete v.places[asset];
  }
  return null;
}
