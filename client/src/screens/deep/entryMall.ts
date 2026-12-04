// 事業場景共用：遠景的商場大樓，每間進駐的店是一個金色招牌櫥窗（虧損的閃紅），櫥窗裡有店員走動。
import type { Graphics } from "pixi.js";

const CLOTH = [0x6a7fb5, 0xe0b36a, 0xd9778a, 0x78b887, 0xb99be0];

/** stores：每間進駐店一個（true＝沒虧損）。bottom＝大樓底部的 y */
export function drawEntryMall(g: Graphics, stores: boolean[] | undefined, o: { x: number; bottom: number; night: boolean; t: number }): void {
  if (!stores?.length) return;
  const rows = Math.ceil(Math.min(8, stores.length) / 2);
  const h = 22 + rows * 10;
  const top = o.bottom - h;
  g.rect(o.x, top, 46, h).fill(o.night ? 0x1f2942 : 0xc9d6e6);
  g.rect(o.x - 1, top - 3, 48, 4).fill(o.night ? 0x3a4666 : 0x7c8ca6);
  // 一樓入口
  g.rect(o.x + 17, o.bottom - 13, 12, 13).fill(o.night ? 0xffd78a : 0x6d86a8);
  g.rect(o.x + 22, o.bottom - 13, 2, 13).fill(0x3a4666);
  stores.slice(0, 8).forEach((ok, i) => {
    const sx = o.x + 3 + (i % 2) * 22;
    const sy = top + 4 + Math.floor(i / 2) * 10;
    g.rect(sx, sy, 18, 3).fill(ok || Math.floor(o.t * 2) % 2 === 0 ? 0xf2c94c : 0xff4b4b);
    g.rect(sx, sy + 3, 18, 5).fill(o.night ? 0xffd78a : 0xfff4d0);
    const walk = (o.t * 4 + i * 5) % 14;
    g.rect(sx + 2 + walk, sy + 4, 2, 4).fill(CLOTH[i % CLOTH.length]!);
  });
}
