import type { MemberInfo } from "@coidle/shared";
import { request } from "../api";

// 管理室（Overseer）用的 API：全部走登入 cookie，伺服器端會檢查 role 並留下稽核紀錄。

export interface UserFinanceRow {
  id: number;
  name: string;
  username: string;
  cash: number;
  stakes: number;
  stocks: number;
  corporate: number;
  total: number;
  change: number | null;
  snapDays: number;
  lastSeen: number;
  malls: number;
}
export interface UserFinanceDetail {
  cash: number;
  wealth: { cash: number; portfolio: number; corporate: number; total: number; stakes: { mall: string; shares: number; pct: number; value: number }[]; groups: { groupId: number; name: string; shares: number; pct: number; value: number }[] } | null;
  snapshots: { day: number; cash: number; stakes: number; stocks: number; corporate: number; total: number }[];
  balanceSeries: { at: number; balance: number }[];
  ledgerAgg: { kind: string; label: string; inflow: number; outflow: number; n: number }[];
  ledger: { at: number; kind: string; label: string; amount: number; balance: number; note: string }[];
  malls: { id: number; mall: string; role: string; owner: boolean; shares: number; activeDays: number; lastActive: number }[];
  stocks: { company: string; shares: number; cost_total: number }[];
}
export interface MallFinanceDay {
  day: number;
  revenue: number;
  profit: number;
  purchases: number;
  fixed: number;
  rent: number;
  repairs: number;
  invest: number;
  facCost: number;
  facRev: number;
  funds: number | null;
  est: boolean;
}
export interface MallFinance {
  funds: number | null;
  level: number | null;
  days: MallFinanceDay[];
  flows: { tick: number; day: number; label: string; amount: number; n: number; note: string; by: string }[];
  loans: { product: string; outstanding: number; rate: number }[];
  bills: { label: string; amount: number; paid: number; lateFee: number }[];
  builds: { kind: string; cost: number; left: number }[];
}

export interface AdminUser {
  id: number;
  username: string;
  display_name: string;
  created_at: number;
  role: "player" | "overseer" | "virtual";
  last_seen_at: number;
}

export interface AdminMall {
  id: number;
  name: string;
  created_at: number;
  members: number;
  sandbox: number;
  hq?: number;
  online: number;
  members_list: MemberInfo[];
  level: number;
  funds: number;
  tick: number;
  day: number;
  flags: Record<string, boolean>;
  /** 落後伺服器基準時間的 tick 數；測試商場不受夾限＝null */
  lag: number | null;
  paused: boolean;
}

export interface Overview {
  /** 伺服器基準時間現在走到的 tick */
  serverTick: number;
  users: AdminUser[];
  malls: AdminMall[];
}

export interface Sample {
  ts: number;
  online_users: number;
  online_malls: number;
  ws_conns: number;
  active_24h: number;
  active_7d: number;
  users_total: number;
  malls_total: number;
  requests: number;
  errors: number;
  commands: number;
  npc_actions: number;
  tick_ms: number;
  loop_lag_ms: number;
  rss_mb: number;
  heap_mb: number;
  uptime_s: number;
}

export interface DailyRow {
  day: string;
  dau: number;
  new_users: number;
  peak_online: number;
  peak_ws: number;
  requests: number;
  errors: number;
  commands: number;
  npc_actions: number;
  max_tick_ms: number;
  samples: number;
}

/** 平衡分析：單店當日明細（欄位名縮短） */
export interface BalanceShop {
  c: string;
  lv: number | null;
  pr: number | null;
  u: number;
  r: number;
  so: number;
  l: number;
  pw: number;
}

/** 平衡分析：每座商場每個遊戲日一列 */
export interface BalanceRow {
  mall_id: number;
  day: number;
  level: number;
  shops: number;
  members: number;
  funds: number | null;
  revenue: number;
  profit: number;
  purchases: number;
  fixed: number;
  groups: number;
  units: number;
  walkouts: number;
  lost_capacity: number;
  stockouts: number;
  price_walks: number;
  local_rep: number;
  tourist_heat: number;
  avg_sat: number | null;
  price_ratio: number | null;
  detail: BalanceShop[];
}

