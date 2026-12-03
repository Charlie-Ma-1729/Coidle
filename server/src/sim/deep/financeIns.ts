// finance 8.1b 的模擬端（保險公司那一側）：收保費、付理賠、系統再保險墊付、重整與還款。純狀態變更，不碰時間；
// 跨商場的收付由 server/src/world/insurance.ts 在保險公司的商場上呼叫這裡。規則在 shared/src/game/deep/financeIns.ts。
import { INS, TICKS_PER_DAY, cardView, insOf, npcClaim, npcPolicyOffer, underwriteBlock, repayPlan, reserveOf, splitClaim, type GState, type MallState } from "@coidle/shared";
import { addLog } from "../state";
import { credit, walletOf } from "../wallet";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

function bucket(v: GState, day: number): { day: number; prem: number; claim: number } {
  const ins = insOf(v);
  let b = ins.recent[ins.recent.length - 1];
  if (!b || b.day !== day) {
    b = { day, prem: 0, claim: 0 };
    ins.recent.push(b);
    if (ins.recent.length > INS.recentDays) ins.recent.splice(0, ins.recent.length - INS.recentDays);
  }
  return b;
}

/** 收到被保人寄來的保費：進事業現金（不計入每日營收，避免被收入係數放大） */
export function receivePremium(s: MallState, v: GState, insured: number | string, amount: number, day: number): void {
  if (!(amount > 0)) return;
  const ins = insOf(v);
  credit(s, v, amount);
  v.profit += amount;
  ins.premiums += amount;
  const p = ins.policies[String(insured)];
  if (p) p.premiums += amount;
  bucket(v, day).prem += amount;
}

/**
 * 被保人已經（在自己的帳上）領到理賠 amount：這裡負責「付出」。
 * 可動用的現金先付；不夠的部分由系統再保險墊付（新增墊付債務、保險公司進重整）。
 * 守恆：被保人 +amount ＝ 保險公司現金 −fromCash ＋ 系統墊付 advanced；墊付額記在 advance（日後還款時離開遊戲）。
 */
export function payClaim(s: MallState, v: GState, insured: number | string, amount: number, day: number): { fromCash: number; advanced: number } {
  const ins = insOf(v);
  const r = splitClaim(walletOf(s, v), amount);
  if (r.fromCash > 0) credit(s, v, -r.fromCash);
  v.profit -= amount;
  ins.claims += amount;
  const p = ins.policies[String(insured)];
  if (p) p.claims += amount;
  bucket(v, day).claim += amount;
  if (r.advanced > 0) {
    ins.advance += r.advanced;
    ins.advancedTotal = (ins.advancedTotal ?? 0) + r.advanced;
    addLog(s, "warn", `🛡️ 理賠 ${money(amount)} 付不起，系統再保險先墊付 ${money(r.advanced)}，保險公司進入重整（暫停承保，之後要還清）。`);
  }
  return r;
}

/** NPC 被保人：到期退場、收保費、偶爾理賠；有空額度時可能來一張新的（走和玩家同一套承保規則） */
function npcDay(s: MallState, v: GState, day: number, key: string): void {
  const ins = insOf(v);
  for (const [k, p] of Object.entries(ins.policies)) {
    if (!p.npc) continue;
    if (s.tick >= p.npc.until) {
      delete ins.policies[k];
      continue;
    }
    receivePremium(s, v, k, p.npc.premium, day);
    const claim = npcClaim(key, k, day, p.level, p.npc.premium);
    if (claim > 0) {
      const r = payClaim(s, v, k, claim, day);
      addLog(s, "info", `🛡️ 理賠「${p.npc.name}」${money(claim)}${r.advanced > 0 ? `（其中 ${money(r.advanced)} 由系統再保險墊付）` : ""}。`);
    }
  }
  if (Object.values(ins.policies).filter((p) => p.npc).length >= INS.npcMax) return;
  const offer = npcPolicyOffer(key, day);
  if (!offer || underwriteBlock(ins, reserveOf(v), cardView(v).liab, offer.level)) return;
  ins.policies[`npc-${day}`] = { level: offer.level, since: s.tick, premiums: 0, claims: 0, npc: { name: offer.name, premium: offer.premium, until: s.tick + INS.npcTermDays * TICKS_PER_DAY } };
  addLog(s, "info", `🛡️ 新承保：「${offer.name}」，每天保費 ${money(offer.premium)}。`);
}

/** 每日：開出今天的統計列；重整中按比例還墊付款（還款離開遊戲）；還清就解除重整 */
export function insuranceDay(s: MallState, v: GState, day: number, key: string): void {
  const ins = insOf(v);
  bucket(v, day);
  npcDay(s, v, day, key);
  if (ins.advance <= 0) return;
  const plan = repayPlan(ins.advance, walletOf(s, v), reserveOf(v));
  const total = plan.fromCash + plan.fromReserve;
  if (total <= 0) return;
  credit(s, v, -total);
  const fin = v.deep!.finance as { reserve: number };
  fin.reserve -= plan.fromReserve;
  ins.advance -= total;
  ins.repaidTotal = (ins.repaidTotal ?? 0) + total;
  if (ins.advance <= 0) {
    ins.advance = 0;
    addLog(s, "info", "🛡️ 再保險墊付款已還清，保險公司恢復承保（準備金被用掉的話，記得追加）。");
  }
}
