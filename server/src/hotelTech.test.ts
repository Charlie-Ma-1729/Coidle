import { describe, expect, it } from "vitest";
import { HOTEL_TECH, staffTechMult, utilTechMult, type MallState } from "@coidle/shared";
import type { HotelDeep } from "../../shared/src/game/deep/hotelData";
import { applyCommand, createInitialState, type Command } from "./sim";

describe("旅館科技", () => {
  it("12 項、id 不重複；省能與人手效果可疊加", () => {
    expect(HOTEL_TECH).toHaveLength(12);
    expect(new Set(HOTEL_TECH.map((t) => t.id)).size).toBe(12);
    expect(utilTechMult({})).toBe(1);
    expect(utilTechMult({ tech: ["eco", "solar"] })).toBeCloseTo(0.765, 3);
    expect(staffTechMult({ tech: ["pms", "selfin"] }, "front")).toBeCloseTo(0.76, 3);
    expect(staffTechMult({ tech: ["selfin"] }, "house")).toBe(1);
  });
});

describe("旅館回覆評價", () => {
  const apply = (s: MallState, c: Command): MallState => {
    const r = applyCommand(s, c);
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };
  it("沒有差評不能道歉；有差評回覆後減一、評價上升", () => {
    const base = createInitialState(7, (Date.UTC(2027, 3, 1) - 9 * 3_600_000) / 300_000, 0);
    base.level = 8;
    base.totalRevenue = 1e12;
    base.funds = 1e11;
    let s = apply(apply(apply(base, { type: "foundGroup", name: "測試集團" }), { type: "foundVenture", kind: "hotel" }), { type: "groupTransfer", from: "mall", to: "hotel", amount: 1e9 });
    const reply: Command = { type: "ventureAct", kind: "hotel", action: "replyReview", args: { mode: "apology" } };
    expect(applyCommand(s, reply).ok).toBe(false);
    const h = (s.ventures!.hotel!.deep!.hotel as HotelDeep);
    h.bad = 2;
    h.rep.rating = 3;
    s = apply(s, reply);
    expect((s.ventures!.hotel!.deep!.hotel as HotelDeep).bad).toBe(1);
    expect((s.ventures!.hotel!.deep!.hotel as HotelDeep).rep.rating).toBeCloseTo(3.012, 4);
  });
});
