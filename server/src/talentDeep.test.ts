import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, JOB_BY_ID, SPECS, STARTER_QUESTS, TALENT, artistsOf, runsOf, dayOfTick, talentOf, ventureRevMult, type GState, type MallState, type TalentArtist, type TalentDeep } from "@coidle/shared";
import { askOf } from "../../shared/src/game/talent/pool";
import { applyCommand, createInitialState, type Command } from "./sim";
import { talentSim } from "./sim/deep/talent";
import { genericVenturesDaily } from "./sim/ventureKit";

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
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "talent", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const today = (s: MallState): number => dayOfTick(s.tick);
const hired = (): MallState => {
  let s = act(base(), "setSpecialty", { area: "singer" });
  s = act(s, "audition", { tier: 2 });
  for (const c of (v(s).deep!.talent as TalentDeep).cands!.slice(0, 2)) s = act(s, "sign", { id: c.id, offer: 1.4 });
  for (const x of artistsOf(v(s))) x.stage = "associate"; // 這裡驗接案，不驗養成（見 talentCareer.test.ts）
  return s;
};
const zero = { day: 0, revenue: 0, cost: 0, m: {} };

describe("藝人經紀：開辦、專攻、徵選、簽約", () => {
  it("開辦後有一間練習室；沒選專攻不能徵選；選了之後可以", () => {
    let s = base();
    expect(v(s).assets.rehearsal).toBe(1);
    expect(fails(s, actCmd("audition", { tier: 1 }))).toMatch(/先選專攻/);
    expect(fails(s, actCmd("setSpecialty", { area: "nope" }))).toMatch(/沒有這個專攻領域/);
    s = act(s, "setSpecialty", { area: "voice" });
    expect(talentOf(v(s)).area).toBe("voice");
  });
  it("徵選扣費、抽 12 位專攻領域的人；簽約扣簽約金；同 seed 同日同結果", () => {
    let s = act(base(), "setSpecialty", { area: "singer" });
    const cash = v(s).cash!;
    s = act(s, "audition", { tier: 2 });
    expect(v(s).cash).toBe(cash - TALENT.audition[2]);
    const cands = (v(s).deep!.talent as TalentDeep).cands!;
    expect(cands).toHaveLength(TALENT.candCount);
    expect(cands.every((c) => c.id.startsWith("singer-"))).toBe(true);
    const s2 = act(act(base(), "setSpecialty", { area: "singer" }), "audition", { tier: 2 });
    expect((v(s2).deep!.talent as TalentDeep).cands).toEqual(cands);
    const c0 = cands[0]!;
    const before = v(s).cash!;
    s = act(s, "sign", { id: c0.id, offer: 1.4 });
    expect(v(s).cash).toBe(before - Math.round(c0.ask * 1.4));
    expect(artistsOf(v(s))).toHaveLength(1);
    expect(artistsOf(v(s))[0]).toMatchObject({ id: c0.id, pop: c0.pop, pot: c0.pot });
    expect(fails(s, actCmd("sign", { id: c0.id }))).toMatch(/不在候選/);
  });
  it("有藝人時不能改專攻；舊式買賣資產被鎖；可以繼續簽到上限", () => {
    let s = hired();
    expect(fails(s, actCmd("setSpecialty", { area: "voice" }))).toMatch(/不能改專攻/);
    expect(fails(s, { type: "ventureOps", kind: "talent", assets: { studio: 1 } })).toMatch(/專屬畫面/);
    s = act(s, "audition", { tier: 1 });
    const cands = (v(s).deep!.talent as TalentDeep).cands!;
    s = act(s, "sign", { id: cands[0]!.id, offer: 1.4 });
    expect(artistsOf(v(s))).toHaveLength(3);
  });
});

describe("藝人經紀：排案、課程、設施", () => {
  it("沒有錄音室不能排錄音案；增設錄音室後可以排；等級上限擋住", () => {
    let s = hired();
    const a = artistsOf(v(s))[0]!;
    a.pop = 60;
    a.skill = 70;
    expect(fails(s, actCmd("book", { id: a.id, job: "album" }))).toMatch(/試鏡/);
    expect(fails(s, actCmd("apply", { id: a.id, job: "album" }))).toMatch(/錄音室/);
    const cash = v(s).cash!;
    s = act(s, "buildFacility", { id: "studio" });
    expect(v(s).assets.studio).toBe(1);
    expect(v(s).cash!).toBeLessThan(cash);
    artistsOf(v(s))[0]!.jobs = [{ id: "album", start: today(s), due: today(s) + 9, q: 1 }];
    expect(runsOf(artistsOf(v(s))[0]!)).toMatchObject([{ id: "album" }]);
    expect(fails(s, actCmd("apply", { id: a.id, job: "album" }))).toMatch(/正在做/);
    for (let i = 0; i < 12; i++) if (!fails(s, actCmd("buildFacility", { id: "studio" }))) s = act(s, "buildFacility", { id: "studio" });
    expect(fails(s, actCmd("buildFacility", { id: "studio" }))).toMatch(/最多/);
  });
  it("人氣或實力不夠被擋；音樂祭只在 7、8、12 月", () => {
    const s = hired();
    const a = artistsOf(v(s))[0]!;
    a.pop = 10;
    expect(fails(s, actCmd("book", { id: a.id, job: "festival" }))).toMatch(/試鏡/);
    expect(fails(s, actCmd("apply", { id: a.id, job: "festival" }))).toMatch(/人氣不到/);
    a.pop = 60;
    a.skill = 60;
    expect(fails(s, actCmd("apply", { id: a.id, job: "festival" }))).toMatch(/月才開案/);
  });
  it("課程：付學費、佔練習室名額、30 天後實力增加、沒有固定上限", () => {
    let s = hired();
    const [a, b] = artistsOf(v(s)) as [TalentArtist, TalentArtist];
    a.skill = 20;
    a.pot = 80;
    const cash = v(s).cash!;
    s = act(s, "lesson", { id: a.id, kind: "vocal" });
    expect(v(s).cash).toBe(cash - TALENT.lessonFee.vocal);
    s = act(s, "lesson", { id: b.id, kind: "media" });
    expect(artistsOf(v(s))[0]!.lesson).toBeDefined();
    expect(fails(s, actCmd("lesson", { id: a.id, kind: "acting" }))).toMatch(/已經在上課/);
    const day = today(s);
    for (let d = 0; d < TALENT.lessonDays; d++) {
      delete v(s).event;
      genericVenturesDaily(s, { day: day + d } as never);
    }
    const x = artistsOf(v(s))[0]!;
    expect(x.lesson).toBeUndefined();
    expect(x.skill).toBeGreaterThan(20);
    expect(x.skill).toBeLessThan(100);
  });
});

