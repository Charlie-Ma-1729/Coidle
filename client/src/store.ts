import { orderNotice } from "./orderNotice";
import { ask } from "./components/ConfirmHost";
import { confirmFor } from "./irreversible";
import { batch, computed, signal } from "@preact/signals";
import { registerEvents, registerRegulars, type ActivityEntry, type Command, type HoldingOverview, type HoldingView, type MallSummary, type MeResponse, type PublicMallState, type WealthView } from "@coidle/shared";
import { api, ApiError, request, setReadOnly, type ClockPatch, type MallInfo } from "./api";
import type { PendingInvite } from "./ui/attention";
import { connectMall, disconnectMall } from "./ws";

export const user = signal<MeResponse["user"] | null>(null);
export const myMalls = signal<MallSummary[]>([]);
/** 啟動時是否已確認過登入狀態 */
export const authReady = signal(false);
export const mallId = signal<number | null>(null);
/** 集團世界的目前頁面（開了集團才有用）：home＝集團首頁、mall＝商場、其餘是事業的實例鍵（hotel、hotel#2…） */
export const groupPage = signal<string>("home");
/** Overseer 正在旁觀這座商場（只能看，不能操作，也不算在場） */
export const spectating = signal(false);
export const mallInfo = signal<MallInfo | null>(null);
export const state = signal<PublicMallState | null>(null);
/** 在這座商場持股 0：只能看，不能經營（要先取得至少 1 股） */
export const noShares = computed(() => mallInfo.value?.myShares === 0 && !mallInfo.value.viaGroup);

/** 重新讀取商場資訊（股數、成員）；失敗就維持原樣 */
export async function refreshMallInfo(): Promise<void> {
  const id = mallId.value;
  if (id === null) return;
  try {
    const info = await api.mall(id);
    if (mallId.value === id) mallInfo.value = info;
  } catch {
    // ignore
  }
}
export const activity = signal<ActivityEntry[]>([]);
export const online = signal(false);
export const busy = signal(false);
/** 世界 → 名錄開啟時要直接展開的商場（待辦中心的「反擊」用），用過就清掉 */
/** 選車站視窗（待辦中心的「選擇車站」開啟） */
export const sitePickerOpen = signal(false);
export const worldFocus = signal<{ key: string; persona?: string } | null>(null);
/** 世界樞紐要切到哪個分頁（「附近的對手」按鈕用）；樞紐收到後清掉 */
export const worldTabRequest = signal<string | null>(null);
/** 要求舞台開啟某個樞紐分頁（事件選項「去換供應商」用）；舞台收到後清掉 */
/** 鬧事橫幅的「看現場」：切到地面層 */
export const sceneRequest = signal(false);
export const hubRequest = signal<{ hub: "operate" | "shadow" | "social"; tab: string } | null>(null);
/** 暗潮 → 出手：預選的對象（名錄代號） */
export const groupTab = signal<"overview" | "ventures" | "malls" | "money" | "outside" | "shadow" | null>(null);
export const shadowTarget = signal<string | null>(null);
/** 供應商頁要先看哪一種貨品（事件跳轉用）；頁面讀到後清掉 */
export const supplyFocus = signal<string | null>(null);
/** 待回覆的聯名邀請（待辦中心用） */
export const invites = signal<PendingInvite[]>([]);

/** 重新讀取待回覆的聯名邀請；失敗就維持原樣（只是少一個提醒） */
export async function refreshInvites(): Promise<void> {
  const id = mallId.value;
  if (id === null) return;
  try {
    const r = await api.alliances(id);
    if (mallId.value !== id) return;
    invites.value = r.alliances.filter((a) => a.status === "pending" && a.direction === "in").map((a) => ({ id: a.id, partnerName: a.partnerName, until: a.until }));
  } catch {
    // ignore
  }
}

/** 個人財務：錢包、商場持股、股票市值（各處共用，不再各自去拿） */
export const wealth = signal<WealthView | null>(null);
/** 「個人財務」視窗：要開哪一頁（null＝沒開）。Lobby 與遊戲內共用同一個視窗 */
export const personalPage = signal<{ tab: "overview" | "stakes" | "group" | "market" | "keiba" | "ledger" } | null>(null);
export const openPersonal = (tab: "overview" | "stakes" | "group" | "market" | "keiba" | "ledger" = "overview"): void => {
  personalPage.value = { tab };
};

