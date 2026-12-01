// 階段 7.5i：目前商場所在車站的站型（B1 連通道外觀用）。獨立小模組，讓 useStage 不必載入 Pixi 背景繪製。
let look: string | undefined;
/** 設定目前商場的站型（沒有位置＝預設外觀） */
export function setStationLook(type: string | undefined): void {
  look = type;
}
export const getStationLook = (): string | undefined => look;
