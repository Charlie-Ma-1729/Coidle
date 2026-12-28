// 職業運動的 Pixi 場景：棒球轉播、足球轉播（俯視，重播最近一場的事件）、球場與設施（看台人數照實際觀眾）。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, type Text } from "pixi.js";
import type { SportsMatchView, SportsMyClub } from "@coidle/shared";
import { lifeBegin, lifeEnd, retireApp } from "../../../ui/pixiLife";
import { PARK_SPOTS, teamSpots, type Rect } from "./spots";
import { man, OURS, text, THEIRS } from "./draw";
import { ballpark, lightTower, pitch } from "./fields";
import { drawRoom, ROOM_H, type RoomId } from "./rooms";

export type StageData =
  | { mode: "bb" | "sc"; match: SportsMatchView | null; us: string; fast?: boolean; live?: { start: number; end: number } }
  | { mode: "room"; room: RoomId; sport: "baseball" | "soccer"; club: SportsMyClub }
  | { mode: "office"; club: SportsMyClub; draft: string[] }
  | { mode: "park"; sport: "baseball" | "soccer"; club: SportsMyClub; rain?: boolean };

/** 播到第幾筆事件（畫面上方的記分表由 DOM 畫，手機上字才看得清楚） */
export interface Frame {
  id: number;
  i: number;
  /** 這一筆的結果揭曉了沒 */
  shown: boolean;
  over: boolean;
}

