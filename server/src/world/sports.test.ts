import { describe, expect, it } from "vitest";
import { dayOfYmd } from "@coidle/shared";
import { SportsService, type SportsHost } from "./sports";

function make(sandbox = false) {
  let data: string | null = null;
  let day = dayOfYmd(2027, 11, 10);
  let clock = 0;
  const repo = { sportsNewcomers: () => [], isSandbox: (mall: number) => sandbox && mall === 1, sportsWorld: () => data, setSportsWorld: (d: string) => void (data = d) };
  const mall = { level: 7, funds: 0, ventures: { baseball: { cash: 1e14 }, soccer: { cash: 1e14 } }, log: [] as unknown[], tick: 0, nextId: 1 };
  const host: SportsHost = { day: () => day, read: () => mall as never, mutate: (_m, fn) => fn(mall as never), mallIds: () => [1], relaxed: true, prefOf: () => "東京都", now: () => clock, gameAt: (d, h) => d * 24 + h };
  return { svc: new SportsService(repo as never, host), mall, advance: (n: number) => (day += n), at: (ms: number) => (clock = ms) };
}

describe("聯賽服務", () => {
  it("收購要提交才生效；推進後收支進事業的 inbox、畫面拿得到轉播", () => {
    const { svc, mall, advance, at } = make();
    const clubId = svc.world().clubs[0]!.id;
    const p = svc.prepare(1, mall as never, "baseball", "join", { club: clubId, name: "測試海燕", pref: "東京都" });
    expect(p.error).toBeUndefined();
    expect(p.cost).toBeGreaterThan(0);
    expect(svc.view(1, mall as never, "baseball").club).toBeNull();
    p.commit!();
    expect(svc.view(1, mall as never, "baseball").club?.name).toBe("測試海燕");
    at(1e9);
    advance(200);
    svc.tick();
    const view = svc.view(1, mall as never, "baseball");
    expect(view.matches.length).toBeGreaterThan(0);
    expect((mall.ventures.baseball as { deep?: { baseball?: { inbox?: { rev: number } } } }).deep?.baseball?.inbox?.rev).toBeGreaterThan(0);
    expect(svc.prepare(1, mall as never, "baseball", "join", { club: svc.world().clubs[1]!.id, name: "第二支", pref: "東京都" }).error).toBeTruthy();
  });
  it("當天的戰績、消息與收入等播完才公開", () => {
    const { svc, mall, advance, at } = make();
    const club = svc.world().clubs[0]!.id;
    svc.prepare(1, mall as never, "baseball", "join", { club, name: "測試海燕", pref: "東京都" }).commit!();
    const opening = dayOfYmd(2028, 4, 4);
    advance(opening - dayOfYmd(2027, 11, 10));
    at(opening * 24);
    svc.tick();
    const rev = () => (mall.ventures.baseball as { deep?: { baseball?: { inbox?: { rev: number } } } }).deep?.baseball?.inbox?.rev ?? 0;
    const early = svc.view(1, mall as never, "baseball");
    const before = rev();
    expect(early.matches.every((m) => m.day < opening)).toBe(true);
    at(opening * 24 + 19);
    expect(svc.view(1, mall as never, "baseball").live?.match.day).toBe(opening);
    at(opening * 24 + 22);
    svc.tick();
    const late = svc.view(1, mall as never, "baseball");
    expect(late.live).toBeUndefined();
    expect(late.matches[0]!.day).toBe(opening);
    expect(late.club!.w + late.club!.l + late.club!.d).toBe(early.club!.w + early.club!.l + early.club!.d + 1);
    expect(rev()).toBeGreaterThan(before);
  });
  it("每一場都能轉播：開賽前沒有內容、播完才給比分；測試商場的球隊不公開", () => {
    for (const sandbox of [false, true]) {
      const { svc, mall, advance, at } = make(sandbox);
      const club = svc.world().clubs[0]!.id;
      svc.prepare(1, mall as never, "baseball", "join", { club, name: "測試海燕", pref: "東京都" }).commit!();
      advance(200);
      svc.tick();
      const early = svc.airList().matches;
      expect(early.length).toBeGreaterThan(0);
      expect(early.some((m) => m.homeName === "測試海燕" || m.awayName === "測試海燕")).toBe(!sandbox);
      const last = early[0]!;
      at(last.startMs - 1);
      expect(svc.airList().matches[0]).not.toHaveProperty("score");
      expect(svc.airMatch(last.id)!.out).not.toHaveProperty(last.sport === "baseball" ? "bb" : "sc");
      at(last.endMs);
      expect(svc.airList().matches[0]!.score).toBeDefined();
      expect(svc.airMatch(last.id)!.out).toHaveProperty(last.sport === "baseball" ? "bb" : "sc");
      expect(svc.airMatch(last.id)).not.toHaveProperty("rank");
    }
  });
});
