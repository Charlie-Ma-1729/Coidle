import { TICKS_PER_DAY, type MallState } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { TrackRepo, type ActionRow, type VentureDailyRow } from "../db/trackRepo";
import { toCsv } from "./metrics";

// 追蹤器：記玩家的寫入操作與每日經營快照，供日後覆盤（docs/overseer.md「追蹤器」）。
// 任何寫入失敗都只印 log，絕不影響玩家操作。

export const ACTION_KEEP_MS = 90 * 86_400_000;
export const ACTION_MAX_ROWS = 2_000_000;
const DETAIL_MAX = 2000;
const DAY = 86_400_000;

/** 不記的路由：帳號密碼、推播訂閱（內容是金鑰）、管理 API（已有稽核紀錄） */
const SKIP = /^\/api\/(admin\/|auth\/|push\/|notify\/|me\/(password|delete))/;
const SECRET = /pass|secret|token|cookie|^code$|invite_?code|endpoint|^auth$|p256dh|^key$|api_?key/i;

export function redact(v: unknown, depth = 0): unknown {
  if (depth > 5) return "…";
  if (typeof v === "string") return v.length > 200 ? `${v.slice(0, 200)}…` : v;
  if (Array.isArray(v)) return v.slice(0, 30).map((x) => redact(x, depth + 1));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) ? "***" : redact(x, depth + 1)]));
  return v;
}

export const trackable = (method: string, route: string): boolean => method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && route.startsWith("/api/") && !SKIP.test(route);

export interface TrackedRequest {
  method: string;
  /** 比對到的路由樣板（/api/malls/:id/commands），不是原始網址 */
  route: string;
  params: Record<string, string>;
  body: unknown;
  status: number;
  error: string;
  user: { id: number; username: string };
}

/** 動作代號：指令用 `cmd.<type>`（事業指令再加動作名），其他用路由樣板 */
export function actionName(r: Pick<TrackedRequest, "route" | "params" | "body" | "method">): string {
  if (r.route === "/api/malls/:id/commands") {
    const c = (r.body as { command?: { type?: unknown; action?: unknown } } | undefined)?.command;
    const type = typeof c?.type === "string" ? c.type.slice(0, 40) : "?";
    return typeof c?.action === "string" ? `cmd.${type}.${c.action.slice(0, 40)}` : `cmd.${type}`;
  }
  const path = r.route.slice("/api/".length).replace(/:action/g, (r.params.action ?? ":action").slice(0, 40));
  return r.method === "POST" ? path : `${r.method.toLowerCase()} ${path}`;
}

function mallOf(r: TrackedRequest): number | null {
  const fromPath = r.route.startsWith("/api/malls/:id") ? r.params.id : r.params.mid;
  const v = Number(fromPath ?? (r.body as { mallId?: unknown } | undefined)?.mallId);
  return Number.isInteger(v) && v > 0 ? v : null;
}

export interface TrackerHost {
  serverTick(): number;
  summary(mallId: number): { funds: number } | null;
  /** 只讀取目前存著的狀態 */
  peek(mallId: number): MallState | null;
}

type VentureLike = { name?: string; cash?: number; profit?: number; assets?: Record<string, number>; last?: { revenue: number; cost: number } };

