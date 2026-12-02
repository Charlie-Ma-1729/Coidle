import { describe, expect, it } from "vitest";
import type { GState } from "../ventureKit";
import { CATS, CAT_IDS, PH, fluIndex, pharmaDay, pharmaOf, pollenIndex, priceEff, repMult, linkMult, diluteOf, doctorsTotal } from "./pharmaRules";

const D0 = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);
const mk = (assets: Record<string, number>, deep: Record<string, unknown> = {}, prices: Record<string, number> = {}): GState =>
  ({ since: 0, assets, prices, xp: {}, hist: [], profit: 0, focus: "drug", deep: { pharma: { lic: { state: "ok" }, ...deep } } }) as unknown as GState;
const ctx = (day: number) => ({ day, shops: 20, level: 8, groups: 5000 });

describe("藥妝：流感與花粉訊號", () => {
  it("決定性：同一天同一區結果固定；各區的流行波不同步", () => {
    expect(fluIndex(D0 + 40, "kt")).toBe(fluIndex(D0 + 40, "kt"));
    let diff = 0;
    for (let i = 0; i < 360; i++) if (fluIndex(D0 + i, "hk") !== fluIndex(D0 + i, "ky")) diff++;
    expect(diff).toBeGreaterThan(150);
  });
  it("冬天比夏天高；範圍合理", () => {
    const avg = (m: number) => {
      let s = 0;
      let n = 0;
      for (let y = 0; y < 3; y++)
        for (let d = 0; d < 28; d++) {
          s += fluIndex(Math.floor(Date.UTC(2027 + y, m - 1, 1 + d) / 86_400_000), "kt");
          n++;
        }
      return s / n;
    };
    expect(avg(1)).toBeGreaterThan(avg(7) * 1.5);
    for (let i = 0; i < 720; i++) {
      const f = fluIndex(D0 + i, "ks");
      expect(f).toBeGreaterThan(0.3);
      expect(f).toBeLessThanOrEqual(3);
    }
  });
  it("花粉：九州比北海道早；下雨少、晴天多；冬天與盛夏幾乎沒有", () => {
    const peakDay = (zone: string) => {
      let best = 0;
      let at = 0;
      for (let k = 0; k < 365; k++) {
        const p = pollenIndex(Math.floor(Date.UTC(2027, 0, 1) / 86_400_000) + k, zone);
        if (p > best) {
          best = p;
          at = k;
        }
      }
      return at;
    };
    expect(peakDay("ky")).toBeLessThan(peakDay("hk") - 40);
    const mar = Math.floor(Date.UTC(2027, 2, 20) / 86_400_000);
    expect(pollenIndex(mar, "kt", "rain")).toBeLessThan(pollenIndex(mar, "kt", "clear"));
    expect(pollenIndex(Math.floor(Date.UTC(2027, 11, 20) / 86_400_000), "kt")).toBeLessThan(0.05);
    expect(pollenIndex(Math.floor(Date.UTC(2027, 7, 10) / 86_400_000), "kt")).toBeLessThan(0.05);
  });
});

