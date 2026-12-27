import { describe, expect, it } from "vitest";
import { SPECIALTIES, SUB_COMPAT, artistAreas, areasOf, roleName } from "../..";

describe("藝人多專長", () => {
  it("稱呼：偶像聲優、聲優歌手；沒有常見叫法就併列", () => {
    expect(roleName({ area: "voice", sub: ["idol"] })).toBe("偶像聲優");
    expect(roleName({ area: "singer", sub: ["voice"] })).toBe("聲優歌手");
    expect(roleName({ area: "voice", sub: ["stage", "singer"] })).toBe("舞台聲優／歌手");
    expect(roleName({ area: "band" })).toBe("樂團");
    expect(artistAreas({ area: "voice", sub: ["idol"] })).toEqual(["voice", "idol"]);
  });

  it("每個領域都有可進修的組合；事務所部門不限兩個", () => {
    for (const a of SPECIALTIES) expect(SUB_COMPAT[a].length).toBeGreaterThan(0);
    expect(areasOf({ area: "voice", area2: "idol", more: ["band"] })).toEqual(["voice", "idol", "band"]);
  });
});
