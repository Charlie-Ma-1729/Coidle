// 設施地圖的 Pixi Application 只建一次、離開樓層時「停靠」不銷毀（見 facilityscene.ts）。
// 這個小檔不 import Pixi，讓主場景（useStage）能在自己銷毀時一併收掉停靠中的那個，又不用把設施地圖的程式碼拉進來。
let disposer: (() => void) | null = null;

export function setFacilityDisposer(fn: (() => void) | null): void {
  disposer = fn;
}

/** 主場景銷毀時呼叫：把停靠中的設施 Application 一起銷毀（下次進設施樓層會重建） */
export function disposeFacilityApp(): void {
  const fn = disposer;
  disposer = null;
  fn?.();
}
