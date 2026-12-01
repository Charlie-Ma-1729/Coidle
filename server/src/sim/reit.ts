// 售後租回 REIT 的每日租金：從商場現金扣到在途（reit.unpaid），伺服器再按口數發給持有人。決定性、只認 tick。
import { REIT, reitDailyRent, type MallState } from "@coidle/shared";

export function reitDaily(s: MallState): void {
  const r = s.reit;
  if (!r || r.units <= 0) return;
  const rent = reitDailyRent(r, s.tick);
  if (rent <= 0) return;
  // 先補欠繳（含違約金），再付今天的
  const late = Math.floor((r.arrears ?? 0) * REIT.lateRate);
  const due = rent + (r.arrears ?? 0) + late;
  const pay = Math.min(due, Math.max(0, Math.floor(s.funds)));
  if (pay < due) {
    r.missed = (r.missed ?? 0) + 1;
    r.streak = (r.streak ?? 0) + 1;
  } else r.streak = 0;
  r.arrears = due - pay;
  if (pay <= 0) return;
  s.funds -= pay;
  r.unpaid += pay;
  r.paidTotal = (r.paidTotal ?? 0) + pay;
  s.today.repairs += pay;
  s.today.reitRent = (s.today.reitRent ?? 0) + pay;
}
