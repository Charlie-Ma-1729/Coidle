// 合資事業的模擬端：每日到期時，把夥伴應得的利潤分配從事業現金扣出、記進 outbox（伺服器再寄信給夥伴）。
// 錢的守恆：事業現金少 gross → outbox 多 gross → 伺服器寄信後夥伴集團庫多 net、系統回收 gross − net。
import { jvPayout, type GState, type MallState } from "@coidle/shared";
import { pay } from "./wallet";

export function jvDaily(s: MallState, v: GState, day: number): void {
  const jv = v.jv;
  if (!jv) return;
  const r = jvPayout(v, jv, day);
  if (!r) return;
  jv.lastPay = r.lastPay;
  jv.hwm = r.hwm;
  if (r.gross > 0) {
    pay(s, v, r.gross);
    jv.paidOut += r.gross;
    jv.outbox.push({ gross: r.gross, day });
  }
}
