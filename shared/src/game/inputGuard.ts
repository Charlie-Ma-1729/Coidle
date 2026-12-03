// 外部輸入的總檢查（HTTP 請求與遊戲指令共用）。
// 規則表大多是一般物件，`TABLE["constructor"]` 查得到東西：會讓金額算成 NaN，甚至改到 Object.prototype。
// 所以任何鍵名或字串值只要撞到原型鏈上的名字就整個拒收；非有限的數字（JSON 的 1e999＝Infinity）也一樣。

const RESERVED = new Set([...Object.getOwnPropertyNames(Object.prototype), "prototype"]);

export function unsafeInput(v: unknown, depth = 0): boolean {
  if (typeof v === "string") return RESERVED.has(v);
  if (typeof v === "number") return !Number.isFinite(v);
  if (v === null || typeof v !== "object") return false;
  if (depth > 8) return true;
  if (Array.isArray(v)) return v.some((x) => unsafeInput(x, depth + 1));
  return Object.keys(v).some((k) => RESERVED.has(k) || unsafeInput((v as Record<string, unknown>)[k], depth + 1));
}
