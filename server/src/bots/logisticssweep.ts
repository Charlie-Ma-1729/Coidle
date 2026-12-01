// 物流深度事業（第 1 期）的全年損益掃描：純函式，直接跑 runLogisticsDay 一年。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/logisticssweep.ts [店數] [等級] [模式 grid|price|risk|cover]
// 看的是回收天數（開辦費＋資產投資 ÷ 日均淨利）、報價 ×1.2 是否最佳、策略差異與各天氣年份的波動。
import { summarizeWeatherDay, ventureRevMult, weatherAt, type GCtx, type GState, type WeatherKind } from "@coidle/shared";
import { VEHICLE_BY_ID, WAREHOUSE_BY_ID } from "../../../shared/src/game/deep/logistics";
import { runLogisticsDay } from "../../../shared/src/game/deep/logisticsSim";
import { TECHS } from "../../../shared/src/game/deep/logisticsTech";
import { DEFAULT_CREW, type LogisticsExt } from "../../../shared/src/game/deep/logisticsTypes";

const shops = Number(process.argv[2] ?? 20);
const level = Number(process.argv[3] ?? 6);
const mode = process.argv[4] ?? "grid";
const START_DAY = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const FOUND_COST = 20_000_000;

function weatherOf(day: number): GCtx["weather"] {
  const ticks: Record<WeatherKind, number> = { clear: 0, cloudy: 0, rain: 0, storm: 0 };
  let temp = 15;
  for (let h = 9; h < 21; h++) {
    const w = weatherAt(day, h);
    ticks[w.kind] += 12;
    temp = w.temp;
  }
  return summarizeWeatherDay(ticks, temp);
}
const WX = new Map<number, GCtx["weather"]>();
const wx = (d: number) => WX.get(d) ?? (WX.set(d, weatherOf(d)), WX.get(d));

interface Plan {
  label: string;
  fleet: Record<string, number>;
  wh?: Record<string, number>;
  routes: string[];
  price?: number;
  rent?: number;
  maint?: "prevent" | "repair";
  insure?: 0 | 1 | 2;
  overtime?: number;
  wage?: number;
  focus?: string;
  bases?: string[];
  permit?: number;
  /** 啟用營業所常駐制：各營業所常駐的車（營運重心拿剩下的） */
  home?: Record<string, Record<string, number>>;
  tech?: string[];
  contracts?: import("../../../shared/src/game/deep/logisticsTech").Contract[];
}

const ALL_KINKI = ["rk_osaka", "rk_bay", "rk_hanshin", "rk_kyoto", "rk_nara", "rk_wakayama"];
const SM = ALL_KINKI;
const WITH_TRUNK = [...ALL_KINKI, "r_nagoya", "r_osaka", "r_night"];

function mkState(p: Plan): { v: GState; st: LogisticsExt; invest: number } {
  const st: LogisticsExt = {
    v: 1,
    region: "kinki",
    bases: p.bases ?? ["kinki"],
    permit: p.permit ?? 3,
    routes: Object.fromEntries(p.routes.map((r) => [r, { open: true }])),
    fleet: {},
    wh: {},
    rent: {},
    crew: { ...DEFAULT_CREW, wage: p.wage ?? 1, overtime: p.overtime ?? 0 },
    policy: { maint: p.maint ?? "repair", insure: p.insure ?? 0 },
    rep: 50,
    score: 0.95,
    trips: 0,
  };
  if (p.home) st.home = p.home;
  if (p.tech) st.tech = p.tech;
  if (p.contracts) st.contracts = p.contracts;
  const v: GState = { since: 0, assets: {}, prices: { freight: p.price ?? 1, rent: p.rent ?? 1 }, xp: {}, hist: [], profit: 0, ...(p.focus ? { focus: p.focus } : {}) };
  let invest = FOUND_COST;
  for (const [id, n] of Object.entries(p.fleet)) {
    if (id === "trucks") v.assets.trucks = n;
    else st.fleet[id] = n;
    invest += n * VEHICLE_BY_ID[id]!.price;
  }
  for (const b of (p.bases ?? []).filter((x) => x !== "kinki")) invest += ({ chubu: 3e6, kanto: 4e6, tohoku: 4e6 } as Record<string, number>)[b] ?? 4e6;
  if ((p.permit ?? 3) >= 4) invest += 12e6;
  if ((p.permit ?? 3) >= 5) invest += 25e6;
  for (const [id, n] of Object.entries(p.wh ?? {})) {
    if (id === "cold") v.assets.cold = n;
    else st.wh[id] = n;
    invest += n * WAREHOUSE_BY_ID[id]!.price;
  }
  return { v, st, invest };
}

