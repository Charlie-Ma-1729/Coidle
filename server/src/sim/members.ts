import {
  GROUP_CARD,
  MEMBER_RATES,
  MEMBER_TIERS,
  POINT_EXPIRE_PER_DAY,
  calendarDay,
  dayOfTick,
  depositShare,
  isDepositBaseDate,
  POINT_REDEEM_PER_DAY,
  memberShare,
  memberTier,
  effMembers,
  newMemberState,
  signupRate,
  techFx,
  type MallState,
  type MemberState,
} from "@coidle/shared";
import { addLog } from "./state";


export type MemberResult = { ok: true; note: string } | { ok: false; error: string };

export function membersOf(s: MallState): MemberState {
  if (!s.members) s.members = newMemberState();
  return s.members;
}

/** 每筆直營店成交：會員消費依回饋率累積點數（點數是負債，兌換時才算成本） */
export function earnPoints(s: MallState, revenue: number): void {
  const m = s.members;
  const eff = effMembers(m, s.tick);
  if (!m || !eff || eff.rate <= 0 || revenue <= 0) return;
  const pts = revenue * memberShare(eff.count) * (eff.rate / 100);
  m.points += pts;
  m.totalIssued += pts;
  s.today.memberIssued = (s.today.memberIssued ?? 0) + pts;
}

export function setMembership(s: MallState, rate: number): MemberResult {
  if (!(MEMBER_RATES as readonly number[]).includes(rate)) return { ok: false, error: "回饋率無效" };
  if (s.members?.link) return { ok: false, error: "這座商場已加入集團共用會員，回饋率由集團掌權者在集團首頁統一設定" };
  // 要先研發「會員與點數系統」；已經在發點數或有會員的舊存檔照舊可用
  const cur = s.members;
  if (!techFx(s.tech.done).memberCard && !((cur?.rate ?? 0) > 0 || (cur?.count ?? 0) > 0)) return { ok: false, error: "要先研發「會員與點數系統」科技" };
  const m = membersOf(s);
  if (m.rate === rate) return { ok: false, error: "已經是這個回饋率了" };
  const was = m.rate;
  m.rate = rate;
  addLog(s, "info", rate === 0 ? "🪪 會員點數停止發放（已發出的點數仍然可以使用）。" : `🪪 會員點數回饋率${was === 0 ? "開始" : "調整為"} ${rate}%。`);
  return { ok: true, note: rate === 0 ? "停止發放點數了。" : `點數回饋率 ${rate}%。` };
}

/** 每日：新入會、兌換點數（成本）、點數慢慢失效、會員升級 */
export function membersDaily(s: MallState): void {
  const m = s.members;
  if (!m) return;
  const eff = effMembers(m, s.tick)!;
  const tierBefore = memberTier(eff.count).id;
  if (eff.rate > 0) {
    const n = Math.round(s.today.groups * signupRate(eff.rate) * (1 - memberShare(eff.count)));
    m.count += n;
  } else {
    m.count = Math.floor(m.count * 0.997); // 不發點數，會員慢慢流失
  }
  const redeem = Math.min(m.points, Math.round(m.points * POINT_REDEEM_PER_DAY));
  if (redeem > 0) {
    s.funds -= redeem;
    s.today.repairs += redeem;
    s.today.memberCost = (s.today.memberCost ?? 0) + redeem;
    m.points -= redeem;
    m.totalRedeemed += redeem;
    // 共用會員：一部分兌換發生在友店，由這裡把錢清算給友店（伺服器取走 outbox 寄信；這筆已經從 funds 扣掉了）
    const cross = m.link ? Math.round(redeem * Math.min(GROUP_CARD.maxCross, (eff.count - m.count) / Math.max(1, eff.count))) : 0;
    if (cross > 0) m.outbox = (m.outbox ?? 0) + cross;
    m.lastDayCross = cross;
  } else m.lastDayCross = 0;
  const expire = Math.round(m.points * POINT_EXPIRE_PER_DAY);
  if (expire > 0) {
    m.points -= expire;
    m.totalExpired += expire;
  }
  depositDaily(s, m);
  m.lastDayIssued = Math.round(s.today.memberIssued ?? 0);
  m.lastDayRedeemed = redeem;
  m.lastDayCleared = Math.round(s.today.memberClearIn ?? 0);
  const afterEff = effMembers(m, s.tick)!;
  const tier = memberTier(afterEff.count);
  if (tier.id !== tierBefore && MEMBER_TIERS.findIndex((t) => t.id === tier.id) > MEMBER_TIERS.findIndex((t) => t.id === tierBefore)) {
    addLog(s, "info", `🪪 會員數達 ${afterEff.count.toLocaleString("en-US")} 人，升到「${tier.name}」！${tier.perk}`);
    if (s.today.systemNotes.length < 8) s.today.systemNotes.push(`會員升到「${tier.name}」。`);
  }
}

/**
 * 供託金（資金決済法，全自動）：3/31、9/30 兩個基準日，未使用點數餘額 ≥ 1,000 萬就要供託餘額的一半。
 * 基準日只重算「應供託額」；之後每天把差額從資金鎖進供託（資金不夠就先鎖得到的，隔天再補），餘額降下來多出的部分自動退回。
 */
function depositDaily(s: MallState, m: MemberState): void {
  const day = dayOfTick(s.tick);
  const cal = calendarDay(day);
  if (isDepositBaseDate(cal.m, cal.d) && m.depositDay !== day) {
    m.depositDay = day;
    const was = m.depositReq ?? 0;
    m.depositReq = depositShare(m.points, m.link?.peerPoints);
    if (m.depositReq !== was) {
      addLog(s, "info", m.depositReq > 0 ? `🏛️ 基準日：未使用點數 ${Math.round(m.points).toLocaleString("en-US")} 圓，依資金決済法供託一半（${m.depositReq.toLocaleString("en-US")} 圓）。` : "🏛️ 基準日：未使用點數低於門檻，供託金可以退回。");
    }
  }
  const req = m.depositReq ?? 0;
  const have = m.deposit ?? 0;
  if (have < req) {
    const put = Math.min(req - have, Math.max(0, Math.floor(s.funds)));
    if (put > 0) {
      s.funds -= put;
      m.deposit = have + put;
    }
  } else if (have > req) {
    s.funds += have - req;
    m.deposit = req;
  }
}
