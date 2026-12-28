// 職業運動場景共用的小人與文字。
import { Container, Graphics, Text } from "pixi.js";

export const OURS = 0xff5c8a;
export const THEIRS = 0x4ac6ff;

export const text = (s: string, size = 18, fill = 0xffffff, bold = true) => new Text({ text: s, style: { fontSize: size, fill, fontWeight: bold ? "700" : "400", fontFamily: "system-ui, 'Noto Sans TC', sans-serif" } });

export function man(color: number, scale = 1): Container {
  const c = new Container();
  const g = new Graphics();
  g.ellipse(0, 9, 8, 3).fill({ color: 0x000000, alpha: 0.3 });
  g.rect(-4, 3, 3, 7).fill(0x222233);
  g.rect(1, 3, 3, 7).fill(0x222233);
  g.roundRect(-6, -7, 12, 11, 3).fill(color);
  g.circle(0, -11, 5).fill(0xf2c9a0);
  g.rect(-5, -17, 10, 4).fill(color);
  c.addChild(g);
  c.scale.set(scale);
  return c;
}
