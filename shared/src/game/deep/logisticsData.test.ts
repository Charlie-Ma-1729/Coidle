import { describe, expect, it } from "vitest";
import { validateRegistry, worldEntity } from "../world/entities";
import { LG, RIVALS, ROUTES, ROUTE_BY_ID, SHIPPERS, VEHICLES, WAREHOUSES, fuelIndex, rivalTariff, canCarry, u01 } from "./logisticsData";
import { LG_EVENTS } from "./logisticsEvents";
import { LOGISTICS_DEEP } from "./logistics";

describe("logistics content pool", () => {
  it("every shipper and rival is a registered entity (no orphan names)", () => {
    for (const s of SHIPPERS) expect(worldEntity(s.entity), s.entity).toBeDefined();
    for (const r of RIVALS) expect(worldEntity(r.entity), r.entity).toBeDefined();
    expect(new Set(SHIPPERS.map((s) => s.entity)).size).toBe(SHIPPERS.length);
    expect(SHIPPERS.length).toBeGreaterThanOrEqual(19);
  });

  it("the registry (with the logistics companies) still passes its health check", () => {
    expect(validateRegistry()).toEqual([]);
  });

  it("shipper routes exist and weights sum to 1; route, vehicle and warehouse ids are unique", () => {
    for (const s of SHIPPERS) {
      for (const [id] of s.routes) expect(ROUTE_BY_ID[id], `${s.entity}→${id}`).toBeDefined();
      expect(s.routes.reduce((n, [, w]) => n + w, 0)).toBeCloseTo(1, 6);
    }
    expect(new Set(ROUTES.map((r) => r.id)).size).toBe(ROUTES.length);
    expect(new Set(VEHICLES.map((v) => v.id)).size).toBe(VEHICLES.length);
    expect(new Set(WAREHOUSES.map((v) => v.id)).size).toBe(WAREHOUSES.length);
  });

  it("every phase-1 shipper can be served by at least one vehicle on each of its home routes", () => {
    for (const s of SHIPPERS.filter((x) => x.permit <= 3)) {
      for (const [rid] of s.routes) {
        const r = ROUTE_BY_ID[rid]!;
        if (r.group !== "kinki" && r.group !== "trunk") continue;
        expect(VEHICLES.some((v) => v.permit <= 3 && canCarry(v, r, s.tags)), `${s.entity}@${rid}`).toBe(true);
      }
    }
  });

  it("cold cargo needs a reefer; heavy cargo needs a heavy-capable vehicle", () => {
    const route = ROUTE_BY_ID.rk_osaka!;
    expect(canCarry(VEHICLES.find((v) => v.id === "reefer")!, route, ["cold"])).toBe(true);
    expect(canCarry(VEHICLES.find((v) => v.id === "trucks")!, route, ["cold"])).toBe(false);
    expect(canCarry(VEHICLES.find((v) => v.id === "van")!, route, ["heavy"])).toBe(false);
  });

  it("the shipped events are valid and the actions are registered", () => {
    for (const e of LG_EVENTS) {
      expect(e.options.some((o) => o.id === e.defaultOption)).toBe(true);
      expect(e.options.length).toBeGreaterThanOrEqual(2);
    }
    for (const a of ["upgrade", "route", "fleet", "warehouse", "rent", "policy", "event"]) expect(LOGISTICS_DEEP.actions[a]).toBeDefined();
  });

  it("fuel index is deterministic and stays in 0.80–1.50; rival tariffs stay in a sane band", () => {
    for (let d = 20000; d < 20800; d++) {
      const f = fuelIndex(d);
      expect(f).toBeGreaterThanOrEqual(0.8);
      expect(f).toBeLessThanOrEqual(1.5);
      expect(fuelIndex(d)).toBe(f);
    }
    for (const r of RIVALS) {
      for (let w = 2800; w < 2900; w++) {
        const t = rivalTariff(r, w);
        expect(t).toBeGreaterThan(0.6);
        expect(t).toBeLessThan(1.45);
      }
    }
    expect(u01(1, 2, 3)).toBe(u01(1, 2, 3));
    expect(LG.defaultPrice).toBeLessThanOrEqual(1.2);
  });
});

import { PERMITS, ZONES, ZONE_BY_ID } from "./logisticsData";
describe("logistics zones and permits", () => {
  it("extension routes exist and every region route can be reached from a shipper", () => {
    for (const s of SHIPPERS) for (const [id] of s.ext ?? []) expect(ROUTE_BY_ID[id], `${s.entity}→${id}`).toBeDefined();
    const demanded = new Set(SHIPPERS.flatMap((s) => [...s.routes, ...(s.ext ?? [])].map(([id]) => id)));
    for (const r of ROUTES) if (r.group !== "trunk" && ZONE_BY_ID[r.group]!.permit > 0 && r.permit <= 6 && r.id !== "r_oshima") expect(demanded.has(r.id), r.id).toBe(true);
  });
  it("zones match the map regions and permits climb one step at a time", () => {
    expect(ZONES.map((z) => z.id)).toEqual(["kinki", "chubu", "kanto", "tohoku", "kyushu", "hokkaido", "chugoku", "shikoku"]);
    expect(PERMITS.map((p) => p.to)).toEqual([4, 5, 6, 7, 8]);
  });
});
