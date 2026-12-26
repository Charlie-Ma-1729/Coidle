// 各事業場景的鏡頭位置（邏輯座標）。有格位的場景依實際蓋了什麼決定範圍。
import { cam, type Cam } from "../../ui/camera";
import { districtSpans, SLOT_W, slotX } from "./EstateStage.sim";
import { layoutOf as financeLayout } from "./FinanceStage.sim";
import { layoutOf as foodLayout } from "./FoodStage.sim";
import { layoutOf as pharmaLayout } from "./PharmaStage.sim";
import { layoutOf as techLayout } from "./TechStage.sim";
import type { StageInput as EstateInput } from "./EstateStage.sim";
import type { StageInput as FinanceInput } from "./FinanceStage.sim";
import type { StageInput as FoodInput } from "./FoodStage.sim";
import type { StageInput as PharmaInput } from "./PharmaStage.sim";
import type { StageInput as TechInput } from "./TechStage.sim";

/** 一組格位的範圍（左右各留一點邊）；沒有這種格位回 null */
function span(id: string, label: string, slots: { x: number; w: number }[], y: number, h: number, offset = 0): Cam | null {
  if (slots.length === 0) return null;
  const from = Math.min(...slots.map((s) => s.x)) + offset;
  const to = Math.max(...slots.map((s) => s.x + s.w)) + offset;
  const w = Math.max(90, to - from + 12);
  return cam(id, label, (from + to) / 2 - w / 2, y, w, h);
}
const some = (list: (Cam | null)[]): Cam[] => list.filter((c): c is Cam => !!c);

export const talentCams = (): Cam[] => [cam("practice", "練習室", 0, 34, 122, 92), cam("stage", "舞台", 122, 20, 126, 100), cam("studio", "錄音室", 244, 40, 116, 82), cam("lounge", "休息室", 0, 116, 160, 54)];

export function foodCams(inp: FoodInput): Cam[] {
  const slots = foodLayout(inp).slots;
  return some([
    span("plant", "工廠", slots.filter((s) => s.kind === "plant"), 50, 100),
    cam("store", "研發與通路", 120, 50, 120, 100),
    span("shelf", "超市櫃位", slots.filter((s) => s.kind === "shelf"), 50, 100),
  ]);
}

export function pharmaCams(inp: PharmaInput): Cam[] {
  const slots = pharmaLayout(inp).slots;
  const of = (kind: string) => slots.filter((s) => s.kind === kind);
  return some([span("store", "藥妝店", of("store"), 60, 90), span("clinic", "診所", of("clinic"), 60, 90), span("back", "配送與研究", [...of("depot"), ...of("lab")], 60, 90)]);
}

export function techCams(inp: TechInput): Cam[] {
  const slots = techLayout(inp).slots;
  const of = (kind: string) => slots.filter((s) => s.kind === kind);
  return some([span("fc", "物流中心", of("fc"), 60, 90), span("locker", "取貨櫃", of("locker"), 60, 90), span("hub", "支付中心", of("hub"), 60, 90)]);
}

export function financeCams(inp: FinanceInput): Cam[] {
  return some([cam("hq", "總行金庫", 0, 40, 128, 100), span("branch", "分行", financeLayout(inp).slots, 60, 90)]);
}

export function estateCams(inp: EstateInput): Cam[] {
  const names = { front: "站前", town: "住宅街", suburb: "郊外" } as const;
  return districtSpans(inp.lots).map((d, i) => {
    const from = slotX(d.from);
    const w = Math.max(100, (d.to - d.from) * SLOT_W + 12);
    return cam(`${d.district}${i}`, names[d.district], from + ((d.to - d.from) * SLOT_W) / 2 - w / 2, 40, w, 110);
  });
}

export const railCams = (): Cam[] => [cam("west", "起點端", 0, 60, 150, 90), cam("mid", "中段", 105, 60, 150, 90), cam("east", "終點端", 210, 60, 150, 90)];

export const hotelCams = (): Cam[] => [cam("house", "整棟旅館", 12, 90, 250, 120), cam("lobby", "大廳櫃台", 18, 140, 110, 62), cam("bath", "廚房浴場", 116, 140, 140, 62), cam("pool", "庭園泳池", 250, 130, 110, 70)];

export const logisticsCams = (W: number, H: number): Cam[] => [cam("dock", "裝卸碼頭", 0, H * 0.35, W * 0.55, H * 0.5), cam("road", "出車道路", W * 0.45, H * 0.45, W * 0.55, H * 0.5), cam("inside", "倉庫內部", W * 0.1, H * 0.15, W * 0.55, H * 0.45)];

export const thirds = (W: number, H: number, names: [string, string, string]): Cam[] => names.map((n, i) => cam(`c${i}`, n, (W / 3) * i - (i ? 8 : 0), H * 0.15, W / 3 + 8, H * 0.8));
