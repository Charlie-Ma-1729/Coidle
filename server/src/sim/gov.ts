// 政府案件的每日結算：設施與委託的收支、再開發完工後的收益、事業特許的利潤加成；到期提醒與違約收回。
import { AUCTION, CASE_BY_ID, CERTS, certsOf, CONSUMPTION_STANDARD, LICENSE_BY_ID, taxPortion, type CaseDef, type HeldCase, type MallState } from "@coidle/shared";
import { addLog } from "./state";
import { credit } from "./wallet";

/** 到期前幾天提醒 */
const REMIND_DAYS = 14;
/** 特許商品一期內最多幾天沒有店在賣（指定店至少七成的天數要營業） */
const IDLE_DAYS = Math.floor(AUCTION.quarterDays * 0.3);

/** 政府往來的錢：集團本部走集團庫（本部沒有商場現金），一般商場走商場現金 */
export const govMoney = (s: MallState): number => (s.hq ? (s.group?.treasury ?? 0) : s.funds);
export function govPay(s: MallState, delta: number): void {
  if (s.hq && s.group) s.group.treasury = (s.group.treasury ?? 0) + delta;
  else s.funds += delta;
}

/** 違約原因；沒有違約就是 null */
function breach(s: MallState, c: CaseDef, held: HeldCase): string | null {
  if ((c.cat === "naming" || c.cat === "public") && s.taxRec?.late !== undefined && s.taxRec.late >= held.from) return "期間內有滯納";
  if ((c.cat === "venture" || c.cat === "sponsor") && c.needs?.length && !Object.keys(s.ventures ?? {}).some((k) => c.needs!.includes(k.split("#")[0] as never))) return "事業沒有繼續營運";
  return null;
}

function contracts(s: MallState, day: number): void {
  for (const held of [...(s.govCases ?? [])]) {
    const c = CASE_BY_ID[held.id];
    if (!c || day < held.from || day > held.until) continue;
    if (day === held.until - REMIND_DAYS) addLog(s, "info", `🏛️ 「${c.name}」再 ${REMIND_DAYS} 天到期。`);
    const why = breach(s, c, held);
    if (!why) continue;
    s.govCases = s.govCases!.filter((h) => h !== held);
    (s.govBan ??= {})[c.cat] = day + AUCTION.quarterDays;
    addLog(s, "warn", `🏛️ 「${c.name}」被收回（${why}），同類案件停權一季。`);
  }
  for (const held of [...(s.licenses ?? [])]) {
    if (day < held.from || day > held.until) continue;
    const name = LICENSE_BY_ID[held.good]?.name ?? held.good;
    if (day === held.until - REMIND_DAYS) addLog(s, "info", `📜 「${name}」特許再 ${REMIND_DAYS} 天到期。`);
    if (s.shops.some((x) => x.id === held.shopId)) continue;
    held.idle = (held.idle ?? 0) + 1;
    if (held.idle <= IDLE_DAYS) continue;
    s.licenses = s.licenses!.filter((h) => h !== held);
    (s.govBan ??= {}).license = day + AUCTION.quarterDays;
    addLog(s, "warn", `📜 「${name}」太久沒有店在賣，特許被收回，停權一季。`);
  }
}

function certify(s: MallState, day: number): void {
  const now = certsOf(s, day);
  for (const id of now) if (!s.certs?.includes(id)) addLog(s, "info", `🏛️ 取得「${CERTS.find((c) => c.id === id)!.name}」認定。`);
  if (now.length) s.certs = now;
  else delete s.certs;
}

export function govDaily(s: MallState, day: number): void {
  contracts(s, day);
  certify(s, day);
  for (const held of s.govCases ?? []) {
    const c = CASE_BY_ID[held.id];
    if (!c || day < held.from || day > held.until) continue;
    if (c.revenue && !(c.buildDays && day < held.from + c.buildDays)) {
      const cost = c.cost ?? 0;
      govPay(s, c.revenue - cost);
      s.today.revenue += c.revenue;
      s.totalRevenue += c.revenue;
      s.today.fixed += cost;
      s.today.outTax += taxPortion(c.revenue, CONSUMPTION_STANDARD);
      held.earned = (held.earned ?? 0) + c.revenue - cost;
    }
    if (!c.bonus) continue;
    for (const [key, v] of Object.entries(s.ventures ?? {}) as [string, { last?: { revenue: number; cost: number }; profit: number } | undefined][]) {
      if (!v?.last || !c.needs?.some((k) => k === key.split("#")[0])) continue;
      const extra = Math.round(Math.max(0, v.last.revenue - v.last.cost) * c.bonus);
      if (!extra) continue;
      credit(s, v as never, extra);
      s.today.revenue += extra;
      s.totalRevenue += extra;
      s.today.outTax += taxPortion(extra, CONSUMPTION_STANDARD);
      v.profit += extra;
      held.earned = (held.earned ?? 0) + extra;
      break;
    }
  }
}