interface Res {
  year: number;
  payback: number;
  util: number;
  ontime: number;
  share: number;
  rep: number;
  fatigue: number;
}
function runYear(p: Plan, offset = 0): Res {
  const { v, st, invest } = mkState(p);
  let cum = -invest;
  let year = 0;
  let payback = -1;
  let util = 0;
  let ontime = 0;
  let placed = 0;
  let demand = 0;
  const start = START_DAY + offset;
  for (let d = 0; d < 365; d++) {
    const day = start + d;
    const c: GCtx = { day, shops, level, groups: 5000, weather: wx(day) };
    const { day: r } = runLogisticsDay(v, st, { day, c, seed: 12345 + offset, shocks: {}, salt: 77 });
    const net = r.revenue * ventureRevMult("logistics") - r.cost; // 事業收入係數（economy.ts）
    cum += net;
    year += net;
    util += r.m.util ?? 0;
    ontime += r.m.ontime ?? 0;
    placed += r.m.placed ?? 0;
    demand += r.m.demand ?? 0;
    if (payback < 0 && cum >= 0) payback = d + 1;
    for (const line of ["freight", "storage"]) v.xp[line] = (v.xp[line] ?? 0) + (v.focus === line ? 1.5 : 1);
  }
  return { year, payback, util: util / 365, ontime: ontime / 365, share: demand > 0 ? placed / demand : 0, rep: st.rep, fatigue: st.crew.fatigue };
}
/** 專攻線取最好的（和 ventsweep2 同做法） */
function bestFocus(p: Plan): { p: Plan; r: Res } {
  let best: { p: Plan; r: Res } | null = null;
  for (const focus of [undefined, "freight", "storage"]) {
    const q = { ...p, focus, label: `${p.label}${focus ? ` 專攻${focus}` : ""}` };
    const r = runYear(q);
    if (!best || r.year > best.r.year) best = { p: q, r };
  }
  return best!;
}
const M = (n: number) => (n / 1e6).toFixed(1).padStart(6);
const row = (p: Plan, r: Res) => `${p.label.padEnd(40)} 一年淨利 ${M(r.year)}M  回收 ${r.payback < 0 ? "未回收" : `${r.payback} 天`}`.padEnd(78) + ` 利用率 ${(r.util * 100).toFixed(0)}% 準點 ${(r.ontime * 100).toFixed(1)}% 成交/需求 ${(r.share * 100).toFixed(0)}% 信用 ${r.rep.toFixed(0)} 疲勞 ${r.fatigue.toFixed(0)}`;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a: number[]) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));

if (mode === "grid") {
  const plans: Plan[] = [];
  for (const trucks of [2, 4, 8]) for (const reefer of [0, 2, 4]) for (const van of [0, 4]) for (const cold of [0, 1]) {
    plans.push({ label: `貨車${trucks} 冷藏${reefer} 軽バン${van} 冷庫${cold}`, fleet: { trucks, reefer, van }, wh: cold ? { cold } : {}, routes: SM, price: 1.2 });
  }
  for (const n of [10, 14]) plans.push({ label: `貨車${n} 含幹線`, fleet: { trucks: n, t10: 0 }, routes: WITH_TRUNK, price: 1.2 });
  const rows = plans.map((p) => bestFocus(p));
  rows.sort((a, b) => (a.r.payback < 0 ? 9999 : a.r.payback) - (b.r.payback < 0 ? 9999 : b.r.payback));
  console.log(`== 物流（店數 ${shops}、Lv.${level}）${rows.length} 種組合，最快回收：`);
  for (const x of rows.slice(0, 12)) console.log(row(x.p, x.r));
  console.log("最慢：");
  for (const x of rows.slice(-4)) console.log(row(x.p, x.r));
}

