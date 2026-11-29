// 調度室場景的幾何常數與車型外觀尺寸（純資料，不依賴 Pixi，場景與純模型共用）。

export const STAGE_W = 400;
export const STAGE_H = 225;
/** 道路（車開的線）、碼頭前（倒車卸貨）、碼頭平台的 y（車底） */
export const ROAD_Y = 200;
export const DOCK_Y = 176;
export const PLATFORM_Y = 160;
/** 碼頭的四個門（中心 x） */
export const BAYS = [108, 162, 216, 270];
export const BAY_W = 40;
export const DOOR_TOP = 100;

export interface TruckStyle {
  w: number;
  h: number;
  cab: number;
  box: number;
  stripe: number;
  boxLen: number;
  cabLen: number;
  /** 車廂高度（離底） */
  boxH: number;
  wheels: number[];
  fridge?: boolean;
  trailer?: boolean;
  open?: boolean;
}

export const TRUCK_STYLE: Record<string, TruckStyle> = {
  ebike: { w: 20, h: 16, cab: 0x4fa86a, box: 0xe9e4d4, stripe: 0x4fa86a, boxLen: 11, cabLen: 8, boxH: 9, wheels: [4, 16] },
  van: { w: 32, h: 20, cab: 0xf2c14e, box: 0xf2c14e, stripe: 0x9a6a14, boxLen: 19, cabLen: 12, boxH: 13, wheels: [8, 25] },
  t2: { w: 44, h: 24, cab: 0xe8985e, box: 0xf0ebdd, stripe: 0xe8985e, boxLen: 30, cabLen: 13, boxH: 16, wheels: [9, 36] },
  trucks: { w: 52, h: 27, cab: 0x4f7fc4, box: 0xe4e8f0, stripe: 0x4f7fc4, boxLen: 36, cabLen: 15, boxH: 19, wheels: [10, 42] },
  reefer: { w: 58, h: 29, cab: 0x2b8fb0, box: 0xf4fafc, stripe: 0x39b8e0, boxLen: 42, cabLen: 15, boxH: 21, wheels: [10, 47], fridge: true },
  t10: { w: 64, h: 31, cab: 0x7a52c4, box: 0xd7dae4, stripe: 0x7a52c4, boxLen: 47, cabLen: 16, boxH: 23, wheels: [11, 20, 53] },
  trailer: { w: 92, h: 31, cab: 0xc4443f, box: 0xeceff6, stripe: 0xc4443f, boxLen: 69, cabLen: 20, boxH: 23, wheels: [10, 22, 66, 78, 86], trailer: true },
};

