import { describe, expect, it } from "vitest";
import { betKey, comboProb, dayOfTick, expand, isWinner, lanesAt, metersAt, racesOn, runners, standingsAt, timeline, winProbs } from "@coidle/shared";
import { openDb } from "../db/db";
import { Repo } from "../db/repo";
import { MallService } from "../services/mallService";

describe("賽事時間膽", () => {
  const list = runners("20000-tamano-1", 12);
  const tl = timeline(list, 1600, "turf", 0, 12345);
  it("同樣的輸入一定是同一場；衝線順序和位置一致", () => {
    expect(timeline(list, 1600, "turf", 0, 12345).order).toEqual(tl.order);
    expect(standingsAt(tl, tl.duration + 1)).toEqual(tl.order);
    for (const r of list) expect(metersAt(tl, r.no, tl.finish[r.no - 1]!)).toBeCloseTo(1600, 3);
  });
  it("馬不會倒退", () => {
    for (const r of list) {
      let last = 0;
      for (let t = 0; t < tl.duration; t += 0.2) {
        const m = metersAt(tl, r.no, t);
        expect(m).toBeGreaterThanOrEqual(last - 1e-9);
        last = m;
      }
    }
  });
  it("框號不超過 8、馬名不重複", () => {
    expect(Math.max(...list.map((r) => r.waku))).toBe(8);
    expect(new Set(list.map((r) => r.name)).size).toBe(12);
  });
  it("券種機率加總合理；陣式展開不重複", () => {
    const p = winProbs(list);
    const waku = (no: number) => list[no - 1]!.waku;
    expect(expand("quinella", [[1], [2, 3]]).length).toBe(2);
    expect(expand("trio", [[1, 2, 3], [1, 2, 3], [1, 2, 3]]).length).toBe(1);
    const all = list.map((r) => r.no);
    expect(expand("quinella", [all, all]).reduce((a, c) => a + comboProb("quinella", c, p, waku), 0)).toBeCloseTo(1, 6);
    expect(all.reduce((a, n) => a + comboProb("place", [n], p, waku), 0)).toBeCloseTo(3, 6);
    expect(isWinner("trio", [tl.order[2]!, tl.order[0]!, tl.order[1]!], tl.order, waku)).toBe(true);
    expect(betKey("exacta", [3, 1])).toBe("3-1");
  });
  it("同一天同場地兩場至少隔 15 真實分鐘", () => {
    const races = racesOn(dayOfTick(8_000_000));
    for (const a of races) for (const b of races) if (a.venue.id === b.venue.id && a.no < b.no) expect(b.minute - a.minute).toBeGreaterThanOrEqual(90);
  });
});

describe("下注與派彩", () => {
  it("截止前拿不到賽果；全部買單勝一定有一張中", () => {
    let now = Date.UTC(2026, 11, 26);
    const repo = new Repo(openDb(":memory:"));
    const service = new MallService(repo, () => now);
    const user = repo.createUser("u", "u", "x", now);
    repo.addCash(user, 1_000_000, { kind: "capital", note: "t", at: now });
    const race = service.keiba.board(user).races.find((r) => r.postMs > now + 120_000)!;
    const view = service.keiba.view(user, race.id);
    expect(view.replay).toBeNull();
    expect(view.result).toBeNull();
    const combos = view.runners.map((r) => [r.no]);
    service.keiba.bet(user, race.id, "win", combos, 100);
    expect(repo.walletOf(user)).toBe(1_000_000 - 100 * combos.length);
    now = race.postMs - 30_000;
    expect(() => service.keiba.bet(user, race.id, "win", [[1]], 100)).toThrow();
    expect(service.keiba.view(user, race.id).replay).not.toBeNull();
    expect(service.keiba.view(user, race.id).result).toBeNull();
    now = race.postMs + 600_000;
    const after = service.keiba.view(user, race.id);
    expect(after.result!.order.length).toBe(race.runners);
    expect(after.bets.filter((b) => b.status === "won").length).toBe(1);
    expect(repo.walletOf(user)).toBeGreaterThan(1_000_000 - 100 * combos.length);
  });
});

describe("馬匹名冊", () => {
  it("馬固定、跨場出賽、戰績隨比賽累積，且不洩漏還沒跑的結果", () => {
    let now = Date.UTC(2026, 11, 26);
    const repo = new Repo(openDb(":memory:"));
    const service = new MallService(repo, () => now);
    const user = repo.createUser("u", "u", "x", now);
    const race = service.keiba.board(user).races.find((r) => r.postMs > now + 120_000)!;
    const first = service.keiba.view(user, race.id);
    expect(service.keiba.view(user, race.id).runners.map((r) => r.horse)).toEqual(first.runners.map((r) => r.horse));
    expect(new Set(first.runners.map((r) => r.name)).size).toBe(first.runners.length);

    const veteran = service.keiba.searchHorses("")[0]!;
    const profile = service.keiba.horse(veteran.id);
    expect(profile.record[0]).toBeGreaterThan(1);
    expect(profile.runs.length).toBeGreaterThan(1);
    expect(profile.sire.length).toBeGreaterThan(0);
    for (let i = 1; i < profile.runs.length; i++) expect(profile.runs[i - 1]!.day - profile.runs[i]!.day).toBeGreaterThanOrEqual(6);

    const id = first.runners[0]!.horse!;
    const before = service.keiba.horse(id).runs.length;
    expect(service.keiba.horse(id).runs.some((r) => r.raceId === race.id)).toBe(false);
    now = race.postMs + 600_000;
    service.keiba.tick();
    const after = service.keiba.horse(id);
    expect(after.runs.length).toBe(before + 1);
    expect(after.runs[0]!.raceId).toBe(race.id);
  });
});

describe("畫面上的馬不重疊", () => {
  it("起跑一段之後，前後貼近的兩匹橫向一定分開", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const list = runners(`30000-tamano-${seed}`, 12);
      const tl = timeline(list, 1600, "turf", 0, seed);
      for (let t = 15; t < tl.duration; t += 1) {
        const lanes = lanesAt(tl, t);
        for (let a = 0; a < 12; a++)
          for (let b = a + 1; b < 12; b++)
            if (Math.abs(metersAt(tl, a + 1, t) - metersAt(tl, b + 1, t)) < 2.8) expect(Math.abs(lanes[a]! - lanes[b]!)).toBeGreaterThanOrEqual(0.94);
      }
    }
  });
});