export const W = 800;
export const H = 500;
type Pt = [number, number];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class SportsStage {
  private app: Application | null = null;
  private dead = false;
  private root = new Container();
  private t = 0;
  private data: StageData | null = null;
  private key = "";
  private update: ((dt: number) => void) | null = null;

  private said = "";

  constructor(
    private readonly host: HTMLElement,
    private readonly onFrame?: (f: Frame) => void,
  ) {}

  async start(): Promise<void> {
    const app = new Application();
    lifeBegin();
    try {
      await app.init({ background: 0x10202c, width: W, height: H, antialias: true, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true });
    } catch {
      lifeEnd(null);
      return;
    }
    lifeEnd(app);
    if (this.dead) return void retireApp(app, true, { children: true });
    this.app = app;
    app.canvas.style.width = "100%";
    app.canvas.style.height = "auto";
    app.canvas.style.display = "block";
    this.host.appendChild(app.canvas);
    app.stage.addChild(this.root);
    app.ticker.add((tk) => {
      this.t += tk.deltaMS / 1000;
      this.update?.(tk.deltaMS / 1000);
    });
    if (this.data) this.build();
  }

  set(data: StageData): void {
    const key = data.mode === "room" ? `room|${data.room}|${JSON.stringify(data.club.fac)}|${data.club.ticket}|${data.club.seasonTicket}|${data.club.stadium}|${data.club.naming?.sponsor}|${data.club.youth.length}|${data.club.lastGate}|${data.club.roster.filter((p) => p.hurtDays).length}` : data.mode === "office" ? `office|${data.club.roster.length}|${data.club.youth.length}|${data.club.manager?.name}|${data.draft.join()}` : data.mode === "park" ? `park|${data.sport}|${JSON.stringify(data.club.fac)}|${data.club.shops.length}|${data.club.lastGate}|${data.club.name}|${data.club.stadium}|${data.rain}|${data.club.books.cur >= 0}` : `${data.mode}|${data.match?.id ?? 0}|${data.fast}|${data.live?.start}|${data.match?.out.bb?.length ?? data.match?.out.sc?.length ?? 0}`;
    if (key === this.key) return;
    this.key = key;
    this.data = data;
    if (this.app) this.build();
  }

  /**
   * 播到哪裡。重播照自己的時鐘循環；直播照現實時間把事件平均分在時段裡，
   * 每個事件先播 STEP 秒動畫，之後停在結果（after）等下一個。
   */
  private position(n: number, STEP: number): { at: number; after: boolean } {
    const live = this.data && "live" in this.data ? this.data.live : undefined;
    if (!live) return { at: this.t % (n * STEP + 6), after: false };
    const slot = (live.end - live.start) / n;
    const gone = Math.max(0, Date.now() - live.start);
    const i = Math.floor(gone / slot);
    if (i >= n) return { at: n * STEP, after: false };
    const sec = (gone - i * slot) / 1000;
    return { at: i * STEP + Math.min(sec, STEP * 0.999), after: sec > STEP * 1.6 };
  }

  /** events 是播放中的清單（快轉時是篩過的），回報的是它在完整事件裡的位置 */
  private tell<E>(m: SportsMatchView, all: E[] | undefined, e: E | undefined, shown: boolean, over: boolean): void {
    if (!this.onFrame) return;
    const next: Frame = { id: m.id, i: e && all ? all.indexOf(e) : -1, shown, over };
    const said = JSON.stringify(next);
    if (said === this.said) return;
    this.said = said;
    this.onFrame(next);
  }

  destroy(): void {
    this.dead = true;
    if (this.app) retireApp(this.app, true, { children: true });
    this.app = null;
  }

  private build(): void {
    for (const c of this.root.removeChildren()) c.destroy({ children: true });
    this.update = null;
    this.said = "";
    this.t = 0;
    const d = this.data!;
    const app = this.app!;
    const height = d.mode === "room" ? ROOM_H : H;
    if (app.screen.height !== height) {
      app.renderer.resize(W, height);
      app.canvas.style.width = "100%";
      app.canvas.style.height = "auto";
    }
    this.data = d;
    if (d.mode === "room") {
      const tick = drawRoom(this.root, d.room, d.club, d.sport);
      tick(0);
      this.update = () => tick(this.t);
    } else if (d.mode === "office") this.office(d.club, d.draft);
    else if (d.mode === "park") {
      this.park(d.sport, d.club);
      if (d.club.stadium === "own" && d.club.fac.roof) this.root.addChild(new Graphics().ellipse(400, 160, 180, 60).fill({ color: 0xdfe8f0, alpha: 0.55 }).stroke({ color: 0xffffff, width: 3 }));
      if (d.rain) this.weather(false, true);
    } else {
      if (d.mode === "bb") this.baseball(d.match, d.us, !!d.fast);
      else this.soccer(d.match, d.us, !!d.fast);
      this.weather(!!d.match?.night, !!d.match?.rain);
    }
  }

  /** 夜間照明與雨 */
  private weather(night: boolean, rain: boolean): void {
    if (night) {
      const dark = new Graphics().rect(0, 80, W, H - 80).fill({ color: 0x050a1e, alpha: 0.32 });
      for (const x of [60, 740]) dark.circle(x, 110, 60).fill({ color: 0xfff6c0, alpha: 0.16 }).circle(x, 110, 9).fill(0xfffbe0).rect(x - 2, 118, 4, 40).fill(0x9aa6b2);
      this.root.addChild(dark);
    }
    if (!rain) return;
    const drops = new Graphics();
    for (let i = 0; i < 220; i++) drops.moveTo((i * 97) % W, (i * 53) % H).lineTo(((i * 97) % W) - 4, ((i * 53) % H) + 12);
    drops.stroke({ color: 0xbfe0ff, width: 1, alpha: 0.6 });
    const again = new Graphics(drops.context);
    this.root.addChild(drops, again);
    const prev = this.update;
    this.update = (dt) => {
      prev?.(dt);
      drops.position.set(-((this.t * 120) % 40), (this.t * 420) % H);
      again.position.set(drops.x, drops.y - H);
    };
  }

  private crowd(layer: Container, seats: Pt[], fill: number, colors: number[]): (dt: number) => void {
    const groups = [new Graphics(), new Graphics(), new Graphics()];
    seats.forEach(([x, y], i) => {
      const taken = ((i * 7919) % 1000) / 1000 < fill;
      const g = groups[i % 3]!;
      g.circle(x, y, 2.6).fill(taken ? colors[(i * 31) % colors.length]! : 0x2b3947);
    });
    for (const g of groups) layer.addChild(g);
    return () => groups.forEach((g, i) => (g.y = fill > 0.05 ? Math.sin(this.t * 4 + i * 2) * 1.2 : 0));
  }

  private board(title: string, hidden: boolean): { score: Text; line: Text; sub: Text } {
    const bg = new Graphics().roundRect(150, 8, 500, 66, 10).fill({ color: 0x05090e, alpha: 0.88 }).stroke({ color: 0x3b5266, width: 2 });
    const sub = text(title, 12, 0x9fb6c8, false);
    const score = text("", 22);
    const line = text("", 14, 0xffd76a);
    sub.anchor.set(0.5);
    score.anchor.set(0.5);
    line.anchor.set(0.5);
    sub.position.set(400, 19);
    score.position.set(400, 40);
    line.position.set(400, 62);
    this.root.addChild(bg, sub, score, line);
    bg.visible = sub.visible = score.visible = line.visible = !hidden;
    return { score, line, sub };
  }

  private baseball(m: SportsMatchView | null, us: string, fast: boolean): void {
    const field = new Graphics();
    field.rect(0, 0, W, H).fill(0x10202c);
    field.ellipse(400, 300, 396, 256).fill(0x32475a);
    for (let k = 0; k < 24; k++) {
      const rad = (k / 24) * Math.PI * 2;
      field.moveTo(400 + Math.cos(rad) * 352, 300 + Math.sin(rad) * 214).lineTo(400 + Math.cos(rad) * 396, 300 + Math.sin(rad) * 256).stroke({ color: 0x55708a, width: 3 });
    }
    ballpark(field);
    for (const x of [34, 766]) lightTower(field, x, 112, 46, 3);
    const home: Pt = [400, 455];
    const first: Pt = [500, 375];
    const second: Pt = [400, 295];
    const third: Pt = [300, 375];
    this.root.addChild(field);
    const seats: Pt[] = [];
    for (let ring = 0; ring < 5; ring++) for (let a = 0; a < 150; a++) {
      const rad = (a / 150) * Math.PI * 2;
      const x = 400 + Math.cos(rad) * (356 + ring * 8.5);
      const y = 300 + Math.sin(rad) * (219 + ring * 8);
      if (y > 85 && y < 496) seats.push([x, y]);
    }
    const wave = this.crowd(this.root, seats, m ? Math.min(1, m.gate / 36_000) : 0.08, [OURS, THEIRS, 0xffe08a, 0xffffff]);

    const usHome = !m || m.homeName === us;
    const defColor = (half: number) => ((half === 0) === usHome ? OURS : THEIRS);
    const posts: Pt[] = [[400, 372], [400, 476], [512, 362], [450, 318], [288, 362], [350, 318], [220, 250], [400, 190], [580, 250]];
    const fielders = posts.map((p) => {
      const s = man(defColor(0));
      s.position.set(...p);
      this.root.addChild(s);
      return s;
    });
    const batter = man(defColor(1), 1.15);
    batter.position.set(382, 455);
    this.root.addChild(batter);
    const runners = [first, second, third].map((p) => {
      const s = man(defColor(1));
      s.position.set(p[0] + 8, p[1] - 6);
      s.visible = false;
      this.root.addChild(s);
      return s;
    });
    const ball = new Graphics().circle(0, 0, 4).fill(0xffffff).stroke({ color: 0xd33, width: 1 });
    this.root.addChild(ball);
    const call = text("", 30, 0xffe08a);
    call.anchor.set(0.5);
    call.position.set(400, 120);
    this.root.addChild(call);
    const b = this.board(m ? `${m.label}｜觀眾 ${m.gate.toLocaleString()} 人` : "球場開放練習中", !!this.onFrame && !!m);
    // 精華：只播得分、長打和三振
    const events = (m?.out.bb ?? []).filter((e) => !fast || e.runs > 0 || e.res === "全壘打" || e.res === "二安" || e.res === "三安" || e.res === "三振");
    const STEP = fast ? 1.6 : 2.4;
    const paint = (half: number) => {
      fielders.forEach((f) => ((f.children[0] as Graphics).tint = 0xffffff));
      for (const [list, color] of [[fielders, defColor(half)], [[batter, ...runners], defColor(half === 0 ? 1 : 0)]] as const)
        for (const s of list) {
          const fresh = man(color);
          s.removeChildren().forEach((c) => c.destroy());
          s.addChild(...fresh.removeChildren());
          fresh.destroy();
        }
    };
    let half = -1;
    this.update = () => {
      wave(0);
      fielders.forEach((f, i) => (f.x = posts[i]![0] + Math.sin(this.t * 1.5 + i) * 3));
      if (!m || !events.length) {
        // 練習：傳接球
        const a = posts[Math.floor(this.t) % posts.length]!;
        const z = posts[(Math.floor(this.t) * 4 + 3) % posts.length]!;
        const k = this.t % 1;
        ball.position.set(lerp(a[0], z[0], k), lerp(a[1], z[1], k) - Math.sin(k * Math.PI) * 40);
        b.score.text = m ? `${m.awayName} ${m.out.away} － ${m.out.home} ${m.homeName}` : "還沒有比賽紀錄";
        return;
      }
      const { at } = this.position(events.length, STEP);
      const i = Math.min(events.length - 1, Math.floor(at / STEP));
      const e = events[i]!;
      const k = at >= events.length * STEP ? 1 : (at % STEP) / STEP;
      if (e.half !== half) {
        half = e.half;
        paint(half);
      }
      const prev = i > 0 ? events[i - 1]! : null;
      const shown = k > 0.6 ? e : prev && prev.half === e.half && prev.inn === e.inn && prev.outs < 3 ? prev : null;
      runners.forEach((r, n) => (r.visible = !!shown && shown.outs < 3 && !!(shown.bases & (1 << n))));
      const score = k > 0.6 ? e.score : (prev?.score ?? [0, 0]);
      b.score.text = `${m.awayName} ${score[0]} － ${score[1]} ${m.homeName}`;
      b.line.text = at >= events.length * STEP ? "比賽結束" : `${e.inn} 局${e.half === 0 ? "上" : "下"}　${k > 0.6 ? e.outs : (prev && prev.half === e.half && prev.inn === e.inn ? prev.outs : 0)} 出局　打者 ${e.bat}　投手 ${e.pit}`;
      this.tell(m, m.out.bb, e, k > 0.6, at >= events.length * STEP);
      call.text = k > 0.6 ? `${e.res}${e.runs ? `　+${e.runs} 分` : ""}` : "";
      // 球路：投球 → 打擊結果
      if (k < 0.3) ball.position.set(400, lerp(372, 450, k / 0.3));
      else {
        const u = Math.min(1, (k - 0.3) / 0.45);
        const side = ((i * 37) % 100) / 100;
        const target: Pt = e.res === "全壘打" ? [150 + side * 500, 92] : e.res === "一安" || e.res === "二安" || e.res === "三安" ? [170 + side * 460, 250 - (e.res === "一安" ? -20 : 40)] : e.res === "飛球" ? posts[6 + (i % 3)]! : e.res === "滾地" || e.res === "雙殺" ? posts[2 + (i % 4)]! : [400, 470];
        const arc = e.res === "全壘打" ? 110 : e.res === "飛球" ? 90 : e.res === "滾地" || e.res === "雙殺" ? 4 : 30;
        ball.position.set(lerp(400, target[0], u), lerp(450, target[1], u) - Math.sin(u * Math.PI) * arc);
      }
    };
  }

  private soccer(m: SportsMatchView | null, us: string, fast: boolean): void {
    const g = new Graphics();
    g.rect(0, 0, W, H).fill(0x10202c);
    g.roundRect(20, 82, 760, 410, 16).fill(0x32475a);
    pitch(g);
    for (const [x, y] of [[36, 74], [764, 74]] as const) lightTower(g, x, y, 34, 3);
    this.root.addChild(g);
    const seats: Pt[] = [];
    for (let x = 84; x <= 716; x += 8) seats.push([x, 87], [x, 95], [x, 488]);
    for (let y = 114; y <= 462; y += 8) seats.push([32, y], [42, y], [52, y], [748, y], [758, y], [768, y]);
    const wave = this.crowd(this.root, seats, m ? Math.min(1, m.gate / 24_000) : 0.06, [OURS, THEIRS, 0xffe08a, 0xffffff]);
    const usHome = !m || m.homeName === us;
    const shape: Pt[] = [[0.04, 0.5], [0.2, 0.15], [0.17, 0.38], [0.17, 0.62], [0.2, 0.85], [0.42, 0.18], [0.38, 0.4], [0.38, 0.6], [0.42, 0.82], [0.62, 0.36], [0.62, 0.64]];
    const teams = [0, 1].map((side) =>
      shape.map(([fx, fy]) => {
        const s = man((side === 0) === usHome ? OURS : THEIRS, 0.95);
        this.root.addChild(s);
        return { s, bx: 80 + 640 * (side === 0 ? fx : 1 - fx), by: 110 + 354 * fy };
      }),
    );
    const ball = new Graphics().circle(0, 0, 4.5).fill(0xffffff).stroke({ color: 0x111111, width: 1 });
    this.root.addChild(ball);
    const call = text("", 34, 0xffe08a);
    call.anchor.set(0.5);
    call.position.set(400, 150);
    this.root.addChild(call);
    const b = this.board(m ? `${m.label}｜觀眾 ${m.gate.toLocaleString()} 人` : "球場開放練習中", !!this.onFrame && !!m);
    const events = (m?.out.sc ?? []).filter((e) => !fast || e.res === "進球" || e.res === "中柱" || e.res === "撲救");
    const STEP = fast ? 2.2 : 4;
    let bx = 400;
    let by = 287;
    this.update = (dt) => {
      wave(dt);
      const { at, after } = events.length ? this.position(events.length, STEP) : { at: this.t, after: false };
      const i = Math.min(events.length - 1, Math.floor(at / STEP));
      const e = events[i];
      const over = !!events.length && at >= events.length * STEP;
      // 直播時事件之間很長：播完動畫就回到傳導，比分維持
      const k = over ? 1 : after ? 0.2 : (at % STEP) / STEP;
      let tx: number;
      let ty: number;
      if (e && !over && k > 0.55 && e.res !== "黃牌" && e.res !== "受傷") {
        // 射門
        const goal = e.side === 0 ? 728 : 72;
        tx = e.res === "撲救" ? (e.side === 0 ? 700 : 100) : goal;
        ty = e.res === "偏出" ? 225 : e.res === "中柱" ? 254 : 287 + ((i * 29) % 40) - 20;
      } else {
        // 控球傳導
        const side = e ? e.side : Math.floor(this.t / 6) % 2;
        const pick = teams[side]![5 + (Math.floor(this.t * 1.3) % 6)]!;
        tx = pick.s.x + 6;
        ty = pick.s.y + 8;
      }
      const speed = Math.min(1, dt * (e && k > 0.55 ? 6 : 3.5));
      bx += (tx - bx) * speed;
      by += (ty - by) * speed;
      ball.position.set(bx, by);
      teams.forEach((team, side) => {
        const push = e && !over ? (e.side === side ? 110 * Math.min(1, k * 1.6) : -40) * (side === 0 ? 1 : -1) : 0;
        team.forEach((p, n) => {
          const chase = n === 0 ? 0.05 : 0.16;
          const gx = p.bx + (n === 0 ? 0 : push) + (bx - p.bx) * chase + Math.sin(this.t * 2 + n * 1.7 + side) * 6;
          const gy = p.by + (by - p.by) * chase + Math.cos(this.t * 1.6 + n) * 6;
          p.s.x += (gx - p.s.x) * Math.min(1, dt * 3);
          p.s.y += (gy - p.s.y) * Math.min(1, dt * 3);
          if (!p.s.x) p.s.position.set(gx, gy);
        });
      });
      if (!m) {
        b.score.text = "還沒有比賽紀錄";
        return;
      }
      const score = !events.length || over ? [m.out.home, m.out.away] : k > 0.7 || after ? e!.score : i > 0 ? events[i - 1]!.score : [0, 0];
      b.score.text = `${m.homeName} ${score[0]} － ${score[1]} ${m.awayName}`;
      b.line.text = over || !e ? "比賽結束" : `${e.min} 分　${e.who}${after ? `　${e.res}` : ""}`;
      this.tell(m, m.out.sc, e, over || after || k > 0.7, over);
      call.text = e && !over && k > 0.7 ? (e.res === "進球" ? "進球！" : e.res) : "";
    };
  }

  private label(t: string, x: number, y: number, size = 13): void {
    const n = text(t, size);
    n.anchor.set(0.5);
    n.position.set(x, y);
    this.root.addChild(n);
  }

  /** 一棟房子：屋頂、牆、窗（亮燈數） */
  private house(g: Graphics, [x, y, w, h]: Rect, wall: number, roof: number, lit: number): void {
    g.ellipse(x + w / 2, y + h - 4, w / 2, 9).fill({ color: 0x000000, alpha: 0.25 });
    g.rect(x + 8, y + h * 0.3, w - 16, h * 0.66).fill(wall);
    g.poly([x, y + h * 0.32, x + w / 2, y + 4, x + w, y + h * 0.32]).fill(roof);
    const cols = Math.max(3, Math.floor((w - 40) / 30));
    for (let i = 0; i < cols * 2; i++) g.rect(x + 22 + (i % cols) * ((w - 44) / cols), y + h * 0.4 + Math.floor(i / cols) * (h * 0.2), 16, Math.max(8, h * 0.13)).fill(i < lit ? 0xffe08a : 0x33414f);
    g.rect(x + w / 2 - 11, y + h * 0.78, 22, h * 0.18).fill(0x4a3426);
  }

  /** 球團事務所地圖：每棟建築都是一個入口 */
  private office(c: SportsMyClub, draft: string[]): void {
    const sport = c.roster.some((p) => p.pos === "投") ? "baseball" : "soccer";
    const r = Object.fromEntries(teamSpots(sport).map((x) => [x.id, x.rect])) as Record<string, Rect>;
    const g = new Graphics();
    g.rect(0, 0, W, H).fill(0x2c4a38);
    g.rect(364, 0, 14, H).fill(0x8b7f68).rect(364, 362, W - 364, 12).fill(0x8b7f68);
    const [fx, fy, fw, fh] = r.roster!;
    g.roundRect(fx, fy, fw, fh, 14).fill(0x3c8a52).stroke({ color: 0xffffff, width: 2, alpha: 0.6 });
    // 練習用的場地：同一張球場圖縮小鋪在上半部，旁邊是打擊籠／傳球牆
    const ground = new Graphics();
    if (sport === "baseball") ballpark(ground).scale.set(0.43);
    else pitch(ground).scale.set(0.45);
    ground.position.set(fx + fw / 2 - 400 * ground.scale.x, sport === "baseball" ? fy - 24 : fy - 30);
    if (sport === "baseball") {
      g.rect(fx + 10, fy + 190, 62, 84).stroke({ color: 0xcfd8e0, width: 2 });
      for (let i = 1; i < 6; i++) g.moveTo(fx + 10 + i * 10.3, fy + 190).lineTo(fx + 10 + i * 10.3, fy + 274).stroke({ color: 0xcfd8e0, width: 0.7, alpha: 0.6 });
      g.roundRect(fx + fw - 56, fy + 196, 42, 76, 6).fill(0xbb8450).rect(fx + fw - 44, fy + 204, 18, 5).rect(fx + fw - 44, fy + 258, 18, 5).fill(0xffffff);
    } else {
      for (let i = 0; i < 4; i++) g.roundRect(fx + 20 + i * 22, fy + 200, 9, 34, 4).fill(0xf2b233).circle(fx + 24 + i * 22, fy + 195, 5).fill(0xf2b233);
      g.rect(fx + fw - 74, fy + 196, 56, 34).stroke({ color: 0xffffff, width: 3 });
    }
    for (let i = 0; i < 5; i++) g.poly([fx + 40 + i * 40, fy + fh - 40, fx + 48 + i * 40, fy + fh - 60, fx + 56 + i * 40, fy + fh - 40]).fill(0xff8a3d);
    const lv = (id: string) => c.fac[id] ?? 0;
    this.house(g, r.manager!, 0xc9b79c, 0x5b6c8f, c.manager ? 6 : 0);
    this.house(g, r.medical!, 0xf0f0ea, 0xc04a55, lv("medical") * 2);
    this.house(g, r.scout!, 0xb9c4d8, 0x4a5a8a, lv("scout"));
    this.house(g, r.market!, 0xd8c08a, 0x8a5a2a, 4);
    const sleepers = sport === "baseball" ? c.roster.filter((p) => p.dev || p.age <= 22).length : c.youth.length;
    this.house(g, r.youth!, 0x8d6e58, 0x6a4a3a, sleepers);
    const [mx, my] = r.medical!;
    g.rect(mx + 89, my + 14, 12, 26).fill(0xffffff).rect(mx + 82, my + 21, 26, 12).fill(0xffffff);
    this.root.addChild(g, ground);

    const first = c.roster.filter((p) => !p.dev && !p.farm && !p.hurtDays).slice(0, 14);
    const farm = c.roster.filter((p) => (p.dev || p.farm) && !p.hurtDays).slice(0, 10);
    const hurt = c.roster.filter((p) => p.hurtDays).slice(0, 5);
    const men = [...first.map(() => OURS), ...farm.map(() => 0x9ad07a)].map((color) => {
      const s = man(color, 0.95);
      this.root.addChild(s);
      return s;
    });
    hurt.forEach((_, i) => {
      const s = man(0x888888, 0.8);
      s.position.set(r.medical![0] + 30 + i * 30, r.medical![1] + 126);
      this.root.addChild(s);
    });
    const boss = man(0x222222, 1.3);
    this.root.addChild(boss);
    if (draft.length) {
      this.root.addChild(new Graphics().roundRect(16, 6, 768, 56, 8).fill(0x0b1220).stroke({ color: 0xffd76a, width: 2 }));
      this.label("選秀會場・注目新人", 400, 20, 13);
      this.label(draft.join("　"), 400, 44, 12);
    }
    this.update = () => {
      boss.position.set(fx + fw / 2 + Math.sin(this.t * 0.6) * 100, fy + 150);
      men.forEach((s, i) => {
        const lane = i % 4;
        const k = (this.t * (0.08 + lane * 0.015) + i * 0.137) % 1;
        s.position.set(fx + 24 + (k < 0.5 ? k * 2 : 2 - k * 2) * (fw - 48), fy + 172 + lane * 30 + Math.sin(this.t * 7 + i) * 2);
      });
    };
  }

  /** 球場園區地圖：球場、大螢幕、攤商街、周邊商店、辦公室、收支看板 */
  private park(sport: "baseball" | "soccer", c: SportsMyClub): void {
    const lv = (id: string) => c.fac[id] ?? 0;
    const r = Object.fromEntries(PARK_SPOTS.map((x) => [x.id, x.rect])) as Record<string, Rect>;
    const g = new Graphics();
    g.rect(0, 0, W, H).fill(0x24452f);
    g.rect(0, 432, W, 68).fill(0x3a4150);
    for (let x = 10; x < W; x += 50) g.rect(x, 464, 26, 4).fill(0xd8d8c0);
    const [sx, sy, sw, sh] = r.stadium!;
    const cx = sx + sw / 2;
    const cy = sy + sh / 2;
    const tiers = 2 + Math.min(4, lv("seats"));
    const rx = 100;
    const ry = 66;
    g.ellipse(cx, cy, rx + tiers * 14, ry + tiers * 10).fill(c.stadium === "own" ? 0xa9b8c9 : 0x7f8c9c).stroke({ color: 0xd4dde6, width: 3 });
    g.ellipse(cx, cy, rx, ry).fill(0x276b3c);
    for (let k = 0; k < 16; k++) {
      const rad = (k / 16) * Math.PI * 2;
      g.moveTo(cx + Math.cos(rad) * rx, cy + Math.sin(rad) * ry).lineTo(cx + Math.cos(rad) * (rx + tiers * 14), cy + Math.sin(rad) * (ry + tiers * 10)).stroke({ color: 0x5f6d7d, width: 2 });
    }
    const turf = new Graphics();
    if (sport === "baseball") ballpark(turf).scale.set(0.285);
    else pitch(turf).scale.set(0.25);
    turf.position.set(cx - 400 * turf.scale.x, cy - (sport === "baseball" ? 292 : 287) * turf.scale.y);
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) lightTower(g, cx + dx * (rx + tiers * 10), cy + dy * (ry + tiers * 8) - 24, 30, 1 + lv("screen"));
    // 大螢幕與燈柱
    const [px, py, pw] = r.screen!;
    g.rect(px + pw / 2 - 4, py + 44, 8, 34).fill(0x9aa6b2).roundRect(px + 20, py + 2, pw - 40, 46, 5).fill(lv("screen") ? 0x2bb6ff : 0x4a5564).stroke({ color: 0xdfe8f0, width: 2 });
    for (let i = 0; i < lv("screen"); i++) g.circle(px + 4 + i * 8, py + 8, 4).fill(0xfff3b0).circle(px + pw - 4 - i * 8, py + 8, 4).fill(0xfff3b0);
    // 攤商街：照實際招到的攤位
    const [ax, ay, aw, ah] = r.stalls!;
    g.roundRect(ax, ay, aw, ah, 10).fill(0xb9b0a0);
    for (let i = 0; i < 10; i++) {
      const x = ax + 14 + (i % 2) * 82;
      const y = ay + 8 + Math.floor(i / 2) * 37;
      const sh2 = c.shops.find((q) => q.slot === i);
      if (!sh2) {
        g.roundRect(x, y + 8, 64, 24, 3).stroke({ color: 0x8a7a66, width: 2 });
        continue;
      }
      g.rect(x + 4, y + 16, 56, 18).fill(0xf2eee0).poly([x, y + 18, x + 32, y + 3, x + 64, y + 18]).fill(sh2.brand ? 0xffc83d : 0xd8573f);
      for (let k = 0; k < sh2.level; k++) g.circle(x + 16 + k * 16, y + 25, 4).fill(0xff8a3d);
    }
    // 周邊商店
    const [gx, gy, gw, gh] = r.goods!;
    g.rect(gx + 8, gy + 34, gw - 16, gh - 38).fill(0xf2eee0);
    for (let i = 0; i < 7; i++) g.rect(gx + 4 + i * 24, gy + 18, 24, 20).fill(i % 2 ? 0xffffff : OURS);
    for (let i = 0; i < lv("fanzone"); i++) g.roundRect(gx + 18 + i * 29, gy + 52, 20, 24, 4).fill(OURS);
    this.house(g, r.office!, 0xc9d2e0, 0x35506e, c.stadium === "own" ? 6 : c.stadium === "designated" ? 3 : 1);
    const [bx, by, bw, bh] = r.finance!;
    g.roundRect(bx, by, bw, bh, 8).fill(0x0b1220).stroke({ color: 0x3b5266, width: 3 });
    const net = c.books.cur;
    for (let i = 0; i < 6; i++) g.rect(bx + 22 + i * 24, by + bh - 20 - (14 + ((i * 17) % 34)), 14, 14 + ((i * 17) % 34)).fill(net >= 0 ? 0x57d08a : 0xe0573f);
    this.root.addChild(g, turf);

    const seats: Pt[] = [];
    for (let ring = 0; ring < tiers; ring++) for (let a = 0; a < 70 + ring * 10; a++) {
      const rad = (a / (70 + ring * 10)) * Math.PI * 2;
      seats.push([cx + Math.cos(rad) * (rx + 9 + ring * 14), cy + Math.sin(rad) * (ry + 7 + ring * 10)]);
    }
    const wave = this.crowd(this.root, seats, c.capacity ? c.lastGate / c.capacity : 0, [OURS, 0xffe08a, 0xffffff]);
    const fans = Array.from({ length: Math.min(36, Math.round(c.lastGate / 900) + 4) }, (_, i) => {
      const s = man([OURS, 0xffe08a, 0x9ad07a, 0xc9a0ff][i % 4]!, 0.7);
      this.root.addChild(s);
      return s;
    });
    const players = Array.from({ length: 7 }, () => {
      const s = man(OURS, 0.75);
      this.root.addChild(s);
      return s;
    });
    this.label(`${c.name}｜容量 ${c.capacity.toLocaleString()}｜上一場 ${c.lastGate.toLocaleString()} 人`, cx, 486, 14);
    this.update = (dt) => {
      wave(dt);
      fans.forEach((f, i) => {
        const k = (this.t * 0.07 + i / fans.length) % 1;
        f.position.set(lerp(i % 2 ? -20 : W + 20, cx + ((i * 13) % 80) - 40, k), lerp(450, sy + sh - 24, Math.max(0, k - 0.7) / 0.3) + Math.sin(this.t * 6 + i) * 1.5);
      });
      players.forEach((p, i) => p.position.set(cx + Math.cos(this.t * 0.5 + i * 0.9) * (18 + (i % 4) * 14), cy + Math.sin(this.t * 0.7 + i) * (12 + (i % 3) * 11)));
    };
  }
}
