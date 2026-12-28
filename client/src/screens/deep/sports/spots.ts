// 球場與球團事務所兩張入口地圖的建築位置（邏輯座標 800×500），Pixi 畫面與可點的熱區共用。
export type Rect = [x: number, y: number, w: number, h: number];
export interface Spot {
  id: string;
  name: string;
  icon: string;
  rect: Rect;
}

export const PARK_SPOTS: Spot[] = [
  { id: "stadium", name: "球場", icon: "🏟️", rect: [215, 110, 370, 260] },
  { id: "screen", name: "大螢幕・燈光", icon: "📺", rect: [320, 14, 160, 76] },
  { id: "stalls", name: "攤商街", icon: "🍱", rect: [16, 96, 175, 200] },
  { id: "goods", name: "周邊商店", icon: "🧢", rect: [16, 316, 175, 108] },
  { id: "office", name: "營運辦公室", icon: "🏢", rect: [610, 96, 175, 160] },
  { id: "finance", name: "收支看板", icon: "💴", rect: [610, 280, 175, 110] },
];

export const teamSpots = (sport: "baseball" | "soccer"): Spot[] => [
  { id: "roster", name: "練習場（球員名單）", icon: "👥", rect: [16, 70, 340, 330] },
  { id: "manager", name: "監督室", icon: "🧢", rect: [380, 70, 190, 130] },
  { id: "medical", name: "防護室", icon: "➕", rect: [594, 70, 190, 130] },
  { id: "scout", name: sport === "baseball" ? "球探室・選秀" : "球探室", icon: "🔭", rect: [380, 224, 190, 130] },
  { id: "market", name: "簽約室（補強）", icon: "📝", rect: [594, 224, 190, 130] },
  { id: "youth", name: sport === "baseball" ? "宿舍・育成" : "青訓學院", icon: "🏠", rect: [380, 378, 404, 108] },
];
