// 事業間委託的模擬端（D3，規格見 shared/src/game/groupDeals.ts）：
// 發包方每天從集團庫付款（付不出來就終止、品牌 −1），付款通知放進 outbox，伺服器寄給承包方；
// 承包事業收到的款先進 inbox，隔日併進當天營收，履約成本照收款的比例每天扣。錢全部是對方付的，系統不發錢。
import { type CmNote, type GDay, type GState, type MallState } from "@coidle/shared";
import { addBrand } from "./groupReview";
import { addLog } from "./state";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;

/** 發包方：每日付款（在各事業結算之前呼叫） */
export function commissionClientDaily(s: MallState, day: number): void {
  const g = s.group;
  if (!g?.cmOut?.length) return;
  for (const d of [...g.cmOut]) {
    if (day < d.start) continue;
    const notes = (g.cmOutbox ??= []);
    if (day > d.end) {
      g.cmOut.splice(g.cmOut.indexOf(d), 1);
      notes.push({ id: d.id, amount: 0, ended: true });
      addLog(s, "info", `🤝「${d.provider}」的委託到期了，累計付款 ${money(d.paid)}。`);
      continue;
    }
    if (g.treasury === undefined || g.treasury < d.rate) {
      g.cmOut.splice(g.cmOut.indexOf(d), 1);
      notes.push({ id: d.id, amount: 0, ended: true });
      addBrand(s, -1);
      addLog(s, "warn", `🤝 集團庫付不出「${d.provider}」的委託款（每日 ${money(d.rate)}），委託終止、集團品牌 −1。`);
      continue;
    }
    g.treasury -= d.rate;
    d.paid += d.rate;
    notes.push({ id: d.id, amount: d.rate });
  }
  if (g.cmOut.length === 0) delete g.cmOut;
}

/** 取走（並清空）要寄給承包方的付款通知；伺服器寄信用 */
export function drainCmNotes(s: MallState): CmNote[] {
  const g = s.group;
  if (!g?.cmOutbox?.length) return [];
  const out = g.cmOutbox;
  delete g.cmOutbox;
  return out;
}

/** 承包事業：收到的款併進今天的營收、扣履約成本、清掉到期的委託 */
export function commissionProviderDaily(v: GState, day: number, r: GDay): GDay {
  const ci = v.cmIn;
  if (!ci) return r;
  let revenue = r.revenue + ci.inbox;
  let cost = r.cost;
  ci.inbox = 0;
  for (const d of [...ci.deals]) {
    if (day > d.end + 2) ci.deals.splice(ci.deals.indexOf(d), 1); // 多留兩天：最後一天的款可能比我方的日結晚到
    else if (day >= d.start && day <= d.end) cost += d.cost;
  }
  if (ci.deals.length === 0 && ci.inbox === 0) delete v.cmIn;
  return revenue === r.revenue && cost === r.cost ? r : { ...r, revenue, cost };
}

/** 收到發包方的付款通知（信件）：款進承包事業的 inbox；ended＝委託終止，收掉這份帳 */
export function applyCmPay(s: MallState, dealId: number, amount: number, ended: boolean): void {
  for (const v of Object.values(ventures(s))) {
    const d = v.cmIn?.deals.find((x) => x.id === dealId);
    if (!d || !v.cmIn) continue;
    v.cmIn.inbox += amount;
    d.earned += amount;
    if (ended) v.cmIn.deals.splice(v.cmIn.deals.indexOf(d), 1);
    return;
  }
}

/** 承包事業目前有效的委託每日收款合計（算「日營收」上限時要扣掉，不然委託越多上限越高） */
export const commissionRate = (v: GState, day: number): number => (v.cmIn?.deals ?? []).reduce((a, d) => (d.start <= day && day <= d.end ? a + d.rate : a), 0);
