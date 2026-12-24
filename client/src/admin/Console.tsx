import { signal } from "@preact/signals";
import { Fragment } from "preact";
import { useEffect, useState } from "preact/hooks";
import { adminApi, type Overview } from "./adminApi";
import { AiTab } from "./AiTab";
import { SocialTab } from "./SocialTab";
import { CovertTab } from "./CovertTab";
import { AuditTab } from "./AuditTab";
import { BalanceTab } from "./BalanceTab";
import { EventsTab } from "./EventsTab";
import { ActionsTab } from "./ActionsTab";
import { DashboardTab } from "./DashboardTab";
import { ViewTab } from "./SectionsView";
import { TrendsTab } from "./TrendsTab";
import { SitesTab } from "./SitesTab";
import { LiveTab } from "./LiveTab";
import { MallsTab } from "./MallsTab";
import { MarketTab } from "./MarketTab";
import { NpcTab } from "./NpcTab";
import { VirtualTab } from "./VirtualTab";
import { UsersTab } from "./UsersTab";
import { DialogHost, Ico, type IconName } from "./kit";
import { errMsg, logout, myMalls, openMall, toast, user } from "../store";
import "./admin.css";

type Tab = "dash" | "actions" | "trends" | "balance" | "malls" | "sites" | "groups" | "users" | "npc" | "virtual" | "market" | "equity" | "intermall" | "events" | "ai" | "social" | "covert" | "live" | "audit";
interface TabDef {
  id: Tab;
  label: string;
  icon: IconName;
  title: string;
  desc: string;
}
const GROUPS: { title: string; tabs: TabDef[] }[] = [
  {
    title: "總覽",
    tabs: [{ id: "dash", label: "儀表板", icon: "live", title: "儀表板", desc: "現在的人氣、需要注意的事、全服經濟走勢。" }],
  },
  {
    title: "覆盤",
    tabs: [
      { id: "actions", label: "玩家動作", icon: "search", title: "玩家動作", desc: "追蹤器記下的每個寫入操作：誰、做了什麼、成功或為什麼失敗。" },
      { id: "trends", label: "經營趨勢", icon: "live", title: "經營趨勢", desc: "全服經濟、單座商場、單一事業的每日快照，可匯出。" },
      { id: "balance", label: "平衡數據", icon: "tune", title: "平衡數據", desc: "每座商場每個遊戲日的營收、離場原因、價格與口碑，永久保存，可匯出做平衡調整。" },
    ],
  },
  {
    title: "世界",
    tabs: [
      { id: "malls", label: "商場", icon: "mall", title: "商場", desc: "旁觀、進入、看完整資料、調整每一座商場。" },
      { id: "sites", label: "車站與位置", icon: "mall", title: "車站與位置", desc: "地圖上看各站有哪些商場，點站看那一站的人潮、客群、地租與風險。" },
      { id: "groups", label: "集團與事業", icon: "npc", title: "集團與事業", desc: "集團、股東、旗下商場與各事業現況（唯讀）。" },
      { id: "users", label: "使用者", icon: "users", title: "使用者", desc: "搜尋帳號、看錢包與最近動作、重設密碼、登出裝置、刪除帳號。" },
      { id: "npc", label: "NPC 商場", icon: "npc", title: "NPC 商場", desc: "玩家分不出誰是 NPC；在這裡調整、操控它們出手。" },
      { id: "virtual", label: "虛擬玩家", icon: "npc", title: "虛擬玩家", desc: "真實模擬的 AI 經營者（商場、集團、持股都是真的）；人數上限、每日加入量、手動加入。" },
    ],
  },
  {
    title: "市場",
    tabs: [
      { id: "market", label: "股市", icon: "market", title: "股市", desc: "臨時暫停交易、調整上限（不動價格），查看成交與持股。" },
      { id: "equity", label: "股權與金融", icon: "market", title: "股權與金融", desc: "IPO、限價簿、公開收購、股東會、REIT、玩家保險與放款（唯讀）。" },
      { id: "intermall", label: "往來與合作", icon: "enter", title: "往來與合作", desc: "聯名、搶客、貿易、合資、委託、事業出售、進駐、賽季（唯讀）。" },
    ],
  },
  {
    title: "營運",
    tabs: [
      { id: "events", label: "事件與天氣", icon: "event", title: "事件與天氣", desc: "寫隨機事件、立刻觸發、改天氣。" },
      { id: "ai", label: "AI 內容", icon: "ai", title: "AI 內容", desc: "生成預算、內容池與待審核的事件和常客。" },
      { id: "covert", label: "暗潮", icon: "audit", title: "暗潮", desc: "誰對誰出了什麼手、花多少、有沒有被查出來（唯讀，最近 300 筆）。" },
      { id: "social", label: "社群貼文", icon: "ai", title: "社群貼文", desc: "町聲的貼文：下架、復原、停權帳號。AI 會自己審一遍，這裡是最後一關。" },
      { id: "live", label: "伺服器數據", icon: "live", title: "伺服器數據", desc: "線上人數、活躍玩家、伺服器狀態與每日統計，可匯出。" },
      { id: "audit", label: "稽核紀錄", icon: "audit", title: "稽核紀錄", desc: "每個管理操作都留在這裡，也會印在伺服器的 terminal。" },
    ],
  },
];
const ALL = GROUPS.flatMap((g) => g.tabs);

