// 仿實際球場的場地畫法。座標用轉播畫面的 800×500；地圖與練習場把同一張圖縮放著用。
import { Graphics } from "pixi.js";

/** 本壘、一二三壘、投手丘（守備站位與球路沿用這些點） */
export const BB = { home: [400, 455], first: [500, 375], second: [400, 295], third: [300, 375], mound: [400, 378] } as const;

/** 棒球場：扇形外野、割草紋、警戒區、全壘打牆與標竿、紅土內野、打擊區、投手丘、休息區、牛棚、護網 */
export function ballpark(g: Graphics): Graphics {
  const fence = (inset: number) => {
    g.moveTo(400, 474 - inset).lineTo(78 + inset * 1.4, 218 + inset).quadraticCurveTo(400, -20 + inset * 2.2, 722 - inset * 1.4, 218 + inset).closePath();
    return g;
  };
  g.ellipse(400, 300, 352, 214).fill(0x276b3c); // 界外區
  fence(0).fill(0xb4804f); // 警戒區
  fence(13).fill(0x2f8a4a);
  // 割草紋：以本壘為圓心的扇形色帶
  for (let i = 0; i < 9; i++) {
    const a0 = Math.PI * (1.215 + i * 0.0635);
    const a1 = a0 + Math.PI * 0.032;
    g.moveTo(400, 455).lineTo(400 + Math.cos(a0) * 318, 455 + Math.sin(a0) * 318).lineTo(400 + Math.cos(a1) * 318, 455 + Math.sin(a1) * 318).closePath().fill({ color: 0x3a9a56, alpha: 0.55 });
  }
  // 全壘打牆與標竿
  g.moveTo(78, 218).quadraticCurveTo(400, -20, 722, 218).stroke({ color: 0x14402a, width: 8 });
  g.moveTo(78, 218).quadraticCurveTo(400, -20, 722, 218).stroke({ color: 0xf2e36b, width: 1.5 });
  for (const x of [78, 722]) g.rect(x - 2, 180, 4, 40).fill(0xffd23f);
  // 紅土：二壘後方的大弧、壘間跑道
  g.moveTo(400, 468).lineTo(268, 362).quadraticCurveTo(400, 214, 532, 362).closePath().fill(0xbb8450);
  g.poly([400, 430, 468, 376, 400, 320, 332, 376]).fill(0x2f8a4a);
  g.circle(400, 455, 30).fill(0xbb8450);
  g.circle(...BB.mound, 17).fill(0xc99a63).stroke({ color: 0x9a6a3c, width: 2 });
  g.rect(393, 375, 14, 4).fill(0xffffff); // 投手板
  g.moveTo(332, 376).lineTo(400, 430).stroke({ color: 0xbb8450, width: 8 });
  // 界線、壘包、本壘板、打擊區、打者準備圈
  g.moveTo(400, 455).lineTo(84, 208).moveTo(400, 455).lineTo(716, 208).stroke({ color: 0xffffff, width: 2.5 });
  for (const [x, y] of [BB.first, BB.second, BB.third]) g.poly([x, y - 8, x + 9, y, x, y + 8, x - 9, y]).fill(0xffffff);
  g.poly([394, 452, 406, 452, 406, 457, 400, 463, 394, 457]).fill(0xffffff);
  g.rect(374, 444, 16, 24).rect(410, 444, 16, 24).stroke({ color: 0xffffff, width: 1.5 });
  g.circle(322, 462, 9).circle(478, 462, 9).stroke({ color: 0xffffff, width: 1.5, alpha: 0.7 });
  // 護網、休息區、牛棚
  g.moveTo(330, 482).quadraticCurveTo(400, 504, 470, 482).stroke({ color: 0xaab7c4, width: 4 });
  for (const [x, turn] of [[190, 1], [610, -1]] as const) {
    g.poly([x - 62, 424 - turn * 22, x + 62, 424 + turn * 22, x + 58, 446 + turn * 22, x - 66, 446 - turn * 22]).fill(0x20344f).stroke({ color: 0x8fa3bb, width: 2 });
    for (let i = 0; i < 6; i++) g.circle(x - 45 + i * 18, 433 + turn * (i - 2.5) * 6, 3.5).fill(0xf2c9a0);
  }
  for (const x of [118, 640]) {
    g.roundRect(x, 300, 42, 74, 6).fill(0xbb8450);
    g.rect(x + 10, 310, 6, 6).rect(x + 26, 310, 6, 6).rect(x + 10, 356, 6, 6).rect(x + 26, 356, 6, 6).fill(0xffffff);
  }
  return g;
}

