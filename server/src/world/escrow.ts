// 長期未上線股東的股利託管（docs/group-inactive-holders.md 第一期）。
// 錢的路徑：公司付出稅前 gross →（活躍）錢包拿稅後、稅離開遊戲；（休眠）記入託管、稅不當場扣。
// 託管領取：錢包拿 gross − 稅、稅離開遊戲；逾期 180 天：整筆 gross 退回原公司（等於沒發，不課稅）。
import { DIVIDEND_TAX_RATE, DORMANT_WARN_DAYS, ESCROW_EXPIRE_DAYS, daysOffline, dormancyOf, escrowExpired, type EscrowEntry, type LedgerKind } from "@coidle/shared";
import type { Repo } from "../db/repo.js";

const DAY_MS = 86_400_000;

/** 股東名冊用：離線 ≥ 7 天才帶 daysOffline（沒到就不多這個欄位） */
export function offlineOf(repo: Repo, userId: number, now: number): { daysOffline?: number } {
  const d = daysOffline(repo.lastSeenOf(userId), now);
  return d >= DORMANT_WARN_DAYS ? { daysOffline: d } : {};
}

interface Line {
  userId: number;
  gross: number;
  tax: number;
  net: number;
}

/** 分發股利：活躍者進錢包（稅後），休眠者進託管（稅前）。回傳實際扣的稅與進託管的稅前金額 */
export function payDividendLines(
  repo: Repo,
  scope: string,
  scopeName: string,
  lines: Line[],
  now: number,
  walletNote: (l: Line) => string,
  onPaid?: (l: Line) => void,
): { tax: number; escrowed: number; escrowCount: number } {
  let tax = 0;
  let escrowed = 0;
  let escrowCount = 0;
  for (const l of lines) {
    if (dormancyOf(repo.lastSeenOf(l.userId), now) === "dormant") {
      repo.addEscrow(scope, l.userId, l.gross, scopeName, now);
      escrowed += l.gross;
      escrowCount++;
      continue;
    }
    repo.addCash(l.userId, l.net, { kind: "dividend", note: walletNote(l), at: now });
    tax += l.tax;
    onPaid?.(l);
  }
  return { tax, escrowed, escrowCount };
}

/** 這個範圍（商場或集團）裡已逾期的託管整筆退回公司；回傳退回的總額 */
export function sweepEscrow(repo: Repo, scope: string, now: number, giveBack: (gross: number) => void): number {
  let back = 0;
  for (const e of repo.escrowOfScope(scope)) {
    if (!escrowExpired(e.createdAt, now)) continue;
    back += e.gross;
    repo.deleteEscrow(e.id);
  }
  if (back > 0) giveBack(back);
  return back;
}

export function escrowViews(repo: Repo, userId: number): EscrowEntry[] {
  return repo.escrowOfUser(userId).map((e) => ({ ...e, expiresAt: e.kind === "sale" ? 0 : e.createdAt + ESCROW_EXPIRE_DAYS * DAY_MS }));
}

/** 領取全部未逾期的託管；逾期的先由 sweep 退回（呼叫端處理）。回傳稅後入帳與稅 */
export function claimEscrow(repo: Repo, userId: number, now: number, onClaim?: (scope: string, net: number) => void): { net: number; tax: number; count: number } {
  let net = 0;
  let tax = 0;
  let count = 0;
  for (const e of repo.escrowOfUser(userId)) {
    if (e.kind === "dividend" && escrowExpired(e.createdAt, now)) continue;
    const t = e.kind === "sale" ? 0 : Math.round(e.gross * DIVIDEND_TAX_RATE); // 承接價款在成交時已處理稅，領取不再扣
    const n = e.gross - t;
    repo.addCash(userId, n, { kind: "escrow_claim" as LedgerKind, note: `${e.name}（稅前 ${e.gross.toLocaleString()}，扣稅 ${t.toLocaleString()}）`, at: now });
    repo.deleteEscrow(e.id);
    onClaim?.(e.scope, n);
    net += n;
    tax += t;
    count++;
  }
  return { net, tax, count };
}
