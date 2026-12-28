// 藝人經紀第 3 步：偶像團體／樂團、團體案子、默契、周邊授權（IP 聯名）
import { describe, expect, it } from "vitest";
import { GROUP_MIN_REVENUE, STARTER_QUESTS, TALENT, artistsOf, runsOf, dayOfTick, groupMult, merchRoyalty, talentDay, troupeBalance, troupesOf, type GState, type MallState, type TalentDeep } from "@coidle/shared";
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
const cmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "talent", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, cmd(action, args));
const today = (s: MallState): number => dayOfTick(s.tick);
const cands = (s: MallState) => (v(s).deep!.talent as TalentDeep).cands!;
const idols = (n = 4, area = "idol"): MallState => {
  let s = act(base(), "setSpecialty", { area });
  s = act(s, "buildFacility", { id: "studio" });
  while (artistsOf(v(s)).length < n) {
    s = act(s, "audition", { tier: 2 });
    for (const c of cands(s)) if (artistsOf(v(s)).length < n) s = act(s, "sign", { id: c.id, offer: 1.4 });
  }
  for (const x of artistsOf(v(s))) x.stage = "associate"; // 這裡驗接案，不驗養成（見 talentCareer.test.ts）
  return s;
};
const ids = (s: MallState) => artistsOf(v(s)).map((a) => a.id);

describe("團體編成", () => {
  it("偶像要有中心位、樂團要有主唱與鼓手，缺了平衡封頂 0.6", () => {
    expect(troupeBalance("idol", [["center", "dancer"], ["vocal"], ["visual"], ["leader"]])).toBe(1);
    expect(troupeBalance("idol", [["dancer"], ["vocal"], ["visual"], ["leader"]])).toBeLessThanOrEqual(0.6);
    expect(troupeBalance("band", [["vocal"], ["guitar"], ["bass"], ["drums"]])).toBe(1);
    expect(troupeBalance("band", [["guitar"], ["guitar"], ["bass"], ["keys"]])).toBeLessThanOrEqual(0.6);
  });
});

describe("成立團體", () => {
  it("條件：人數 3–5、同領域、商場等級、付成立費；團名來自名冊且不重複", () => {
    let s = idols(4);
    expect(fails(s, cmd("formGroup", { ids: ids(s).slice(0, 2) }))).toMatch(/3–5/);
    expect(fails(s, cmd("formGroup", { ids: [...ids(s), "idol-001", "idol-002"] }))).toMatch(/3–5/);
    const cash = v(s).cash!;
    s = act(s, "formGroup", { ids: ids(s).slice(0, 3) });
    expect(v(s).cash).toBe(cash - TALENT.groupFee);
    const g = troupesOf(v(s))[0]!;
    expect(g.id).toMatch(/^grp-idol-\d\d$/);
    expect(g.members).toHaveLength(3);
    expect(g.chem).toBeGreaterThan(19);
    expect(fails(s, cmd("formGroup", { ids: ids(s).slice(1, 4) }))).toMatch(/已經在別的團體/);
  });
  it("商場 Lv6 不能組團；歌手不能組團", () => {
    const s = idols(3);
    s.level = 6;
    expect(fails(s, cmd("formGroup", { ids: ids(s) }))).toMatch(/Lv7/);
    let s2 = act(act(base(), "setSpecialty", { area: "singer" }), "audition", { tier: 2 });
    for (const c of cands(s2).slice(0, 3)) s2 = act(s2, "sign", { id: c.id, offer: 1.4 });
    expect(fails(s2, cmd("formGroup", { ids: ids(s2) }))).toMatch(/同一個領域的偶像或樂手/);
  });
  it("樂團也能組（專攻樂團）", () => {
    let s = idols(3, "band");
    s = act(s, "formGroup", { ids: ids(s) });
    expect(troupesOf(v(s))[0]!.area).toBe("band");
  });
});

