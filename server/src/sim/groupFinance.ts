// 集團借款：借、提前還、每日攤還；還不出來超過期限就重整（變賣事業抵債，剩下的呆帳由銀行認列）。
import { GROUP_FIN, GROUP_LOANS, groupDebt, groupReport, groupLoanDue, type GroupLoanKind, type GState, type MallState } from "@coidle/shared";
import { addLog } from "./state";
import { withdrawVenture } from "./groupReview";

type Err = string | null;
const money = (n: number): string => `¥${Math.round(n).toLocaleString("en-US")}`;

export function groupBorrow(s: MallState, kind: unknown, amount: unknown, day: number): Err {
  const g = s.group;
  if (!g || g.treasury === undefined) return "要有資金分配制的集團才能借款";
  const def = GROUP_LOANS[kind as GroupLoanKind];
  if (!def) return "沒有這種融資";
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < GROUP_FIN.minLoan) return `最少借 ${money(GROUP_FIN.minLoan)}`;
  if ((g.loanBanUntil ?? 0) > day) return "集團剛經過重整，銀行暫時不放款";
  if (g.arrears) return "有逾期沒還的款項，先補上";
  if ((g.loans ?? []).length >= 8) return "同時最多 8 筆借款";
  const { available } = groupReport(s);
  if (amount > available) return `超過授信額度（還能借 ${money(available)}）`;
  g.loans = [...(g.loans ?? []), { id: (g.loanSeq = (g.loanSeq ?? 0) + 1), kind: kind as GroupLoanKind, principal: amount, left: amount, since: day }];
  g.treasury += amount;
  addLog(s, "info", `🏦 集團借入${def.name} ${money(amount)}（${def.termDays} 天攤還）。`);
  return null;
}

export function groupRepay(s: MallState, id: unknown, amount: unknown): Err {
  const g = s.group;
  const loan = g?.loans?.find((l) => l.id === id);
  if (!g || !loan) return "沒有這筆借款";
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1) return "金額要是正整數";
  const n = Math.min(amount, loan.left);
  if ((g.treasury ?? 0) < n) return `集團庫不夠（目前 ${money(g.treasury ?? 0)}）`;
  g.treasury = (g.treasury ?? 0) - n;
  loan.left -= n;
  if (loan.left <= 0) g.loans = g.loans!.filter((l) => l !== loan);
  if (!g.loans?.length) delete g.arrears;
  addLog(s, "info", `🏦 提前還款 ${money(n)}。`);
  return null;
}

export function groupFinanceDaily(s: MallState, day: number): void {
  const g = s.group;
  if (!g?.loans?.length || g.treasury === undefined) return;
  let owed = g.arrears?.amount ?? 0;
  for (const l of g.loans) owed += groupLoanDue(l);
  const paid = Math.max(0, Math.min(g.treasury, owed));
  g.treasury -= paid;
  // 付的錢先抵利息與逾期，本金照「應還本金」的比例沖
  const ratio = owed > 0 ? paid / owed : 1;
  for (const l of g.loans) l.left = Math.max(0, l.left - Math.round(Math.min(l.left, Math.ceil(l.principal / GROUP_LOANS[l.kind].termDays)) * ratio));
  g.loans = g.loans.filter((l) => l.left > 0);
  const short = owed - paid;
  if (short <= 0) {
    delete g.arrears;
    return;
  }
  if (!g.arrears) {
    addLog(s, "warn", `⚠️ 集團還款不足 ${money(short)}。${GROUP_FIN.restructureAfter} 天內補不上，銀行會要求重整。`);
    g.arrears = { amount: short, since: day };
    return;
  }
  g.arrears.amount = short;
  if (day - g.arrears.since < GROUP_FIN.restructureAfter) return;
  // 重整：從資產最大的事業開始變賣，直到集團庫還得清
  const need = groupDebt(g) + short;
  const order = groupReport(s).lines.sort((a, b) => b.assets - a.assets);
  for (const line of order) {
    if ((g.treasury ?? 0) >= need) break;
    if ((s.ventures as Record<string, GState | undefined>)[line.key]) withdrawVenture(s, line.key, GROUP_FIN.fireSale);
  }
  const pay = Math.max(0, Math.min(g.treasury ?? 0, need));
  g.treasury = (g.treasury ?? 0) - pay;
  g.loans = [];
  delete g.arrears;
  g.loanBanUntil = day + GROUP_FIN.banDays;
  addLog(s, "warn", `🏚️ 集團重整：變賣事業償還 ${money(pay)}${need > pay ? `，剩 ${money(need - pay)} 由銀行認列呆帳` : ""}。${GROUP_FIN.banDays} 天內不能再借。`);
}
