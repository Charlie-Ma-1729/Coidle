// 藝人經紀（talent）平衡掃描：不同規模（人數、練習室、錄音室）× 玩法（懶人自動排檔／勤勞自動排檔＋上課）× 報酬倍率 × 專攻，跑 2 年看日利潤與回本。
// 純規則（talentDay），不跑整個商場。用法：npx tsx --tsconfig tsconfig.json server/src/bots/talentsweep.ts [singer|voice]
import { JOBS, MEDIA_KINDS, TALENT_MEDIA, debutRoyalty, listRoyalty, mediaFee, mediaKindsOfJob, talentOf, LESSON_FIT, SPECS, TALENT, artistsOf, isGroupArea, talentDay, troupesOf, ventureRevMult, canLesson, type GState, type Specialty, type TalentArtist, type TalentDeep } from "@coidle/shared";
import { askOf, balanceOf, candOf, nextGroupId, poolOf } from "../../../shared/src/game/talent/pool";

const START = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const DAYS = 720;
const SEED = 20270401;

interface Plan { name: string; n: number; rooms: number; studios: number; tier: 1 | 2 | 3; fee: number; diligent: boolean; split?: boolean; merchShops?: number }

function run(area: Specialty, p: Plan): { upfront: number; y1: number; y2: number; payback: number; pop: number; busy: number; day720: number } {
  const spec = SPECS.talent!;
  const v = { since: 0, assets: { rehearsal: p.rooms, studio: p.studios }, prices: { fee: p.fee }, xp: {}, hist: [], profit: 0, deep: { talent: { area, area2: p.split ? (area === "singer" ? "voice" : "singer") : undefined, artists: [], auto: true, seq: 0 } } } as unknown as GState;
  const t = v.deep!.talent as TalentDeep;
  let upfront = spec.cost + p.rooms * spec.assets[0]!.cost + p.studios * spec.assets[1]!.cost;
  const taken = new Set<string>();
  const grp = isGroupArea(area);
  // 團體領域：新進的人湊成 3–5 人一團（每團最多 4 人），付成立費
  const regroup = (day: number): number => {
    if (!grp) return 0;
    let paid = 0;
    const loose = artistsOf(v).filter((a) => a.area === area && !troupesOf(v).some((g) => g.members.includes(a.id)));
    while (loose.length >= TALENT.groupMin) {
      const take = loose.length >= TALENT.groupMin + 4 ? 4 : Math.min(loose.length, TALENT.groupMax);
      const members = loose.splice(0, take).map((a) => a.id);
      const gid = nextGroupId(area as "idol" | "band", new Set(troupesOf(v).map((g) => g.id)), SEED, troupesOf(v).length);
      if (!gid) break;
      (t.troupes ??= []).push({ id: gid, area: area as "idol" | "band", members, since: day, chem: 25, bal: balanceOf(area as "idol" | "band", members) });
      paid += TALENT.groupFee;
    }
    return paid;
  };
  const hire = (day: number): number => {
    let paid = 0;
    const second: Specialty = area === "singer" ? "voice" : "singer";
    while (artistsOf(v).length < p.n) {
      const want: Specialty = p.split && artistsOf(v).length % 2 === 1 ? second : area;
      const tl = poolOf(want).find((x) => !taken.has(x.id));
      if (!tl) break;
      const c = candOf(tl.id, p.tier)!;
      taken.add(tl.id);
      (t.artists ??= []).push({ id: c.id, area: want, pop: c.pop, skill: c.skill, pot: c.pot, stamina: 85, morale: 65, loyalty: 55, since: day, end: day + TALENT.contractDays, plan: "normal" } satisfies TalentArtist);
      paid += c.ask;
    }
    return paid;
  };
  upfront += hire(START);
  upfront += regroup(START);
  const years = [0, 0];
  let cum = -upfront;
  let payback = -1;
  let last = 0;
  let popSum = 0;
  let busySum = 0;
  let busyDebut: number[] = [];
  let mediaSum = 0;
  let baseSum = 0;
  for (let i = 0; i < DAYS; i++) {
    const day = START + i;
    // 續約與補人（花費算進營運）
    let spend = 0;
    for (const a of artistsOf(v)) if (a.end - day <= 30 && a.end - day > 0) { spend += askOf(a.pop, a.pot) * TALENT.renewMult; a.end += TALENT.contractDays; }
    spend += hire(day);
    spend += regroup(day);
    for (const g of troupesOf(v)) if (g.chem >= 25 && (!g.merch || g.merch.until <= day)) { g.merch = { until: day + TALENT.merchDays }; spend += TALENT.merchFee; }
    if (p.diligent) {
      for (const a of artistsOf(v)) {
        if (canLesson(v, a, day) === null && a.skill < a.pot - 6 && a.stamina > 55) {
          const kind = LESSON_FIT[a.area].acting > LESSON_FIT[a.area].vocal ? "acting" : "vocal";
          a.lesson = { kind, until: day + TALENT.lessonDays };
          spend += TALENT.lessonFee[kind];
        }
      }
    }
    const r = talentDay(v, { day, shops: 20, level: 8, groups: 5000, merchShops: p.merchShops ?? 2 }, SEED);
    // 作品首發（MEDIA=1）：首發商場 3 間對應店、上架合計 12 間；同時最多 2 檔首發
    let media = 0;
    for (const w of talentOf(v).works ?? []) {
      busyDebut = busyDebut.filter((d) => d > day);
      if (busyDebut.length >= TALENT_MEDIA.maxActive) break;
      const kind = mediaKindsOfJob(w.job)[0]!;
      const days = MEDIA_KINDS[kind].debutDays;
      let got = -mediaFee(w);
      for (let d = 0; d < days; d++) got += debutRoyalty(w, kind, 3, d);
      for (let d = 0; d < TALENT_MEDIA.listDays; d++) got += listRoyalty(w, 12, d);
      media += got * ventureRevMult("talent");
      busyDebut.push(day + days);
      talentOf(v).works = talentOf(v).works!.filter((x) => x.id !== w.id);
    }
    if (i >= 360) { mediaSum += media; baseSum += r.revenue * ventureRevMult("talent") - r.cost; }
    const net = r.revenue * ventureRevMult("talent") + media - r.cost - spend;
    years[Math.floor(i / 360)]! += net;
    cum += net;
    if (payback < 0 && cum >= 0) payback = i;
    if (i >= 360) { popSum += r.m.pop ?? 0; busySum += r.m.busy ?? 0; }
    last = net;
  }
  if (TALENT_MEDIA.enabled) console.log(`  ${area} ${p.name}${p.diligent ? "（勤）" : ""}：作品首發第 2 年淨增 ${Math.round(mediaSum / 360 / 1000)}k/日，原本收支 ${Math.round(baseSum / 360 / 1000)}k/日（${((mediaSum / Math.max(1, baseSum)) * 100).toFixed(1)}%）`);
  return { upfront, y1: years[0]!, y2: years[1]!, payback, pop: popSum / (DAYS - 360), busy: busySum / (DAYS - 360), day720: last };
}

