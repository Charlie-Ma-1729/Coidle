// 美食層的像素場景：十個櫃位排兩列，開了的店有招牌和熱氣，客人依入場人數在走道上走。
import { useEffect, useRef } from "preact/hooks";
import { Application, Container, Graphics, Text } from "pixi.js";
import { CATEGORY_BY_ID, FOOD_SLOTS, type KeibaShop } from "@coidle/shared";
import { lifeBegin, lifeEnd, retireApp } from "../../../ui/pixiLife";

const W = 320;
const H = 150;
const AWNING = [0xd9534f, 0x4f8fe3, 0xf0a040, 0x2fa36b, 0x9a6ad0, 0xe06a9a];
const hash = (s: string): number => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

interface Input {
  shops: KeibaShop[];
  selected: number;
  crowd: number;
}

export function FoodFloorView(props: Input) {
  const host = useRef<HTMLDivElement>(null);
  const data = useRef<Input>(props);
  data.current = props;

  useEffect(() => {
    const el = host.current!;
    let app: Application | null = null;
    let gone = false;
    lifeBegin();
    const a = new Application();
    void a.init({ resizeTo: el, antialias: false, autoDensity: true, resolution: Math.min(2, window.devicePixelRatio || 1), background: 0x2a2436 }).then(
      () => {
        lifeEnd(a);
        if (gone) return retireApp(a, true, { children: true });
        app = a;
        el.appendChild(a.canvas);
        const root = new Container();
        const floor = new Graphics();
        const people = new Graphics();
        const labels = Array.from({ length: FOOD_SLOTS }, () => new Text({ text: "", style: { fontFamily: "sans-serif", fontSize: 8, fill: 0xffffff } }));
        root.addChild(floor, people, ...labels);
        a.stage.addChild(root);
        let t = 0;
        a.ticker.add((tick) => {
          t += tick.deltaMS / 1000;
          const { shops, selected, crowd } = data.current;
          const k = Math.min(a.screen.width / W, a.screen.height / H);
          root.scale.set(k);
          root.position.set((a.screen.width - W * k) / 2, (a.screen.height - H * k) / 2);
          floor.clear().rect(0, 0, W, H).fill(0x8a8f9e);
          for (let x = 0; x < W; x += 16) floor.rect(x, 0, 1, H).fill(0x7f8492);
          for (let i = 0; i < FOOD_SLOTS; i++) {
            const x = 4 + (i % 5) * 63;
            const y = i < 5 ? 4 : 100;
            const shop = shops.find((s) => s.slot === i);
            floor.rect(x, y, 58, 46).fill(shop ? 0x4a3428 : 0x6a6f7a);
            if (i === selected) floor.rect(x - 1, y - 1, 60, 48).stroke({ width: 2, color: 0xffd23f });
            const label = labels[i]!;
            label.text = shop ? `${CATEGORY_BY_ID[shop.category]?.name ?? ""} ${"★".repeat(shop.level)}` : `${i + 1} 空櫃`;
            label.position.set(x + 3, y + 1);
            if (!shop) continue;
            const c = AWNING[hash(shop.category) % AWNING.length]!;
            for (let s = 0; s < 6; s++) floor.rect(x + 2 + s * 9, y + 11, 9, 6).fill(s % 2 ? 0xf2efe6 : c);
            floor.rect(x + 4, y + 30, 50, 12).fill(0x9a5a34);
            floor.rect(x + 25, y + 21, 8, 9).fill(0xf0c8a0).rect(x + 24, y + 19, 10, 3).fill(0xffffff);
            for (let s = 0; s < shop.level; s++) {
              const up = (t * 8 + s * 5 + i * 3) % 12;
              floor.rect(x + 10 + s * 14, y + 28 - up, 2, 2).fill({ color: 0xffffff, alpha: 0.6 * (1 - up / 12) });
            }
          }
          people.clear();
          const n = shops.length ? Math.min(40, 6 + Math.round(crowd / 1500)) : 4;
          for (let i = 0; i < n; i++) {
            const dir = i % 2 ? 1 : -1;
            const x = (((i * 47 + t * (10 + (i % 5) * 3) * dir) % (W + 20)) + W + 20) % (W + 20) - 10;
            const y = 58 + ((i * 13) % 34);
            people.rect(x, y, 5, 8).fill(AWNING[i % AWNING.length]!).rect(x, y - 5, 5, 5).fill(0xf0c8a0);
            const step = Math.sin(t * 9 + i) > 0 ? 1 : 0;
            people.rect(x + step, y + 8, 1, 3).fill(0x2a2a34).rect(x + 4 - step, y + 8, 1, 3).fill(0x2a2a34);
          }
        });
      },
      () => lifeEnd(null),
    );
    return () => {
      gone = true;
      if (app) retireApp(app, true, { children: true });
    };
  }, []);

  return <div class="kv-floor" ref={host} aria-label="賽馬場美食層：櫃位與客人" />;
}