export class Tracker {
  readonly db: TrackRepo;
  private mallDay = new Map<number, number>();
  private ventureDay = new Map<number, number>();

  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: TrackerHost,
    private readonly dayOffsetHours = Number(process.env.METRICS_TZ_OFFSET_HOURS ?? 8),
  ) {
    this.db = new TrackRepo(repo.db);
  }

  private guard(what: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      console.error(`[track] ${what} failed`, e);
    }
  }

  dayKey(ts: number): string {
    return new Date(ts + this.dayOffsetHours * 3_600_000).toISOString().slice(0, 10);
  }

  action(r: TrackedRequest): void {
    this.guard("action", () => {
      const mallId = mallOf(r);
      const body = r.route === "/api/malls/:id/commands" ? (r.body as { command?: unknown } | undefined)?.command : r.body;
      const params = Object.fromEntries(Object.entries(r.params).filter(([k]) => k !== "id" && k !== "action"));
      const detail = { ...(Object.keys(params).length ? { params } : {}), ...(body && typeof body === "object" ? { body: redact(body) } : {}) };
      const json = JSON.stringify(detail);
      this.db.addAction({
        ts: this.now(),
        user_id: r.user.id,
        username: r.user.username,
        mall_id: mallId,
        action: actionName(r),
        ok: r.status < 400 ? 1 : 0,
        status: r.status,
        error: r.error.slice(0, 200),
        game_day: Math.floor(this.host.serverTick() / TICKS_PER_DAY),
        sandbox: mallId !== null && this.repo.isSandbox(mallId) ? 1 : 0,
        detail: json.length > DETAIL_MAX ? JSON.stringify({ truncated: json.slice(0, DETAIL_MAX) }) : json,
      });
    });
  }

  /** 商場狀態存檔時呼叫：商場時鐘跨到新的遊戲日才記一列。測試商場不記（集團本部只記事業） */
  snapshot(mallId: number, s: MallState): void {
    this.guard("snapshot", () => {
      const day = Math.floor(s.tick / TICKS_PER_DAY);
      let mallLast = this.mallDay.get(mallId);
      let ventureLast = this.ventureDay.get(mallId);
      if (mallLast === undefined) this.mallDay.set(mallId, (mallLast = this.db.lastMallDay(mallId)));
      if (ventureLast === undefined) this.ventureDay.set(mallId, (ventureLast = this.db.lastVentureDay(mallId)));
      if (day <= mallLast && day <= ventureLast) return;
      const groupId = this.repo.groupOfHq(mallId);
      const sandbox = this.repo.isSandbox(mallId);
      if (day > mallLast) {
        this.mallDay.set(mallId, day);
        if (!sandbox && groupId === null) this.db.putMallDay(mallId, day, this.now(), mallSnapshot(s));
      }
      if (day > ventureLast) {
        this.ventureDay.set(mallId, day);
        if (!sandbox || groupId !== null) for (const v of ventureRows(mallId, groupId, s, day, this.now())) this.db.putVentureDay(v);
      }
    });
  }

  /** 全服經濟：每個真實日一列，當天內重複呼叫就覆蓋 */
  economy(extra: Record<string, number> = {}): void {
    this.guard("economy", () => {
      const t = this.now();
      const key = this.dayKey(t);
      const dayStart = Date.parse(`${key}T00:00:00Z`) - this.dayOffsetHours * 3_600_000;
      let mallFunds = 0;
      let ventureCash = 0;
      let treasuries = 0;
      let malls = 0;
      let ventures = 0;
      for (const id of this.repo.allMallIds()) {
        const hq = this.repo.groupOfHq(id) !== null;
        if (!hq && this.repo.isSandbox(id)) continue;
        const s = this.host.peek(id);
        if (!s) continue;
        if (!hq) {
          malls++;
          mallFunds += s.funds;
        }
        treasuries += s.group?.treasury ?? 0;
        for (const v of Object.values((s.ventures ?? {}) as Record<string, VentureLike | undefined>)) {
          if (!v) continue;
          ventures++;
          ventureCash += v.cash ?? 0;
        }
      }
      this.db.putEconomy(key, t, {
        malls,
        mallFunds: Math.round(mallFunds),
        treasuries: Math.round(treasuries),
        ventures,
        ventureCash: Math.round(ventureCash),
        players: this.repo.countPlayers(),
        ...this.db.economyTotals(dayStart),
        ...extra,
      });
    });
  }

  /** 把最近的原始紀錄彙總成每日列 */
  rollup(): void {
    this.guard("rollup", () => {
      // 從昨天 00:00 起重算（整天重算，避免只算到半天蓋掉完整的列）
      const start = Date.parse(`${this.dayKey(this.now() - DAY)}T00:00:00Z`) - this.dayOffsetHours * 3_600_000;
      this.db.rollupActions(start, this.dayOffsetHours * 3_600_000);
    });
  }

  /** 每小時呼叫 */
  hourly(extra: Record<string, number> = {}): void {
    this.rollup();
    this.guard("prune", () => this.db.pruneActions(this.now() - ACTION_KEEP_MS, ACTION_MAX_ROWS));
    this.economy(extra);
  }
}

export function mallSnapshot(s: MallState): Record<string, number | string | null> {
  const slots = s.slots ?? [];
  const tax = s.tax;
  return {
    level: s.level,
    funds: Math.round(s.funds),
    localRep: Math.round(s.localRep * 10) / 10,
    touristHeat: Math.round(s.touristHeat * 10) / 10,
    cleanliness: Math.round(s.cleanliness),
    equipment: Math.round(s.equipment),
    cleaningLevel: s.cleaningLevel,
    maintenanceLevel: s.maintenanceLevel,
    directShops: s.shops.filter((x) => x.mode === "direct").length,
    leaseShops: s.shops.filter((x) => x.mode === "lease").length,
    legacySlots: slots.filter((x) => x.legacy).length,
    facilities: s.facilities?.length ?? 0,
    techDone: s.tech?.done.length ?? 0,
    techJobs: s.tech?.jobs.length ?? 0,
    loanOwed: Math.round((s.finance?.loans ?? []).reduce((a, l) => a + l.outstanding, 0)),
    insurance: s.finance?.insurance ?? 0,
    taxDue: Math.round((tax?.bills ?? []).reduce((a, b) => a + b.amount + b.lateFee - b.paid, 0)),
    taxPaid: Math.round(Object.values(tax?.totalPaid ?? {}).reduce((a, n) => a + n, 0)),
    station: s.site?.station ?? null,
  };
}

export function ventureRows(mallId: number, groupId: number | null, s: MallState, day: number, at: number): VentureDailyRow[] {
  return Object.entries((s.ventures ?? {}) as Record<string, VentureLike | undefined>).flatMap(([vkey, v]) =>
    v
      ? [
          {
            mall_id: mallId,
            vkey,
            day,
            recorded_at: at,
            group_id: groupId,
            group_name: s.group?.name ?? "",
            name: v.name ?? vkey,
            cash: Math.round(v.cash ?? 0),
            profit: Math.round(v.profit ?? 0),
            revenue: Math.round(v.last?.revenue ?? 0),
            cost: Math.round(v.last?.cost ?? 0),
            assets: Object.values(v.assets ?? {}).reduce((a, n) => a + n, 0),
          },
        ]
      : [],
  );
}

// ── 匯出
export const ACTION_CSV = ["ts", "user_id", "username", "mall_id", "action", "ok", "status", "error", "game_day", "sandbox", "detail"] satisfies (keyof ActionRow)[];

/** CSV 公式注入：開頭是 = + - @ 的文字前面加單引號 */
export function safeCsv(rows: object[], columns: string[]): string {
  const safe = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v])));
  return "﻿" + toCsv(safe, columns);
}
