// 共同企業體標案的伺服器端（T2a）：集團選 2–3 個事業、訂出資比例一起投標；開標後各成員簽自己的合約。
// 規則與公式在 shared/src/game/tender/joint.ts。錢：保證金從各成員事業自己的現金出（依出資比例），退還與收入沿用 T1 的合約機制
// （履約收入、出狀況罰款、違約都在 tender.ts 的 tendersDaily 裡各成員各自算），罰款與沒收的保證金進系統。
import {
  checkJointBid,
  contractCostRatio,
  depositFor,
  emptyBook,
  emptyJointBook,
  jointById,
  jointScoreParts,
  memberPrice,
  normalMarginOf,
  openBid,
  bidNonce,
  scoreOf,
  parseShares,
  specOfKey,
  ventureGradeHook,
  type GState,
  type JointBid,
  type JointMember,
  type MallState,
  tenderLocalBonus,
} from "@coidle/shared";
import { addLog } from "./state";
import { credit, pay, walletOf } from "./wallet";
import { baseRevenue, rivalsOf } from "./tender";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;
const nameOf = (key: string): string => specOfKey(key)?.name ?? key;

/** 共同投標成員的快照（label：跨集團時用「商場:事業」當識別，免得兩邊的事業 key 撞名） */
export function jointMemberOf(s: MallState, key: string, label = key): JointMember | null {
  const spec = specOfKey(key);
  const v = ventures(s)[key];
  if (!spec || !v || v.hist === undefined) return null;
  return { key: label, kind: spec.kind, book: v.tn, histDays: v.hist.length, avgRevenue: baseRevenue(v), cash: walletOf(s, v), gradeOf: ventureGradeHook(key, v) };
}

export function jointBid(s: MallState, cmd: { tenderId: string; price: number; shares?: Record<string, number> }, day: number): Err {
  if (!s.group) return "要先開設集團";
  const tender = jointById(String(cmd.tenderId));
  if (!tender) return "找不到這份標案";
  const parsed = parseShares(cmd.shares);
  if ("error" in parsed) return parsed.error;
  const members: JointMember[] = [];
  for (const key of Object.keys(parsed.shares)) {
    const m = jointMemberOf(s, key);
    if (!m) return "有成員還沒有開辦這個事業";
    members.push(m);
  }
  const price = Math.round(Number(cmd.price));
  const err = checkJointBid(s.group.tj, tender, price, parsed.shares, members, day);
  if (err) return err;
  const parts = jointScoreParts(members, parsed.shares);
  const deposits: Record<string, number> = {};
  for (const m of members) {
    const dep = depositFor(memberPrice(price, parsed.shares[m.key]!), tender.period);
    pay(s, ventures(s)[m.key]!, dep);
    deposits[m.key] = dep;
  }
  const book = (s.group.tj ??= emptyJointBook());
  const nonce = bidNonce(s.seed, tender.id);
  book.bids[tender.id] = { tenderId: tender.id, price, shares: parsed.shares, deposits, quality: parts.quality, credit: Math.min(100, parts.credit + tenderLocalBonus(s.site, tender.issuer.pref)), at: day, nonce };
  (book.outbox ??= []).push({ tenderId: tender.id, score: scoreOf(tender.weights, price, tender.budget, parts.quality, Math.min(100, parts.credit + tenderLocalBonus(s.site, tender.issuer.pref))), nonce });
  addLog(s, "info", `共同企業體（${members.map((m) => `${nameOf(m.key)} ${Math.round(parsed.shares[m.key]! * 100)}%`).join("、")}）對「${tender.issuer.name}」的「${tender.title}」投標，全案報價 ${money(price)}／日，保證金合計 ${money(Object.values(deposits).reduce((a, b) => a + b, 0))}。${tender.closes} 日開標。`);
  return null;
}

export function jointWithdraw(s: MallState, cmd: { tenderId: string }, day: number): Err {
  const bid = s.group?.tj?.bids[String(cmd.tenderId)];
  if (!bid) return "沒有這份共同投標";
  if (bid.ext) return "這是和其他集團一起投的共同投標，要在「集團間往來」卡由雙方協議撤回";
  const tender = jointById(bid.tenderId);
  if (tender && day >= tender.closes) return "開標當天不能撤標";
  let fees = 0;
  for (const [key, dep] of Object.entries(bid.deposits)) {
    const v = ventures(s)[key];
    const fee = Math.round(dep * 0.2); // 撤標沒收 20%，和單一事業一樣
    fees += fee;
    if (v) credit(s, v, dep - fee);
  }
  delete s.group!.tj!.bids[bid.tenderId];
  (s.group!.tj!.outbox ??= []).push({ tenderId: bid.tenderId, score: 0, nonce: bid.nonce ?? bidNonce(s.seed, bid.tenderId), withdraw: true });
  addLog(s, "info", `撤回「${tender?.title ?? bid.tenderId}」的共同投標，沒收保證金 ${money(fees)}。`);
  return null;
}

/** 每日開標（在各事業的每日結算之前呼叫，簽約的合約從隔天開始履約） */
export function jointDaily(s: MallState, day: number): void {
  const book = s.group?.tj;
  if (!book) return;
  for (const bid of Object.values(book.bids) as JointBid[]) {
    const tender = jointById(bid.tenderId);
    if (!tender) {
      delete book.bids[bid.tenderId];
      continue;
    }
    if (tender.closes > day) continue;
    delete book.bids[bid.tenderId];
    const op = openBid(tender, { tenderId: bid.tenderId, price: bid.price, deposit: 0, quality: bid.quality, credit: bid.credit, at: bid.at, nonce: bid.nonce }, rivalsOf(s, bid.tenderId));
    if (!op.playerWon) {
      for (const [key, dep] of Object.entries(bid.deposits)) {
        const v = ventures(s)[key];
        if (v) {
          credit(s, v, dep);
          pushResult(v, { tenderId: tender.id, title: tender.title, day, won: false, winner: op.winner });
        }
      }
      addLog(s, "info", `🏛️ 共同企業體：「${tender.title}」由 ${op.winner} 得標（你們的評分 ${op.playerScore}），保證金已退還各成員。`);
      continue;
    }
    for (const [key, share] of Object.entries(bid.shares)) {
      const v = ventures(s)[key];
      if (!v) continue; // 事業已經不存在：保證金也沒處退，視同放棄
      const mine = memberPrice(bid.price, share);
      const costRatio = contractCostRatio(normalMarginOf(v.hist));
      const book2 = (v.tn ??= emptyBook());
      book2.contracts.push({
        tenderId: tender.id,
        title: tender.title,
        issuer: tender.issuer.name,
        pref: tender.issuer.pref,
        start: day + 1,
        end: day + tender.period,
        price: mine,
        costRatio,
        cost: Math.round(tender.budget * share * costRatio),
        deposit: bid.deposits[key] ?? 0,
        slips: 0,
      });
      pushResult(v, { tenderId: tender.id, title: tender.title, day, won: true });
    }
    addLog(s, "event", `🏛️ 共同企業體得標！「${tender.issuer.name}」的「${tender.title}」，${tender.period} 天、全案每日 ${money(bid.price)}（評分 ${op.playerScore}），由 ${Object.keys(bid.shares).map(nameOf).join("、")} 分擔。`);
  }
}

function pushResult(v: GState, r: NonNullable<GState["tn"]>["recent"][number]): void {
  const book = (v.tn ??= emptyBook());
  book.recent.unshift(r);
  if (book.recent.length > 8) book.recent.length = 8;
}
