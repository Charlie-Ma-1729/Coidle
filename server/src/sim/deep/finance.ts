// finance（金融業）的深度模擬（階段 8.0）：鎖定準備金的追加；每日收支沿用 spec.day（financeDay）。
// 準備金包含在事業現金裡、只是被「鎖」住（wallet.ts 的 lockedOf）：追加＝把可動用的現金改成鎖定，總量不變。
// 8.1a 以後的點數負債、保險承保額都會要求準備金不低於某個比例（見 docs/venture-finance.md）。
import { insuranceDay } from "./financeIns";
import { lendDay } from "./financeLend";
import { FIN, LEND, cardDay, cardOf, financeOf, insOf, lendOf, lendOutstanding, reserveOf, type CardTier, type GCtx, type GDay, type GState, type MallState } from "@coidle/shared";
import { walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

function topUpReserve(s: MallState, v: GState, amount: unknown): Err {
  const n = Number(amount);
  if (!Number.isInteger(n) || n < 1 || n > 100_000_000_000) return "金額要是正整數";
  if (v.cash === undefined) return "金融業要資金分配制（準備金鎖在事業帳上）";
  if (walletOf(s, v) < n) return `可動用的現金不夠（目前 ${money(Math.max(0, walletOf(s, v)))}）`;
  financeOf(v).reserve += n;
  return null;
}

export const financeSim: DeepSim = {
  init(_s, v, _key, day) {
    v.deep ??= {};
    v.deep.finance ??= { reserve: 0, opened: day };
  },
  daily(s, v, key, c: GCtx, base: GDay): GDay {
    const d = financeOf(v);
    const card = cardOf(v);
    card.mallGroups = s.today.groups;
    card.mallMembers = s.members?.count ?? 0;
    insuranceDay(s, v, c.day, key);
    lendDay(s, v, key, c.day);
    const k = cardDay(v, c.day);
    const out: GDay = {
      day: base.day,
      revenue: base.revenue + Math.round(k.revenue),
      cost: base.cost + Math.round(k.cost),
      m: { ...(base.m ?? {}), holders: Math.round(k.m.holders), spend: Math.round(k.m.spend), liab: Math.round(k.m.liab), issued: Math.round(k.m.issued), lendOut: Math.round(lendOutstanding(lendOf(v))) },
    };
    d.fees = (d.fees ?? 0) + out.revenue;
    return out;
  },
  act(s, v, _key, action, args) {
    switch (action) {
      case "topUpReserve":
        return topUpReserve(s, v, args.amount);
      case "setIns": {
        // 開不開保險業務與承保上限（各保單單次理賠上限加總）；保費率與保額由系統公式決定，不能議價
        const ins = insOf(v);
        const open = args.open === undefined ? ins.open : args.open === true;
        const max = args.maxExposure === undefined ? ins.maxExposure : Number(args.maxExposure);
        if (!Number.isFinite(max) || max < 0 || max > 1e12) return "承保上限要是 0 以上的數字";
        if (open && reserveOf(v) < FIN.reserveBase) return `準備金低於開辦水準（${money(FIN.reserveBase)}）時不能承保，先追加準備金`;
        ins.open = open;
        ins.maxExposure = Math.floor(max);
        return null;
      }
      case "setLend": {
        // 開不開放款、最低評等（B／C／D）、單筆上限與總額上限；利率由系統公式（評等）決定，不能議價
        const d = lendOf(v);
        const open = args.open === undefined ? d.open : args.open === true;
        const grade = args.minGrade === undefined ? d.minGrade : String(args.minGrade);
        if (grade !== "B" && grade !== "C" && grade !== "D") return "最低評等要是 B、C 或 D";
        const per = args.maxPerLoan === undefined ? d.maxPerLoan : Number(args.maxPerLoan);
        const tot = args.maxTotal === undefined ? d.maxTotal : Number(args.maxTotal);
        if (!Number.isFinite(per) || per < 0 || per > 1e12 || !Number.isFinite(tot) || tot < 0 || tot > 1e13) return "上限要是 0 以上的數字";
        if (open && reserveOf(v) < FIN.reserveBase) return `準備金低於開辦水準（${money(FIN.reserveBase)}）時不能放款，先追加準備金`;
        if (open && insOf(v).advance > 0) return "保險部門重整中，暫停放款";
        d.open = open;
        d.minGrade = grade;
        d.maxPerLoan = Math.min(Math.floor(per), LEND.perLoanCap);
        d.maxTotal = Math.floor(tot);
        return null;
      }
      case "setCard": {
        const n = Number(args.tier);
        if (!Number.isInteger(n) || n < 0 || n > 3) return "還元方案要是 0–3";
        if (n > 0 && (v.assets.center ?? 0) <= 0) return "要先蓋發卡中心才能發卡";
        if (n > 0 && reserveOf(v) < FIN.reserveBase) return `準備金低於開辦水準（${money(FIN.reserveBase)}）時不能發點數，先追加準備金`;
        cardOf(v).tier = n as CardTier;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