describe("藝人經紀：賣設施", () => {
  it("回收 30%、商場現金不動；最後一間練習室與用到中的錄音室不能賣", () => {
    let s = hired();
    expect(fails(s, actCmd("sellFacility", { id: "rehearsal" }))).toMatch(/至少要留/);
    expect(fails(s, actCmd("sellFacility", { id: "studio" }))).toMatch(/沒有可以賣/);
    s = act(s, "buildFacility", { id: "studio" });
    const a = artistsOf(v(s))[0]!;
    a.pop = 60;
    a.skill = 70;
    a.jobs = [{ id: "album", start: today(s), due: today(s) + 9, q: 1 }];
    const busy = s;
    expect(fails(busy, actCmd("sellFacility", { id: "studio" }))).toMatch(/還有案子/);
    delete a.jobs;
    const cash = v(s).cash!;
    const funds = s.funds;
    s = act(s, "sellFacility", { id: "studio" });
    expect(v(s).assets.studio).toBe(0);
    expect(v(s).cash! - cash).toBe(SPECS.talent!.assets.find((x) => x.id === "studio")!.cost * 0.3);
    expect(s.funds).toBe(funds);
  });
});

describe("藝人經紀：每日結算、守恆、決定性", () => {
  it("案子報酬進事業現金：事業現金變化＝營收−成本＋折舊；商場現金不動", () => {
    let s = hired();
    s = act(s, "buildFacility", { id: "studio" });
    s = act(s, "setAuto", { on: true });
    const mall = s.funds;
    const day = today(s);
    let revSum = 0;
    for (let i = 0; i < 40; i++) {
      delete v(s).event; // 事件逾時的處理費另計，這裡只看每日收支
      const cash = v(s).cash!;
      genericVenturesDaily(s, { day: day + i } as never);
      const r = v(s).last!;
      expect(v(s).cash! - cash).toBe(r.revenue - r.cost + (r.noncash ?? 0));
      revSum += r.revenue;
    }
    expect(revSum).toBeGreaterThan(0);
    expect(s.funds).toBe(mall);
    expect(ventureRevMult("talent")).toBeGreaterThan(0);
  });
  it("同 seed 同日同結果；體力透支會倒下並中斷案子", () => {
    const run = (): string => {
      const s = hired();
      const a = artistsOf(v(s))[0]!;
      a.pop = 60;
      a.skill = 60;
      act(s, "buildFacility", { id: "studio" });
      return JSON.stringify(talentSim.daily!(s, v(s), "talent", { day: today(s), shops: 1, level: 9, groups: 100 }, zero));
    };
    expect(run()).toBe(run());
    const s = hired();
    const a = artistsOf(v(s))[0]!;
    a.stamina = 4;
    a.plan = "push";
    a.job = { id: "live", start: today(s), due: today(s) + 2, q: 1 };
    talentSim.daily!(s, v(s), "talent", { day: today(s), shops: 1, level: 9, groups: 100 }, zero);
    expect(runsOf(a)).toHaveLength(0);
    expect(a.hurt).toBeGreaterThan(today(s));
  });
  it("合約到期離開；續約只在剩 60 天內；解約付違約金", () => {
    let s = hired();
    const a = artistsOf(v(s))[0]!;
    expect(fails(s, actCmd("renew", { id: a.id }))).toMatch(/60 天內/);
    a.end = today(s) + 30;
    const cash = v(s).cash!;
    s = act(s, "renew", { id: a.id, offer: 1.4 });
    expect(v(s).cash).toBe(cash - Math.round(askOf(a.pop, a.pot) * TALENT.renewMult * 1.4));
    expect(artistsOf(v(s))[0]!.end).toBe(a.end + TALENT.contractDays);
    const b = artistsOf(v(s))[1]!;
    const c2 = v(s).cash!;
    s = act(s, "release", { id: b.id });
    expect(v(s).cash).toBe(c2 - Math.round(askOf(b.pop, b.pot) * TALENT.releaseFee));
    const c = artistsOf(v(s))[0]!;
    c.end = today(s);
    genericVenturesDaily(s, { day: today(s) } as never);
    expect(artistsOf(v(s))).toHaveLength(0);
    expect(JOB_BY_ID.album!.studio).toBe(true);
  });
});