if (process.env.MEDIA) TALENT_MEDIA.enabled = true;
const areas: Specialty[] = process.argv[2] ? [process.argv[2] as Specialty] : ["singer", "voice", "idol", "band", "comedian", "model", "stage", "host"];
const quick = !!process.env.QUICK;
const plans: Plan[] = [];
for (const diligent of quick ? [false] : [false, true]) {
  plans.push({ name: "極小 3人/1室/1錄(新人)", n: 3, rooms: 1, studios: 1, tier: 1, fee: 1.0, diligent });
  plans.push({ name: "起步 5人/2室/1錄", n: 5, rooms: 2, studios: 1, tier: 2, fee: 1.0, diligent });
  plans.push({ name: "中型 8人/3室/2錄", n: 8, rooms: 3, studios: 2, tier: 2, fee: 1.0, diligent });
  plans.push({ name: "滿配 15人/6室/3錄", n: 15, rooms: 6, studios: 3, tier: 2, fee: 1.0, diligent });
}
// QUICK＝只跑起步與滿配（調倍率用）；AP=2.5＝案子酬勞暫乘倍率
if (process.env.AP) for (const j of JOBS) if (j.area !== "any") j.perDay *= Number(process.env.AP);
const M = (x: number) => (x / 1e6).toFixed(0).padStart(8);
for (const area of areas) {
  console.log(`\n=== 專攻：${area}（收入係數 ${ventureRevMult("talent")}）===`);
  console.log("規模".padEnd(22), "玩法".padEnd(6), "投入(M)".padStart(8), "年1(M)".padStart(8), "年2(M)".padStart(8), "年2日利(M)".padStart(10), "回本(天)", "平均人氣", "接案率");
  for (const p of quick ? plans.filter((x) => /起步|滿配/.test(x.name)) : plans) {
    const r = run(area, p);
    console.log(p.name.padEnd(22), (p.diligent ? "勤勞" : "懶人").padEnd(6), M(r.upfront), M(r.y1), M(r.y2), (r.y2 / 360 / 1e6).toFixed(2).padStart(10), String(r.payback).padStart(6), r.pop.toFixed(1).padStart(8), (r.busy * 100).toFixed(0).padStart(5) + "%");
  }
}
if (quick) process.exit(0);
console.log("\n=== 專精 vs 多角化（中型 8 人；多角化＝歌手聲優各半）===");
for (const area of areas) for (const split of [false, true]) for (const diligent of [false, true]) {
  const r = run(area, { name: "", n: 8, rooms: 3, studios: 2, tier: 2, fee: 1.0, diligent, split });
  console.log(area.padEnd(8), split ? "多角化" : "專精  ", diligent ? "勤勞" : "懶人", "年2(M)", M(r.y2), "回本", r.payback);
}
console.log("\n=== 報酬倍率（中型、勤勞）===");
for (const area of areas) for (const fee of [0.8, 1.0, 1.1, 1.2, 1.4]) {
  const r = run(area, { name: "", n: 8, rooms: 3, studios: 2, tier: 2, fee, diligent: true });
  console.log(area.padEnd(8), `×${fee.toFixed(2)}`, "年2(M)", M(r.y2));
}
