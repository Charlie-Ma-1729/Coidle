// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/exitsweep.ts [天數] [lazy|diligent] [站id,...]
// 歇業與出場的價格檢查：在各時間點看營業權價值、NPC 出價、買方回收天數、撤店可拿回多少、休館一天燒多少。
import { EXIT, SITE_FEATURE, TICKS_PER_DAY, closureQuote, goodwillValue, npcBuyBid, npcInterest, originalCost, profitAverage, recessDailyCost, stationById, workingCapital, type MallState } from "@coidle/shared";
import { runBot, type BotKind } from "./bots";

SITE_FEATURE.enabled = true;
const days = Number(process.argv[2] ?? 600);
const kind = (process.argv[3] ?? "diligent") as BotKind;
const stations = (process.argv[4] ?? "tokyo,nagano,kurumiji").split(",");
const M = (n: number) => `${n < 0 ? "-" : ""}${Math.abs(n) >= 1e9 ? `${(Math.abs(n) / 1e9).toFixed(2)}B` : `${(Math.abs(n) / 1e6).toFixed(1)}M`}`;

for (const id of stations) {
  const st = stationById(id);
  if (!st) {
    console.log(`沒有這個站：${id}`);
    continue;
  }
  console.log(`\n== ${st.name}（${st.tier}）${kind}`);
  const show = (s: MallState, d: number) => {
    const avg = profitAverage(s);
    const v = goodwillValue(s);
    const bid = npcBuyBid(s, [0.9, 0.5, 0.5]);
    const q = closureQuote(s, 0, 0);
    const running = s.reports.slice(-30).reduce((a, r) => a + r.profit, 0) / Math.max(1, Math.min(30, s.reports.length));
    console.log(
      `d${d} Lv${s.level} 日利(90) ${M(avg)} 設備原價 ${M(originalCost(s))} 營業權 ${M(v)}（＝${avg > 0 ? (v / avg).toFixed(0) : "—"} 天利潤；上限 ${M(v * EXIT.bandHi)}）` +
        ` NPC ${npcInterest(s)} ${bid ? M(bid.price) : "不出價"} 撤店淨回收(不含現金) ${M(q.net - q.cash)} 休館/日 ${M(recessDailyCost({ ...s, recess: { since: 0, keepStaff: true } }))}（資遣 ${M(recessDailyCost({ ...s, recess: { since: 0, keepStaff: false } }))}）營業/日 ${M(running)} 周轉金 ${M(workingCapital(s))} 現金 ${M(s.funds)}`,
    );
  };
  const marks = new Set([90, days - 1]);
  const r = runBot(kind, 101, days, {
    mutate: (s) => void (s.site = { station: id, since: -200 * TICKS_PER_DAY }),
    dailyHook: (s, d) => {
      if (marks.has(d)) show(s, d);
      return s;
    },
  });
  if (!marks.has(days)) show(r.final, days);
}
