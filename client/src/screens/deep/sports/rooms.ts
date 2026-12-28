// 內容少的房間畫成室內場景：等級看得出變化、有人在走動。邏輯座標 800×360。
import { Container, Graphics } from "pixi.js";
import type { SportsMyClub } from "@coidle/shared";
import { man, OURS, text } from "./draw";

export const ROOM_H = 360;
export type RoomId = "stadium" | "screen" | "goods" | "office" | "finance" | "medical" | "scout" | "youth";

type Tick = (t: number) => void;

export function drawRoom(root: Container, id: RoomId, c: SportsMyClub, sport: "baseball" | "soccer"): Tick {
  const lv = (k: string) => c.fac[k] ?? 0;
  const g = new Graphics();
  root.addChild(g);
  const add = <T extends Container>(x: T): T => (root.addChild(x), x);
  const person = (color: number, x: number, y: number, s = 2) => {
    const m = man(color, s);
    m.position.set(x, y);
    return add(m);
  };
  const label = (s: string, x: number, y: number, size = 16, fill = 0xffffff) => {
    const n = text(s, size, fill);
    n.anchor.set(0.5);
    n.position.set(x, y);
    return add(n);
  };
  /** 牆與地板 */
  const room = (wall: number, floor: number) => {
    g.rect(0, 0, 800, 240).fill(wall);
    g.rect(0, 232, 800, 8).fill({ color: 0x000000, alpha: 0.25 });
    g.rect(0, 240, 800, 120).fill(floor);
    for (let x = -120; x < 800; x += 60) g.moveTo(x + 120, 240).lineTo(x, 360).stroke({ color: 0x000000, width: 1, alpha: 0.12 });
  };
  const win = (x: number, y: number, w: number, h: number) => {
    g.rect(x, y, w, h).fill(0x9fd2f0).rect(x, y + h * 0.62, w, h * 0.38).fill(0x5aa66a);
    g.rect(x, y, w, h).moveTo(x + w / 2, y).lineTo(x + w / 2, y + h).stroke({ color: 0xf2efe6, width: 5 });
  };
  const desk = (x: number, y: number, w: number) => {
    g.rect(x, y, w, 12).fill(0x9a7248).rect(x + 6, y + 12, 8, 40).rect(x + w - 14, y + 12, 8, 40).fill(0x7a5636);
  };

  if (id === "stadium") {
    g.rect(0, 0, 800, 360).fill(0x8fc4e8);
    const tiers = 3 + lv("seats");
    for (let k = tiers - 1; k >= 0; k--) {
      const y = 214 - k * 20;
      g.rect(30 - k * 4, y, 740 + k * 8, 20).fill(k % 2 ? 0x8791a3 : 0x9aa3b4);
      for (let x = 42; x < 760; x += 17) g.circle(x + (k % 2) * 8, y + 7, 4).fill(0xf2c9a0).rect(x - 5 + (k % 2) * 8, y + 10, 10, 8).fill([OURS, 0xffe08a, 0xffffff, 0x4ac6ff][(x * 7 + k) % 4]!);
    }
    const top = 214 - tiers * 20;
    // 看台後方：計分板與燈塔
    g.rect(318, top - 56, 8, 56).rect(474, top - 56, 8, 56).fill(0x6d7889).roundRect(290, top - 80, 220, 52, 6).fill(0x1c3a2c).stroke({ color: 0xdfe8f0, width: 2 });
    for (const x of [70, 730]) {
      g.rect(x - 3, top - 54, 6, 54).fill(0x9aa6b2).roundRect(x - 24, top - 78, 48, 28, 4).fill(0x46525f);
      for (let i = 0; i < 6; i++) g.circle(x - 14 + (i % 3) * 14, top - 71 + Math.floor(i / 3) * 13, 4.5).fill(0xfff6b0);
    }
    label(c.name, 400, top - 54, 18);
    for (let i = 0; i < lv("box"); i++) {
      const x = 150 + i * 180;
      g.roundRect(x, top - 4, 140, 22, 4).fill(0x26324a).rect(x + 6, top + 1, 128, 12).fill(0xffe9a8);
    }
    if (lv("roof")) {
      g.poly([0, 0, 800, 0, 760, 34, 40, 34]).fill(0x5b6778);
      for (let x = 70; x < 760; x += 115) g.rect(x, 34, 6, Math.max(10, top - 30)).fill(0x6d7889);
    }
    g.rect(0, 234, 800, 14).fill(0x2b4a7a);
    for (let x = 0, i = 0; x < 800; x += 50, i++) g.rect(x, 248, 50, 112).fill(i % 2 ? 0x2f8547 : lv("pitch") ? 0x3fa862 : 0x35904f);
    for (let i = 0; i < 46 - lv("pitch") * 15; i++) g.ellipse((i * 137) % 800, 258 + ((i * 59) % 96), 7, 3).fill({ color: 0xa8875a, alpha: 0.7 });
    g.rect(0, 250, 800, 3).fill(0xffffff);
    const keepers = [person(0x6fbf4a, 120, 300), person(0x6fbf4a, 600, 332)];
    const hose = add(new Graphics());
    label(`看台 Lv.${lv("seats")}・包廂 Lv.${lv("box")}・草皮 Lv.${lv("pitch")}・${lv("roof") ? "有屋頂" : "露天"}`, 400, 346, 15);
    return (t) => {
      keepers[0]!.x = 80 + ((t * 40) % 320);
      keepers[1]!.x = 720 - ((t * 30) % 280);
      hose.clear();
      for (let i = 0; i < 14; i++) {
        const k = (t * 1.4 + i / 14) % 1;
        hose.circle(keepers[0]!.x + 16 + k * 60, 296 - Math.sin(k * Math.PI) * 30 + k * 20, 2).fill({ color: 0xbfe6ff, alpha: 1 - k });
      }
    };
  }

  if (id === "screen") {
    g.rect(0, 0, 800, 360).fill(0x141a2e);
    for (let i = 0; i < 60; i++) g.circle((i * 131) % 800, (i * 47) % 130, 1.4).fill({ color: 0xffffff, alpha: 0.7 });
    g.rect(240, 248, 14, 70).rect(546, 248, 14, 70).fill(0x8a95a3);
    g.roundRect(170, 40, 460, 212, 10).fill(0x3c4856);
    g.rect(184, 54, 432, 184).fill(lv("screen") ? 0x0b3f8a : 0x10151c);
    g.rect(0, 318, 800, 42).fill(0x2b3444);
    const lamps = lv("screen");
    for (const x of [60, 130, 670, 740]) {
      g.rect(x - 3, 90, 6, 228).fill(0x8a95a3).roundRect(x - 22, 62, 44, 30, 4).fill(0x46525f);
      for (let i = 0; i < 6; i++) g.circle(x - 13 + (i % 3) * 13, 70 + Math.floor(i / 3) * 13, 4.5).fill(i < lamps * 2 ? 0xfff6b0 : 0x6d7783);
      if (lamps) g.poly([x - 20, 92, x + 20, 92, x + 66, 318, x - 66, 318]).fill({ color: 0xfff6b0, alpha: 0.04 * lamps });
    }
    const title = label(lamps ? c.name : "手動記分板", 400, 90, 30, lamps ? 0xffffff : 0x9aa6b2);
    label(`上一場觀眾 ${c.lastGate.toLocaleString()} 人`, 400, 204, 18, 0xffd76a);
    const bars = add(new Graphics());
    const cam = [person(0x333a4a, 300, 320, 1.8), person(OURS, 430, 326, 1.8), person(0xffe08a, 480, 322, 1.8)];
    g.rect(314, 300, 26, 16).fill(0x222833);
    return (t) => {
      title.alpha = lamps >= 2 ? 0.75 + Math.sin(t * 3) * 0.25 : 1;
      bars.clear();
      for (let i = 0; i < 24; i++) {
        const h = lamps ? 12 + Math.abs(Math.sin(t * 2 + i * 0.6)) * (14 + lamps * 12) : 8;
        bars.rect(196 + i * 17, 178 - h, 11, h).fill(lamps ? [OURS, 0x4ac6ff, 0xffe08a][i % 3]! : 0x2a333f);
      }
      cam[1]!.y = 326 - Math.abs(Math.sin(t * 5)) * 8;
      cam[2]!.y = 322 - Math.abs(Math.sin(t * 5 + 1)) * 8;
    };
  }

  if (id === "goods") {
    room(0xf3e6d2, 0xb98f62);
    const level = lv("fanzone");
    g.rect(0, 0, 800, 30).fill(OURS);
    for (let i = 0; i < 20; i++) g.poly([i * 40, 30, i * 40 + 40, 30, i * 40 + 20, 46]).fill(i % 2 ? OURS : 0xffffff);
    for (let row = 0; row < 2; row++) {
      g.rect(30, 128 + row * 80, 470, 8).fill(0x8a6238);
      for (let i = 0; i < 8; i++) {
        const stocked = i < 5 + level;
        const x = 44 + i * 57;
        if (!stocked) continue;
        if (row === 0) g.poly([x, 80, x + 10, 72, x + 28, 72, x + 38, 80, x + 32, 90, x + 30, 126, x + 8, 126, x + 6, 90]).fill(i % 2 ? OURS : 0xffffff).rect(x + 14, 92, 10, 18).fill(i % 2 ? 0xffffff : OURS);
        else g.roundRect(x + 4, 188, 30, 20, 9).fill([OURS, 0x20344f, 0xffd23f][i % 3]!).rect(x + 22, 200, 18, 7).fill(0x20344f);
      }
    }
    win(545, 70, 90, 110);
    g.rect(660, 176, 116, 66).fill(0x8a6238).rect(660, 170, 116, 10).fill(0xa87a48).rect(724, 148, 30, 22).fill(0x333a4a);
    person(OURS, 690, 160, 2.2);
    const guests = Array.from({ length: 1 + level }, (_, i) => person([0x4ac6ff, 0xffe08a, 0x9ad07a, 0xc9a0ff, 0xffffff, OURS][i % 6]!, 0, 290 + (i % 3) * 22, 2.1));
    label(`周邊商店 Lv.${level}`, 400, 346, 15);
    return (t) =>
      guests.forEach((m, i) => {
        const k = (t * 0.06 + i / guests.length) % 1;
        m.x = k < 0.5 ? 60 + k * 2 * 580 : 640 - (k - 0.5) * 2 * 580;
      });
  }

  if (id === "office") {
    room(0xd9e0ea, 0x7d8797);
    win(40, 40, 180, 130);
    const own = c.stadium === "own" ? "自有球場" : c.stadium === "designated" ? "指定管理" : "租用公營球場";
    g.roundRect(290, 30, 220, 74, 8).fill(0x20344f);
    label(own, 400, 52, 18, 0xffd76a);
    label(c.naming ? `冠名：${c.naming.sponsor}` : "冠名權招募中", 400, 82, 15);
    for (let i = 0; i < 12; i++) g.rect(560 + (i % 4) * 52, 40 + Math.floor(i / 4) * 44, 40, 32).fill(0xffffff).rect(566 + (i % 4) * 52, 50 + Math.floor(i / 4) * 44, 28, 3).fill(0x8a95a3);
    // 球場模型
    desk(300, 196, 200);
    g.ellipse(400, 184, 66, c.stadium === "own" ? 24 : 16).fill(c.stadium === "own" ? 0xa9b8c9 : 0x8a95a3).ellipse(400, 183, 40, 10).fill(0x3fa862);
    desk(60, 244, 150);
    desk(590, 244, 150);
    for (const x of [100, 620]) g.rect(x, 216, 50, 30).fill(0x2a333f).rect(x + 4, 220, 42, 22).fill(0x7fd0ff);
    const staff = [person(0x35506e, 180, 232, 2.2), person(0x8a5a2a, 700, 232, 2.2)];
    const walker = person(0x555f75, 300, 320, 2.2);
    g.rect(268, 222, 0, 0);
    return (t) => {
      staff.forEach((m, i) => (m.y = 232 + Math.sin(t * 6 + i * 2) * 1.5));
      walker.x = 260 + Math.abs(((t * 50) % 560) - 280);
    };
  }

  if (id === "finance") {
    room(0x3a4a6a, 0x6d6457);
    g.roundRect(30, 26, 230, 180, 8).fill(0xf2eee0);
    g.rect(52, 70, 186, 12).fill(0x8a6238);
    label("票價", 145, 50, 20, 0x20344f);
    label(`×${c.ticket.toFixed(2)}`, 145, 130, 46, 0xc0392b);
    label(c.seasonTicket ? "季票發售中" : "本季不賣季票", 145, 180, 16, 0x20344f);
    for (let i = 0; i < 3; i++) {
      const x = 300 + i * 165;
      g.rect(x, 90, 140, 152).fill(0xc9b79c).rect(x + 14, 112, 112, 78).fill(0x1c2638).rect(x, 70, 140, 22).fill(OURS);
      label(`${i + 1} 號窗口`, x + 70, 81, 13);
      person(0xffffff, x + 70, 166, 2.2);
      g.rect(x + 14, 190, 112, 10).fill(0x8a6238);
    }
    const coins = add(new Graphics());
    // 票價越高，排隊越短
    const n = Math.max(3, Math.round(18 - (c.ticket - 0.7) * 16));
    const queue = Array.from({ length: n }, (_, i) => person([OURS, 0xffe08a, 0x9ad07a, 0x4ac6ff, 0xc9a0ff][i % 5]!, 0, 0, 1.8));
    return (t) => {
      queue.forEach((m, i) => {
        const k = (t * 0.08 + i / n) % 1;
        m.position.set(820 - k * 760, 290 + (i % 3) * 18 + Math.sin(t * 5 + i) * 2);
      });
      coins.clear();
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.9 + i / 3) % 1;
        coins.circle(370 + i * 165, 188 - Math.sin(k * Math.PI) * 24, 6).fill({ color: 0xffd23f, alpha: 1 - k * 0.6 });
      }
    };
  }

  if (id === "medical") {
    room(0xeef4f2, 0xa9c4c0);
    g.rect(372, 24, 56, 18).rect(391, 5, 18, 56).fill(0xd6443c);
    win(40, 60, 130, 100);
    const beds = 4 + lv("medical");
    const injured = c.roster.filter((p) => p.hurtDays).length;
    for (let i = 0; i < Math.min(5, beds); i++) {
      const x = 40 + i * 150;
      g.rect(x, 250, 118, 22).fill(0xffffff).rect(x, 272, 118, 10).fill(0x6fa8c8).rect(x + 6, 282, 8, 30).rect(x + 104, 282, 8, 30).fill(0x6d7783);
      g.roundRect(x + 4, 240, 30, 14, 6).fill(0xd8e8f0);
      if (i < injured) {
        g.circle(x + 22, 238, 12).fill(0xf2c9a0).roundRect(x + 34, 234, 76, 18, 8).fill(OURS).rect(x + 78, 236, 16, 16).fill(0xffffff);
      }
    }
    for (let i = 0; i < lv("medical"); i++) {
      const x = 560 + i * 78;
      g.roundRect(x, 130, 60, 92, 6).fill(0x8fa3bb).rect(x + 10, 142, 40, 22).fill(0x7fd0ff).circle(x + 30, 196, 14).stroke({ color: 0x35506e, width: 4 });
    }
    const staff = Array.from({ length: 1 + lv("medical") }, (_, i) => person(0x3f9d8a, 90 + i * 150, 320, 2.3));
    label(injured ? `治療中 ${injured} 人` : "目前沒有傷兵", 400, 96, 18, 0x20344f);
    return (t) => staff.forEach((m, i) => (m.x = 100 + i * 150 + Math.sin(t * 0.9 + i * 2) * 46));
  }

  if (id === "scout") {
    room(0x33415e, 0x7a5c42);
    const level = lv("scout");
    g.roundRect(30, 24, 300, 180, 8).fill(0x9fc8e0);
    // 簡化的列島與圖釘
    for (const [x, y, rx, ry] of [[268, 62, 34, 20], [232, 100, 18, 30], [196, 138, 42, 16], [128, 156, 40, 14], [76, 172, 26, 18], [152, 184, 22, 9]] as const) g.ellipse(x, y, rx, ry).fill(0x6aa862);
    for (let i = 0; i < 2 + level * 2; i++) {
      const x = [268, 232, 196, 128, 76, 152][i % 6]! + ((i * 17) % 23) - 11;
      const y = [62, 100, 138, 156, 172, 184][i % 6]! + ((i * 11) % 13) - 6;
      g.circle(x, y, 5).fill(0xd6443c).circle(x, y, 2).fill(0xffffff);
    }
    g.roundRect(370, 34, 240, 140, 8).fill(0x10151c).rect(380, 44, 220, 120).fill(0x1f6a3a);
    g.poly([490, 150, 520, 122, 490, 94, 460, 122]).fill(0xb98752);
    for (let i = 0; i < level + 1; i++) for (let k = 0; k < 4 + (i % 3); k++) g.rect(636 + i * 26, 226 - k * 12, 22, 9).fill([0xf2eee0, 0xd8c08a, 0x8fa3bb][(i + k) % 3]!);
    desk(330, 250, 300);
    const video = add(new Graphics());
    const scouts = Array.from({ length: 1 + Math.min(4, level) }, (_, i) => person([0x35506e, 0x8a5a2a, 0x555f75, 0x2f6b4a, 0x6b3f7a][i]!, 360 + i * 62, 300, 2.3));
    label(`球探網 Lv.${level}`, 400, 346, 15);
    return (t) => {
      const k = (t * 0.7) % 1;
      video.clear().circle(490, 122 + (sport === "baseball" ? k * 30 : Math.sin(t * 3) * 20), 5).fill(0xffffff).circle(490, 118, 8).fill(OURS);
      scouts.forEach((m, i) => (m.y = 300 + Math.sin(t * 2 + i * 1.7) * 3));
    };
  }

  // youth：青訓場
  g.rect(0, 0, 800, 120).fill(0x8fc4e8);
  g.rect(40, 36, 220, 84).fill(0xc9b79c).poly([30, 40, 150, 6, 270, 40]).fill(0x8d5a3a);
  for (let i = 0; i < 10; i++) g.rect(56 + (i % 5) * 40, 52 + Math.floor(i / 5) * 32, 24, 20).fill(i < lv("academy") * 2 ? 0xffe08a : 0x33414f);
  for (let x = 0, i = 0; x < 800; x += 80, i++) g.rect(x, 120, 80, 240).fill(i % 2 ? 0x2f8547 : 0x39975a);
  g.rect(620, 150, 140, 90).stroke({ color: 0xffffff, width: 5 });
  for (let i = 1; i < 7; i++) g.moveTo(620 + i * 20, 150).lineTo(620 + i * 20, 240).stroke({ color: 0xffffff, width: 1, alpha: 0.5 });
  for (let i = 0; i < 6; i++) g.poly([150 + i * 70, 318, 160 + i * 70, 294, 170 + i * 70, 318]).fill(0xff8a3d);
  const kids = Array.from({ length: Math.max(0, Math.min(14, c.youth.length || lv("academy") * 3)) }, (_, i) => person(i % 2 ? 0xffd23f : 0x4ac6ff, 0, 0, 1.6));
  const coach = person(0x222222, 420, 190, 2.4);
  const ball = add(new Graphics().circle(0, 0, 6).fill(0xffffff).stroke({ color: 0x111111, width: 1.5 }));
  label(lv("academy") ? `青訓學院 Lv.${lv("academy")}` : "還沒有青訓學院：升級後每年 6 月出新人", 400, 344, 15);
  return (t) => {
    kids.forEach((m, i) => {
      const a = t * 0.7 + (i / Math.max(1, kids.length)) * Math.PI * 2;
      m.position.set(390 + Math.cos(a) * (230 - (i % 3) * 40), 240 + Math.sin(a) * (70 - (i % 3) * 10) + Math.abs(Math.sin(t * 7 + i)) * -4);
    });
    coach.x = 420 + Math.sin(t * 0.5) * 60;
    const k = (t * 0.8) % 1;
    ball.position.set(kids.length ? 420 + k * 270 : 400, kids.length ? 250 - k * 50 - Math.sin(k * Math.PI) * 40 : 300);
  };
}
