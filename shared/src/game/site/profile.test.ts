import { describe, expect, it } from "vitest";
import { BASE_STATIONS as STATIONS } from "./stations";
import { siteProfile } from "./profile";

describe("siteProfile（選站前的影響摘要）", () => {
  it("每個站都算得出來，且數字合理", () => {
    for (const st of STATIONS) {
      const p = siteProfile(st.id, 100, 0)!;
      expect(p).toBeTruthy();
      expect(p.rent[0]!.monthly).toBeGreaterThan(0);
      expect(p.rent[2]!.monthly).toBeGreaterThan(p.rent[0]!.monthly);
      expect(p.traffic).toBeGreaterThan(0.4);
      expect(p.climate.length).toBeGreaterThan(0);
      expect(p.headline.length).toBeGreaterThan(0);
    }
  });
  it("站型決定偏多的客群；同站商場越多月租越高", () => {
    const tour = STATIONS.find((s) => s.type === "tour")!;
    expect(siteProfile(tour.id)!.mixUp[0]!.name).toBe("國外觀光客");
    expect(siteProfile(tour.id, 50, 3)!.rent[1]!.monthly).toBeGreaterThan(siteProfile(tour.id, 50, 0)!.rent[1]!.monthly);
  });
  it("不存在的站回 null；非臨海站沒有海嘯風險", () => {
    expect(siteProfile("nope")).toBeNull();
    const inland = STATIONS.find((s) => !s.coastal)!;
    expect(siteProfile(inland.id)!.tsunami).toBe("無");
  });
});