if (mode === "scale") {
  // 滿配實測：車隊加大到 Lv8 的上限（vCap 後 60 輛）看日利潤與利用率；店數與等級用命令列參數
  console.log(`== 物流滿配（店數 ${shops}、Lv.${level}）`);
  for (const [t, r, v, c] of [[14, 2, 4, 1], [30, 6, 10, 2], [60, 12, 20, 3], [60, 20, 30, 3]] as const) {
    const p: Plan = { label: `貨車${t} 冷藏${r} 軽バン${v} 冷庫${c} 含幹線`, fleet: { trucks: t, reefer: r, van: v }, wh: { cold: c }, routes: WITH_TRUNK, price: 1.2, focus: "freight" };
    const res = runYear(p);
    console.log(`${p.label.padEnd(34)} 日利潤 ${M(res.year / 365)}M/日（一年 ${M(res.year)}M）利用率 ${(res.util * 100).toFixed(0)}% 成交/需求 ${(res.share * 100).toFixed(0)}% 回收 ${res.payback < 0 ? "未回收" : res.payback + " 天"}`);
  }
}

if (mode === "price") {
  console.log("== 報價倍率（8 輛貨車＋2 冷藏＋4 軽バン、1 冷庫、近畿 6 線）");
  for (const price of [0.9, 1.0, 1.1, 1.2, 1.3, 1.5]) {
    const p: Plan = { label: `全線 ×${price}`, fleet: { trucks: 8, reefer: 2, van: 4 }, wh: { cold: 1 }, routes: SM, price };
    console.log(row(p, runYear(p)));
  }
}

if (mode === "risk") {
  const base: Plan = { label: "", fleet: { trucks: 6, reefer: 2, van: 3, t2: 2 }, wh: { cold: 1 }, routes: SM };
  const strategies: Plan[] = [
    { ...base, label: "放置（預設報價 ×1.15）", price: 1.15 },
    { ...base, label: "照顧（×1.2＋預防維修＋保險＋專攻）", price: 1.2, maint: "prevent", insure: 1, wage: 1.05, focus: "freight" },
    { ...base, label: "激進（×1.2＋加班 0.3、不保險）", price: 1.2, overtime: 0.3, insure: 0, focus: "freight" },
    { ...base, label: "貪多（含幹線全開）×1.2", price: 1.2, routes: WITH_TRUNK, focus: "freight" },
    { ...base, label: "全壓一條（只 rk_osaka）×1.2", price: 1.2, routes: ["rk_osaka"], fleet: { van: 3, t2: 2 }, wh: {}, focus: "freight" },
  ];
  for (const s of strategies) {
    const ys = Array.from({ length: 24 }, (_, i) => runYear(s, i * 53));
    const years = ys.map((y) => y.year);
    const sorted = [...years].sort((a, b) => a - b);
    console.log(`${s.label.padEnd(28)} 平均 ${M(mean(years))}M  標準差 ${M(sd(years))}M  最差10% ${M(sorted[2]!)}M  回收 ${Math.round(mean(ys.map((y) => (y.payback < 0 ? 999 : y.payback))))} 天  準點 ${(mean(ys.map((y) => y.ontime)) * 100).toFixed(1)}% 疲勞 ${mean(ys.map((y) => y.fatigue)).toFixed(0)}`);
  }
}

if (mode === "expand") {
  // 往外擴張不是必然變好：同樣的車隊，近畿起步 vs 加中部 vs 加關東（要 P4＋營業所＋開線費）
  const KANTO = ["r_city", "r_bay", "r_tama", "r_saitama", "r_chiba"];
  const CHUBU = ["r_karuizawa", "r_niigata"];
  const fleet = { trucks: 8, reefer: 3, van: 4, t2: 2 };
  const plans: Plan[] = [
    { label: "近畿＋幹線", fleet, routes: WITH_TRUNK, price: 1.2, focus: "freight" },
    { label: "＋中部（P3、營業所 3M）", fleet, routes: [...WITH_TRUNK, ...CHUBU], bases: ["kinki", "chubu"], price: 1.2, focus: "freight" },
    { label: "＋中部＋關東（P4）", fleet, routes: [...WITH_TRUNK, ...CHUBU, ...KANTO], bases: ["kinki", "chubu", "kanto"], permit: 4, price: 1.2, focus: "freight" },
    { label: "全國鋪開（P5、五區）", fleet, routes: [...WITH_TRUNK, ...CHUBU, ...KANTO, "r_sendai"], bases: ["kinki", "chubu", "kanto", "tohoku"], permit: 5, price: 1.2, focus: "freight" },
    { label: "全國鋪開＋大車隊", fleet: { trucks: 14, reefer: 5, van: 6, t2: 3 }, routes: [...WITH_TRUNK, ...CHUBU, ...KANTO, "r_sendai"], bases: ["kinki", "chubu", "kanto", "tohoku"], permit: 5, price: 1.2, focus: "freight" },
  ];
  for (const p of plans) {
    const extra = (p.bases ?? []).filter((b) => b !== "kinki");
    const r = runYear(p);
    console.log(row(p, r) + `  （營業所 ${extra.length} 個${p.permit && p.permit > 3 ? "、含許可費 12M+" : ""}）`);
  }
}

