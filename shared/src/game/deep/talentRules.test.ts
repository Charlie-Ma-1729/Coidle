import { describe, expect, it } from "vitest";
import { vScale } from "../economy";
import { TALENT, JOBS, feeEffect, jobBlocker, jobQuality, jobsOf, popMult, runsOf, startJob, talentDay, type TalentArtist } from "./talentRules";
import type { GState } from "../ventureKit";
import { candOf, drawCands, poolOf, talentById } from "../talent/pool";

const APR = Math.floor(Date.UTC(2027, 3, 10) / 86_400_000);
const art = (o: Partial<TalentArtist> = {}): TalentArtist => ({ id: "singer-001", area: "singer", pop: 40, skill: 60, pot: 80, stamina: 90, morale: 60, loyalty: 60, since: APR, end: APR + 360, ...o });
const mk = (artists: TalentArtist[], assets: Record<string, number> = { rehearsal: 1, studio: 1 }, auto = false): GState => ({ since: 0, assets, prices: { fee: 1 }, xp: {}, hist: [], profit: 0, deep: { talent: { area: "singer", artists, auto } } }) as unknown as GState;
const ctx = (day: number) => ({ day, shops: 10, level: 8, groups: 1000 });
const J = (id: string) => JOBS.find((j) => j.id === id)!;

describe("藝人規則", () => {
  it("報酬倍率：1.1 左右最好、1.2 以上沒增益、過低虧", () => {
    expect(feeEffect(1)).toBe(1);
    expect(feeEffect(1.1)).toBeGreaterThan(1);
    expect(feeEffect(1.2)).toBeLessThan(feeEffect(1.1) + 0.01);
    expect(feeEffect(1.4)).toBe(feeEffect(1.2));
    expect(feeEffect(0.8)).toBeLessThan(1);
    expect(popMult(80)).toBeGreaterThan(popMult(20));
  });
  it("金額用 vScale、案子目錄兩個領域都有案子", () => {
    expect(TALENT.fixedDay).toBe(vScale(22_000));
    expect(jobsOf("singer").length).toBeGreaterThanOrEqual(5);
    expect(jobsOf("voice").length).toBeGreaterThanOrEqual(5);
  });
  it("案子門檻：領域、人氣、實力、錄音室、月份", () => {
    const a = art({ pop: 5, skill: 5, stage: "associate" });
    const v = mk([a], { rehearsal: 1, studio: 0 });
    expect(jobBlocker(v, a, J("drama"), APR)).toMatch(/不是這位/);
    expect(jobBlocker(v, a, J("radio"), APR)).toMatch(/人氣/);
    const b = art();
    expect(jobBlocker(mk([b], { rehearsal: 1, studio: 0 }), b, J("album"), APR)).toMatch(/錄音室/);
    expect(jobBlocker(mk([b]), b, J("festival"), APR)).toMatch(/月/);
    expect(jobBlocker(mk([b]), b, J("live"), APR)).toBeNull();
  });
  it("品質決定性、實力越高越好；開案後領報酬，做完人氣上升", () => {
    const j = J("live");
    expect(jobQuality(art({ skill: 80 }), j, 1, 5, APR)).toBeGreaterThan(jobQuality(art({ skill: 20 }), j, 1, 5, APR));
    expect(jobQuality(art(), j, 1, 5, APR)).toBe(jobQuality(art(), j, 1, 5, APR));
    const a = art({ pop: 30 });
    const v = mk([a]);
    expect(startJob(v, a, j, APR, 5)).toBeNull();
    const d1 = talentDay(v, ctx(APR), 5);
    expect(d1.revenue).toBeGreaterThan(0);
    talentDay(v, ctx(APR + 1), 5);
    expect(runsOf(a)).toHaveLength(0);
    expect(a.pop).toBeGreaterThan(30);
    expect(a.done).toBe(1);
    expect(a.past).toEqual([expect.objectContaining({ job: j.id, day: APR + 1 })]);
    expect(a.past![0]!.income).toBe(Math.round(a.earned!));
  });
  it("自動排檔：閒置藝人自己接案、體力低自己休養；每日模擬同 seed 同結果", () => {
    const make = () => mk([art({ stamina: 95 }), art({ id: "singer-002", stamina: 20 })], undefined, true);
    const v = make();
    talentDay(v, ctx(APR), 9);
    const [a, b] = (v.deep!.talent as { artists: TalentArtist[] }).artists as [TalentArtist, TalentArtist];
    expect(runsOf(a).length).toBeGreaterThan(0);
    expect(b.plan).toBe("rest");
    const r1 = JSON.stringify(talentDay(make(), ctx(APR), 9));
    expect(JSON.stringify(talentDay(make(), ctx(APR), 9))).toBe(r1);
  });
  it("忠誠太低最後被挖角", () => {
    const a = art({ morale: 20, loyalty: 20, plan: "push" });
    const v = mk([a]);
    let gone = false;
    for (let i = 0; i < 300 && !gone; i++) {
      talentDay(v, ctx(APR + i), 3);
      gone = (v.deep!.talent as { artists: TalentArtist[] }).artists.length === 0;
    }
    expect(gone).toBe(true);
  });
});

describe("藝人名冊", () => {
  it("專攻領域的人 100 位，徵選只抽專攻領域、不重複、排除已簽", () => {
    expect(poolOf("singer")).toHaveLength(100);
    expect(poolOf("voice")).toHaveLength(100);
    const taken = new Set(["singer-001", "singer-002"]);
    const c = drawCands("singer", 2, 7, APR, 1, taken);
    expect(c).toHaveLength(12);
    expect(new Set(c.map((x) => x.id)).size).toBe(12);
    expect(c.some((x) => taken.has(x.id))).toBe(false);
    expect(drawCands("singer", 2, 7, APR, 1, taken)).toEqual(c);
    expect(drawCands("singer", 2, 7, APR, 2, taken)).not.toEqual(c);
  });
  it("同一個人同一等級數值固定；高等級平均更好；素人沒底子、挖角是現役", () => {
    expect(candOf("voice-010", 2)).toEqual(candOf("voice-010", 2));
    expect(candOf("idol-001", 1)?.area).toBe("idol");
    expect(candOf("comedian-001", 1)?.area).toBe("comedian");
    expect(candOf("nope-001", 1)).toBeUndefined();
    const avg = (tier: 1 | 2 | 3) => poolOf("voice").reduce((s, t) => s + candOf(t.id, tier)!.pop, 0) / 100;
    expect(avg(3)).toBeGreaterThan(avg(2));
    expect(avg(2)).toBeGreaterThan(avg(1));
    for (const t of poolOf("singer")) {
      expect(candOf(t.id, 1)!.skill).toBeLessThanOrEqual(24);
      expect(candOf(t.id, 1)!.pop).toBeLessThanOrEqual(4);
      expect(candOf(t.id, 3)!.pop).toBeGreaterThanOrEqual(20);
    }
    expect(talentById("singer-001")?.name).toBeTruthy();
  });
});
