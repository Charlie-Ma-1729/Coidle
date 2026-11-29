// 調度室的 Pixi 場景（320×200 邏輯座標、整數放大）：左側倉庫、車庫與待命車、右側近畿地圖與出勤車。
// 只在事業頁打開時才動態載入（見 LogisticsMapView.tsx）。動畫只是示意，帳目以伺服器為準。
import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import { CITIES, GARAGE, ROUTE_PATHS, STAGE_H, STAGE_W, planVehicles, vehiclePos, type StageSnap, type StageVehicle } from "./LogisticsStage.sim";

const VEH_COLOR: Record<string, number> = { van: 0xf2c14e, ebike: 0x7bd88f, t2: 0xe8985e, trucks: 0xc9d1e0, reefer: 0x7fd4f5, t10: 0xb085f5, trailer: 0xe06c75 };
const WH_COLOR: Record<string, number> = { wh_dry: 0x8a93a6, cold: 0x9fd8f0, wh_frozen: 0xdff4ff, wh_hazmat: 0xe5c84c, wh_xdock: 0xb0b8c8, wh_sort: 0xf0a050 };

export class LogisticsStage {
  private app!: Application;
  private world = new Container();
  private bg = new Graphics();
  private dyn = new Graphics();
  private labels = new Container();
  private snap: StageSnap | null = null;
  private plan: StageVehicle[] = [];
  private day = 0;
  private time = 0;
  private destroyed = false;
  private ro: ResizeObserver | null = null;

  private constructor(private host: HTMLElement) {}

  static async create(host: HTMLElement): Promise<LogisticsStage> {
    const s = new LogisticsStage(host);
    const app = new Application();
    await app.init({ background: 0x0a0e1d, resizeTo: host, antialias: false, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: true, roundPixels: true });
    if (s.destroyed) {
      app.destroy(true, { children: true });
      return s;
    }
    s.app = app;
    host.appendChild(app.canvas);
    app.canvas.style.display = "block";
    s.ro = new ResizeObserver(() => {
      if (s.destroyed || !s.app) return;
      s.app.resize();
      s.fit();
    });
    s.ro.observe(host);
    s.world.addChild(s.bg, s.labels, s.dyn);
    app.stage.addChild(s.world);
    app.ticker.add((t) => s.tick(t.deltaMS / 1000));
    return s;
  }

  setSnap(snap: StageSnap, day: number): void {
    this.snap = snap;
    this.day = day;
    this.plan = planVehicles(snap, day);
    this.drawStatic();
    this.fit();
  }

  destroy(): void {
    this.destroyed = true;
    this.ro?.disconnect();
    if (this.app) {
      this.app.ticker.stop();
      this.app.destroy(true, { children: true });
    }
  }

  private fit(): void {
    if (!this.app) return;
    const sw = this.app.screen.width;
    const sh = this.app.screen.height;
    const raw = Math.min(sw / STAGE_W, sh / STAGE_H);
    const scale = raw >= 1 ? Math.floor(raw * 4) / 4 : raw; // 四分之一級距：夠銳利，又不會在窄畫面浪費空間
    this.world.scale.set(scale);
    this.world.position.set(Math.round((sw - STAGE_W * scale) / 2), Math.round((sh - STAGE_H * scale) / 2));
  }

