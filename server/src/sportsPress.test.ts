import { describe, expect, it } from "vitest";
import { advance, initWorld } from "../../shared/src/game/sports/world";
import { dayOfYmd } from "../../shared/src/game/calendar";
import { sportsStories } from "./world/sportsPress";

describe("週刊球界版", () => {
  it("沒有玩家球隊也有得寫：戰報、球員動態，一天最多三則，同一件大事不重報", () => {
    const w = initWorld(7, dayOfYmd(2027, 4, 1));
    const kinds = new Set<string>();
    const samples = new Map<string, string>();
    let seen: string[] = [];
    for (let i = 1; i <= 250; i++) {
      advance(w, w.day + 1);
      const r = sportsStories(w, seen, true, () => false);
      expect(r.stories.length).toBeLessThanOrEqual(3);
      for (const s of r.stories) {
        kinds.add(s.kind);
        samples.set(s.kind, s.text);
      }
      seen = r.seen;
      expect(sportsStories(w, seen, false, () => false).stories).toEqual([]);
    }
    for (const k of ["win", "comeback", "rout", "star", "hurt", "title"]) expect(kinds).toContain(k);
    process.stdout.write("\nSAMPLES\n" + [...samples.values()].join("\n\n") + "\nEND\n");
  });
});