/**
 * 圓弧（不用 Graphics.arc）：moveTo 接 arc 會把起點記兩次，長度 0 的線段在部分手機 GPU 上
 * 會算出無效座標，畫面上就是一條從左上角拉過來的斜線。
 */
function arcPath(g: Graphics, cx: number, cy: number, r: number, from: number, to: number): Graphics {
  const n = 16;
  g.moveTo(cx + Math.cos(from) * r, cy + Math.sin(from) * r);
  for (let i = 1; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    g.lineTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r);
  }
  return g;
}

export const SC = { x: 80, y: 110, w: 640, h: 354 } as const;

/** 足球場：割草紋、禁區、小禁區、罰球點與弧、角球弧、球門與網、廣告看板、替補席 */
export function pitch(g: Graphics): Graphics {
  const line = { color: 0xffffff, width: 2, alpha: 0.9 };
  g.roundRect(56, 100, 688, 374, 6).fill(0x2a6e3f);
  for (let i = 0; i < 12; i++) g.rect(80 + i * (640 / 12), 110, 640 / 12 + 0.5, 354).fill(i % 2 ? 0x2f8547 : 0x39975a);
  g.rect(80, 110, 640, 354).stroke(line);
  g.moveTo(400, 110).lineTo(400, 464).stroke(line);
  g.circle(400, 287, 49).stroke(line);
  g.circle(400, 287, 3.5).fill(0xffffff);
  for (const [edge, dir] of [[80, 1], [720, -1]] as const) {
    g.rect(Math.min(edge, edge + dir * 101), 182, 101, 210).stroke(line); // 禁區
    g.rect(Math.min(edge, edge + dir * 34), 239, 34, 96).stroke(line); // 小禁區
    g.circle(edge + dir * 67, 287, 3).fill(0xffffff);
    const a = dir === 1 ? [-0.93, 0.93] : [Math.PI - 0.93, Math.PI + 0.93];
    arcPath(g, edge + dir * 67, 287, 56, a[0]!, a[1]!).stroke(line);
    // 球門與球網
    const gx = dir === 1 ? 60 : 720;
    g.rect(gx, 254, 20, 66).fill({ color: 0xffffff, alpha: 0.12 }).stroke(line);
    for (let k = 1; k < 4; k++) g.moveTo(gx + k * 5, 254).lineTo(gx + k * 5, 320).stroke({ color: 0xffffff, width: 0.6, alpha: 0.5 });
    for (let k = 1; k < 9; k++) g.moveTo(gx, 254 + k * 7.3).lineTo(gx + 20, 254 + k * 7.3).stroke({ color: 0xffffff, width: 0.6, alpha: 0.5 });
  }
  for (const [x, y, from] of [[80, 110, 0], [720, 110, Math.PI / 2], [720, 464, Math.PI], [80, 464, Math.PI * 1.5]] as const) {
    arcPath(g, x, y, 9, from, from + Math.PI / 2).stroke(line);
    g.rect(x - 1, y - 12, 2, 12).fill(0xffffff).poly([x + 1, y - 12, x + 10, y - 9, x + 1, y - 6]).fill(0xffd23f);
  }
  // 廣告看板與兩邊替補席
  const ads = [0x2b6fd6, 0xd6443c, 0xf2b233, 0x6b4fc0, 0x1f9d8a];
  for (let i = 0; i < 12; i++) g.rect(86 + i * 52, 101, 48, 6).fill(ads[i % ads.length]!);
  for (const x of [262, 458]) {
    g.roundRect(x, 468, 80, 16, 4).fill(0x20344f).stroke({ color: 0x8fa3bb, width: 1.5 });
    for (let i = 0; i < 5; i++) g.circle(x + 12 + i * 14, 476, 3.5).fill(0xf2c9a0);
  }
  return g;
}

/** 燈塔：levels 越高燈越多 */
export function lightTower(g: Graphics, x: number, y: number, h: number, lamps: number): void {
  g.rect(x - 2, y, 4, h).fill(0x9aa6b2);
  g.roundRect(x - 13, y - 14, 26, 16, 3).fill(0x46525f);
  for (let i = 0; i < 6; i++) g.circle(x - 8 + (i % 3) * 8, y - 10 + Math.floor(i / 3) * 7, 2.6).fill(i < lamps * 2 ? 0xfff6b0 : 0x7d8896);
}
