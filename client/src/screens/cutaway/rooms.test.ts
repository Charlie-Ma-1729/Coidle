import { describe, expect, it } from "vitest";
import type { GState } from "@coidle/shared";
import { VENTURE_TABS } from "../../components/VTabs";
import { CUTAWAYS, planFor } from "./rooms";

const fresh = { assets: {}, prices: {}, xp: {}, hist: [], deep: {} } as unknown as GState;

describe("房間剖面", () => {
  it("每個房間點下去都有對應的分頁，版面不超出畫面", () => {
    for (const [kind, c] of Object.entries(CUTAWAYS)) {
      const tabs = VENTURE_TABS[kind]!.map((t) => t[0]);
      for (const r of c.rooms) expect(tabs).toEqual(expect.arrayContaining([r.tab, r.buildTab ?? r.tab]));
      for (const portrait of [true, false]) {
        const p = planFor(kind, fresh, portrait);
        for (const r of p.rooms) {
          expect(r.x + r.w).toBeLessThanOrEqual(p.W);
          expect(r.y + r.h).toBeLessThanOrEqual(p.H);
        }
      }
    }
  });
});
