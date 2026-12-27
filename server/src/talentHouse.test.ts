// 藝人經紀第 6 步：商場場地演出（FacilityBooking.kind="artist" 掛點）與影城自製電影（`h:` 片 id 掛點）
import { describe, expect, it } from "vitest";
import { AVERAGE_FILM, BOOKING_FEE, GROUP_MIN_REVENUE, HOUSE, HOUSE_FILM_PREFIX, JOB_BY_ID, STARTER_QUESTS, artistsOf, runsOf, dayOfTick, facilityOf, houseFilmOf, jobBlocker, screeningFilms, talentOf, type GState, type MallState, type TalentArtist, type TalentDeep } from "@coidle/shared";
import { applyCommand, createInitialState, type Command } from "./sim";
import { talentSim } from "./sim/deep/talent";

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
const v = (s: MallState): GState => (s.ventures as Record<string, GState>).talent!;
const actCmd = (action: string, args: Record<string, unknown> = {}): Command => ({ type: "ventureAct", kind: "talent", action, args });
const act = (s: MallState, action: string, args: Record<string, unknown> = {}): MallState => apply(s, actCmd(action, args));
const today = (s: MallState): number => dayOfTick(s.tick);

function base(): MallState {
  let s = createInitialState(7, START, 0);
  s.flags["feature:instant_build"] = true; // 這裡不驗工期（見 orders.test.ts）
  for (const q of STARTER_QUESTS) s.meta.achievements[q.id] = 0;
  s.level = 9;
  s.funds = 100_000_000_000;
  s.totalRevenue = GROUP_MIN_REVENUE + 1;
  s = apply(s, { type: "foundGroup", name: "測試集團" });
  s = apply(s, { type: "foundVenture", kind: "talent" });
  s = apply(s, { type: "groupTransfer", from: "mall", to: "talent", amount: 20_000_000_000 });
  s = act(s, "setSpecialty", { area: "singer" });
  s = act(s, "audition", { tier: 2 });
  for (const c of (v(s).deep!.talent as TalentDeep).cands!.slice(0, 2)) s = act(s, "sign", { id: c.id, offer: 1.4 });
  for (const a of artistsOf(v(s))) {
    a.stage = "associate";
    a.pop = 50;
    a.skill = 50;
  }
  const d = today(s);
  s.facilities = [
    { kind: "cinema", units: 2 },
    { kind: "event_space", units: 1, ops: { bookings: [], bookedDay: d + 6 } },
  ];
  return s;
}

describe("商場場地演出", () => {
  it("在明天的空檔排一場 artist 預約；場租含人氣加成；藝人開了演出案", () => {
    let s = base();
    const a = artistsOf(v(s))[0]!;
    const d = today(s);
    const cash = v(s).cash!;
    s = act(s, "bookVenue", { artist: a.id, kind: "event_space" });
    const list = facilityOf(s, "event_space")!.ops!.bookings!;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ day: d + 1, unit: 0, kind: "artist" });
    const fee = list[0]!.fee;
    expect(fee).toBeGreaterThan(BOOKING_FEE.event_space!);
    expect(fee).toBeLessThanOrEqual(BOOKING_FEE.event_space! * (1 + HOUSE.venueCap) + 100);
    expect(runsOf(artistsOf(v(s))[0]!)).toMatchObject([{ id: "xvenue" }]);
    expect(talentOf(v(s)).venues).toBe(1);
    expect(v(s).cash).toBe(cash); // 事務所沒付場租
  });
  it("擋住：沒有場地、沒有開放預約、被租客訂滿、特別案子不能直接排", () => {
    let s = base();
    const a = artistsOf(v(s))[0]!;
    expect(fails(s, actCmd("bookVenue", { artist: a.id, kind: "conference" }))).toMatch(/還沒有會議中心/);
    expect(fails(s, actCmd("bookVenue", { artist: "nobody", kind: "event_space" }))).toMatch(/沒有這位藝人/);
    expect(fails(s, actCmd("book", { id: a.id, job: "xvenue" }))).toMatch(/特別安排/);
    const f = facilityOf(s, "event_space")!;
    f.ops!.bookedDay = today(s);
    expect(fails(s, actCmd("bookVenue", { artist: a.id, kind: "event_space" }))).toMatch(/還沒開放/);
    f.ops!.bookedDay = today(s) + 6;
    f.ops!.bookings = [0, 1].map((slot) => ({ day: today(s) + 1, unit: 0, slot, kind: "rent" as const, client: "x", fee: 1 }));
    expect(fails(s, actCmd("bookVenue", { artist: a.id, kind: "event_space" }))).toMatch(/訂滿/);
    f.ops!.bookings = [];
    s = act(s, "bookVenue", { artist: a.id, kind: "event_space" });
    expect(fails(s, actCmd("bookVenue", { artist: a.id, kind: "event_space" }))).toMatch(/正在做/);
  });
  it("同一場地同一天的另一位藝人排到另一個檔期", () => {
    let s = base();
    const [a, b] = artistsOf(v(s)) as [TalentArtist, TalentArtist];
    s = act(s, "bookVenue", { artist: a.id, kind: "event_space" });
    s = act(s, "bookVenue", { artist: b.id, kind: "event_space" });
    const list = facilityOf(s, "event_space")!.ops!.bookings!;
    expect(list).toHaveLength(2);
    expect(new Set(list.map((x) => `${x.unit}-${x.slot}`)).size).toBe(2);
  });
});

