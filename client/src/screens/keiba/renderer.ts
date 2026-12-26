// Pixi 畫面：同一個世界（賽道、看台、馬群），依鏡位換攝影機。
import { Container, Graphics, Text } from "pixi.js";
import { WAKU_COLORS, COATS, lanesAt, metersAt, standingsAt, type Runner, type Timeline } from "@coidle/shared";
import type { Shot } from "./director";
import { drawHorse } from "./horse";
import { LANE_M, TRACK_WIDTH, poseAt, projector, v3, type Camera, type Projector, type Track, type V3 } from "./world";

export interface SceneInput {
  track: Track;
  runners: Runner[];
  /** 截止後才有 */
  tl: Timeline | null;
  distance: number;
  dirt: boolean;
  going: number;
  night: boolean;
  shot: Shot;
  raceT: number;
  /** 牆上時間（秒），給亮相圈、熱身、雨絲用 */
  clock: number;
  /** 距發走秒數 */
  t: number;
  follow: number | null;
}

interface Placed {
  r: Runner;
  pos: V3;
  dir: V3;
  u: number;
  /** 離內欄幾公尺 */
  off: number;
  gallop: number;
  phase: number;
  rider: boolean;
}

const rnd = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class RaceRenderer {
  readonly root = new Container();
  private bg = new Graphics();
  private horses = new Container();
  private fx = new Graphics();
  private pool: { box: Container; g: Graphics; tag: Text }[] = [];

  constructor() {
    this.horses.sortableChildren = true;
    this.root.addChild(this.bg, this.horses, this.fx);
  }

  private slot(i: number) {
    while (this.pool.length <= i) {
      const box = new Container();
      const g = new Graphics();
      const tag = new Text({ text: "", style: { fontFamily: "sans-serif", fontSize: 24, fontWeight: "bold", fill: 0x111111 } });
      tag.anchor.set(0.5);
      box.addChild(g, tag);
      this.horses.addChild(box);
      this.pool.push({ box, g, tag });
    }
    return this.pool[i]!;
  }

  /** 每匹馬現在在哪（世界座標） */
  private place(s: SceneInput): Placed[] {
    const { track: tr, runners, shot, clock } = s;
    if (shot === "paddock" || shot === "winner") {
      // 熱身之後亮相圈就沒有馬了
      if (shot === "paddock" && s.t >= -180) return [];
      // 亮相圈：內馬場的圓圈
      const cx = 0;
      const cy = tr.radius;
      const R = 4 + runners.length * 0.9;
      return runners.map((r, i) => {
        const a = clock * (1.5 / R) + (i / runners.length) * Math.PI * 2;
        return { r, pos: v3(cx + Math.cos(a) * R, cy + Math.sin(a) * R), dir: v3(-Math.sin(a), Math.cos(a)), u: 0, off: 0, gallop: 0, phase: clock * 0.8 + i * 0.37, rider: shot === "winner" };
      });
    }
    // 還在亮相圈的時候，跑道上沒有馬
    if (s.t < -180) return [];
    const lanes = s.tl && s.t >= 0 ? lanesAt(s.tl, s.raceT) : null;
    return runners.map((r, i) => {
      let u: number;
      let off: number;
      let gallop = 1;
      let phase: number;
      if (s.t < -60) {
        // 熱身：一匹接一匹在直線上小跑
        const k = (((clock * 7 - i * 16) % 220) + 220) % 220;
        u = -180 + k;
        off = 6 + (i % 3) * 2;
        gallop = 0.7;
        phase = clock * 1.8 + i * 0.3;
      } else if (s.t < 0 || !s.tl) {
        // 進閘：奇數號先入
        const rank = r.no % 2 === 1 ? (r.no - 1) / 2 : Math.ceil(runners.length / 2) + r.no / 2 - 1;
        const loadedAt = -50 + rank * 3.2;
        const k = Math.max(0, Math.min(1, (s.t - loadedAt + 6) / 6));
        u = -s.distance - 9 * (1 - k) - 1;
        off = 1.5 + i * 1.35;
        gallop = 0;
        phase = k < 1 ? clock + i : i * 0.4;
      } else {
        const m = metersAt(s.tl, r.no, s.raceT);
        u = m - s.distance;
        const lane = lanes![r.no - 1]!;
        off = 1.2 + lane * LANE_M;
        gallop = m > 0.5 ? 1 : 0;
        phase = m / 6.2 + rnd(r.no);
        if (s.raceT < 4) off = (1.5 + i * 1.35) * (1 - s.raceT / 4) + off * (s.raceT / 4);
      }
      const p = poseAt(tr, u, off);
      return { r, pos: p.pos, dir: p.dir, u, off, gallop, phase, rider: true };
    });
  }

  /**
   * 鏡頭只由「連續變化的量」決定（領先距離、馬群前後範圍），不看是哪一匹排第幾，
   * 名次互換時畫面才不會跳。
   */
  private camera(s: SceneInput, placed: Placed[]): Camera {
    const tr = s.track;
    const focus = (u: number, off = 4, z = 1.3): V3 => {
      const p = poseAt(tr, u, off);
      return v3(p.pos.x, p.pos.y, z);
    };
    const beside = (u: number, dist: number, z: number, ahead = 0): V3 => {
      const p = poseAt(tr, u, 4);
      return v3(p.pos.x + p.out.x * dist + p.dir.x * ahead, p.pos.y + p.out.y * dist + p.dir.y * ahead, z);
    };
    const R = 4 + s.runners.length * 0.9;
    const paddockView: Camera = { pos: v3(Math.cos(s.clock * 0.04) * (R + 22), tr.radius + Math.sin(s.clock * 0.04) * (R + 22), 12), target: v3(0, tr.radius, 1), zoom: 1.2 };
    const gateView: Camera = { pos: focus(-s.distance + 26, 9, 2.6), target: focus(-s.distance, 9, 1.5), zoom: 1.6 };
    const finishView = (u: number): Camera => ({ pos: v3(poseAt(tr, 0, 34).pos.x, -34, 5), target: focus(u, 4, 1.3), zoom: 2.1 });
    // 沒有馬可拍：拍空的場景
    if (!placed.length) {
      if (s.shot === "paddock") return paddockView;
      if (s.shot === "gate") return gateView;
      if (s.shot === "gatewide") return { pos: beside(-s.distance + 26, 34, 9), target: focus(-s.distance, 8), zoom: 1.5 };
      if (s.shot === "finish") return finishView(0);
      if (s.shot === "sky") return { pos: v3(0, -40, 90), target: v3(0, 8, 0), zoom: 1 };
      return { pos: v3(-20, -70, 30), target: focus(-60), zoom: 1.1 };
    }
    const byNo = (no: number) => placed.find((p) => p.r.no === no)!;
    const followed = s.follow ? byNo(s.follow) : null;
    const us = placed.map((p) => p.u).sort((a, b) => b - a);
    const leadU = us[0]!;
    const top = us.slice(0, Math.ceil(us.length * 0.7));
    const packU = followed ? followed.u : (top.reduce((a, b) => a + b, 0) / top.length) * 0.55 + leadU * 0.45;
    const tailU = followed ? followed.u : top[top.length - 1]!;
    const headU = followed ? followed.u : leadU;
    // 橫向要框到多寬（起跑時閘門拉得最開）
    const width = Math.max(9, ...placed.map((p) => p.off));
    const spread = Math.max(14, leadU - top[top.length - 1]! + 10);
    // 取景：把 back～front 這一段跑道框進畫面（寬 86%、高 50%），焦距夾在上下限內
    const framed = (pos: V3, back: number, front: number, min: number, max: number): Camera => {
      const target = focus((back + front) / 2, (1 + width) / 2);
      const unit = projector({ pos, target, zoom: 1 }, 1, 1);
      let mx = 0.01;
      let my = 0.01;
      for (const u of [back - 1.6, front + 1.6])
        for (const [off, z] of [[1, 0], [width, 3]] as const) {
          const q = unit.point(focus(u, off, z));
          if (!q) continue;
          mx = Math.max(mx, Math.abs(q[0] - 0.5));
          my = Math.max(my, Math.abs(q[1] - 0.5));
        }
      return { pos, target, zoom: Math.max(min, Math.min(max, 0.43 / mx, 0.25 / my)) };
    };
    switch (s.shot) {
      case "paddock": {
        const one = followed ?? placed[Math.floor(s.clock / 14) % placed.length]!;
        if (Math.floor(s.clock / 28) % 3 === 2 && !followed) return paddockView;
        const k = R + 9;
        const a = Math.atan2(one.pos.y - tr.radius, one.pos.x);
        return { pos: v3(Math.cos(a) * k, tr.radius + Math.sin(a) * k, 2.2), target: v3(one.pos.x, one.pos.y, 1.3), zoom: 1.25 };
      }
      case "winner": {
        const w = byNo(s.tl ? s.tl.order[0]! : 1);
        return { pos: v3(w.pos.x + w.dir.y * 7 + w.dir.x * 4, w.pos.y - w.dir.x * 7 + w.dir.y * 4, 2.4), target: v3(w.pos.x, w.pos.y, 1.5), zoom: 1.1 };
      }
      case "parade": {
        const one = followed ?? placed[Math.floor(s.clock / 6) % placed.length]!;
        return { pos: beside(one.u, 22, 3.5, 6), target: v3(one.pos.x, one.pos.y, 1.4), zoom: 1.9 };
      }
      case "gatewide": return { pos: beside(-s.distance + 26, 34, 9), target: focus(-s.distance, 8), zoom: 1.5 };
      case "gate": return gateView;
      // 鏡位架高一點，內外側的馬才分得開
      case "close": return framed(beside(leadU, 17, 6, 4), followed ? headU : leadU - 6, headU, 0.9, 2);
      case "corner": return framed(beside(packU + 16, Math.min(80, 30 + spread), 12 + spread * 0.25), tailU, headU, 0.55, 4.5);
      case "front": return framed(focus(leadU + 70, 7, 9), followed ? headU : leadU - 12, headU, 2.2, 7);
      // 固定在終點線的鏡頭，跟著領放馬搖攝，衝線後停在終點線
      case "finish": return finishView(Math.min(0, leadU));
      case "wide": {
        const c = focus(packU);
        return { pos: v3(c.x * 0.35, -70, 30), target: c, zoom: (Math.hypot(c.x * 0.65, c.y + 70) / (spread + 40)) * 0.95 };
      }
      case "sky": {
        const c = focus(packU, 8, 0);
        return { pos: v3(c.x, c.y - 24, 70), target: c, zoom: 70 / (spread + 22) };
      }
      default: {
        const dist = Math.min(70, 28 + spread * 0.7);
        return framed(beside(packU, dist, 7 + dist * 0.24), tailU, headU, 0.55, 3.2);
      }
    }
  }

  private scenery(g: Graphics, pj: Projector, s: SceneInput, w: number, h: number, cam: Camera): void {
    const tr = s.track;
    const night = s.night;
    const dark = night ? 0.55 : s.going >= 2 ? 0.8 : 1;
    const c = (hex: number): number => {
      const f = (sh: number) => Math.round(((hex >> sh) & 255) * dark);
      return (f(16) << 16) | (f(8) << 8) | f(0);
    };
    g.clear();
    g.rect(0, 0, w, h).fill(night ? 0x0b1230 : s.going >= 2 ? 0x8d99a8 : 0x9fd2f5);
    const fill = (pts: V3[], color: number, alpha = 1) => {
      const p = pj.poly(pts);
      if (p) g.poly(p).fill({ color, alpha });
    };
    const M = 3000;
    fill([v3(-M, -M), v3(M, -M), v3(M, M), v3(-M, M)], c(0x4f8f45));
    // 遠山（依鏡頭方向平移的視差）
    const horizon = pj.point(v3(cam.pos.x + (cam.target.x - cam.pos.x) * 4000, cam.pos.y + (cam.target.y - cam.pos.y) * 4000, 0));
    if (horizon && horizon[1] > 0 && horizon[1] < h) {
      const heading = Math.atan2(cam.target.y - cam.pos.y, cam.target.x - cam.pos.x);
      const pts = [0, horizon[1]];
      for (let x = 0; x <= w + 40; x += 40) pts.push(x, horizon[1] - 14 - 26 * Math.abs(Math.sin((x + heading * w * cam.zoom) / 170)));
      pts.push(w, horizon[1]);
      g.poly(pts).fill(c(0x5f7f8f));
    }
    // 看台與人群（直線外側）
    const sx = -tr.straight / 2;
    const ex = tr.finishX + 30;
    // 鏡頭本身架在看台裡時不畫看台，不然屋頂會擋住跑道
    for (let x = sx; x < ex && cam.pos.y > -31; x += 14) {
      const a = x * tr.mirror;
      const b = (x + 13.4) * tr.mirror;
      fill([v3(a, -32, 0), v3(b, -32, 0), v3(b, -44, 9), v3(a, -44, 9)], c(0x8a8f9c));
      fill([v3(a, -44, 9), v3(b, -44, 9), v3(b, -44, 13), v3(a, -44, 13)], c(0x6d7280));
      fill([v3(a, -36, 13), v3(b, -36, 13), v3(b, -48, 15), v3(a, -48, 15)], c(0xb23a48));
      for (let i = 0; i < 16; i++) {
        const k = rnd(x * 3 + i);
        const p = pj.point(v3(a + (b - a) * rnd(x + i * 7), -32 - 12 * k, 9 * k + 0.6));
        if (p && p[3] > 1.5 && p[0] > -20 && p[0] < w + 20) g.circle(p[0], p[1], Math.max(1, 0.32 * p[3])).fill(c([0xf2c400, 0xffffff, 0x1f5fc4, 0xd7263d, 0x333a48][(i + Math.abs(Math.round(x))) % 5]!));
      }
    }
    // 內馬場的樹與大螢幕
    for (let i = 0; i < 70; i++) {
      const x = (rnd(i) - 0.5) * tr.straight * 1.1;
      const y = 30 + rnd(i + 99) * Math.max(10, tr.radius * 2 - 60);
      if (Math.hypot(x, y - tr.radius) < 26) continue;
      const p = pj.point(v3(x, y, 2.6));
      if (p && p[0] > -40 && p[0] < w + 40) g.circle(p[0], p[1], Math.max(1, 1.5 * p[3])).fill(c(rnd(i + 5) > 0.5 ? 0x2f6b34 : 0x3c7d3b));
    }
    fill([v3(-20, 24, 4), v3(20, 24, 4), v3(20, 24, 17), v3(-20, 24, 17)], 0x141a26);
    fill([v3(-18, 23.9, 5), v3(18, 23.9, 5), v3(18, 23.9, 16), v3(-18, 23.9, 16)], 0x1f3d6b);
    // 跑道
    const turf = !s.dirt;
    const step = tr.lap / Math.ceil(tr.lap / 7);
    let prevIn = poseAt(tr, 0, 0).pos;
    let prevOut = poseAt(tr, 0, TRACK_WIDTH).pos;
    for (let i = 1; i * step <= tr.lap + 0.1; i++) {
      const nIn = poseAt(tr, i * step, 0).pos;
      const nOut = poseAt(tr, i * step, TRACK_WIDTH).pos;
      const stripe = Math.floor(i / 2) % 2 === 0;
      const color = turf ? (stripe ? 0x63a94f : 0x559a45) : stripe ? 0xb98a5a : 0xb18253;
      fill([prevIn, nIn, nOut, prevOut], c(s.going >= 2 && !turf ? 0x8c6a48 : color));
      prevIn = nIn;
      prevOut = nOut;
    }
    // 欄杆
    for (const off of [-0.4, TRACK_WIDTH + 0.4]) {
      let prev: ReturnType<Projector["point"]> = null;
      for (let i = 0; i * step <= tr.lap + 0.1; i++) {
        const p = poseAt(tr, i * step, off).pos;
        const top = pj.point(v3(p.x, p.y, 1.1));
        const foot = pj.point(p);
        const seen = top && top[0] > -200 && top[0] < w + 200 && top[2] < 600;
        if (seen && foot) g.moveTo(foot[0], foot[1]).lineTo(top[0], top[1]).stroke({ width: Math.max(0.5, 0.08 * top[3]), color: c(0xdfe6ee) });
        if (seen && prev) g.moveTo(prev[0], prev[1]).lineTo(top[0], top[1]).stroke({ width: Math.max(0.8, 0.12 * top[3]), color: c(0xffffff) });
        prev = seen ? top : null;
      }
    }
    // 終點線、終點柱、每 200 公尺的標桿
    fill([poseAt(tr, -0.3, 0).pos, poseAt(tr, 0.3, 0).pos, poseAt(tr, 0.3, TRACK_WIDTH).pos, poseAt(tr, -0.3, TRACK_WIDTH).pos], 0xffffff, 0.85);
    for (let m = 0; m <= tr.lap - 100; m += 200) {
      const p = poseAt(tr, -m, -1.4).pos;
      const top = pj.point(v3(p.x, p.y, m === 0 ? 5 : 3.2));
      const foot = pj.point(p);
      if (!top || !foot) continue;
      g.moveTo(foot[0], foot[1]).lineTo(top[0], top[1]).stroke({ width: Math.max(1, 0.25 * top[3]), color: m === 0 ? 0xd7263d : 0xf2c400 });
      g.circle(top[0], top[1], Math.max(2, (m === 0 ? 0.8 : 0.55) * top[3])).fill(m === 0 ? 0xd7263d : 0xffffff);
    }
  }

  private gate(g: Graphics, pj: Projector, s: SceneInput): void {
    // 閘門車在熱身結束後才推進場
    if (s.t < -60 || s.shot === "paddock" || s.shot === "winner" || s.shot === "parade") return;
    if (s.t > 8 && s.shot !== "gate") return;
    const open = s.t >= 0;
    for (let i = 0; i <= s.runners.length; i++) {
      const p = poseAt(s.track, -s.distance + 1.6, 0.85 + i * 1.35).pos;
      const q = poseAt(s.track, -s.distance - 1.8, 0.85 + i * 1.35).pos;
      const line = (a: V3, b: V3, width: number, color: number) => {
        const x = pj.point(a);
        const y = pj.point(b);
        if (x && y) g.moveTo(x[0], x[1]).lineTo(y[0], y[1]).stroke({ width: Math.max(1, width * x[3]), color });
      };
      line(v3(p.x, p.y, 0), v3(p.x, p.y, 2.9), 0.12, 0x2b5f9e);
      line(v3(q.x, q.y, 0), v3(q.x, q.y, 2.9), 0.12, 0x2b5f9e);
      line(v3(p.x, p.y, 2.9), v3(q.x, q.y, 2.9), 0.12, 0x2b5f9e);
      if (i < s.runners.length && !open) {
        const n = poseAt(s.track, -s.distance + 1.6, 0.85 + (i + 1) * 1.35).pos;
        line(v3(p.x, p.y, 1.3), v3(n.x, n.y, 1.3), 0.1, 0xf2c400);
      }
    }
  }

  draw(s: SceneInput, w: number, h: number): void {
    const placed = this.place(s);
    const cam = this.camera(s, placed);
    const pj = projector(cam, w, h);
    this.scenery(this.bg, pj, s, w, h, cam);
    this.gate(this.bg, pj, s);
    placed.forEach((p, i) => {
      const slot = this.slot(i);
      const tag = pj.point(v3(p.pos.x, p.pos.y, p.rider ? 3.1 : 2.6));
      const seen = !!tag && tag[0] > -w * 0.3 && tag[0] < w * 1.3;
      slot.box.visible = seen;
      if (!seen) return;
      slot.box.zIndex = -tag[2];
      slot.g.clear();
      const color = WAKU_COLORS[p.r.waku - 1]!;
      drawHorse(slot.g, pj, p.pos, p.dir, { coat: COATS[p.r.coat]!, silk: color, phase: p.phase, gallop: p.gallop, rider: p.rider, no: p.r.no });
      // 馬號牌：跟著馬，遠了也看得出是哪匹
      const size = Math.max(11, Math.min(30, 0.62 * tag[3]));
      const ink = p.r.waku === 2 || p.r.waku === 3 || p.r.waku === 4 || p.r.waku === 6 ? 0xffffff : 0x111111;
      slot.g.roundRect(tag[0] - size * 0.62, tag[1] - size * 0.55, size * 1.24, size * 1.1, 3).fill(color).stroke({ width: s.follow === p.r.no ? 3 : 1, color: s.follow === p.r.no ? 0xffe04a : 0x222222 });
      if (slot.tag.text !== String(p.r.no)) slot.tag.text = String(p.r.no);
      slot.tag.style.fill = ink;
      slot.tag.scale.set(size / 26);
      slot.tag.position.set(tag[0], tag[1]);
    });
    for (let i = placed.length; i < this.pool.length; i++) this.pool[i]!.box.visible = false;
    this.fx.clear();
    if (s.going >= 2) for (let i = 0; i < 140; i++) {
      const x = (rnd(i) * w + s.clock * 120) % w;
      const y = (rnd(i + 50) * h + s.clock * 900) % h;
      this.fx.moveTo(x, y).lineTo(x - 3, y + 14).stroke({ width: 1, color: 0xdbe8ff, alpha: 0.45 });
    }
    // 奔跑揚起的草屑與沙
    if (s.tl && s.raceT > 0.5 && s.shot !== "sky") placed.forEach((p, i) => {
      for (let n = 0; n < 5; n++) {
        const age = (s.clock * 2.4 + rnd(i * 9 + n)) % 1;
        const q = pj.point(v3(p.pos.x - p.dir.x * (1 + age * 2.2), p.pos.y - p.dir.y * (1 + age * 2.2), 0.1 + Math.sin(age * Math.PI) * 0.7 * rnd(n + i)));
        if (q) this.fx.circle(q[0], q[1], Math.max(0.6, 0.06 * q[3])).fill({ color: s.dirt ? 0xd8b48a : 0x2f5f2a, alpha: 0.8 * (1 - age) });
      }
    });
  }
}
