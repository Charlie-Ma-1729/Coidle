// 特許大廳的動態場景：市役所的受付窗口。點窗口切換下面的內容。
import { useEffect, useRef } from "preact/hooks";
import { Application, Container, Graphics, Text } from "pixi.js";
import { drawFigure } from "../../stage/riot";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";

export type Counter = "goods" | "cases" | "commissions" | "finance";

export interface HallState {
  selected: string;
  /** 電光板上的字 */
  board: string;
  /** 各窗口排隊的人數（依可辦的件數） */
  queue: Record<Counter, number>;
  bondsOpen: boolean;
}

const W = 360;
const H = 132;
const COUNTERS: { id: Counter; sign: string; color: number }[] = [
  { id: "goods", sign: "特許商品", color: 0xb23a48 },
  { id: "cases", sign: "公募・標案", color: 0x2f7d5b },
  { id: "commissions", sign: "政府委託", color: 0x2f62b0 },
  { id: "finance", sign: "政策・公債", color: 0xb7861c },
];
const SHIRTS = [0xd9534f, 0x4f8fe3, 0x52b788, 0xf0a030, 0x8a5ff0, 0xe05fa2, 0x3a8fb0, 0x6b6f80];
const slotX = (i: number): number => 46 + i * 89;

export function HallScene({ hall, onPick }: { hall: HallState; onPick: (id: Counter) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const data = useRef(hall);
  data.current = hall;

  useEffect(() => {
    let app: Application | null = null;
    let gone = false;
    const el = host.current!;
    lifeBegin();
    const a = new Application();
    void a.init({ resizeTo: el, antialias: false, autoDensity: true, resolution: Math.min(2, window.devicePixelRatio || 1), background: 0x171326 }).then(
      () => {
        if (gone) {
          lifeEnd(a);
          retireApp(a, true, { children: true });
          return;
        }
        lifeEnd(a);
        app = a;
        el.appendChild(a.canvas);
        const root = new Container();
        const back = new Graphics();
        const front = new Graphics();
        const style = { fontFamily: "sans-serif", fontWeight: "bold" as const, fill: 0xffffff };
        const signs = COUNTERS.map((c, i) => {
          const t = new Text({ text: c.sign, style: { ...style, fontSize: 9 }, resolution: 6 });
          t.anchor.set(0.5);
          t.position.set(slotX(i), 46);
          return t;
        });
        const board = new Text({ text: "", style: { ...style, fontSize: 8, fill: 0xffb347 }, resolution: 6 });
        board.anchor.set(0.5);
        board.position.set(W / 2, 15);
        root.addChild(back, front, ...signs, board);
        a.stage.addChild(root);
        drawRoom(back);
        let time = 0;
        a.ticker.add((tick) => {
          time += tick.deltaMS / 1000;
          const k = Math.min(a.screen.width / W, a.screen.height / H);
          root.scale.set(k);
          root.position.set((a.screen.width - W * k) / 2, (a.screen.height - H * k) / 2);
          board.text = data.current.board;
          drawPeople(front, data.current, time);
        });
      },
      () => lifeEnd(null),
    );
    return () => {
      gone = true;
      if (app) retireApp(app, true, { children: true });
    };
  }, []);

  return (
    <div class="gh-scene">
      <div class="gh-canvas" ref={host} />
      <div class="gh-hits">
        {COUNTERS.map((c) => (
          <button type="button" key={c.id} aria-label={c.sign} aria-pressed={hall.selected === c.id} onClick={() => onPick(c.id)} />
        ))}
      </div>
    </div>
  );
}

function drawRoom(g: Graphics): void {
  // 牆、腰板、地磚
  g.rect(0, 0, W, 84).fill(0xe9dcc0);
  g.rect(0, 62, W, 22).fill(0x9c7248);
  for (let x = 0; x < W; x += 18) g.rect(x, 62, 1, 22).fill(0x84603c);
  g.rect(0, 60, W, 3).fill(0x6d4c2f);
  for (let y = 84, row = 0; y < H; y += 12, row++) for (let x = 0, col = 0; x < W; x += 20, col++) g.rect(x, y, 20, 12).fill((row + col) % 2 ? 0xc9c4b8 : 0xd8d3c6);
  // 電光板
  g.roundRect(W / 2 - 92, 6, 184, 18, 2).fill(0x14101c).stroke({ width: 1.5, color: 0x6d4c2f });
  // 時鐘與窗
  for (const x of [34, W - 34]) {
    g.rect(x - 22, 6, 44, 22).fill(0x8fc9ee).stroke({ width: 2, color: 0x6d4c2f });
    g.rect(x - 1, 6, 2, 22).fill(0x6d4c2f);
    g.rect(x - 22, 22, 44, 6).fill(0x7aa86a);
  }
  // 盆栽
  for (const x of [90, 179, 268]) {
    g.rect(x - 4, 70, 8, 10).fill(0x8a4b32);
    g.circle(x, 66, 6).fill(0x3f8f4f);
    g.circle(x - 3, 62, 4).fill(0x4fa862);
  }
}

function drawPeople(g: Graphics, hall: HallState, t: number): void {
  g.clear();
  COUNTERS.forEach((c, i) => {
    const x = slotX(i);
    const closed = c.id === "finance" && !hall.bondsOpen && hall.queue.finance === 0;
    // 窗口框與暖簾
    g.rect(x - 30, 39, 60, 14).fill(c.color);
    for (let n = 0; n < 5; n++) g.rect(x - 30 + n * 12, 53, 11, 5 + Math.round(Math.sin(t * 2 + n + i))).fill(c.color);
    // 承辦人員在櫃台後面
    drawFigure(g, x, 80 + (Math.sin(t * 1.6 + i * 2) > 0.7 ? -1 : 0), { shirt: 0x35405c, pants: 0x20202c, hair: i % 2 ? 0x4a2f1d : 0x1d1a22, head: "hair" }, "stand", t);
    g.rect(x - 32, 72, 64, 14).fill(0x7a5434);
    g.rect(x - 34, 70, 68, 4).fill(0xc59a6a);
    g.rect(x + 12, 63, 10, 7).fill(0x2b2f3d);
    g.rect(x + 13, 64, 8, 5).fill(0x7fe0ff);
    g.rect(x - 22, 68, 9, 3).fill(0xf7f3e8);
    if (closed) {
      g.rect(x - 14, 74, 28, 8).fill(0xf7f3e8);
      g.rect(x - 10, 77, 20, 2).fill(0x8a2b2b);
    }
    // 排隊的人
    const n = Math.min(4, hall.queue[c.id]);
    for (let p = 0; p < n; p++) {
      const bob = Math.sin(t * 2.4 + p * 1.9 + i) > 0.8 ? -1 : 0;
      drawFigure(g, x + (p % 2 ? 7 : -5), 99 + p * 9 + bob, { shirt: SHIRTS[(i * 3 + p) % SHIRTS.length]!, pants: 0x2b2b38, hair: p % 2 ? 0x2a2018 : 0x6a4428, head: "hair" }, "stand", t);
    }
    if (hall.selected === c.id) {
      const y = 31 + Math.sin(t * 5) * 1.5;
      g.poly([x - 5, y, x + 5, y, x, y + 6]).fill(0xffd45a).stroke({ width: 1, color: 0x5a4420 });
      g.rect(x - 34, 36, 68, 52).stroke({ width: 1.5, color: 0xffd45a });
    }
  });
  // 走來走去的洽公民眾
  for (let w = 0; w < 3; w++) {
    const speed = 16 + w * 5;
    const span = W + 40;
    const x = ((t * speed + w * 137) % span) - 20;
    const face = w === 1 ? -1 : 1;
    drawFigure(g, face === 1 ? x : W - x, 122 + w * 3, { shirt: SHIRTS[(w * 5 + 2) % SHIRTS.length]!, pants: 0x3a3a4a, hair: 0x2a2018, head: "hair" }, "walk", t, face);
  }
}
