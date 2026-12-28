import { describe, expect, it } from "vitest";
import { advance, initWorld } from "../../shared/src/game/sports/world";
import { dayOfYmd } from "../../shared/src/game/calendar";
import { acceptStories, fallbackStories, sportsDigest } from "./world/sportsPress";

describe("週刊球界版", () => {
  it("一整年：素材兩個項目都有、則數照賽季階段、同一件消息不重報", () => {
    const w = initWorld(7, dayOfYmd(2027, 4, 1));
    let seen: string[] = [];
    const ranges = new Set<string>();
    for (let i = 1; i <= 365; i++) {
      advance(w, w.day + 1);
      const r = sportsDigest(w, seen, () => false);
      const d = r.digest;
      ranges.add(`${d.min}-${d.max}`);
      expect(d.items.length).toBeGreaterThanOrEqual(d.min);
      const f = fallbackStories(d);
      expect(f.length).toBe(d.min);
      if (i === 41) process.stdout.write("\nSAMPLES\n" + JSON.stringify(d.items.slice(0, 20).map((x) => x.fact), null, 1) + "\n" + f.map((x) => x.text).join("\n\n") + "\nEND\n");
      seen = r.seen;
    }
    expect([...ranges].sort()).toEqual(["2-3", "2-5", "4-7"]);
  });

  it("AI 的稿要對得上素材：編出來的數字、沒提到任何名字的都丟掉", () => {
    const d = { stage: "例行賽季中", min: 2, max: 5, items: [{ id: 1, sport: "baseball" as const, kind: "win" as const, text: "x", fact: "例行賽：北星隊 5－4 南風隊", names: ["北星隊", "南風隊"], weight: 1 }] };
    const news = (body: string) => acceptStories({ news: [{ refs: [1], tag: "球場", title: "延長賽分出高下", body }] }, d);
    expect(news("北星隊以 5 比 4 擊敗南風隊，看台觀眾到最後一刻才鬆一口氣。")).toHaveLength(1);
    expect(news("北星隊以 9 比 4 擊敗南風隊，看台觀眾到最後一刻才鬆一口氣。")).toHaveLength(0);
    expect(news("主隊在最後關頭分出勝負，看台觀眾到最後一刻才鬆一口氣。")).toHaveLength(0);
  });
});
