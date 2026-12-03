import { describe, expect, it } from "vitest";
import { PHARMA_NEWS, pharmaNews } from "./pharmaCopy";
import { validateRegistry } from "../world/entities";

describe("藥妝・醫療街頭消息與登記簿", () => {
  it("登記簿通過檢查；每個主題 4 句且沒有殘留代號", () => {
    expect(validateRegistry()).toEqual([]);
    for (const [k, pool] of Object.entries(PHARMA_NEWS)) {
      expect(pool.length, k).toBe(4);
      for (const t of pool) expect(t, k).not.toMatch(/\b(co|g):/);
    }
  });
  it("召回優先，其次流感、花粉", () => {
    expect(pharmaNews(20000, { flu: 2, pollen: 1, recalling: true }).topic).toBe("recall");
    expect(pharmaNews(20000, { flu: 2, pollen: 1, recalling: false }).topic).toBe("flu");
    expect(pharmaNews(20000, { flu: 1, pollen: 1, recalling: false }).topic).toBe("pollen");
  });
});
