import { describe, expect, it } from "vitest";
import type { BetType } from "@coidle/shared";
import { methodsFor, sellable } from "./ticket";

const count = (t: BetType, id: string, sel: number[][]) => methodsFor(t).find((m) => m.id === id)!.build(sel).length;

describe("馬券的買法", () => {
  it("點數和現實一致", () => {
    expect(count("win", "normal", [[1, 2, 3]])).toBe(3);
    expect(count("quinella", "axis1-0", [[1], [2, 3, 4]])).toBe(3);
    expect(count("exacta", "multi1", [[1], [2, 3, 4]])).toBe(6);
    expect(count("exacta", "box", [[1, 2, 3]])).toBe(6);
    expect(count("trio", "box", [[1, 2, 3, 4, 5]])).toBe(10);
    expect(count("trio", "axis1-0", [[1], [2, 3, 4, 5]])).toBe(6);
    expect(count("trio", "axis2", [[1], [2], [3, 4, 5]])).toBe(3);
    expect(count("trifecta", "axis1-1", [[1], [2, 3, 4, 5]])).toBe(12);
    expect(count("trifecta", "multi1", [[1], [2, 3, 4, 5]])).toBe(36);
    expect(count("trifecta", "multi2", [[1], [2], [3, 4]])).toBe(12);
    expect(count("trifecta", "formation", [[1, 2], [1, 2, 3], [1, 2, 3, 4]])).toBe(8);
  });

  it("軸重複或還沒選齊就沒有組合", () => {
    expect(count("trio", "axis2", [[1], [1], [3]])).toBe(0);
    expect(count("trifecta", "multi1", [[], [2, 3]])).toBe(0);
    expect(count("exacta", "normal", [[1], []])).toBe(0);
  });

  it("枠連的同枠只有兩匹以上的枠才能買", () => {
    expect(sellable("bracket", [[1, 1], [8, 8], [1, 8]], (w) => (w === 8 ? 2 : 1))).toEqual([[8, 8], [1, 8]]);
  });
});
