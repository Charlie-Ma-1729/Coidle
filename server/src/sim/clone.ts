// 商場狀態的複製與存檔序列化。
// 歷史日報（reports）寫出來之後就不再修改、只會在尾端新增與從頭刪除，又佔了狀態的大部分：
// 複製時共用同一批日報物件、序列化時每份只算一次。要改日報內容的話，必須換成新物件，不能原地改。
import type { MallState } from "@coidle/shared";

export function cloneState(s: MallState): MallState {
  if (!s.reports) return structuredClone(s);
  const out = structuredClone({ ...s, reports: null }) as unknown as MallState;
  out.reports = s.reports.slice();
  return out;
}

const cached = new WeakMap<object, string>();
const MARK = "__coidle_reports__";
const reportJson = (r: object): string => {
  let json = cached.get(r);
  if (json === undefined) cached.set(r, (json = JSON.stringify(r)));
  return json;
};

/** 結果和 JSON.stringify(s) 一字不差 */
export function serializeState(s: MallState): string {
  if (!s.reports) return JSON.stringify(s);
  const list = `[${s.reports.map(reportJson).join(",")}]`;
  return JSON.stringify({ ...s, reports: MARK }).replace(`"reports":"${MARK}"`, () => `"reports":${list}`);
}