describe("團體案子與默契", () => {
  it("團體案子個人不能接、團體可接；全員同時開案；默契隨合作上升；報酬高於個人案子的同人數", () => {
    let s = idols(4);
    s = act(s, "formGroup", { ids: ids(s) });
    const g = troupesOf(v(s))[0]!;
    expect(fails(s, cmd("book", { id: ids(s)[0], job: "theater" }))).toMatch(/團體案子要由團體接/);
    s = act(s, "bookGroup", { id: g.id, job: "theater" });
    expect(artistsOf(v(s)).every((a) => runsOf(a).some((r) => r.id === "theater"))).toBe(true);
    expect(fails(s, cmd("bookGroup", { id: g.id, job: "theater" }))).toMatch(/正在做|一次只跑一件/);
    const chem0 = troupesOf(v(s))[0]!.chem;
    const r = talentDay(v(s), { day: today(s), shops: 1, level: 9, groups: 100 }, s.seed);
    expect(troupesOf(v(s))[0]!.chem).toBeGreaterThan(chem0);
    expect(r.revenue).toBeGreaterThan(0);
    expect(groupMult({ chem: 100, bal: 1, members: g.members })).toBeGreaterThan(groupMult({ chem: 0, bal: 0, members: g.members }));
  });
  it("成員離開到不足 3 人團體解散；解散動作不扣錢", () => {
    let s = idols(3);
    s = act(s, "formGroup", { ids: ids(s) });
    const g = troupesOf(v(s))[0]!;
    const t = v(s).deep!.talent as TalentDeep;
    t.artists = t.artists!.slice(0, 2);
    const r = talentDay(v(s), { day: today(s), shops: 1, level: 9, groups: 100 }, s.seed);
    expect(troupesOf(v(s))).toHaveLength(0);
    expect(r.logs.join("")).toContain(g.id);
    let s2 = idols(3);
    s2 = act(s2, "formGroup", { ids: ids(s2) });
    const cash = v(s2).cash!;
    s2 = act(s2, "disbandGroup", { id: troupesOf(v(s2))[0]!.id });
    expect(troupesOf(v(s2))).toHaveLength(0);
    expect(v(s2).cash).toBe(cash);
  });
  it("自動排檔：成員全閒時接團體案子，不是各自接個人案", () => {
    let s = idols(4);
    s = act(s, "formGroup", { ids: ids(s) });
    s = act(s, "setAuto", { on: true });
    for (const a of artistsOf(v(s))) {
      a.pop = 40;
      a.skill = 45;
      a.stamina = 95;
    }
    talentDay(v(s), { day: today(s), shops: 1, level: 9, groups: 100 }, s.seed);
    const jobs = artistsOf(v(s)).map((a) => runsOf(a).find((r) => ["theater", "single", "concert"].includes(r.id))?.id);
    expect(new Set(jobs).size).toBe(1);
    expect(["theater", "single", "concert"]).toContain(jobs[0]);
  });
});

describe("周邊授權（IP 聯名）", () => {
  it("要有默契、付製作費；授權期內每日入帳、期滿結束；商場有周邊店加成", () => {
    let s = idols(4);
    s = act(s, "formGroup", { ids: ids(s) });
    const g = troupesOf(v(s))[0]!;
    g.chem = 10;
    expect(fails(s, cmd("licenseMerch", { id: g.id }))).toMatch(/默契太低/);
    g.chem = 60;
    const cash = v(s).cash!;
    s = act(s, "licenseMerch", { id: g.id });
    expect(v(s).cash).toBe(cash - TALENT.merchFee);
    expect(fails(s, cmd("licenseMerch", { id: g.id }))).toMatch(/還沒結束/);
    const arts = artistsOf(v(s));
    const g2 = troupesOf(v(s))[0]!;
    const plain = merchRoyalty(g2, arts, 0, today(s));
    const lifted = merchRoyalty(g2, arts, 4, today(s));
    expect(plain).toBeGreaterThan(0);
    expect(lifted).toBeGreaterThan(plain);
    const r = talentDay(v(s), { day: today(s), shops: 1, level: 9, groups: 100, merchShops: 4 }, s.seed);
    expect(r.m.royalty).toBeGreaterThan(0);
    const late = talentDay(v(s), { day: today(s) + TALENT.merchDays + 1, shops: 1, level: 9, groups: 100 }, s.seed);
    expect(late.m.royalty).toBe(0);
    expect(troupesOf(v(s))[0]!.merch).toBeUndefined();
  });
});
