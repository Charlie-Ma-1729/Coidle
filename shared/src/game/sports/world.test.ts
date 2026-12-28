import { describe, expect, it } from "vitest";
import { dayOfYmd } from "../calendar";
import { act, advance, claimClub, clubByOwner, createClub, initWorld, table, topMatches, wagesPerDay, type Effect } from "./world";

const START = dayOfYmd(2027, 3, 1);

describe("職業運動聯賽", () => {
  it("跑兩年：棒球 143 場、日本一、升降級，名單不會爆掉或掏空；決定性", () => {
    const run = () => {
      const w = initWorld(7, START);
      expect(claimClub(w, w.clubs[0]!.id, { mall: 1, vkey: "baseball" }, "測試海燕", "東京都")).toBeNull();
      expect(createClub(w, { mall: 1, vkey: "soccer" }, "測試FC", "大阪府")).toBeNull();
      const fx: Effect[] = advance(w, dayOfYmd(2027, 10, 5));
      for (const c of w.clubs.filter((x) => x.sport === "baseball")) expect(c.st.w + c.st.l + c.st.d).toBe(143);
      fx.push(...advance(w, dayOfYmd(2029, 3, 1)));
      return { w, fx };
    };
    const { w, fx } = run();
    expect(w.clubs.filter((c) => c.titles?.some((t) => t.includes("日本一"))).length).toBeGreaterThan(0);
    for (const t of [1, 2, 3, 4]) expect(table(w, "soccer", t).length).toBe(t === 4 ? 16 : 20);
    for (const c of w.clubs) {
      expect(c.roster.length, c.name).toBeGreaterThanOrEqual(c.sport === "baseball" ? 25 : 16);
      expect(c.roster.length, c.name).toBeLessThanOrEqual(70);
    }
    const bb = clubByOwner(w, { mall: 1, vkey: "baseball" }, "baseball")!;
    expect(fx.filter((e) => e.club === bb.id).reduce((n, e) => n + e.rev - e.cost, 0)).toBeGreaterThan(0);
    expect(wagesPerDay(bb)).toBeGreaterThan(0);
    expect(run().w.news.map((n) => n.text)).toEqual(w.news.map((n) => n.text));
  });
  it("轉播：每一場都留事件，各項目留最近 2 個比賽日，每天一場焦點，不動 nextId", () => {
    const w = initWorld(7, START);
    advance(w, dayOfYmd(2027, 9, 20));
    for (const sport of ["baseball", "soccer"] as const) {
      const list = w.aired!.filter((m) => m.sport === sport);
      const days = new Set(list.map((m) => m.day));
      expect(days.size).toBe(2);
      expect(list.length).toBeGreaterThanOrEqual(sport === "baseball" ? 12 : 60);
      for (const m of list) expect((sport === "baseball" ? m.out.bb : m.out.sc)).toBeDefined();
      expect(list.filter((m) => topMatches(w).has(m.id)).length).toBe(2);
    }
    expect(new Set(w.aired!.map((m) => m.id)).size).toBe(w.aired!.length);
    expect(w.recent).toEqual([]);
    const bare = initWorld(7, START);
    bare.unlisted = bare.clubs.map((c) => c.id);
    advance(bare, dayOfYmd(2027, 9, 20));
    expect(bare.aired).toBeUndefined();
    expect(bare.nextId).toBe(w.nextId);
  });
  it("進階動作：監督、球場、攤商、二軍、FA 與育成", () => {
    const w = initWorld(11, START);
    claimClub(w, w.clubs[0]!.id, { mall: 1, vkey: "baseball" }, "甲", "東京都");
    createClub(w, { mall: 1, vkey: "soccer" }, "乙", "大阪府");
    const bb = clubByOwner(w, { mall: 1, vkey: "baseball" }, "baseball")!;
    const sc = clubByOwner(w, { mall: 1, vkey: "soccer" }, "soccer")!;
    advance(w, START + 1);
    const rich = 1e15;
    const ok = (r: { error?: string }) => expect(r.error).toBeUndefined();
    for (const c of [bb, sc]) {
      ok(act(w, c, { op: "manager", manager: w.managers!.find((m) => m.sport === c.sport)!.id }, rich, []));
      expect(act(w, c, { op: "naming" }, rich, []).error).toBeTruthy();
      ok(act(w, c, { op: "stadium", to: "designated" }, rich, []));
      ok(act(w, c, { op: "naming" }, rich, []));
      ok(act(w, c, { op: "shop", slot: 0, sub: "open", category: "ramen" }, rich, []));
      ok(act(w, c, { op: "farm", player: c.roster[0]!.id }, rich, []));
    }
    ok(act(w, sc, { op: "upgrade", facility: "academy" }, rich, []));
    const fx = advance(w, dayOfYmd(2029, 3, 1));
    expect(bb.shops![0]!.last!.revenue).toBeGreaterThan(0);
    expect(bb.roster.some((p) => p.dev)).toBe(true);
    expect(sc.youth!.length).toBe(6);
    ok(act(w, sc, { op: "promote", player: sc.youth![0]!.id }, rich, []));
    expect(fx.some((e) => e.log?.includes("季票"))).toBe(true);
    expect(bb.books!.past.length).toBeGreaterThan(0);
  });
  it("出價有總額與行情上限；租借選手不能交易，解約就歸隊", () => {
    const w = initWorld(5, START);
    createClub(w, { mall: 1, vkey: "soccer" }, "丙", "大阪府");
    createClub(w, { mall: 2, vkey: "soccer" }, "丁", "東京都");
    const a = clubByOwner(w, { mall: 1, vkey: "soccer" }, "soccer")!;
    const b = clubByOwner(w, { mall: 2, vkey: "soccer" }, "soccer")!;
    advance(w, dayOfYmd(2027, 7, 1));
    const [x, y] = b.roster;
    expect(act(w, a, { op: "offer", club: b.id, player: x!.id, fee: 1e15 }, 1e16, []).error).toContain("三倍");
    expect(act(w, a, { op: "offer", club: b.id, player: x!.id, fee: 100 }, 150, []).error).toBeUndefined();
    expect(act(w, a, { op: "offer", club: b.id, player: y!.id, fee: 100 }, 150, []).error).toBe("事業資金不足");
    const npc = table(w, "soccer", 4).find((c) => !c.owner && c.roster.length > 18)!;
    const lent = [...npc.roster].sort((m, n) => m.ovr - n.ovr)[0]!;
    expect(act(w, a, { op: "borrow", club: npc.id, player: lent.id }, 1e15, []).error).toBeUndefined();
    expect(act(w, a, { op: "offer", club: b.id, player: x!.id, fee: 0, give: lent.id }, 1e15, []).error).toContain("租借");
    expect(act(w, a, { op: "release", player: lent.id }, 1e15, []).error).toBeUndefined();
    expect(npc.roster.some((p) => p.id === lent.id && p.loanFrom === undefined)).toBe(true);
    expect(w.free.some((p) => p.id === lent.id)).toBe(false);
  });
  it("同一個事業不能有第二支；錢不夠不能簽人", () => {
    const w = initWorld(7, START);
    const o = { mall: 1, vkey: "baseball" };
    claimClub(w, w.clubs[0]!.id, o, "甲", "東京都");
    expect(claimClub(w, w.clubs[1]!.id, o, "乙", "東京都")).toMatch(/已經有/);
    const c = clubByOwner(w, o, "baseball")!;
    expect(act(w, c, { op: "upgrade", facility: "seats" }, 0, []).error).toMatch(/資金不足/);
  });
});
