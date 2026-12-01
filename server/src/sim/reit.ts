// 售後租回 REIT 的每日租金：從商場現金扣到在途（reit.unpaid），伺服器再按口數發給持有人。決定性、只認 tick。
import { reitDailyRent, type MallState } from "@coidle/shared";

export function reitDaily(s: MallState): void {
  const r = s.reit;
  if (!r || r.units <= 0) return;
  const rent = reitDailyRent(r);
  if (rent <= 0) return;
  const pay = Math.min(rent, Math.max(0, Math.floor(s.funds)));
  if (pay < rent) r.missed = (r.missed ?? 0) + 1;
  if (pay <= 0) return;
  s.funds -= pay;
  r.unpaid += pay;
  r.paidTotal = (r.paidTotal ?? 0) + pay;
  s.today.repairs += pay;
  s.today.reitRent = (s.today.reitRent ?? 0) + pay;
}
