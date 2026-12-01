// 旅客套票（飯店 × 私鐵）的平衡掃描：同一座商場暖機後，開一間有馬的飯店與一條海風線私鐵（兵庫縣 3 座車站），
// 比較「開套票／不開」的飯店淨利、鐵路協同收入與兩者合計。商場閒置（只比事業）。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/pkgsweep.ts [暖機天數=120] [跑天數=360] [種子數=3] [房數=14]
// 在 Windows 鏡像環境執行（見 CLAUDE.md「環境陷阱」）。結論寫進 docs/venture-synergy.md。
import { GROUP_MIN_REVENUE, type GState, type MallState } from "@coidle/shared";
import { advanceTo, applyCommand, type Command } from "../sim";
import { runBot } from "./bots";

const DAY = 288;
const warm = Number(process.argv[2] ?? 120);
const days = Number(process.argv[3] ?? 360);
const seeds = Number(process.argv[4] ?? 3);
const rooms = Number(process.argv[5] ?? 12);
const M = (n: number): string => `${(n / 1e6).toFixed(1)}M`;

const tryApply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok && process.env.DEBUG_SYN) console.log("  ✗", JSON.stringify(c).slice(0, 90), r.error);
  return r.ok ? r.state : s;
};
const V = (s: MallState, k: string): GState => (s.ventures as Record<string, GState>)[k]!;

function setup(base: MallState, pkg: boolean, stations: number): MallState {
  let s = structuredClone(base);
  s.level = Math.max(s.level, 9);
  s.funds = Math.max(s.funds, 60_000_000_000);
  s.totalRevenue = Math.max(s.totalRevenue, GROUP_MIN_REVENUE + 1);
  s = tryApply(s, { type: "foundGroup", name: "掃描集團" });
  for (const k of stations > 0 ? ["hotel", "rail"] : ["hotel"]) {
    s = tryApply(s, { type: "foundVenture", kind: k });
    s = tryApply(s, { type: "groupTransfer", from: "mall", to: k, amount: 8_000_000_000 });
  }
  if (stations > 0) {
    const rv = V(s, "rail");
    const nodes = ["umikaze.0", "umikaze.1", "umikaze.2", "umikaze.3", "umikaze.4", "umikaze.5"].slice(0, stations);
    rv.assets = { tracks: stations - 1, stations, trains: 6 };
    rv.deep = { rail: { line: "umikaze", segs: stations - 1, nodes, service: 2, contract: 0, queue: [] } };
  }
  const types = ["wayo", "tatami", "twin", "single"]; // 休閒客偏好和室、榻榻米；先蓋這兩種
  let left = rooms - 6;
  for (const t of types) {
    if (left <= 0) break;
    const n = Math.min(left, 4);
    s = tryApply(s, { type: "ventureAct", kind: "hotel", action: "build", args: { room: t, n } });
    left -= n;
  }
  if (pkg) s = tryApply(s, { type: "ventureAct", kind: "hotel", action: "setPackage", args: { on: true } });
  return s;
}

for (let seed = 1; seed <= seeds; seed++) {
  const base = runBot("diligent", seed * 101, warm, { sampleEvery: warm }).final;
  console.log(`\n=== seed ${seed * 101}：暖機 ${warm} 天，飯店 ${rooms} 間（有馬）===`);
  console.log("配置".padEnd(22), "飯店營運損益".padStart(11), "飯店訂房數".padStart(10), "鐵路協同收入".padStart(12), "合計".padStart(10));
  const arms: [string, boolean, number][] = [["沒有私鐵", false, 0], ["私鐵 6 站・不開套票", false, 6], ["私鐵 3 站・開套票", true, 3], ["私鐵 6 站・開套票", true, 6]];
  let ref = 0;
  for (const [name, pkg, st] of arms) {
    let s = setup(base, pkg, st);
    if (!V(s, "hotel")) {
      console.log(name, "開辦失敗");
      continue;
    }
    const p0 = V(s, "hotel").profit; // 開辦費與蓋房已扣掉；只比營運期間的損益
    s = advanceTo(s, s.tick + days * DAY);
    const h = V(s, "hotel");
    const rail = st > 0 ? (V(s, "rail").deep?.rail as { earned?: { pkg?: number } } | undefined) : undefined;
    const bookings = (h.deep?.hotel as { stat: { bookings: number } }).stat.bookings;
    const earned = rail?.earned?.pkg ?? 0;
    const op = h.profit - p0;
    const total = op + earned;
    if (name === "私鐵 6 站・不開套票") ref = op;
    console.log(name.padEnd(22), M(op).padStart(11), String(bookings).padStart(10), M(earned).padStart(12), M(total).padStart(10), name.includes("開套票") ? `  相對不開 ${M(total - ref)}` : "");
  }
}
