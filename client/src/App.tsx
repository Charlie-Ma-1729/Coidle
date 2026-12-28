import { backToGroup, groupHomeId } from "./groupNav";
import { ChangelogHost } from "./screens/Changelog";
import { GroupDock } from "./screens/GroupDock";
import { useEffect, useState } from "preact/hooks";
import type { ComponentType } from "preact";
import { ConfirmHost } from "./components/ConfirmHost";
import { Toasts } from "./components/ui";
import { KeibaReminders } from "./screens/keiba/KeibaPage";
import { TestBar } from "./components/TestBar";
import { UpdateBanner } from "./components/UpdateBanner";
import { Auth } from "./screens/Auth";
import { Lobby } from "./screens/Lobby";
import { StageGame } from "./stage/StageGame";
import { lazyView } from "./components/LazyView";
import { HOLDING } from "@coidle/shared";
import { authReady, bootstrap, groupPage, holdings, mallId, openPersonal, state, user } from "./store";

// 管理室與開發用範例只有少數人會開，進到那個畫面才下載
const loadConsole = () => import("./admin/Console").then((m) => m.Console);
const loadStageDemo = () => import("./stage/StageScreen").then((m) => m.StageDemo);
const loadFacilityDemo = () => import("./stage/FacilityDemo").then((m) => m.FacilityDemo);

function Lazy({ load }: { load: () => Promise<ComponentType> }) {
  const [C, setC] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let dead = false;
    load().then(
      (c) => !dead && setC(() => c),
      () => !dead && setFailed(true),
    );
    return () => void (dead = true);
  }, [load]);
  if (C) return <C />;
  return <p class="empty" style={{ paddingTop: "40vh" }}>{failed ? "載入失敗，請重新整理頁面" : "載入中…"}</p>;
}

/**
 * 入口。
 * - `#stage-demo`：畫面版範例（假資料、不連伺服器），開發用
 * - Overseer（世界管理者）登入後先進管理室，可旁觀任何商場、進入自己的商場
 * - 其餘：登入 → 選商場 → 畫面版（預設首頁）
 */
// 集團與事業畫面很大、只有開了集團的玩家會進，進到才下載
const GroupHome = lazyView(() => import("./screens/GroupHome").then((m) => m.GroupHome));
const VenturePage = lazyView(() => import("./screens/GroupHome").then((m) => m.VenturePage));

export function App() {
  if (typeof location !== "undefined" && location.hash === "#stage-demo") return <Lazy load={loadStageDemo} />;
  if (typeof location !== "undefined" && location.hash.startsWith("#facility-demo")) return <Lazy load={loadFacilityDemo} />;
  return <MainApp />;
}

/** 商場畫面右上的集團捷徑：回集團首頁／有邀請／條件達到可以成立 */
function GroupShortcut() {
  const go = (label: string, fn: () => unknown) => (
    <button type="button" class="group-back" onClick={() => void fn()}>
      {label}
    </button>
  );
  if (groupHomeId() !== null) return go("🏢 集團首頁", backToGroup);
  const h = holdings.value;
  if (!h) return null;
  if (h.sales.length > 0 || h.apps.some((a) => a.members.some((m) => m.userId === user.value?.id && !m.confirmed))) return go("✉️ 有集團邀請", () => openPersonal("group"));
  if (h.apps.length === 0 && h.options.some((o) => o.level >= HOLDING.minLevel && o.revenue >= HOLDING.minRevenue)) return go("🏢 成立集團", () => openPersonal("group"));
  return null;
}

function MainApp() {
  useEffect(() => {
    bootstrap();
  }, []);

  let body;
  if (!authReady.value) body = <p class="empty" style={{ paddingTop: "40vh" }}>載入中…</p>;
  else if (!user.value) body = <Auth />;
  else if (mallId.value === null && user.value.role === "overseer") body = <Lazy load={loadConsole} />;
  else if (mallId.value === null) body = <Lobby />;
  else if (state.value?.group && (groupPage.value === "home" || (state.value.hq && groupPage.value === "mall")))
    body = (
      <div class="group-shell">
        <GroupHome />
        <GroupDock />
      </div>
    );
  else if (state.value?.group && groupPage.value !== "mall")
    body = (
      <div class="group-shell">
        <VenturePage vkey={groupPage.value} />
        <GroupDock />
      </div>
    );
  else
    body = (
      <>
        <StageGame />
        <GroupShortcut />
      </>
    );

  return (
    <>
      {body}
      <Toasts />
      <ConfirmHost />
      <ChangelogHost />
      <UpdateBanner />
      <TestBar loggedIn={!!user.value} />
      {user.value && <KeibaReminders />}
    </>
  );
}
