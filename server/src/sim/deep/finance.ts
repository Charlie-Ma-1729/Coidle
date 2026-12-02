// finance（金融業）的深度模擬（階段 8.0）：鎖定準備金的追加；每日收支沿用 spec.day（financeDay）。
// 準備金包含在事業現金裡、只是被「鎖」住（wallet.ts 的 lockedOf）：追加＝把可動用的現金改成鎖定，總量不變。
// 8.1a 以後的點數負債、保險承保額都會要求準備金不低於某個比例（見 docs/venture-finance.md）。
import { financeOf, type GCtx, type GDay, type GState, type MallState } from "@coidle/shared";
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
  daily(_s, v, _key, _c: GCtx, base: GDay): GDay {
    const d = financeOf(v);
    d.fees = (d.fees ?? 0) + base.revenue;
    return base;
  },
  act(s, v, _key, action, args) {
    switch (action) {
      case "topUpReserve":
        return topUpReserve(s, v, args.amount);
      default:
        return "沒有這個動作";
    }
  },
};