  private drawStatic(): void {
    const g = this.bg;
    g.clear();
    for (const c of this.labels.removeChildren()) c.destroy();
    const label = (text: string, x: number, y: number, fill = 0xdfe6f5, size = 7): void => {
      const t = new Text({ text, style: { fontSize: size, fill, fontFamily: "sans-serif" }, resolution: 3 });
      t.position.set(x, y);
      this.labels.addChild(t);
    };
    const snap = this.snap;
    // 地面與地圖底色
    g.rect(0, 0, STAGE_W, STAGE_H).fill(0x121a2e);
    g.rect(180, 12, 134, 176).fill(0x16223a).stroke({ width: 1, color: 0x2a3a5c });
    g.rect(6, 90, 150, 100).fill(0x1b2338);
    // 電光貨單板
    g.rect(6, 8, 164, 26).fill(0x05080f).stroke({ width: 1, color: 0x3a8f6a });
    if (snap) {
      const total = snap.routes.reduce((n, r) => n + r.demand, 0);
      const placed = snap.routes.reduce((n, r) => n + r.placed, 0);
      const w = total > 0 ? Math.round((156 * Math.min(1, placed / total))) : 0;
      g.rect(10, 26, 156, 4).fill(0x14301f);
      g.rect(10, 26, w, 4).fill(0x4de08a);
    }
    // 路線
    if (snap) {
      for (const r of snap.routes) {
        const path = ROUTE_PATHS[r.id]!;
        const color = r.open ? (r.placed > 0 ? 0x4de08a : 0x66708a) : 0x2a3350;
        g.moveTo(path[1]![0], path[1]![1]);
        for (let i = 2; i < path.length; i++) g.lineTo(path[i]![0], path[i]![1]);
        g.stroke({ width: r.open ? 1 + r.load * 2 : 1, color, alpha: r.open ? 0.9 : 0.4 });
      }
    }
    for (const c of CITIES) {
      g.circle(c.at[0], c.at[1], 2.5).fill(0xf2f4ff);
      label(c.name, c.at[0] + 4, c.at[1] - 4, 0xaab6d4, 6);
    }
    label("近畿・幹線", 184, 14, 0x7f8db0, 6);
    label("車庫", GARAGE[0] - 34, GARAGE[1] - 6, 0xaab6d4, 6);
    label("倉庫", 10, 92, 0x7f8db0, 6);
    if (snap) {
      const total = snap.routes.reduce((n, r) => n + r.demand, 0);
      const placed = snap.routes.reduce((n, r) => n + r.placed, 0);
      label(`今日貨單 ${Math.round(placed)}／${Math.round(total)} 趟　利用率 ${Math.round(snap.util * 100)}%`, 10, 12, 0x6ff0a8, 8);
      label(snap.hasEvent ? "⚠ 有待處理事件" : `車隊 ${snap.total} 輛`, 10, 36, snap.hasEvent ? 0xff8f8f : 0x9fb0d0, 6);
    }
    // 車庫
    g.rect(GARAGE[0] - 38, GARAGE[1] - 8, 76, 34).fill(0x2a3350).stroke({ width: 1, color: 0x55618a });
    // 倉庫：一種一棟，格數＝數量，填色＝使用率
    let x = 12;
    for (const w of snap?.warehouses ?? []) {
      const col = WH_COLOR[w.id] ?? 0x8a93a6;
      for (let i = 0; i < Math.min(3, w.n); i++) {
        g.rect(x, 100 + i * 0, 22, 22).fill(0x232c44).stroke({ width: 1, color: col });
        const fillH = Math.round(18 * Math.min(1, w.fill));
        g.rect(x + 2, 100 + 20 - fillH, 18, fillH).fill({ color: col, alpha: 0.7 });
        x += 26;
        if (x > 120) break;
      }
      if (x > 120) break;
    }
  }

  private tick(dt: number): void {
    if (!this.app || !this.snap) return;
    this.fit();
    this.time += Math.min(dt, 0.1);
    const g = this.dyn;
    g.clear();
    const alert = this.snap.hasEvent && Math.floor(this.time * 2) % 2 === 0;
    if (alert) g.circle(165, 14, 3).fill(0xff5d5d);
    this.plan.forEach((v, i) => {
      const [x, y] = vehiclePos(v, i, this.time);
      const col = VEH_COLOR[v.kind] ?? 0xc9d1e0;
      const s = v.kind === "ebike" || v.kind === "van" ? 3 : v.kind === "trailer" || v.kind === "t10" ? 5 : 4;
      g.rect(Math.round(x) - s / 2, Math.round(y) - s / 2, s, s).fill(col);
    });
    if (this.snap.fatigue >= 70) g.rect(168, 36, 4, 4).fill(0xff9f43);
  }
}
