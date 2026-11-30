/**
 * Pixi Application 的生命週期管理（全站共用）。
 *
 * 為什麼：Pixi v8 的批次物件池是全域共用的。銷毀任何一個 Application，同一頁還活著的其他 Application
 * 下一格可能丟 `Cannot read properties of null (reading 'clear')`，整個畫面黑屏（曾經的「切到地下停車場
 * 再切回來黑屏」）。所以規則是：**只要頁面上還有別的 Application，就不准 destroy 任何一個**。
 *
 * 用法：
 * - 建好 Application（`await app.init(...)`）之前先 `lifeBegin()`，建好或放棄時用 `lifeEnd(app)` 收尾。
 *   最簡單：用 `makeApp(opts)` 取得已登記的 Application。
 * - 離開場景一律呼叫 `retireApp(app, opts)`，不要自己 `app.destroy()`。
 *   - 沒有別的 Application 在活：直接銷毀（連同之前封存的一起）。
 *   - 還有別的在活：先「封存」——停 ticker、移出 DOM、不再追著容器縮放，**不銷毀**；等頁面上最後一個
 *     Application 也退場時才一起銷毀。封存的 Application 不會再渲染，所以不會踩到共用池。
 * - 新場景優先考慮「畫在既有場景裡」（見 docs/facilities.md：StageScene.setFacility）；必須獨立畫布時才用這裡。
 */

/** 只用到這幾個成員，方便測試時用假物件 */
export interface LifeApp {
  ticker: { stop(): void };
  canvas: HTMLCanvasElement;
  resizeTo: unknown;
  destroy(rendererDestroyOptions?: unknown, options?: unknown): void;
}

export type DestroyArgs = [rendererDestroyOptions?: unknown, options?: unknown];

const live = new Set<LifeApp>();
let pending = 0;
const parked = new Map<LifeApp, DestroyArgs>();

/** 準備建立一個 Application（`init` 是非同步的，期間也算「還有別人在活」） */
export function lifeBegin(): void {
  pending++;
}

/** 建立完成（成功傳 app，放棄傳 null） */
export function lifeEnd(app: LifeApp | null): void {
  pending = Math.max(0, pending - 1);
  if (app) live.add(app);
  else sweep();
}

function park(app: LifeApp, args: DestroyArgs): void {
  try {
    app.ticker.stop();
    app.resizeTo = null;
    app.canvas.remove();
  } catch {
    /* 已經壞掉的就算了，反正不會再渲染 */
  }
  parked.set(app, args);
}

function sweep(): void {
  if (live.size > 0 || pending > 0) return;
  for (const [app, args] of parked) {
    try {
      app.destroy(...args);
    } catch {
      /* 同上 */
    }
  }
  parked.clear();
}

/** 離開場景時呼叫：取代直接 `app.destroy(...)` */
export function retireApp(app: LifeApp, ...args: DestroyArgs): void {
  live.delete(app);
  park(app, args);
  sweep();
}

/** 目前登記中的數量（測試與除錯用） */
export function lifeStats(): { live: number; pending: number; parked: number } {
  return { live: live.size, pending, parked: parked.size };
}

/** 測試用：清空全部狀態 */
export function lifeReset(): void {
  live.clear();
  parked.clear();
  pending = 0;
}
