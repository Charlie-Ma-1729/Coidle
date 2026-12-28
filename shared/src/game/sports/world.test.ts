import { describe, expect, it } from "vitest";
import { dayOfYmd } from "../calendar";
import { act, advance, claimClub, clubByOwner, createClub, initWorld, table, wagesPerDay, type Effect } from "./world";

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
  it("同一個事業不能有第二支；錢不夠不能簽人", () => {
    const w = initWorld(7, START);
    const o = { mall: 1, vkey: "baseball" };
    claimClub(w, w.clubs[0]!.id, o, "甲", "東京都");
    expect(claimClub(w, w.clubs[1]!.id, o, "乙", "東京都")).toMatch(/已經有/);
    const c = clubByOwner(w, o, "baseball")!;
    expect(act(w, c, { op: "upgrade", facility: "seats" }, 0, []).error).toMatch(/資金不足/);
  });
});
