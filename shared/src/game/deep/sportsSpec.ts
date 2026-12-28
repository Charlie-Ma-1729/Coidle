// 職業運動事業（棒球、足球）的規格。球隊、聯賽、收支在 game/sports（伺服器共用的聯賽世界）；事業是經營入口與錢包。
import type { VentureSpec } from "../ventureKit";

const spec = (kind: "baseball" | "soccer", name: string, icon: string, blurb: string, cost: number): VentureSpec => ({
  kind,
  name,
  icon,
  blurb,
  cost,
  minLevel: 7,
  unique: true,
  assets: [],
  prices: [],
  lines: [{ id: "club", name: "球隊" }],
  metrics: [],
  eventPct: 0,
  events: [],
  activeLines: () => [],
  day: (_v, c) => ({ day: c.day, revenue: 0, cost: 0, m: {} }),
  season: () => "",
  tips: ["每個集團每項運動只能有一支球隊。"],
});

export const BASEBALL_SPEC = spec("baseball", "職業棒球隊", "⚾", "收購一支球團，照日本職棒的制度經營：選秀、合約、球場、日本一決定戰。", 8_000_000);
export const SOCCER_SPEC = spec("soccer", "職業足球俱樂部", "⚽", "新設俱樂部，從全國聯賽一路升上甲級：移籍、青訓、俱樂部執照。", 2_000_000);
