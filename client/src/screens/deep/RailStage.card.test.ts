import { describe, expect, it } from "vitest";
import { gateLights } from "./RailStage.sim";

describe("交通卡閘門刷卡燈", () => {
  it("沒有櫃台或沒有持卡乘客就沒有燈；持卡越多燈越多（最多 3）", () => {
    expect(gateLights(0, 0.7)).toBe(0);
    expect(gateLights(2, 0)).toBe(0);
    expect(gateLights(1, 0.05)).toBe(1);
    expect(gateLights(2, 0.4)).toBe(2);
    expect(gateLights(3, 0.75)).toBe(3);
    expect(gateLights(3, 1)).toBe(3);
  });
});
