import { useEffect } from "preact/hooks";
import { ConfirmHost } from "./components/ConfirmHost";
import { Toasts } from "./components/ui";
import { UpdateBanner } from "./components/UpdateBanner";
import { Console } from "./admin/Console";
import { Auth } from "./screens/Auth";
import { Lobby } from "./screens/Lobby";
import { StageGame } from "./stage/StageGame";
import { StageDemo } from "./stage/StageScreen";
import { FacilityDemo } from "./stage/FacilityDemo";
import { GroupHome, VenturePage } from "./screens/GroupHome";
import { authReady, bootstrap, groupPage, mallId, state, user } from "./store";

/**
 * 入口。
 * - `#stage-demo`：畫面版範例（假資料、不連伺服器），開發用
 * - Overseer（世界管理者）登入後先進管理室，可旁觀任何商場、進入自己的商場
 * - 其餘：登入 → 選商場 → 畫面版（預設首頁）
 */
export function App() {
  if (typeof location !== "undefined" && location.hash === "#stage-demo") return <StageDemo />;
  if (typeof location !== "undefined" && location.hash.startsWith("#facility-demo")) return <FacilityDemo />;
  return <MainApp />;
}

function MainApp() {
  useEffect(() => {
    bootstrap();
  }, []);

  let body;
  if (!authReady.value) body = <p class="empty" style={{ paddingTop: "40vh" }}>載入中…</p>;
  else if (!user.value) body = <Auth />;
  else if (mallId.value === null && user.value.role === "overseer") body = <Console />;
  else if (mallId.value === null) body = <Lobby />;
  else if (state.value?.group && (groupPage.value === "home" || (state.value.hq && groupPage.value === "mall"))) body = <GroupHome />;
  else if (state.value?.group && groupPage.value !== "mall") body = <VenturePage vkey={groupPage.value} />;
  else
    body = (
      <>
        <StageGame />
        {state.value?.group && (
          <button type="button" class="group-back" onClick={() => (groupPage.value = "home")}>
            🏢 集團首頁
          </button>
        )}
      </>
    );

  return (
    <>
      {body}
      <Toasts />
      <ConfirmHost />
      <UpdateBanner />
    </>
  );
}
