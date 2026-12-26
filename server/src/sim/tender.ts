// 標案的伺服器端（T1）：投標、撤標、每日開標與履約。規則與公式在 shared/src/game/tender。
// 錢：保證金與履約收入走 wallet（事業自己的現金）；履約收入是系統發放的獲利，受「合約金額 ≤ 日營收 30%」
// 與「毛利 ≤ 日常毛利 × 1.15」限制；罰款與沒收的保證金進系統（不新增進出玩家的路徑）。
import {
  ELECTION_TENDER,
  TENDER,
  auditChance,
  checkBid,
  collusionFeeFor,
  ventureGradeHook,
  contractCostRatio,
  normalMarginOf,
  creditOf,
  mergeTaxRec,
  taxRank,
  REVIEW,
  brandCredit,
  brandOf,
  depositFor,
  emptyBook,
  jvTenderCredit,
  h32,
  openBid,
  politicsCredit,
  qualityOf,
  bidNonce,
  scoreOf,
  type PlayerRival,
  type RivalNote,
  specOfKey,
  tenderById,
  type GDay,
  type GState,
  type MallState,
  type TenderBook,
  tenderLocalBonus,
} from "@coidle/shared";
import { addLog } from "./state";
import { addBrand } from "./groupReview";
import { credit, pay, walletOf } from "./wallet";
import { jointBid, jointWithdraw } from "./tenderJoint";
import { commissionRate } from "./commission";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;
const RECENT_MAX = 8;
const idHash = (id: string): number => [...id].reduce((a, ch) => (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0, 7);

/** 近 7 日平均日營收，扣掉現有政府合約的貢獻（不然合約越多上限越高，會自己墊高） */
export function baseRevenue(v: GState): number {
  const last = v.hist.slice(-7);
  if (last.length === 0) return 0;
  const avg = last.reduce((a, r) => a + r.revenue, 0) / last.length;
  const contracts = (v.tn?.contracts ?? []).reduce((a, c) => a + c.price, 0);
  const lastDay = v.hist[v.hist.length - 1]?.day ?? 0;
  return Math.max(0, avg - contracts - commissionRate(v, lastDay)); // 委託收款也不算（不然合約越多上限越高）
}

export function tenderBid(s: MallState, cmd: { kind: string; tenderId: string; price: number; shares?: Record<string, number>; collude?: boolean }, day: number): Err {
  if (cmd.kind === "joint") return jointBid(s, cmd, day); // 集團的共同企業體投標
  const spec = specOfKey(cmd.kind);
  const v = spec && ventures(s)[cmd.kind];
  if (!spec || !v) return "還沒有開辦這個事業";
  const tender = tenderById(String(cmd.tenderId));
  if (!tender) return "找不到這份標案";
  if (tender.kind !== spec.kind) return "這份標案不是這個事業能投的";
  const price = Math.round(Number(cmd.price));
  const rank = taxRank(mergeTaxRec([s.taxRec, s.taxPeer]), day);
  if (rank.noLarge && tender.size === "L") return "納稅信用不良，暫時不能投 L 級案";
  const groupAlreadyBid = Object.entries(ventures(s)).some(([k, o]) => k !== cmd.kind && !!o.tn?.bids[tender.id]);
  const err = checkBid(v.tn, tender, price, { day, avgRevenue: baseRevenue(v), cash: walletOf(s, v), groupAlreadyBid, gradeOf: ventureGradeHook(cmd.kind, v) });
  if (err) return err;
  const book = (v.tn ??= emptyBook());
  const deposit = depositFor(price, tender.period);
  const collude = cmd.collude === true;
  const fee = collude ? collusionFeeFor(price, tender.period) : 0;
  if (collude && walletOf(s, v) < deposit + fee) return `保證金加談合費不夠：要 ${money(deposit + fee)}`;
  pay(s, v, deposit + fee);
  const quality = qualityOf(v.hist.length, book);
  const cr = Math.max(0, Math.min(100, brandCredit(jvTenderCredit(creditOf(book), v.jv?.rel), brandOf(s.group)) + tenderLocalBonus(s.site, tender.issuer.pref) + politicsCredit(s.politics, day) + rank.bonus)); // 在地加成（7.5）、政界人脈、納稅信用
  const nonce = bidNonce(s.seed, tender.id);
  book.bids[tender.id] = { tenderId: tender.id, price, deposit, quality, credit: cr, at: day, nonce, ...(collude ? { collude: true, fee } : {}) };
  (book.outbox ??= []).push({ tenderId: tender.id, score: scoreOf(tender.weights, price, tender.budget, quality, cr), nonce }); // 通知其他玩家集團（D3 互搶）
  addLog(s, "info", `${spec.name}：對「${tender.issuer.name}」的「${tender.title}」投標，報價 ${money(price)}／日，保證金 ${money(deposit)}${collude ? `，談合費 ${money(fee)}` : ""}。${tender.closes} 日開標。`);
  return null;
}

export function tenderWithdraw(s: MallState, cmd: { kind: string; tenderId: string }, day: number): Err {
  if (cmd.kind === "joint") return jointWithdraw(s, cmd, day);
  const spec = specOfKey(cmd.kind);
  const v = spec && ventures(s)[cmd.kind];
  if (!spec || !v) return "還沒有開辦這個事業";
  const bid = v.tn?.bids[String(cmd.tenderId)];
  if (!bid) return "沒有這份投標";
  const tender = tenderById(bid.tenderId);
  if (tender && day >= tender.closes) return "開標當天不能撤標";
  // 撤標要扣保證金的 20%（避免拿投標來卡位）
  const fee = Math.round(bid.deposit * 0.2);
  credit(s, v, bid.deposit - fee);
  delete v.tn!.bids[bid.tenderId];
  (v.tn!.outbox ??= []).push({ tenderId: bid.tenderId, score: 0, nonce: bid.nonce ?? bidNonce(s.seed, bid.tenderId), withdraw: true });
  addLog(s, "info", `${spec.name}：撤回「${tender?.title ?? bid.tenderId}」的投標，沒收保證金 ${money(fee)}。`);
  return null;
}

/** 其他玩家集團對這份標案的投標通知（D3 互搶） */
export const rivalsOf = (s: MallState, tenderId: string): PlayerRival[] => s.world.tenderRivals?.[tenderId] ?? [];

/** 取走（並清空）這座商場要寄給其他玩家集團的投標通知；伺服器寄信用 */
export function drainRivalNotes(s: MallState): RivalNote[] {
  const out: RivalNote[] = [];
  for (const v of Object.values(ventures(s))) {
    if (v.tn?.outbox?.length) {
      out.push(...v.tn.outbox);
      v.tn.outbox = [];
    }
  }
  const tj = s.group?.tj;
  if (tj?.outbox?.length) {
    out.push(...tj.outbox);
    tj.outbox = [];
  }
  return out;
}

const pushResult = (book: TenderBook, r: TenderBook["recent"][number]): void => {
  book.recent.unshift(r);
  if (book.recent.length > RECENT_MAX) book.recent.length = RECENT_MAX;
};

/** 每日：先結束到期合約、再開標、最後把有效合約的收支併進當天的帳 */
export function tendersDaily(s: MallState, key: string, v: GState, day: number, r: GDay): GDay {
  const book = v.tn;
  if (!book) return r;
  const name = specOfKey(key)?.name ?? "事業";

  // 1. 到期合約：退保證金、記實績
  for (const c of [...book.contracts]) {
    if (c.end < day) {
      credit(s, v, c.deposit);
      book.done[c.pref] = (book.done[c.pref] ?? 0) + 1;
      book.contracts.splice(book.contracts.indexOf(c), 1);
      pushResult(book, { tenderId: c.tenderId, title: c.title, day, won: true });
      addLog(s, "info", `${name}：「${c.issuer}」的「${c.title}」履約完成，退還保證金 ${money(c.deposit)}，實績 +1。`);
    }
  }

  // 2. 開標（截止日當天或之後）
  for (const bid of Object.values(book.bids)) {
    const tender = tenderById(bid.tenderId);
    if (!tender) {
      delete book.bids[bid.tenderId];
      continue;
    }
    if (tender.closes > day) continue;
    delete book.bids[bid.tenderId];
    if (bid.collude) {
      // 談合：開標時有機率被稽查（機率隨談合紀錄上升）。查獲＝罰款、沒收保證金、指名停止、違約紀錄；公開
      const chance = auditChance(book);
      book.cartel = (book.cartel ?? 0) + 1;
      if (h32(h32(s.seed, idHash(tender.id)), day * 7 + 3) % 100 < chance) {
        const fine = Math.round(bid.price * tender.period * TENDER.auditFine);
        pay(s, v, fine);
        book.caught = (book.caught ?? 0) + 1;
        addBrand(s, REVIEW.brandCaught);
        book.breach++;
        book.ban = day + TENDER.banDays;
        pushResult(book, { tenderId: tender.id, title: tender.title, day, won: false, winner: "稽查" });
        addLog(s, "warn", `🚨 ${name}：對「${tender.issuer.name}」的「${tender.title}」談合被稽查查獲！罰款 ${money(fine)}、沒收保證金 ${money(bid.deposit)}、指名停止 ${TENDER.banDays} 天，入札資格與信用下降。（公開）`);
        continue;
      }
    }
    const op = openBid(tender, bid, rivalsOf(s, tender.id));
    if (op.playerWon) {
      const costRatio = contractCostRatio(normalMarginOf(v.hist));
      book.contracts.push({
        tenderId: tender.id,
        title: tender.title,
        issuer: tender.issuer.name,
        pref: tender.issuer.pref,
        start: day + 1,
        end: day + tender.period,
        price: bid.price,
        costRatio,
        cost: Math.round(tender.budget * costRatio),
        deposit: bid.deposit,
        slips: 0,
      });
      pushResult(book, { tenderId: tender.id, title: tender.title, day, won: true });
      addLog(s, "event", `🏛️ ${name}：得標！「${tender.issuer.name}」的「${tender.title}」，${tender.period} 天、每日 ${money(bid.price)}（評分 ${op.playerScore}）。`);
      if (tender.election) {
        addBrand(s, ELECTION_TENDER.brandBonus); // 選舉案：薄利，但集團品牌 +1
        addLog(s, "info", `🗳️ 承接選舉相關公共案件，集團品牌 +${ELECTION_TENDER.brandBonus}。`);
      }
    } else {
      credit(s, v, bid.deposit);
      pushResult(book, { tenderId: tender.id, title: tender.title, day, won: false, winner: op.winner });
      addLog(s, "info", `🏛️ ${name}：「${tender.title}」由 ${op.winner} 得標（你的評分 ${op.playerScore}），保證金 ${money(bid.deposit)} 已退還。`);
    }
  }

  // 3. 有效合約的當日收支（出狀況時罰款；累計 3 次違約）
  let revenue = r.revenue;
  let cost = r.cost;
  for (const c of [...book.contracts]) {
    if (day < c.start || day > c.end) continue;
    revenue += c.price;
    cost += c.cost;
    if (h32(h32(s.seed, idHash(c.tenderId)), day) % 100 < TENDER.slipPct) {
      c.slips++;
      cost += Math.round(c.price * TENDER.slipFine);
      if (c.slips >= 3) {
        book.breach++;
        book.contracts.splice(book.contracts.indexOf(c), 1);
        pushResult(book, { tenderId: c.tenderId, title: c.title, day, won: false, winner: "違約" });
        addLog(s, "warn", `🏛️ ${name}：「${c.title}」履約出狀況累計 3 次，被判違約：沒收保證金 ${money(c.deposit)}，入札資格降低。`);
      } else {
        addLog(s, "warn", `🏛️ ${name}：「${c.title}」履約出了狀況（第 ${c.slips} 次），罰款 ${money(c.price * TENDER.slipFine)}。`);
      }
    }
  }
  return revenue === r.revenue && cost === r.cost ? r : { ...r, revenue, cost };
}
