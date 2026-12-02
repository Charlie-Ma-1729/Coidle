import { describe, expect, it } from "vitest";
import { CATEGORIES, TENANT_REV_RATIO } from "@coidle/shared";
import { measureTenantRev } from "./bots/tenantrev";

// 防呆：租戶營收加成、業態需求或客流規則改了以後，TENANT_REV_RATIO 表會過期（租金估算跟著失準）。
// 抽樣量三組業態，和表差超過 ±25% 就失敗——失敗時重跑：npx tsx --tsconfig tsconfig.json server/src/bots/tenantrevsweep.ts --write=shared/src/game/lease.ts
describe("TENANT_REV_RATIO drift guard", () => {
  it("sampled categories still match the measured table", () => {
    // 營收倍率會受同商場其他店影響，所以量測分組要和 tenantrevsweep 一樣（依 CATEGORIES 順序每 6 間一組）
    const all = CATEGORIES.filter((c) => !c.facility).map((c) => c.id);
    for (const start of [0, 36, 72]) {
      const cats = all.slice(start, start + 6);
      const got = measureTenantRev(cats);
      for (const c of cats) {
        const want = TENANT_REV_RATIO[c]!;
        expect(want, c).toBeGreaterThan(0);
        expect(Math.abs(got[c]! / want - 1), `${c}: measured ${got[c]!.toFixed(2)} vs table ${want}`).toBeLessThan(0.25);
      }
    }
  }, 120_000);
});