describe("影城自製電影", () => {
  it("扣製作費、主演開拍 10 天；殺青日掛進影城，熱度看人氣；下檔後回到平均片", () => {
    let s = base();
    const ids = artistsOf(v(s)).map((a) => a.id);
    const d = today(s);
    const cash = v(s).cash!;
    s = act(s, "makeFilm", { ids });
    expect(v(s).cash).toBe(cash - HOUSE.filmFee);
    expect(artistsOf(v(s)).every((a) => runsOf(a).some((r) => r.id === "xfilm" && r.due === d + HOUSE.filmDays))).toBe(true);
    const film = talentOf(v(s)).film!;
    expect(film.ready).toBe(d + HOUSE.filmDays);
    expect(film.heat).toBeGreaterThan(HOUSE.heatMin);
    expect(fails(s, actCmd("makeFilm", { ids }))).toMatch(/已經有一部/);
    // 還沒殺青：影城沒變
    talentSim.daily!(s, v(s), "talent", { day: d + 3, shops: 1, level: 9, groups: 100 }, { day: 0, revenue: 0, cost: 0, m: {} });
    expect(facilityOf(s, "cinema")!.ops?.films).toBeUndefined();
    // 殺青日
    talentSim.daily!(s, v(s), "talent", { day: film.ready, shops: 1, level: 9, groups: 100 }, { day: 0, revenue: 0, cost: 0, m: {} });
    const cin = facilityOf(s, "cinema")!;
    expect(cin.ops!.films![0]).toMatch(new RegExp(`^${HOUSE_FILM_PREFIX}`));
    expect(talentOf(v(s)).film).toBeUndefined();
    expect(talentOf(v(s)).films).toBe(1);
    const shown = screeningFilms(cin, film.ready);
    expect(shown[0]!.heat).toBeCloseTo(film.heat, 2);
    expect(shown[0]!.name).toBe(film.name);
    expect(shown[1]).toBe(AVERAGE_FILM);
    expect(screeningFilms(cin, film.ready + HOUSE.filmRun + 1)[0]).toBe(AVERAGE_FILM);
  });
  it("玩家不能自己捏自製片 id，但已經排上的可以保留", () => {
    let s = base();
    expect(fails(s, { type: "setFacilityOps", kind: "cinema", films: ["h:150:9999:假"] })).toMatch(/沒有這部片/);
    const id = `${HOUSE_FILM_PREFIX}120:${today(s) + 10}:真`;
    facilityOf(s, "cinema")!.ops = { films: [id, ""] };
    s = apply(s, { type: "setFacilityOps", kind: "cinema", films: [id, ""], extra: true });
    expect(facilityOf(s, "cinema")!.ops!.films![0]).toBe(id);
  });
  it("片 id 壞掉或過期＝沒有這部片；熱度被夾在範圍內", () => {
    expect(houseFilmOf("h:999:100:太熱", 1)!.heat).toBe(1.5);
    expect(houseFilmOf("h:1:100:太冷", 1)!.heat).toBe(0.8);
    expect(houseFilmOf("h:120:5:過期", 6)).toBeNull();
    expect(houseFilmOf("f_night_express", 1)).toBeNull();
    expect(houseFilmOf("h:abc:100:壞", 1)).toBeNull();
  });
  it("擋住：沒有影城、人氣不夠、主演人數不對、資金不足", () => {
    const s = base();
    const ids = artistsOf(v(s)).map((a) => a.id);
    expect(fails(s, actCmd("makeFilm", { ids: [] }))).toMatch(/主演要/);
    expect(fails(s, actCmd("makeFilm", { ids: ["x"] }))).toMatch(/不在事務所/);
    artistsOf(v(s))[0]!.pop = 5;
    expect(fails(s, actCmd("makeFilm", { ids }))).toMatch(/人氣不到/);
    artistsOf(v(s))[0]!.pop = 50;
    s.facilities = [];
    expect(fails(s, actCmd("makeFilm", { ids }))).toMatch(/還沒有影城/);
    expect(jobBlocker(v(s), artistsOf(v(s))[0]!, JOB_BY_ID.xfilm!, today(s), "special")).toBeNull();
  });
});
