// 各事業的營運看板（docs/reality-overhaul-plan.md §12）：每日冒出要裁決的事，據點狀態影響營收。
import { OPS_EVENT_BY_ID, applyOpsChoice, opsCost, opsDaily, opsMult, vScale, type MallState, type OpsGroup, type TimeInfo } from "@coidle/shared";
import { addLog } from "./state";
import { credit, pay, walletOf } from "./wallet";

const groups = (s: MallState): [string, OpsGroup][] => Object.entries((s.ventures ?? {}) as unknown as Record<string, OpsGroup | undefined>).filter((e): e is [string, OpsGroup] => !!e[1]);
const nameOf = (v: OpsGroup, key: string): string => (v as { name?: string }).name ?? key;

export function opsVenturesDaily(s: MallState, time: TimeInfo): void {
  let i = 0;
  for (const [key, v] of groups(s)) {
    const kind = key.split("#")[0]!;
    for (const line of opsDaily(kind, ++i, v, time.day, time.month, s.seed)) addLog(s, "info", `「${nameOf(v, key)}」${line}`);
    const extra = Math.round((v.last?.revenue ?? 0) * (opsMult(kind, v) - 1));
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