/** 重新讀取個人財務；失敗就維持原樣 */
export async function refreshWealth(): Promise<WealthView | null> {
  try {
    wealth.value = await api.wealth();
  } catch {
    // ignore
  }
  return wealth.value;
}

export interface Toast {
  id: number;
  text: string;
  kind: "info" | "ok" | "error";
}
export const toasts = signal<Toast[]>([]);
let toastSeq = 1;
export function toast(text: string, kind: Toast["kind"] = "info"): void {
  const id = toastSeq++;
  toasts.value = [...toasts.value, { id, text, kind }];
  setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), kind === "error" ? 5000 : 2800);
}

export function errMsg(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : "發生錯誤";
}

/** 我的集團、成立申請、出價（docs/group-holding.md）。null＝還沒讀到或功能沒開 */
export const holdings = signal<HoldingOverview | null>(null);
export async function refreshHoldings(): Promise<HoldingOverview | null> {
  try {
    const r = await request<HoldingOverview>("GET", "/api/groups");
    if (Array.isArray(r?.groups)) holdings.value = r;
  } catch {
    // 讀不到就維持原樣
  }
  return holdings.value;
}
/** 送出集團操作；成功回傳最新的總覽，失敗丟出錯誤 */
export async function holdingPost(url: string, body: unknown = {}): Promise<HoldingOverview> {
  const r = await request<HoldingOverview>("POST", url, body);
  if (Array.isArray(r?.groups)) holdings.value = r;
  return r;
}
/** 「我的集團」：我掌權的那個；沒有就是第一個持股的 */
export function myGroup(): HoldingView | null {
  const list = holdings.value?.groups ?? [];
  return list.find((g) => g.controllerId === user.value?.id) ?? list[0] ?? null;
}
/** 打開遊戲時要不要直接到集團首頁：掌權者一定是；一般股東要上次看的就是集團旗下商場 */
function homeGroup(saved: number): HoldingView | null {
  const g = myGroup();
  if (!g?.hqId) return null;
  if (g.controllerId === user.value?.id || saved === g.hqId || g.malls.some((m) => m.mallId === saved) || myMalls.value.length === 0) return g;
  return null;
}

/** 在集團頁上直接開的視窗（不必跳去商場畫面） */
export type GroupWindow = { kind: "social" | "world" | "todo" | "settings" } | { kind: "event" | "inspection"; uid: string };
export const groupWindow = signal<GroupWindow | null>(null);
/** 打開町聲並直接看某個 hashtag（事業畫面用） */
export const socialTag = signal<string | null>(null);
export function openSocialTag(tag: string): void {
  socialTag.value = tag;
  groupWindow.value = { kind: "social" };
}

