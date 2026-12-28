// 職業運動回本掃描：npx tsx --tsconfig tsconfig.json server/src/bots/sportsweep.ts [天數] [種子數]
import { dayOfYmd, ymdOfDay } from "../../../shared/src/game/calendar";
import { VENUE_FOODS } from "../../../shared/src/game/deep/keibaRules";
import { BASEBALL_SPEC, SOCCER_SPEC } from "../../../shared/src/game/deep/sportsSpec";
import { FACILITIES, SPORT_RULE, facilityCost, type FacilityId, type Sport } from "../../../shared/src/game/sports/data";
import { salaryPremium } from "../../../shared/src/game/sports/extras";
import { perkPower } from "../../../shared/src/game/sports/perks";
import { act, advance, bbPriceOf, claimClub, clubByOwner, createClub, initWorld, table, type Club, type Effect, type SportsWorld } from "../../../shared/src/game/sports/world";

const DAYS = Number(process.argv[2] ?? 1440);
const SEEDS = Number(process.argv[3] ?? 3);
const oku = (n: number) => `${(n / 1e8).toFixed(1)}億`;

interface Policy {
  id: string;
  price: number;
  /** 再投資：設施、球場、監督、攤商、補強 */
  build: boolean;
  /** 收購棒球隊時挑的球團：0＝最便宜、1＝最貴 */
  pick?: "cheap" | "rich";
  /** 只補強、不蓋攤商和設施 */
  lean?: boolean;
  /** 集團注資：設施與補強不受球隊現金限制（照樣算進投入） */
  inject?: boolean;
  sign?: boolean;
}

function run(sport: Sport, pol: Policy, seed: number) {
  const start = dayOfYmd(2027, 1, 10);
  const w: SportsWorld = initWorld(seed, start);
  advance(w, start);
  const owner = { mall: 1, vkey: sport };
  let capex = (sport === "baseball" ? BASEBALL_SPEC : SOCCER_SPEC).cost;
  if (sport === "baseball") {
    const list = table(w, sport, 0).concat(table(w, sport, 1)).sort((a, b) => bbPriceOf(a) - bbPriceOf(b));
    const c = pol.pick === "rich" ? list[list.length - 1]! : list[0]!;
    capex += bbPriceOf(c);
    const err = claimClub(w, c.id, owner, "掃描隊", "東京都");
    if (err) throw new Error(err);
  } else {
    capex += SPORT_RULE.scFound;
    const err = createClub(w, owner, "掃描隊", "東京都");
    if (err) throw new Error(err);
  }
  const club = (): Club => clubByOwner(w, owner, sport)!;
  let profit = 0;
  /** 可以拿去再投資的錢：營業累積（不另外注資） */
  let cash = 0;
  let payback: number | null = null;
  const entry = capex;
  let entryDay: number | null = null;
  const years: number[] = [];
  const todo = (a: Parameters<typeof act>[2], budget: number): boolean => {
    const fx: Effect[] = [];
    const out = act(w, club(), a, budget, fx);
    if (out.error) return false;
    cash -= out.cost ?? 0;
    capex += out.cost ?? 0;
    return true;
  };
  todo({ op: "price", price: pol.price }, 0);
  let power = 0;
  let premium = 1;
  for (let d = 1; d <= DAYS; d++) {
    for (const e of advance(w, start + d)) {
      if (e.club !== club().id) continue;
      profit += e.rev - e.cost;
      cash += e.rev - e.cost;
      years[Math.floor((d - 1) / 360)] = (years[Math.floor((d - 1) / 360)] ?? 0) + e.rev - e.cost;
    }
    if (pol.build && ymdOfDay(start + d).d === 1) {
      const c = club();
      const real = cash;
      if (pol.inject && d <= 720) cash = 1e12;
      // 攤商先開（回本最快），再聘監督、升設施、球場、冠名
      for (let slot = 0; !pol.lean && slot < 10; slot++) if (!(c.shops ?? []).some((s) => s.slot === slot)) todo({ op: "shop", sub: "open", slot, category: VENUE_FOODS[slot % VENUE_FOODS.length]!.id } as never, cash);
      if (!c.manager) {
        const m = (w.managers ?? []).filter((x) => x.sport === sport && x.salary <= cash).sort((a, b) => b.skill - a.skill)[0];
        if (m) todo({ op: "manager", manager: m.id }, cash);
      }
      const up = (Object.keys(FACILITIES) as FacilityId[])
        .filter((id) => (club().fac[id] ?? 0) < FACILITIES[id].max)
        .sort((a, b) => facilityCost(sport, a, (club().fac[a] ?? 0) + 1) - facilityCost(sport, b, (club().fac[b] ?? 0) + 1));
      for (const id of pol.lean ? (["seats", "academy"] as FacilityId[]).filter((f) => (club().fac[f] ?? 0) < 2) : up) if (todo({ op: "upgrade", facility: id }, cash)) break;
      if (!pol.lean) {
        todo({ op: "stadium", to: "designated" }, cash);
        todo({ op: "naming" }, cash);
      }
      if (pol.sign) {
        // 按守位補強：每個守位的主力裡最弱的那位，市場上有明顯更好的就簽
        const need: [string, number][] = sport === "baseball" ? [["投", 11], ["捕", 2], ["一", 1], ["二", 1], ["三", 1], ["游", 1], ["外", 3]] : [["門", 1], ["衛", 4], ["中", 4], ["鋒", 2]];
        for (const [pos, n] of need) {
          const core = club().roster.filter((p) => p.pos === pos).sort((a, b) => b.ovr - a.ovr).slice(0, n);
          const worst = core.length < n ? 0 : core[core.length - 1]!.ovr;
          const best = w.free.filter((p) => p.pos === pos && p.ovr > worst + 3).sort((a, b) => b.ovr - a.ovr);
          for (const p of best.slice(0, 4)) if (todo({ op: "sign", player: p.id }, cash)) break;
        }
        // 約滿前續約兩年
        for (const p of club().roster) if (p.years <= 0) todo({ op: "renew", player: p.id, years: 2 }, cash);
      }
      // 注資的部分不算進可再投資的現金
      if (cash > 1e11) cash = real;
    }
    power += perkPower(sport, club().tier, club().fame);
    premium = Math.max(premium, salaryPremium(club()));
    if (payback === null && profit >= capex) payback = d;
    if (entryDay === null && profit >= entry) entryDay = d;
  }
  const c = club();
  return { capex, profit, payback, power: power / DAYS, premium, entry, entryDay, years, tier: c.tier, titles: (c.titles ?? []).length, fame: Math.round(c.fame), gate: c.lastGate ?? 0 };
}

