import { describe, expect, it } from "vitest";
import { CAREER, hitRoll, inferStage, skillGain, starOf, type HitLevel } from "./talentCareer";
import { TALENT, JOB_BY_ID, applyRole, runsOf, talentDay, usedSlots, type TalentArtist } from "./talentRules";
import type { GState } from "../ventureKit";

const APR = Math.floor(Date.UTC(2027, 3, 10) / 86_400_000);
const art = (o: Partial<TalentArtist> = {}): TalentArtist => ({ id: "voice-001", area: "voice", pop: 2, skill: 12, pot: 60, stamina: 90, morale: 60, loyalty: 70, since: APR, end: APR + 3000, stage: "trainee", stageSince: APR, ...o });
const mk = (artists: TalentArtist[], auto = false): GState => ({ since: 0, assets: { rehearsal: 3, studio: 1 }, prices: { fee: 1 }, xp: {}, hist: [], profit: 0, deep: { talent: { area: "voice", artists, auto } } }) as unknown as GState;
const ctx = (day: number) => ({ day, shops: 10, level: 8, groups: 1000 });
const run = (v: GState, from: number, days: number, seed = 7): void => {
  for (let d = from; d < from + days; d++) talentDay(v, ctx(d), seed);
};

describe("養成與出道", () => {
  it("素人約一年出道：研修生 180 天 → 預かり 180 天 → 準所屬", () => {
    const a = art({ pot: 70 });
    const v = mk([a], true);
    run(v, APR, CAREER.stageDays.trainee - 1);
    expect(a.stage).toBe("trainee");
    expect(a.debut).toBeUndefined();
    run(v, APR + CAREER.stageDays.trainee - 1, 1200);
    expect(["associate", "regular"]).toContain(a.stage);
    expect(a.debut! - APR).toBeGreaterThanOrEqual(CAREER.stageDays.trainee + CAREER.stageDays.junior);
  });
  it("考核沒過就延後再考，不會自動升", () => {
    const a = art({ skill: 1, pot: 30, stageSince: APR - CAREER.stageDays.trainee });
    const v = mk([a]);
    run(v, APR, 1);
    expect(a.stage).toBe("trainee");
    expect(a.stageSince).toBeGreaterThan(APR - CAREER.stageDays.trainee);
  });
  it("實力沒有固定上限：超過素質值仍能成長，只是越來越慢", () => {
    expect(skillGain(8, 80, 40)).toBeGreaterThan(0);
    expect(skillGain(8, 20, 60)).toBeGreaterThan(skillGain(8, 80, 60));
  });
  it("舊存檔藝人直接併入新制", () => {
    expect(inferStage({ skill: 60, pop: 50 })).toBe("regular");
    const a = art({ stage: undefined, skill: 60, pop: 20, job: { id: "narration", start: APR, due: APR + 3, q: 1 } });
    const v = mk([a]);
    run(v, APR, 1);
    expect(a.job).toBeUndefined();
    expect(runsOf(a)).toHaveLength(1);
    expect(a.stage).toBe("associate");
  });
});

describe("運氣與作品", () => {
  it("同樣品質，有人大爆紅、多數平平；星運是隱藏固定值", () => {
    const n = [0, 0, 0, 0];
    for (let i = 0; i < 1000; i++) n[hitRoll(i / 1000, 1, 0.9) as HitLevel]!++;
    expect(n[3]!).toBeLessThan(30);
    expect(n[1]!).toBeGreaterThan(n[2]!);
    expect(n[0]!).toBeGreaterThan(200);
    expect(starOf(1, 99)).toBe(starOf(1, 99));
  });
  it("試鏡幾天後公布；可同時接多件；遊戲會回頭找人追加收錄", () => {
    const a = art({ stage: "regular", skill: 85, pop: 60, debut: APR - 400 });
    const v = mk([a]);
    let got = false;
    let day = APR;
    for (let k = 0; k < 12 && !got; k++) {
      expect(applyRole(v, a, JOB_BY_ID.game!, day)).toBeNull();
      run(v, day, TALENT.tryoutDays + 1, 11 + k);
      day += TALENT.tryoutDays + 1;
      got = runsOf(a).some((r) => r.id === "game") || ((v.deep!.talent as { shows?: unknown[] }).shows ?? []).length > 0;
    }
    expect(got).toBe(true);
    let again = false;
    for (let d = 0; d < 120 && !again; d++) {
      a.stamina = 90;
      talentDay(v, ctx(day + d), 11);
      again = runsOf(a).some((r) => r.id === "gameup");
    }
    expect(again).toBe(true);
    expect(usedSlots(a)).toBeLessThanOrEqual(CAREER.slots);
  });
});
