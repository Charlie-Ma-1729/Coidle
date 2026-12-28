import { describe, expect, it } from "vitest";
import { dayOfYmd } from "@coidle/shared";
import { SportsService, type SportsHost } from "./sports";

function make() {
  let data: string | null = null;
  let day = dayOfYmd(2027, 11, 10);
  const repo = { sportsNewcomers: () => [], sportsWorld: () => data, setSportsWorld: (d: string) => void (data = d) };
  const mall = { level: 7, funds: 0, ventures: { baseball: { cash: 1e14 }, soccer: { cash: 1e14 } }, log: [] as unknown[], tick: 0, nextId: 1 };
  const host: SportsHost = { day: () => day, read: () => mall as never, mutate: (_m, fn) => fn(mall as never), mallIds: () => [1], relaxed: true, prefOf: () => "東京都", now: () => 0 };
  return { svc: new SportsService(repo as never, host), mall, advance: (n: number) => (day += n) };
}

describe("聯賽服務", () => {
  it("收購要提交才生效；推進後收支進事業的 inbox、畫面拿得到轉播", () => {
    const { svc, mall, advance } = make();
    const clubId = svc.world().clubs[0]!.id;
    const p = svc.prepare(1, mall as never, "baseball", "join", { club: clubId, name: "測試海燕", pref: "東京都" });
    expect(p.error).toBeUndefined();
    expect(p.cost).toBeGreaterThan(0);
    expect(svc.view(1, mall as never, "baseball").club).toBeNull();
    p.commit!();
    expect(svc.view(1, mall as never, "baseball").club?.name).toBe("測試海燕");
    advance(200);
    svc.tick();
    const view = svc.view(1, mall as never, "baseball");
    expect(view.matches.length).toBeGreaterThan(0);
    expect((mall.ventures.baseball as { deep?: { baseball?: { inbox?: { rev: number } } } }).deep?.baseball?.inbox?.rev).toBeGreaterThan(0);
    expect(svc.prepare(1, mall as never, "baseball", "join", { club: svc.world().clubs[1]!.id, name: "第二支", pref: "東京都" }).error).toBeTruthy();
  });
});
