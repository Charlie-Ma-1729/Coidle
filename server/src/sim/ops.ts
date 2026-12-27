// 各事業的營運看板（docs/reality-overhaul-plan.md §12）：每日冒出要裁決的事，據點狀態影響營收。
import { AGENCY, OPS_EVENT_BY_ID, agencyDaily, agencySignBlocker, applyOpsChoice, brandById, busyOf, newDeal, opsCost, opsDaily, opsMult, linkBonus, linkCtx, vScale, type AgencyState, type MallState, type OpsGroup, type TimeInfo } from "@coidle/shared";
import { createRng, hash32 } from "./rng";
import { addLog } from "./state";
import { credit, pay, walletOf } from "./wallet";

const groups = (s: MallState): [string, OpsGroup][] => Object.entries((s.ventures ?? {}) as unknown as Record<string, OpsGroup | undefined>).filter((e): e is [string, OpsGroup] => !!e[1]);
const nameOf = (v: OpsGroup, key: string): string => (v as { name?: string }).name ?? key;

export function opsVenturesDaily(s: MallState, time: TimeInfo): void {
  let i = 0;
  const ctx = linkCtx(s.ventures as unknown as Record<string, unknown> | undefined, !!s.hq?.cardRate);
  for (const [key, v] of groups(s)) {
    const kind = key.split("#")[0]!;
    for (const line of opsDaily(kind, ++i, v, time.day, time.month, s.seed)) addLog(s, "info", `「${nameOf(v, key)}」${line}`);
    if (kind === "tech") agencyRun(s, v, time);
    const extra = Math.round((v.last?.revenue ?? 0) * (opsMult(kind, v) - 1 + linkBonus(kind, ctx)));
    if (!extra) continue;
    const g = v as Parameters<typeof credit>[1];
    if (extra > 0) credit(s, g, extra);
    else pay(s, g, -extra);
    s.today.revenue += extra;
    s.totalRevenue += extra;
    v.profit = (v.profit ?? 0) + extra;
  }
}

export function opsChoice(s: MallState, key: string, id: number, optionId: string): string | null {
  const v = (s.ventures as unknown as Record<string, OpsGroup | undefined> | undefined)?.[key];
  const c = v?.ops?.q?.find((x) => x.id === id);
  if (!v || !c) return "這件事已經處理過了";
  const opt = OPS_EVENT_BY_ID[c.ev]?.options.find((o) => o.id === optionId);
  if (!opt) return "沒有這個選項";
  const cost = opsCost(v, opt, vScale(30_000));
  const g = v as Parameters<typeof pay>[1];
  if (cost > 0) {
    if (walletOf(s, g) < cost) return "事業的資金不足";
    pay(s, g, cost);
    s.today.fixed += cost;
    v.profit = (v.profit ?? 0) - cost;
  }
  addLog(s, "info", `「${nameOf(v, key)}」${applyOpsChoice(v, c, optionId, s.seed)}。`);
  return null;
}

type Agent = OpsGroup & { agency?: AgencyState };

function agencyRun(s: MallState, v: Agent, time: TimeInfo): void {
  if (!v.agency?.deals?.length) return;
  const r = agencyDaily(v.agency, time.day, busyOf("tech", time.month), {
    logistics: groups(s).some(([k]) => k.split("#")[0] === "logistics"),
    shops: s.shops.length,
    noise: (i) => createRng(hash32(hash32(s.seed ^ 0xa6e, time.day), i)).next(),
  });
  const g = v as Parameters<typeof credit>[1];
  if (r.revenue) credit(s, g, r.revenue);
  if (r.buy + r.cost) pay(s, g, r.buy + r.cost);
  s.today.revenue += r.revenue;
  s.totalRevenue += r.revenue;
  s.today.fixed += r.buy + r.cost;
  v.profit = (v.profit ?? 0) + r.revenue - r.buy - r.cost;
  for (const line of r.logs) addLog(s, "info", line);
}

export function agencyCommand(s: MallState, key: string, op: string, brand: string, level: string | undefined, day: number): string | null {
  const v = (s.ventures as unknown as Record<string, Agent | undefined> | undefined)?.[key];
  if (!v || key.split("#")[0] !== "tech") return "要有科技事業";
  const a = (v.agency ??= {});
  const b = brandById(brand);
  if (!b) return "沒有這個品牌";
  const deal = a.deals?.find((d) => d.brand === brand);
  if (op === "level") {
    if (!deal) return "沒有代理這個品牌";
    if (level !== "low" && level !== "mid" && level !== "high") return "進貨量無效";
    deal.level = level;
    return null;
  }
  if (op === "drop") {
    if (!deal) return "沒有代理這個品牌";
    const back = Math.round(deal.stock * 0.4);
    if (back) credit(s, v as Parameters<typeof credit>[1], back);
    v.profit = (v.profit ?? 0) + back;
    a.deals = a.deals!.filter((d) => d !== deal);
    addLog(s, "info", `📦 中止 ${b.name} 代理，庫存清掉。`);
    return null;
  }
  const why = agencySignBlocker(a, brand);
  if (why) return why;
  const fee = AGENCY.fee[b.tier]!;
  const g = v as Parameters<typeof pay>[1];
  if (walletOf(s, g) < fee) return "事業的資金不足";
  pay(s, g, fee);
  s.today.fixed += fee;
  v.profit = (v.profit ?? 0) - fee;
  (a.deals ??= []).push(newDeal(brand, day));
  addLog(s, "info", `🌐 取得 ${b.name}（${b.what}）的代理權。`);
  return null;
}
