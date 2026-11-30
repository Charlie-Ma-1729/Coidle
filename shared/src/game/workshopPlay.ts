// 種子雜湊小工具。工坊的手藝小遊戲已在 2026-11-30 移除（改成題目＋特性條，見 docs/workshop-play.md）；
// 這裡只留給科技研究（techPlay／sim/tech）產生每個專案的種子用。

function mix(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** 新的種子（用不同於引擎亂數的鹽，不會洩漏引擎的亂數流） */
export function nextPlaySeed(prev: number, salt: number): number {
  return mix(prev >>> 0, salt >>> 0);
}
