import { describe, expect, it } from "vitest";
import { NPC_MALLS } from "../world";
import { STOCK_GROUPS } from "../market/stocks";
import { SUPPLIERS } from "../supply";
import {
  appearsIn,
  entitiesOfKind,
  entitiesWithRole,
  isKansai,
  subsidiariesOf,
  validateRegistry,
  worldEntity,
  WORLD_ENTITIES,
  type WorldEntity,
} from "./entities";

describe("world entity registry (R0)", () => {
  it("registers every listed group, NPC mall and supplier exactly once", () => {
    expect(entitiesOfKind("group")).toHaveLength(STOCK_GROUPS.length);
    expect(entitiesOfKind("mall")).toHaveLength(NPC_MALLS.length);
    expect(entitiesOfKind("supplier")).toHaveLength(SUPPLIERS.length);
    expect(worldEntity("g:asagiri_foods")?.name).toBe("朝霧フーズ");
    expect(worldEntity("sup:meat_maru")?.name).toBe("丸三精肉");
    expect(worldEntity("m:kita_gate")?.name).toBe("北門車站大樓");
  });

  it("passes its own health check: unique ids and names, valid relations, no cycles", () => {
    expect(validateRegistry()).toEqual([]);
  });

  it("NPC malls sit in the Kansai area and most belong to a listed group", () => {
    for (const m of entitiesOfKind("mall")) expect(isKansai(m.hq)).toBe(true);
    expect(subsidiariesOf("g:hokurei_rail").map((e) => e.id)).toContain("m:kita_gate");
    expect(worldEntity("m:old_arcade")?.kin).toEqual([]); // 老店聯合體：獨立
    expect(appearsIn("g:hokurei_rail").related.some((r) => r.from === "m:kita_gate" && r.rel === "subsidiaryOf")).toBe(true);
  });

  it("the health check catches duplicates, orphans, bad relations and cycles", () => {
    const base = (id: string, name: string, kin: WorldEntity["kin"] = [], kind: WorldEntity["kind"] = "company"): WorldEntity => ({ id, kind, name, blurb: "x", kin, roles: [] });
    const a = base("co:a", "甲社", [{ rel: "supplierOf", to: "g:asagiri_foods" }]);
    expect(validateRegistry([...WORLD_ENTITIES, a])).toEqual([]);
    expect(validateRegistry([...WORLD_ENTITIES, { ...a, name: "朝霧フーズ" }]).join()).toMatch(/名稱重複/);
    expect(validateRegistry([...WORLD_ENTITIES, { ...a, id: "g:asagiri_foods" }]).join()).toMatch(/重複的 id/);
    expect(validateRegistry([...WORLD_ENTITIES, base("co:orphan", "孤兒社")]).join()).toMatch(/至少要有一條 kin/);
    expect(validateRegistry([...WORLD_ENTITIES, base("co:b", "乙社", [{ rel: "affiliate", to: "co:nope" }])]).join()).toMatch(/不存在/);
    const x = base("co:x", "丙社", [{ rel: "subsidiaryOf", to: "co:y" }]);
    const y = base("co:y", "丁社", [{ rel: "subsidiaryOf", to: "co:x" }]);
    expect(validateRegistry([x, y]).join()).toMatch(/成環/);
  });

  it("queries by role", () => {
    expect(entitiesWithRole("supplier")).toHaveLength(SUPPLIERS.length);
    expect(entitiesWithRole("retailer")).toHaveLength(NPC_MALLS.length);
  });
});
