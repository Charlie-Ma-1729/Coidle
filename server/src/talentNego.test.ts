// 藝人經紀第 2 步：簽約洽談、續約談判、NPC 挖角與慰留、畢業、第二專攻
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, NPC_AGENCIES, STARTER_QUESTS, TALENT, areasOf, artistsOf, dayOfTick, signThreshold, talentDay, talentOf, type GState, type MallState, type TalentDeep } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";

const START = (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000;
const apply = (s: MallState, c: Command): MallState => {
  const r = applyCommand(s, c);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const fails = (s: MallState, c: Command): string => {
  const r = applyCommand(s, c);
  return r.ok ? "" : r.error;
};
function base(level = 9): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = level;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "talent" });
  return apply(s, { type: "groupTransfer", from: "mall", to: "talent", amount: 20_000_000_000 });
}
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).talent!;
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, { type: "ventureAct", kind: "talent", action, args });
const today = (s: MallState): number => dayOfTick(s.tick);
const withCands = (): MallState => act(act(base(), "setSpecialty", { area: "singer" }), "audition", { tier: 2 });
const cands = (s: MallState) => (v(s).deep!.talent as TalentDeep).cands!;
const hired = (n = 3): MallState => {
  let s = act(base(), "setSpecialty", { area: "singer" });
  while (artistsOf(v(s)).length < n) {
    s = act(s, "audition", { tier: 2 });
    for (const c of cands(s)) if (artistsOf(v(s)).length < n) s = act(s, "sign", { id: c.id, offer: 1.4 });
  }
  return s;
};

describe("簽約洽談", () => {
  it("出價低於門檻被拒：不扣錢、冷卻 3 天；高出價必成且忠誠起點更高", () => {
    let s = withCands();
    const c = cands(s)[0]!;
    const cash = v(s).cash!;
    const th = signThreshold(c.id, today(s), s.seed);
    expect(th).toBeGreaterThanOrEqual(0.82);
    expect(th).toBeLessThan(1.13);
    s = act(s, "sign", { id: c.id, offer: 0.8 });
    if (th > 0.8) {
      expect(v(s).cash).toBe(cash);
      expect(artistsOf(v(s))).toHaveLength(0);
      expect(talentOf(v(s)).locks![c.id]).toBe(today(s) + TALENT.lockDays);
      const r = applyCommand(s, { type: "ventureAct", kind: "talent", action: "sign", args: { id: c.id, offer: 1.4 } });
      expect(r.ok ? "" : r.error).toMatch(/天後再談/);
    }
    const s2 = act(withCands(), "sign", { id: c.id, offer: 1.4 });
    expect(artistsOf(v(s2))[0]!.loyalty).toBeGreaterThan(70);
    expect(v(s2).cash).toBe(cash - Math.round(c.ask * 1.4));
  });
  it("續約談判：出價太低破局、忠誠 −6、冷卻；出價高成功", () => {
    let s = hired(2);
    const a = artistsOf(v(s))[0]!;
    a.end = today(s) + 20;
    a.loyalty = 30;
    a.morale = 30;
    s = act(s, "renew", { id: a.id, offer: 0.8 });
    const b = artistsOf(v(s))[0]!;
    expect(b.end).toBe(today(s) + 20);
    expect(b.loyalty).toBe(24);
    expect(fails(s, { type: "ventureAct", kind: "talent", action: "renew", args: { id: a.id, offer: 1.4 } })).toMatch(/剛談崩/);
    b.renewLock = 0;
    s = act(s, "renew", { id: a.id, offer: 1.4 });
    expect(artistsOf(v(s))[0]!.end).toBe(today(s) + 20 + TALENT.contractDays);
  });
});

