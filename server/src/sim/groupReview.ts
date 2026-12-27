// 集團層決策工具（P6）：每期業績考核 → 連續未達標要「改善計畫」或「撤退」；集團品牌的增減。規則在 shared/src/game/groupReview.ts。
import { ALL_VENTURE_BY_KIND, REVIEW, brandOf, clampBrand, groupMode, planFee, reviewResult, specOfKey, ventureAssetValue, type GState, type MallState } from "@coidle/shared";
import { addLog } from "./state";
import { pay } from "./wallet";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const kindOf = (key: string): string => key.split("#")[0]!;
const nameOf = (v: GState, key: string): string => v.name ?? specOfKey(key)?.name ?? key;
const costOf = (key: string): number => ALL_VENTURE_BY_KIND[kindOf(key)]?.cost ?? 0;

/** 品牌加減（夾在 0–100）。沒有集團就沒有品牌 */
export function addBrand(s: MallState, delta: number): void {
  if (!s.group) return;
  s.group.brand = { score: clampBrand(brandOf(s.group) + delta) };
}

/** 每日：到期就考核一次。沒有考核狀態的（舊事業）從今天開始算第一期；有待決定的改善計畫逾期就自動採改善（再扣品牌） */
export function reviewDaily(s: MallState, v: GState, key: string, day: number, net = 0): void {
  if (!s.group) return;
  if (!v.rv) {
    v.rv = { acc: net, start: day, fails: 0, passes: 0 };
    return;
  }
  const rv = v.rv;
  rv.acc += net;
  if (rv.plan) {
    if (day >= rv.plan.deadline) {
      addBrand(s, REVIEW.brandPlanTimeout);
      applyImprove(s, v, key, day);
      addLog(s, "warn", `📋 「${nameOf(v, key)}」的改善計畫逾期沒有決定，已自動採用改善計畫（品牌 ${REVIEW.brandPlanTimeout}）。`);
    }
    return;
  }
  if (day - rv.start < REVIEW.periodDays) return;
  const delta = rv.acc;
  const { ok, target } = reviewResult(delta, costOf(key));
  rv.last = { day, profit: Math.round(delta), target, ok };
  rv.acc = 0;
  rv.start = day;
  if (ok) {
    rv.fails = 0;
    rv.passes++;
    addBrand(s, REVIEW.brandPass);
    addLog(s, "info", `📋 「${nameOf(v, key)}」本期業績考核達標（營運淨利 ${money(delta)}／目標 ${money(target)}），集團品牌 +${REVIEW.brandPass}。`);
    return;
  }
  rv.fails++;
  addBrand(s, REVIEW.brandFail);
  if (rv.fails >= REVIEW.planAfter) {
    rv.plan = { deadline: day + REVIEW.planDays };
    addLog(s, "warn", `📋 「${nameOf(v, key)}」連續 ${rv.fails} 期未達標（本期 ${money(delta)}／目標 ${money(target)}）！${REVIEW.planDays} 天內要決定「改善計畫」（付顧問費 ${money(planFee(costOf(key)))}）或「撤退」。`);
  } else {
    addLog(s, "warn", `📋 「${nameOf(v, key)}」本期未達標（營運淨利 ${money(delta)}／目標 ${money(target)}），集團品牌 ${REVIEW.brandFail}。下期再沒達標就要決定改善計畫或撤退。`);
  }
}

function applyImprove(s: MallState, v: GState, key: string, day: number): void {
  const fee = planFee(costOf(key));
  pay(s, v, fee);
  s.today.fixed += fee;
  v.profit -= fee;
  if (v.rv) {
    delete v.rv.plan;
    v.rv.fails = Math.max(0, REVIEW.planAfter - 1); // 再一期沒達標就又要決定
    v.rv.acc = 0;
    v.rv.start = day;
  }
}

/** 掌權者決定：改善（付顧問費、重新計一期）或撤退 */
export function reviewChoice(s: MallState, key: string, choice: string, day: number): Err {
  const v = (s.ventures as Record<string, GState | undefined> | undefined)?.[key];
  if (!v || !v.rv?.plan) return "這個事業沒有待決定的改善計畫";
  if (choice === "withdraw") return withdrawVenture(s, key);
  if (choice !== "improve") return "請選擇改善計畫或撤退";
  const fee = planFee(costOf(key));
  if ((v.cash ?? s.funds) < fee) return `事業現金不足（顧問費 ${money(fee)}）`;
  applyImprove(s, v, key, day);
  addLog(s, "info", `📋 「${nameOf(v, key)}」採用改善計畫，付顧問費 ${money(fee)}，重新計一期。`);
  return null;
}

/** 撤退：把事業結束，現金與資產回收價值（單位成本 × 回收比例）併回集團庫。合資、有標案在身的事業不能撤退 */
export function withdrawVenture(s: MallState, key: string, rate = 1): Err {
  const spec = specOfKey(key);
  const v = (s.ventures as Record<string, GState | undefined> | undefined)?.[key];
  if (!spec || !v) return "沒有這個事業";
  if (!s.group) return "要有集團才能撤退事業";
  if (v.jv) return "合資事業要先和夥伴解散合資才能撤退";
  const tn = v.tn;
  if (tn && (tn.contracts.length > 0 || Object.keys(tn.bids).length > 0)) return "還有履約中的標案合約或投標中的案子，不能撤退";
  if (Object.values(s.group.tj?.bids ?? {}).some((b) => key in b.shares)) return "這個事業還在共同企業體的投標裡，不能撤退";
  if (v.cmIn?.deals.length) return "這個事業還有承包中的委託，不能撤退（先在「集團間往來」卡結束委託）";
  if (Object.keys((v.deep?.finance as { lend?: { loans?: object } } | undefined)?.lend?.loans ?? {}).length > 0) return "還有放款沒收回（借款人還沒還清），不能撤退";
  const refund = Math.round(ventureAssetValue(key, v) * rate);
  const cash = v.cash ?? 0;
  const total = Math.round(refund + cash);
  const name = nameOf(v, key);
  if (groupMode(s)) s.group.treasury = (s.group.treasury ?? 0) + total;
  else s.funds += refund;
  delete (s.ventures as Record<string, unknown>)[key];
  addBrand(s, REVIEW.brandWithdraw);
  addLog(s, "info", `🏳️ 撤退事業「${name}」：資產回收 ${money(refund)}${cash !== 0 ? `、現金結清 ${money(cash)}` : ""}，併回集團庫（品牌 ${REVIEW.brandWithdraw}）。`);
  return null;
}