const POLICIES: Policy[] = [
  { id: "放著", price: 1, build: false },
  { id: "經營", price: 1, build: true },
  { id: "經營×0.7", price: 0.7, build: true },
  { id: "經營×1.2", price: 1.2, build: true },
  { id: "經營×1.5", price: 1.5, build: true },
];
const STRONG: Policy[] = [
  { id: "自力補強", price: 1.2, build: true, sign: true, lean: true },
  { id: "經營＋補強", price: 1.2, build: true, sign: true },
  { id: "注資兩年＋補強", price: 1.2, build: true, sign: true, inject: true },
];
for (const sport of ["baseball", "soccer"] as const) {
  const pols = process.argv[4] === "strong" ? (sport === "baseball" ? [...STRONG, { id: "買最貴＋補強", price: 1.2, build: true, sign: true, pick: "rich" as const }] : STRONG) : POLICIES;
  console.log(`\n## ${sport}（${DAYS} 日 × ${SEEDS} 種子）`);
  for (const pol of pols) {
    const rs = Array.from({ length: SEEDS }, (_, i) => run(sport, pol, 101 + i * 37));
    const avg = (f: (r: (typeof rs)[number]) => number) => rs.reduce((n, r) => n + f(r), 0) / rs.length;
    const paid = rs.map((r) => r.payback ?? "無").join("/");
    const yr = Array.from({ length: Math.floor(DAYS / 360) }, (_, y) => oku(avg((r) => r.years[y] ?? 0))).join(" ");
    console.log(`${pol.id.padEnd(8)} 投入 ${oku(avg((r) => r.capex))}　累計營業利益 ${oku(avg((r) => r.profit))}　回本日 ${paid}　開辦費 ${oku(avg((r) => r.entry))} 回收日 ${rs.map((r) => r.entryDay ?? "無").join("/")}　各年 ${yr}　級別 ${rs.map((r) => r.tier).join("/")}　平均名氣力道 ${avg((r) => r.power).toFixed(2)}　年薪行情 ×${avg((r) => r.premium).toFixed(1)}　人氣 ${Math.round(avg((r) => r.fame))}　觀眾 ${Math.round(avg((r) => r.gate))}`);
  }
}