export async function bootstrap(): Promise<void> {
  // 手機從背景回來（或冷啟動）時網路常常還沒恢復：網路錯誤（不是伺服器回的 HTTP 錯誤）先重試幾次，才當作未登入
  for (let attempt = 0; ; attempt++) {
    try {
      const me = await api.me().catch(async (e) => {
        // 本機測試服：免帳號密碼（正式站沒有這條路由，也不會嘗試）
        if (!(e instanceof ApiError) || e.status !== 401 || location.hostname !== "127.0.0.1") throw e;
        await fetch("/api/test/login", { method: "POST" });
        return api.me();
      });
      user.value = me.user;
      myMalls.value = me.malls;
      const saved = Number(localStorage.getItem("coidle.mall"));
      if (me.user.role === "overseer") break; // Overseer 登入後先進管理室，不自動進商場
      // 開了集團之後，首頁就是集團首頁
      await refreshHoldings();
      const home = homeGroup(saved);
      if (home) {
        setHqHome(null);
        groupPage.value = "home";
        const ok = await openMall(home.hqId!).then(
          () => true,
          () => (leaveMall(), false),
        );
        if (ok) break;
      }
      // 集團本部不在「我的商場」清單裡，另外記著；進不去了（退股等）就回大廳
      if (saved && saved === Number(localStorage.getItem("coidle.hqView"))) await openMall(saved).catch(() => leaveMall());
      else if (saved && me.malls.some((m) => m.id === saved)) await openMall(saved);
      else if (me.malls.length === 1 && me.malls[0]) await openMall(me.malls[0].id);
      break;
    } catch (e) {
      if (!(e instanceof ApiError) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      user.value = null;
      break;
    }
  }
  authReady.value = true;
}

export async function refreshMe(): Promise<void> {
  const me = await api.me();
  user.value = me.user;
  myMalls.value = me.malls;
}

/** 從集團本部進到某座商場時記住本部，才回得來（重新整理後也記得） */
export const hqHome = signal<number | null>(readHq());
function readHq(): number | null {
  try {
    return Number(localStorage.getItem("coidle.hq")) || null;
  } catch {
    return null;
  }
}
export function setHqHome(id: number | null): void {
  hqHome.value = id;
  try {
    if (id === null) localStorage.removeItem("coidle.hq");
    else localStorage.setItem("coidle.hq", String(id));
  } catch {
    // 存不進去就只記在這次
  }
}

export async function openMall(id: number, opts: { spectate?: boolean } = {}): Promise<void> {
  const spectate = !!opts.spectate;
  spectating.value = spectate;
  setReadOnly(spectate);
  if (!spectate) localStorage.setItem("coidle.mall", String(id));
  // 先取得新增的事件定義（AI 事件），畫面才認得待決事件
  await api.contentEvents().then((r) => registerEvents(r.events), () => undefined);
  await api.contentRegulars().then((r) => registerRegulars(r.regulars), () => undefined);
  const [info, st, act] = await Promise.all([api.mall(id), api.state(id), api.activity(id)]);
  // 編號和資料一起換：先換編號的話，舊商場畫面會拿新編號查教學紀錄，閃出新手提示
  batch(() => {
    mallId.value = id;
    mallInfo.value = info;
    state.value = st;
  });
  if (!spectate) {
    if (st.hq) localStorage.setItem("coidle.hqView", String(id));
    else localStorage.removeItem("coidle.hqView");
  }
  activity.value = act;
  invites.value = [];
  connectMall(id, spectate);
  void refreshInvites();
}

export function leaveMall(): void {
  disconnectMall();
  spectating.value = false;
  setReadOnly(false);
  mallId.value = null;
  mallInfo.value = null;
  state.value = null;
  activity.value = [];
  invites.value = [];
  groupWindow.value = null;
  localStorage.removeItem("coidle.mall");
  setHqHome(null);
  localStorage.removeItem("coidle.hqView");
}

/** Overseer：旁觀任何一座商場（唯讀） */
export function spectateMall(id: number): Promise<void> {
  return openMall(id, { spectate: true });
}

export async function logout(): Promise<void> {
  try {
    await api.logout();
  } finally {
    leaveMall();
    user.value = null;
    myMalls.value = [];
    wealth.value = null;
    holdings.value = null;
    personalPage.value = null;
  }
}

/** 調整時間流速／暫停（任何成員都可以） */
export async function setClock(patch: ClockPatch, okText?: string): Promise<boolean> {
  const id = mallId.value;
  if (id === null) return false;
  busy.value = true;
  try {
    state.value = await api.clock(id, patch);
    if (okText) toast(okText, "ok");
    return true;
  } catch (e) {
    toast(errMsg(e), "error");
    return false;
  } finally {
    busy.value = false;
  }
}

/** 送出指令；成功時以伺服器回傳的新狀態為準 */
export async function run(cmd: Command, okText?: string): Promise<boolean> {
  const id = mallId.value;
  if (id === null) return false;
  let c = confirmFor(cmd, state.value);
  // 事業裡會花錢的操作一律先問：金額由伺服器試算
  if (cmd.type === "ventureOps" || cmd.type === "ventureAct" || cmd.type === "ventureSpecial") {
    let cost = 0;
    try {
      cost = (await api.previewCost(id, cmd)).cost;
    } catch {
      // 試算失敗：照原本流程送出，錯誤由指令本身回報
    }
    if (cost > 0) {
      const paid = `這次要花 ¥${cost.toLocaleString("en-US")}。`;
      c = c ? { ...c, message: `${c.message}\n${paid}` } : { message: `確定要付款？\n${paid}`, ok: "付款" };
    }
  }
  if (c && !(await ask(c.message, { ok: c.ok, danger: c.danger }))) return false;
  busy.value = true;
  try {
    const before = state.value;
    state.value = await api.command(id, cmd);
    const ordered = cmd.type === "ventureOps" || cmd.type === "ventureAct" || cmd.type === "staffingOps" ? orderNotice(before, state.value!) : null;
    if (ordered ?? okText) toast((ordered ?? okText)!, "ok");
    return true;
  } catch (e) {
    toast(errMsg(e), "error");
    return false;
  } finally {
    busy.value = false;
  }
}
