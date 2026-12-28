import { describe, expect, it } from "vitest";
import { LEND, npcDefaultsNow } from "@coidle/shared";

describe("NPC 放款違約", () => {
  it("各評等的期望利息高於壞帳，且違約不只發生在最後一期", () => {
    for (const grade of ["A", "B", "C", "D"] as const) {
      let interest = 0;
      let loss = 0;
      let early = 0;
      for (let n = 0; n < 40_000; n++) {
        let out = 100;
        for (let left = LEND.termDays - 1; left >= 1; left--) {
          if (npcDefaultsNow("m:1:finance", { id: `npc-${n}`, grade }, left)) {
            loss += out;
            if (left > 1) early++;
            break;
          }
          const pr = left <= 1 ? out : Math.min(out, 100 / LEND.termDays);
          interest += out * LEND.npcRate[grade];
          out -= pr;
        }
      }
      console.log(grade, "淨收益/百元", ((interest - loss) / 40_000).toFixed(2), "壞帳", (loss / 40_000).toFixed(2));
      expect(interest).toBeGreaterThan(loss);
      expect(early).toBeGreaterThan(0);
    }
  });
});
