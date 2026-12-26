// 藝人經紀第 4 步：搞笑藝人、模特兒、舞台劇演員、主持人（八個領域的資料完整性與基本運作）
import { describe, expect, it } from "vitest";
import { JOBS, LESSON_FIT, SPECIALTIES, SPECIALTY_NAME, TALENT_SPEC, TALENT, artistsOf, dayOfTick, jobsOf, talentDay, type GState, type MallState, type Specialty, type TalentDeep } from "@coidle/shared";
import { GROUP_MIN_REVENUE, STARTER_QUESTS } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { poolOf } from "../../shared/src/game/talent/pool";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
function base(): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "talent" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "talent", amount: 20_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).talent!;
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, { type: "ventureAct", kind: "talent", action, args });
const NEW: Specialty[] = ["comedian", "model", "stage", "host"];

describe("八個領域資料", () => {
  it("每個領域有名稱、演技／歌唱課倍率、名冊 100 人、至少 5 個案子且有入門款（人氣 0、實力 0）", () => {
    expect(SPECIALTIES).toHaveLength(8);
    for (const a of SPECIALTIES) {
      expect(SPECIALTY_NAME[a]).toBeTruthy();
      expect(LESSON_FIT[a].vocal).toBeGreaterThan(0);
      expect(poolOf(a)).toHaveLength(100);
      expect(jobsOf(a).length, a).toBeGreaterThanOrEqual(5);
      expect(jobsOf(a).some((j) => j.minPop === 0 && j.minSkill === 0 && !j.months), a).toBe(true);
    }
    expect(new Set(JOBS.map((j) => j.id)).size).toBe(JOBS.length);
  });
  it("四個新領域各有 2 個專屬事件，只在有對應藝人時才出現", () => {
    const evs = TALENT_SPEC.events;
    for (const id of ["cbflop", "cbcatch", "mdpull", "mdsns", "stinjury", "stfull", "hsslip", "hsoffer"]) expect(evs.find((e) => e.id === id), id).toBeTruthy();
    let s = act(base(), "setSpecialty", { area: "comedian" });
    s = act(s, "audition", { tier: 2 });
    const c = (v(s).deep!.talent as TalentDeep).cands![0]!;
    s = act(s, "sign", { id: c.id, offer: 1.4 });
    const ctx = { day: dayOfTick(s.tick), shops: 1, level: 9, groups: 1 };
    expect(evs.find((e) => e.id === "cbflop")!.when!(ctx, v(s))).toBe(true);
    expect(evs.find((e) => e.id === "mdpull")!.when!(ctx, v(s))).toBe(false);
    expect(evs.find((e) => e.id === "stinjury")!.when!(ctx, v(s))).toBe(false);
    expect(evs.find((e) => e.id === "voice")!.when!(ctx, v(s))).toBe(false);
  });
});

describe("新領域能徵選、簽約、排案、賺錢", () => {
  for (const area of NEW) {
    it(`${SPECIALTY_NAME[area]}：徵選候選全是該領域、簽約後入門案子可排、跑 20 天有收入`, () => {
      let s = act(base(), "setSpecialty", { area });
      s = act(s, "audition", { tier: 2 });
      const cands = (v(s).deep!.talent as TalentDeep).cands!;
      expect(cands.length).toBe(TALENT.candCount);
      expect(cands.every((c) => c.area === area)).toBe(true);
      s = act(s, "sign", { id: cands[0]!.id, offer: 1.4 });
      const a = artistsOf(v(s))[0]!;
      const starter = jobsOf(area).find((j) => j.minPop === 0 && j.minSkill === 0)!;
      s = act(s, "book", { id: a.id, job: starter.id });
      let rev = 0;
      const day0 = dayOfTick(s.tick);
      for (let i = 0; i < 20; i++) rev += talentDay(v(s), { day: day0 + i, shops: 1, level: 9, groups: 100 }, s.seed).revenue;
      expect(rev).toBeGreaterThan(0);
    });
  }
  it("非團體領域不能組團", () => {
    let s = act(base(), "setSpecialty", { area: "host" });
    for (let k = 0; k < 2; k++) {
      s = act(s, "audition", { tier: 2 });
      for (const c of (v(s).deep!.talent as TalentDeep).cands!) if (artistsOf(v(s)).length < 3) s = act(s, "sign", { id: c.id, offer: 1.4 });
    }
    const r = applyCommand(s, { type: "ventureAct", kind: "talent", action: "formGroup", args: { ids: artistsOf(v(s)).map((a) => a.id) } });
    expect(r.ok ? "" : r.error).toMatch(/偶像或樂手/);
  });
});