if (mode === "home") {
  // 營業所專屬車隊：同樣的車隊跑近畿＋關東，全國共用（舊）vs 全留總部（遠方外地車）vs 分一半到關東常駐
  const KANTO = ["r_city", "r_bay", "r_tama", "r_saitama", "r_chiba"];
  const big = process.argv[5] === "big";
  const fleet = big ? { trucks: 16, reefer: 5, van: 8, t2: 4 } : { trucks: 8, reefer: 3, van: 4, t2: 2 };
  const base = { fleet, routes: [...WITH_TRUNK, ...KANTO], bases: ["kinki", "kanto"], permit: 4, price: 1.2, focus: "freight" };
  const plans: Plan[] = [
    { ...base, label: "全國共用（沒調派）" },
    { ...base, label: "常駐制、車全留近畿", home: { kinki: {}, kanto: {} } },
    { ...base, label: "常駐制、一半車到關東", home: { kinki: {}, kanto: { trucks: 4, reefer: 1, van: 2, t2: 1 } } },
    { ...base, label: "常駐制、近畿 2:關東 6（偏關東）", home: { kinki: {}, kanto: { trucks: 6, reefer: 2, van: 3, t2: 1 } } },
  ];
  for (const p of plans) console.log(row(p, runYear(p)));
}

if (mode === "growth") {
  // 技術投資報酬：每項技術一年增加的淨利 vs 研發費（P7 專屬的給 P7 起點）
  const fleet = { trucks: 8, reefer: 3, van: 4, t2: 2 };
  const base: Plan = { label: "基準（無技術）", fleet, wh: { cold: 1 }, routes: WITH_TRUNK, price: 1.2, focus: "freight" };
  const b = runYear(base);
  console.log(row(base, b));
  for (const t of TECHS) {
    const p: Plan = { ...base, label: `+${t.name}`, tech: [t.id], permit: t.permit ?? 3 };
    const ref = t.permit ? runYear({ ...base, permit: t.permit }) : b;
    const r = runYear(p);
    const gain = r.year - ref.year;
    console.log(`${p.label.padEnd(24)} 年增 ${M(gain)}M  研發費 ${M(t.cost)}M  回本 ${gain > 0 ? Math.round((t.cost / gain) * 365) + " 天" : "不回本"}`);
  }
  // 長約：同車隊、有長約 vs 沒有，各 24 個天氣種子的平均與標準差
  const ctr = (id: string, route: string, jobs: number) => ({ id: id + "|" + route, entity: id, route, jobs, price: 1.1, since: 0, until: 1e9 });
  const withC: Plan = { ...base, contracts: [ctr("sup:sea_asaichi", "rk_osaka", 3), ctr("sup:meat_maru", "rk_osaka", 2), ctr("sup:prod_market", "rk_kyoto", 3)] };
  const small: Plan = { ...base, fleet: { trucks: 3, reefer: 1, van: 2 } };
  const one = [ctr("co:shonan_ec", "rk_osaka", 2)];
  for (const p of [base, withC, small, { ...small, contracts: withC.contracts }, { ...small, contracts: one }]) {
    const ys = Array.from({ length: 24 }, (_, i) => runYear(p, i * 53).year);
    console.log(`${p.fleet.trucks === 3 ? "小車隊 " : "大車隊 "}${p.contracts ? `有 ${p.contracts.length} 張長約` : "沒有長約"}  平均 ${M(mean(ys))}M  標準差 ${M(sd(ys))}M  最差 ${M(Math.min(...ys))}M`);
  }
}
