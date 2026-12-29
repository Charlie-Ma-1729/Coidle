import { describe, expect, it } from "vitest";
import { Graphics } from "pixi.js";
import { ballpark, pitch } from "./fields";

type Ins = { data: { path?: { shapePath: { shapePrimitives: { shape: { points?: number[] } }[] } } } };

/** 連續兩點重疊（長度 0 的線段）的數量：部分手機 GPU 會把它畫成一條長斜線 */
function zeroSegments(g: Graphics): number {
  let n = 0;
  for (const ins of (g.context as unknown as { instructions: Ins[] }).instructions)
    for (const p of ins.data.path?.shapePath.shapePrimitives ?? []) {
      const pts = p.shape.points ?? [];
      for (let i = 2; i < pts.length; i += 2) if (Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!) < 1e-3) n++;
    }
  return n;
}

describe("球場畫法", () => {
  it("足球場與棒球場沒有長度 0 的線段", () => {
    expect(zeroSegments(pitch(new Graphics()))).toBe(0);
    const g = new Graphics();
    ballpark(g);
    expect(zeroSegments(g)).toBe(0);
  });
});