export interface AuditEntry {
  id: number;
  ts: number;
  actor: string;
  actorId: number | null;
  action: string;
  target: string;
  detail: Record<string, unknown>;
  ip: string;
}

export interface Section {
  id: string;
  tab: string;
  title: string;
  note?: string;
  columns: { key: string; label: string; type: "text" | "num" | "yen" | "time" | "pct" | "bool" }[];
  rows: Record<string, string | number | null>[];
}

export interface Dashboard {
  attention: { level: "warn" | "bad"; text: string; mall?: number }[];
  actions24h: { count: number; failed: number; users: number };
  economy: ({ day: string } & Record<string, string | number>)[];
}

export interface ActionLog {
  rows: { id: number; ts: number; username: string; mall_id: number | null; mall_name?: string | null; action: string; ok: number; status: number; error: string; sandbox: number; detail: string; label: string; summary: string }[];
  ranking: { action: string; label: string; count: number; failed: number; users: number }[];
  errors: { action: string; label: string; error: string; count: number }[];
}

export interface SocialRow {
  id: number;
  ts: number;
  authorKey: string;
  author: string;
  kind: string;
  text: string;
  status: string;
  reviewed: boolean;
  player: boolean;
  banned: boolean;
}

export interface CovertRow {
  id: string;
  ts: number;
  kind: string;
  label: string;
  attacker: string;
  user: string;
  target: string;
  cost: number | null;
  outcome: string;
}

export const adminApi = {
  covert: () => request<{ rows: CovertRow[] }>("GET", "/api/admin/covert"),
  social: (filter: string) => request<{ posts: SocialRow[] }>("GET", `/api/admin/social?filter=${filter}`),
  socialHide: (id: number, hide: boolean) => request<{ ok: boolean }>("POST", `/api/admin/social/${id}`, { hide }),
  socialFaceHide: (key: string) => request<{ ok: boolean }>("POST", "/api/admin/social/face", { key }),
  socialBan: (key: string, on: boolean) => request<{ ok: boolean }>("POST", "/api/admin/social/ban", { key, on }),
  overview: () => request<Overview>("GET", "/api/admin/overview"),
  dbHealth: () => request<{ at: number; ok: boolean; problems: string[] }>("GET", "/api/admin/db-health"),
  live: () => request<{ now: Sample; recent: Sample[] }>("GET", "/api/admin/metrics/live"),
  metrics: (from: number, to: number) => request<{ from: number; to: number; samples: Sample[] }>("GET", `/api/admin/metrics?from=${from}&to=${to}&limit=600`),
  daily: (days = 30) => request<{ days: DailyRow[] }>("GET", `/api/admin/metrics/daily?days=${days}`),
  exportUrl: (kind: "samples" | "daily", format: "csv" | "json", from?: number, to?: number) => `/api/admin/metrics/export?kind=${kind}&format=${format}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`,
  balance: (days: number, mall?: number) => request<{ malls: { id: number; name: string; sandbox: number }[]; rows: BalanceRow[] }>("GET", `/api/admin/balance?days=${days}${mall ? `&mall=${mall}` : ""}`),
  balanceExportUrl: (kind: "mall" | "shop", format: "csv" | "json", days: number, mall?: number) => `/api/admin/balance/export?kind=${kind}&format=${format}&days=${days}${mall ? `&mall=${mall}` : ""}`,
  audit: (q: { before?: number; action?: string; actor?: string; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (q.before) p.set("before", String(q.before));
    if (q.action) p.set("action", q.action);
    if (q.actor) p.set("actor", q.actor);
    p.set("limit", String(q.limit ?? 100));
    return request<{ entries: AuditEntry[] }>("GET", `/api/admin/audit?${p}`);
  },
  post: <T = { ok: true }>(url: string, body: unknown = {}) => request<T>("POST", `/api/admin${url}`, body),
  get: <T>(url: string) => request<T>("GET", `/api/admin${url}`),
};
