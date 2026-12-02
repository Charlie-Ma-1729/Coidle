import { afterEach, describe, expect, it } from "vitest";
import { SITE_FEATURE } from "./site/assign";
import { RIVAL_DIST, rivalDistCoef, rivalKm, rivalMult } from "./rivals";
import { initialRivals } from "./rivals";
import type { MallState } from "./types";

afterEach(() => (SITE_FEATURE.enabled = true));

describe("連鎖對手依位置安排、依距離影響", () => {
  it("沒有位置或功能關閉＝×1", () => {
    expect(rivalDistCoef(undefined, "harbor")).toBe(1);
    SITE_FEATURE.enabled = false;
    expect(rivalDistCoef({ station: "yokohama" }, "harbor")).toBe(1);
  });
  it("越近越大、越遠越小，落在 far–near 之間", () => {
    const same = rivalDistCoef({ station: "yokohama" }, "harbor");
    const near = rivalDistCoef({ station: "tokyo" }, "harbor");
    const far = rivalDistCoef({ station: "sapporo" }, "harbor");
    expect(same).toBeCloseTo(RIVAL_DIST.near, 5);
    expect(near).toBeLessThan(same);
    expect(far).toBeLessThan(near);
    expect(far).toBeGreaterThanOrEqual(RIVAL_DIST.far);
    expect(rivalKm({ station: "tokyo" }, "harbor")!).toBeGreaterThan(20);
  });
  it("對手比你強時，離得近的壓力比離得遠的大", () => {
    const base = { rivals: { list: initialRivals(1), stance: "neutral", news: [], nextAt: {} }, localRep: 10, touristHeat: 10, shops: [], level: 1, tick: 0 } as unknown as Pick<MallState, "rivals" | "localRep" | "touristHeat" | "shops" | "level" | "tick">;
    const nearM = rivalMult({ ...base, site: { station: "yokohama", since: 0 } }, "local");
    const farM = rivalMult({ ...base, site: { station: "wakkanai", since: 0 } }, "local");
    expect(nearM).toBeLessThan(1);
    expect(farM).toBeLessThan(1);
    expect(nearM).toBeLessThan(farM);
  });
});