// 記在模組裡：從商場「返回管理室」時，回到離開前的那一頁
const KEY = "coidle.adminTab";
const initial = (): Tab => {
  try {
    const v = localStorage.getItem(KEY) as Tab | null;
    if (v && ALL.some((t) => t.id === v)) return v;
  } catch {
    // ignore
  }
  return "dash";
};
const currentTab = signal<Tab>(initial());
const setTab = (t: Tab) => {
  currentTab.value = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    // ignore
  }
};

/** Overseer（世界管理者）的管理室 */
export function Console() {
  const tab = currentTab.value;
  const [ov, setOv] = useState<Overview | null>(null);
  const [spin, setSpin] = useState(false);
  const [db, setDb] = useState<{ at: number; ok: boolean; problems: string[] } | null>(null);
  const [mallDetail, setMallDetail] = useState<number | null>(null);

  const reload = async () => {
    setSpin(true);
    try {
      setOv(await adminApi.overview());
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setSpin(false);
    }
  };
  // 資料庫檢查結果另外抓：資料庫壞掉時總覽可能讀不出來
  useEffect(() => {
    const load = () => void adminApi.dbHealth().then(setDb, () => undefined);
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    void reload();
    const timer = setInterval(() => void adminApi.overview().then(setOv, () => undefined), 30_000);
    return () => clearInterval(timer);
  }, []);

  const mine = myMalls.value;
  const def = ALL.find((t) => t.id === tab)!;
  const loading = <p class="ad-empty">載入中…</p>;
  const badge = (id: Tab) => (id === "malls" && ov ? ov.malls.length : id === "users" && ov ? ov.users.length : null);

  return (
    <div class="ad-root">
      <aside class="ad-side">
        <div class="ad-brand">
          <b>COIDLE</b>
          <span>管理室</span>
        </div>
        <nav class="ad-nav" aria-label="管理室選單">
          {GROUPS.map((g) => (
            <Fragment key={g.title}>
              <div class="ad-nav-title">{g.title}</div>
              {g.tabs.map((t) => {
                const n = badge(t.id);
                return (
                  <button key={t.id} class={`ad-nav-item ${tab === t.id ? "active" : ""}`} aria-current={tab === t.id ? "page" : undefined} onClick={() => (setMallDetail(null), setTab(t.id))}>
                    <Ico n={t.icon} />
                    {t.label}
                    {n !== null && <span class="ad-count">{n}</span>}
                  </button>
                );
              })}
            </Fragment>
          ))}
        </nav>
        <div class="ad-side-foot">
          <div class="ad-me">
            <span class="ad-avatar">{(user.value?.displayName ?? "O").slice(0, 1).toUpperCase()}</span>
            <div>
              <b>{user.value?.displayName}</b>
              <span>Overseer</span>
            </div>
          </div>
          <button class="ad-btn ghost sm" onClick={() => void logout()}>
            <Ico n="logout" />
            登出
          </button>
        </div>
      </aside>

      <main class="ad-main">
        <header class="ad-head">
          <div class="ad-head-t">
            <h1>{def.title}</h1>
            <p>{def.desc}</p>
          </div>
          <span class="ad-spacer" />
          {mine.map((m) => (
            <button key={m.id} class="ad-btn" onClick={() => void openMall(m.id).catch((e) => toast(errMsg(e), "error"))}>
              <Ico n="enter" />
              進入「{m.name}」
            </button>
          ))}
          <button class="ad-btn ghost" onClick={() => void reload()} disabled={spin}>
            <Ico n="refresh" />
            重新整理
          </button>
        </header>
        <div class="ad-body">
          {db && !db.ok && (
            <div class="ad-alert" role="alert">
              <b>資料庫檢查失敗（{new Date(db.at).toLocaleString("zh-TW")}）</b>
              <span>請先停掉伺服器、複製一份資料庫，再用 scripts/db-recover.mjs 救回。</span>
              <code>{db.problems.slice(0, 3).join(" / ")}</code>
            </div>
          )}
          {tab === "dash" && <DashboardTab openMall={(id) => (setMallDetail(id), setTab("malls"))} />}
          {tab === "actions" && (ov ? <ActionsTab ov={ov} /> : loading)}
          {tab === "trends" && (ov ? <TrendsTab ov={ov} /> : loading)}
          {tab === "live" && <LiveTab />}
          {tab === "malls" && (ov ? <MallsTab ov={ov} mineIds={mine.map((m) => m.id)} reload={reload} detailId={mallDetail} setDetail={setMallDetail} /> : loading)}
          {tab === "sites" && (ov ? <SitesTab serverTick={ov.serverTick} openMall={(id) => (setMallDetail(id), setTab("malls"))} /> : loading)}
          {tab === "groups" && <ViewTab path="/view/groups" />}
          {tab === "equity" && <ViewTab path="/view/equity" />}
          {tab === "intermall" && <ViewTab path="/view/inter-mall" />}
          {tab === "users" && (ov ? <UsersTab ov={ov} reload={reload} /> : loading)}
          {tab === "npc" && (ov ? <NpcTab ov={ov} reload={reload} /> : loading)}
          {tab === "virtual" && (ov ? <VirtualTab ov={ov} reload={reload} /> : loading)}
          {tab === "events" && (ov ? <EventsTab ov={ov} /> : loading)}
          {tab === "market" && (
            <>
              <MarketTab />
              <ViewTab path="/view/stocks" />
            </>
          )}
          {tab === "ai" && <AiTab />}
          {tab === "social" && <SocialTab />}
          {tab === "covert" && <CovertTab />}
          {tab === "balance" && <BalanceTab />}
          {tab === "audit" && <AuditTab />}
        </div>
      </main>
      <DialogHost />
    </div>
  );
}
