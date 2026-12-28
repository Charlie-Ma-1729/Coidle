// finance 8.2 的模擬端（放款方那一側）：放出本金、收還款（本金＋利息）、註銷壞帳、NPC 虛擬借款人。純狀態變更、不碰時間。
// 跨商場的收付由 server/src/world/lending.ts 在放款方商場上呼叫這裡；規則在 shared/src/game/deep/financeLend.ts，資金規範見 docs/equity.md 第十二條。
import { LEND, TICKS_PER_DAY, lendOf, lendBlock, npcDefaultsNow, npcOffer, reserveOf, type GState, type LendGrade, type MallState, type PeerOut } from "@coidle/shared";
import { addLog } from "../state";
import { credit, walletOf } from "../wallet";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
export const lendKey = (borrower: number | string, id: string): string => `${borrower}:${id}`;

function bucket(v: GState, day: number): { day: number; interest: number; loss: number } {
  const d = lendOf(v);
  let b = d.days[d.days.length - 1];
  if (!b || b.day !== day) {
    b = { day, interest: 0, loss: 0 };
    d.days.push(b);
    if (d.days.length > 14) d.days.splice(0, d.days.length - 14);
  }
  return b;
}

/** 放出一筆借款給玩家商場：本金離開事業現金（借款方商場那一側由服務同步入帳）。呼叫前已確認 lendBlock 通過 */
export function lendOut(s: MallState, v: GState, borrower: number, name: string, id: string, amount: number, rate: number, startTick: number, dueTick: number, day: number): void {
  const d = lendOf(v);
  credit(s, v, -amount);
  d.loans[lendKey(borrower, id)] = { borrower, id, name, principal: amount, outstanding: amount, dailyRate: rate, startTick, dueTick, interest: 0 };
  d.lent += amount;
  d.recent.push({ day, borrower, amount });
  if (d.recent.length > LEND.recentMax) d.recent.splice(0, d.recent.length - LEND.recentMax);
  addLog(s, "info", `🏦 放款給「${name}」${money(amount)}（日利 ${(rate * 100).toFixed(2)}%、${LEND.termDays} 個遊戲日）。`);
}

/** 收到借款方寄來的還款或違約通知。pay：本金＋利息進事業現金（利息計入事業獲利）；default：註銷剩餘本金（放款方真的虧） */
export function lendReceive(s: MallState, v: GState, borrower: number, e: PeerOut): boolean {
  const d = lendOf(v);
  const k = lendKey(borrower, e.id);
  const rec = d.loans[k];
  if (!rec) return false; // 借款已被結清或不存在：忽略（寧可漏收不重收；呼叫端會把還款退回借款方）
  const b = bucket(v, e.day);
  if (e.k === "pay") {
    const principal = Math.min(rec.outstanding, Math.max(0, e.principal));
    const interest = Math.max(0, e.interest);
    credit(s, v, principal + interest);
    v.profit += interest;
    rec.outstanding -= principal;
    rec.interest += interest;
    d.interest += interest;
    b.interest += interest;
    if (rec.outstanding <= 0) delete d.loans[k];
  } else if (e.k === "cut") {
    // 民事再生：免除一部分本金（放款方虧這部分，借款記錄留著照新條件繼續還）
    const cut = Math.min(rec.outstanding, Math.max(0, e.principal));
    v.profit -= cut;
    d.losses += cut;
    b.loss += cut;
    rec.outstanding -= cut;
    addLog(s, "warn", `🏦 「${rec.name}」民事再生，債權被削減 ${money(cut)}（壞帳）。`);
    if (rec.outstanding <= 0) delete d.loans[k];
  } else {
    const loss = rec.outstanding;
    v.profit -= loss;
    d.losses += loss;
    d.defaults += 1;
    b.loss += loss;
    delete d.loans[k];
    addLog(s, "warn", `🏦 「${rec.name}」違約，註銷剩餘本金 ${money(loss)}（壞帳）。`);
  }
  return true;
}

/** 每日：NPC 虛擬借款人還款與違約（決定性）、今天可能新增一筆；同時開出今天的統計列 */
export function lendDay(s: MallState, v: GState, key: string, day: number): void {
  const d = lendOf(v);
  const b = bucket(v, day);
  // 1) 既有 NPC 借款：每天還一期本金＋當期利息；到期時依 (事業鍵, 序號) 決定違約與否
  for (const [k, rec] of Object.entries(d.loans)) {
    if (rec.borrower !== null) continue;
    const daysLeft = Math.max(1, Math.ceil((rec.dueTick - s.tick) / TICKS_PER_DAY));
    if (npcDefaultsNow(key, rec, daysLeft)) {
      const loss = rec.outstanding;
      v.profit -= loss;
      d.losses += loss;
      d.defaults += 1;
      b.loss += loss;
      delete d.loans[k];
      addLog(s, "warn", `🏦 「${rec.name}」違約，註銷剩餘本金 ${money(loss)}（壞帳）。`);
      continue;
    }
    const principal = daysLeft <= 1 ? rec.outstanding : Math.min(rec.outstanding, rec.installment ?? Math.ceil(rec.principal / LEND.termDays));
    const interest = Math.round(rec.outstanding * rec.dailyRate);
    credit(s, v, principal + interest);
    v.profit += interest; // NPC 的利息來自世界＝事業收益（本金守恆；見 equity.md 第十二條 3）
    rec.outstanding -= principal;
    rec.interest += interest;
    d.interest += interest;
    b.interest += interest;
    if (rec.outstanding <= 0) delete d.loans[k];
  }
  // 2) 今天有沒有新的 NPC 借款人（⑦ 走同一套 lendBlock 規則）
  if (!d.open) return;
  const npcNow = Object.values(d.loans).filter((r) => r.borrower === null).length;
  if (npcNow >= LEND.npcMax) return;
  const seq = (d.npcSeq ?? 0) + 1;
  const offer = npcOffer(key, day, seq);
  if (!offer) return;
  const why = lendBlock(d, reserveOf(v), walletOf(s, v), offer.grade, offer.amount);
  if (why) return;
  d.npcSeq = seq;
  const grade = offer.grade as LendGrade | "A";
  const rate = LEND.npcRate[grade];
  const id = `npc-${seq}`;
  credit(s, v, -offer.amount);
  d.loans[lendKey("npc", id)] = { borrower: null, id, name: offer.name, principal: offer.amount, outstanding: offer.amount, dailyRate: rate, grade, startTick: s.tick, dueTick: s.tick + LEND.termDays * TICKS_PER_DAY, interest: 0, installment: Math.ceil(offer.amount / LEND.termDays) };
  d.lent += offer.amount;
  addLog(s, "info", `🏦 放款給「${offer.name}」${money(offer.amount)}（評等 ${grade}、日利 ${(rate * 100).toFixed(2)}%、${LEND.termDays} 個遊戲日）。`);
}

