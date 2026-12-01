// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/sitesweep.ts [天數] [lazy|diligent] [種子數] [站id,站id...]
// 階段 7.5k：各站型／各分級的期望利潤與地租占比。沒給站 id 時，每種站型挑每個分級各一站（有的話），另跑「沒有位置」當基準。
// 地租用 siteMonthlyRent 以「結束時的等級」估算（sim 內也會開 site_rent 帳單，但機器人不看帳單，這裡的利潤是報表營運利潤）。
// 大型天災與區域事件在 SITE_FEATURE 開啟時照常發生（這裡打開）。
import { SITE, SITE_FEATURE, STATIONS, mallBookValue, siteMoveCost, SITE_ZONES, ZONE_OF_PREF, siteMonthlyRent, siteRentScale, stationById, type Station } from "@coidle/shared";
import { runBot, type BotKind } from "./bots";

SITE_FEATURE.enabled = true;
const days = Number(process.argv[2] ?? 60);
const kind = (process.argv[3] ?? "lazy") as BotKind;
const nSeeds = Number(process.argv[4] ?? 1);
const only = process.argv[5]?.split(",").filter(Boolean);
const seeds = [101, 202, 303, 404].slice(0, nSeeds);
const keep = Math.max(10, Math.floor(days / 2));

function pick(): (Station | undefined)[] {
  if (only) return only.map((id) => stationById(id));
  const out: Station[] = [];
  for (const type of ["biz", "shop", "tour", "res", "air", "retro", "campus"] as const) {
    for (const tier of ["xl", "l", "m", "s"] as const) {
      const c = STATIONS.filter((s) => s.type === type && s.tier === tier);
      if (c.length) out.push(c[Math.floor(c.length / 2)]!);
    }
  }
  return [undefined, ...out];
}

interface Row { label: string; type: string; tier: string; zone: string; rev: number; profit: number; rent: number; net: number; level: number; funds: number; book: number }
const rows: Row[] = [];
for (const st of pick()) {
  let rev = 0, profit = 0, level = 0, funds = 0, book = 0, n = 0;
  for (const seed of seeds) {
    const r = runBot(kind, seed, days, { sampleEvery: 1, mutate: (s) => void (st && (s.site = { station: st.id, since: 0 })) });
    const reps = r.final.reports.slice(-keep);
    for (const rep of reps) {
      rev += rep.revenue + rep.rentIncome;
      profit += rep.profit;
      n++;
    }
    level += r.final.level;
    funds += r.final.funds;
    book += mallBookValue(r.final);
  }
  const lv = level / seeds.length;
  const rent = st ? siteMonthlyRent(siteRentScale(Math.round(lv)), st, days, 0) / 30 : 0;
  const prof = n ? profit / n : 0;
  rows.push({ label: st ? `${st.name}` : "（無位置）", type: st?.type ?? "-", tier: st?.tier ?? "-", zone: st ? SITE_ZONES[ZONE_OF_PREF[st.pref]!]?.name ?? "" : "", rev: n ? rev / n : 0, profit: prof, rent, net: prof - rent, level: lv, funds: funds / seeds.length, book: book / seeds.length });
  const x = rows[rows.length - 1]!;
  console.log(`${x.label.padEnd(8)} ${x.type.padEnd(6)} ${x.tier.padEnd(3)} ${x.zone.padEnd(8)} 日營收 ${Math.round(x.rev).toLocaleString().padStart(11)}  日利潤 ${Math.round(x.profit).toLocaleString().padStart(11)}  日租 ${Math.round(x.rent).toLocaleString().padStart(9)}  租/利 ${x.profit > 0 ? ((x.rent / x.profit) * 100).toFixed(1) : "—"}%  淨 ${Math.round(x.net).toLocaleString().padStart(11)}  Lv${x.level.toFixed(1)}  資金 ${Math.round(x.funds).toLocaleString()}`);
}
const base = rows[0]!;
const sited = rows.slice(base.type === "-" ? 1 : 0);
const nets = sited.map((r) => r.net);
console.log(`\n基準（無位置）日利潤 ${Math.round(base.profit).toLocaleString()}；有位置各站淨利（扣地租）範圍 ${Math.round(Math.min(...nets)).toLocaleString()} ~ ${Math.round(Math.max(...nets)).toLocaleString()}（最高／最低 ${(Math.max(...nets) / Math.max(1, Math.min(...nets))).toFixed(2)}×）`);
const byType = new Map<string, number[]>();
for (const r of sited) byType.set(r.type, [...(byType.get(r.type) ?? []), r.net]);
for (const [t, v] of byType) console.log(`  站型 ${t}：平均淨利 ${Math.round(v.reduce((a, b) => a + b, 0) / v.length).toLocaleString()}`);
const byTier = new Map<string, number[]>();
for (const r of sited) byTier.set(r.tier, [...(byTier.get(r.tier) ?? []), r.net]);
for (const [t, v] of byTier) console.log(`  分級 ${t}：平均淨利 ${Math.round(v.reduce((a, b) => a + b, 0) / v.length).toLocaleString()}`);

// 搬遷回收期（驗收：> 100 遊戲日）：從最差站搬到最好站，費用＝估值 15% ＋ 停業日的利潤損失；每日多賺＝淨利差
const worst = sited.reduce((a, b) => (b.net < a.net ? b : a));
const best = sited.reduce((a, b) => (b.net > a.net ? b : a));
const avgBook = sited.reduce((a, r) => a + r.book, 0) / sited.length;
const moveCost = siteMoveCost(avgBook, worst.profit) + SITE.move.closedDays * worst.profit;
const gain = best.net - worst.net;
console.log(`
搬遷回收期（最差 ${worst.label} → 最好 ${best.label}）：估值 ${Math.round(avgBook).toLocaleString()}，費用 ${Math.round(moveCost).toLocaleString()}，每日多賺 ${Math.round(gain).toLocaleString()} → ${gain > 0 ? (moveCost / gain).toFixed(0) : "∞"} 遊戲日`);