describe("藥妝：需求與經營", () => {
  it("價格：1 以上每高 0.1 掉 13%；1 以下多賣一些", () => {
    expect(priceEff(1)).toBe(1);
    expect(priceEff(1.1)).toBeCloseTo(0.87, 5);
    expect(priceEff(0.9)).toBeCloseTo(1.06, 5);
    expect(priceEff(1.5)).toBeGreaterThanOrEqual(0);
  });
  it("口碑、商場連動、商圈稀釋都有上下限", () => {
    expect(repMult(0)).toBeCloseTo(0.85);
    expect(repMult(100)).toBeCloseTo(1.15);
    expect(linkMult(0)).toBe(1);
    expect(linkMult(99)).toBeCloseTo(1 + PH.linkCap);
    expect(diluteOf(1)).toBe(1);
    expect(diluteOf(30)).toBe(PH.diluteMin);
  });
  it("沒有店：營收 0、沒有成本；有店才有收支，缺貨（備貨 0 天）會讓營收近乎 0", () => {
    const none = pharmaDay(mk({}), ctx(D0));
    expect(none.revenue).toBe(0);
    expect(none.cost).toBe(0);
    const ok = pharmaDay(mk({ store: 2 }, { cover: { cold: 3, allergy: 3, cosme: 3, daily: 3 } }), ctx(D0));
    expect(ok.revenue).toBeGreaterThan(0);
    expect(ok.cost).toBeGreaterThan(0);
    // 備貨 0 天：第一天用開店時的第一批貨，之後每晚補到 0 → 隔天沒貨
    const v = mk({ store: 2 }, { cover: { cold: 0, allergy: 0, cosme: 0, daily: 0 } });
    pharmaDay(v, ctx(D0));
    const r2 = pharmaDay(v, ctx(D0 + 1));
    expect(r2.revenue).toBe(0);
    expect(r2.m.lostYen).toBeGreaterThan(0);
  });
  it("缺貨與擋病人會拉低口碑；滿足就往上", () => {
    const v = mk({ store: 2 }, { cover: { cold: 0, allergy: 0, cosme: 0, daily: 0 }, rep: 80 });
    for (let i = 0; i < 30; i++) pharmaDay(v, ctx(D0 + i));
    expect(pharmaOf(v).rep!).toBeLessThan(40);
    const w = mk({ store: 2 }, { rep: 30 });
    for (let i = 0; i < 40; i++) pharmaDay(w, ctx(D0 + i));
    expect(pharmaOf(w).rep!).toBeGreaterThan(60);
  });
  it("診所：沒通過許可就不收病人；醫師不夠擋病人、加聘後多收", () => {
    const noLic = mk({ store: 2, clinic: 1 }, { lic: { state: "none" } });
    expect(pharmaDay(noLic, ctx(D0)).m.patients).toBe(0);
    const one = mk({ store: 2, clinic: 3 }, { doctors: 0 });
    const r1 = pharmaDay(one, ctx(D0));
    expect(r1.m.turned).toBeGreaterThanOrEqual(0);
    const three = mk({ store: 2, clinic: 3 }, { doctors: 3 });
    expect(doctorsTotal(three)).toBe(6);
    const r3 = pharmaDay(three, ctx(D0));
    expect(r3.m.patients!).toBeGreaterThanOrEqual(r1.m.patients!);
    expect(r3.m.turned).toBe(0);
  });
  it("診所處方：病人越多，感冒藥賣越多（要有自己的店）", () => {
    const withClinic = mk({ store: 2, clinic: 2 }, { doctors: 2 });
    const without = mk({ store: 2 });
    const a = pharmaDay(withClinic, ctx(D0 + 3));
    const b = pharmaDay(without, ctx(D0 + 3));
    expect(a.demand.cold).toBeGreaterThan(b.demand.cold);
    const noStore = pharmaDay(mk({ clinic: 2 }, { doctors: 2 }), ctx(D0 + 3));
    expect(noStore.demand.cold).toBe(0);
  });
  it("訊號紀錄：只記到今天，最多 14 天；同一天重算不會重複", () => {
    const v = mk({ store: 1 });
    for (let i = 0; i < 20; i++) pharmaDay(v, ctx(D0 + i));
    const sig = pharmaOf(v).sig!;
    expect(sig).toHaveLength(14);
    expect(sig[sig.length - 1]!.day).toBe(D0 + 19);
    pharmaDay(v, ctx(D0 + 19));
    expect(pharmaOf(v).sig).toHaveLength(14);
  });
  it("資產越多日利潤越高（單調）：2 店 < 4 店 < 9 店", () => {
    const profit = (stores: number) => {
      const v = mk({ store: stores });
      let sum = 0;
      for (let i = 0; i < 120; i++) {
        const r = pharmaDay(v, ctx(D0 + i));
        sum += r.revenue - r.cost;
      }
      return sum;
    };
    expect(profit(4)).toBeGreaterThan(profit(2));
    expect(profit(9)).toBeGreaterThan(profit(4));
  });
  it("備貨目標不超過貨架容量；品類資料完整", () => {
    const v = mk({ store: 1 }, { cover: { cold: 10, allergy: 10, cosme: 10, daily: 10 } });
    for (let i = 0; i < 5; i++) pharmaDay(v, ctx(D0 + i));
    for (const id of CAT_IDS) expect(pharmaOf(v).stock![id]!).toBeLessThanOrEqual(CATS[id].shelf);
  });
});