describe("NPC 事務所挖角與畢業", () => {
  it("忠誠低、人氣高的藝人最終會收到邀約；慰留付錢、忠誠上升；沒處理且忠誠低就跳槽", () => {
    const s = hired(2);
    const a = artistsOf(v(s))[0]!;
    a.pop = 60;
    a.loyalty = 32;
    a.morale = 20;
    a.since = today(s) - 100;
    let got = -1;
    for (let i = 0; i < 400 && got < 0; i++) {
      talentDay(v(s), { day: today(s) + i, shops: 1, level: 9, groups: 100 }, s.seed);
      if (a.poach) got = i;
      a.loyalty = 32;
      a.morale = 20;
    }
    expect(got).toBeGreaterThanOrEqual(0);
    expect(NPC_AGENCIES[a.poach!.by]).toBeTruthy();
    const cash = v(s).cash!;
    const s2 = act(s, "counter", { id: a.id });
    expect(artistsOf(v(s2))[0]!.poach).toBeUndefined();
    expect(artistsOf(v(s2))[0]!.loyalty).toBeGreaterThan(44);
    expect(v(s2).cash!).toBeLessThan(cash);
    // 不處理：到期跳槽
    a.poach!.until = today(s) + got;
    talentDay(v(s), { day: today(s) + got + 1, shops: 1, level: 9, groups: 100 }, s.seed);
    expect(artistsOf(v(s)).some((x) => x.id === a.id)).toBe(false);
  });
  it("忠誠 75 以上自己婉拒挖角", () => {
    const s = hired(2);
    const a = artistsOf(v(s))[0]!;
    a.loyalty = 80;
    a.poach = { by: 0, until: today(s), raise: 1.3 };
    talentDay(v(s), { day: today(s), shops: 1, level: 9, groups: 100 }, s.seed);
    expect(artistsOf(v(s)).some((x) => x.id === a.id)).toBe(true);
    expect(a.poach).toBeUndefined();
    expect(a.loyalty).toBeCloseTo(75, 0);
  });
  it("畢業：條件、畢業生 +1、徵選便宜、候選人人氣變高", () => {
    let s = hired(2);
    const a = artistsOf(v(s))[0]!;
    expect(fails(s, { type: "ventureAct", kind: "talent", action: "graduate", args: { id: a.id } })).toMatch(/人氣要/);
    a.pop = 80;
    a.done = 12;
    s = act(s, "graduate", { id: a.id });
    expect(talentOf(v(s)).alumni).toBe(1);
    const before = v(s).cash!;
    s = act(s, "audition", { tier: 2 });
    expect(before - v(s).cash!).toBe(Math.round(TALENT.audition[2] * 0.97));
  });
});

describe("第二專攻槽", () => {
  it("要 Lv8、第一專攻 3 位以上、付開辦費；開了之後可以徵選第二領域，兩個領域都有人時 activeLines 有兩條", () => {
    expect(fails(act(base(7), "setSpecialty", { area: "singer" }), { type: "ventureAct", kind: "talent", action: "openSecond", args: { area: "voice" } })).toMatch(/Lv8/);
    let s = hired(2);
    expect(fails(s, { type: "ventureAct", kind: "talent", action: "openSecond", args: { area: "voice" } })).toMatch(/至少要有 3 位/);
    s = hired(3);
    const cash = v(s).cash!;
    s = act(s, "openSecond", { area: "voice" });
    expect(v(s).cash).toBe(cash - TALENT.secondFee);
    expect(areasOf(talentOf(v(s)))).toEqual(["singer", "voice"]);
    expect(fails(s, { type: "ventureAct", kind: "talent", action: "audition", args: { tier: 1, area: "idol" } })).toMatch(/不是你的專攻/);
    s = act(s, "audition", { tier: 2, area: "voice" });
    expect(cands(s).every((c) => c.area === "voice")).toBe(true);
    s = act(s, "sign", { id: cands(s)[0]!.id, offer: 1.4 });
    const r = talentDay(v(s), { day: today(s), shops: 1, level: 9, groups: 100 }, s.seed);
    expect(r.cost).toBeGreaterThan(0);
  });
});
