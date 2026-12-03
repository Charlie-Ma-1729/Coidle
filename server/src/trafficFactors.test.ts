import { describe, expect, it } from "vitest";
import { PERSONA_IDS, coopMult, parkingTrafficMult, promoTraffic, techTrafficMult, trafficFactors, trafficShares, trafficTotal } from "@coidle/shared";
import { createInitialState, trafficMult } from "./sim/state";

describe("商戰頁的來客倍率拆解", () => {
  it("總倍率和引擎的各項加成一致", () => {
    const s = createInitialState(7, 1000);
    for (const p of PERSONA_IDS) {
      const f = trafficFactors(s, p);
      const index = f[0]!.mult;
      const diversity = f[1]!.mult;
      const engine = index * diversity * trafficMult(s, p, s.tick) * promoTraffic(s, p) * coopMult(s) * techTrafficMult(s.tech.done, p) * parkingTrafficMult(s, p);
      expect(trafficTotal(s, p)).toBeCloseTo(engine, 8);
    }
    expect(Object.values(trafficShares(s)).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 8);
  });
});
