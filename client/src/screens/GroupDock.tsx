import { openChangelog, releaseUnread, RELEASES } from "../changelog";
import { AccountCard } from "../components/AccountCard";
import { DeviceCard } from "../components/DeviceCard";
import { NotifyCard } from "../components/NotifyCard";
import { Btn, Empty } from "../components/ui";
import { groupWindow, leaveMall, logout, openPersonal, state } from "../store";
import { GameHub, MenuWindow, PendingWindow } from "../ui/hubs/GameHubs";
import { Window } from "../ui/Window";
import { GroupTodoList, groupTodos } from "./GroupTodos";
import { PersonalHost } from "./Personal";

// 集團頁下方的主選單：視窗直接開在集團頁上，不跳去商場畫面。

const ITEMS = [
  { id: "social", icon: "💬", label: "社群" },
  { id: "world", icon: "🌐", label: "世界" },
  { id: "wealth", icon: "📈", label: "個人財務" },
  { id: "todo", icon: "🔔", label: "待辦" },
  { id: "settings", icon: "⚙️", label: "設定" },
] as const;

export function GroupDock() {
  const s = state.value;
  if (!s) return null;
  const todos = groupTodos(s);
  // 新版本通知只掛在鈴鐺上，不算進「需要處理」
  if (releaseUnread()) todos.push({ key: "release", icon: "📜", title: `版本更新 v${RELEASES[0]!.version}：${RELEASES[0]!.title}`, action: "看內容", go: () => ((groupWindow.value = null), openChangelog()) });
  const win = groupWindow.value;
  const close = () => (groupWindow.value = null);
  return (
    <>
      <nav class="gdock" aria-label="主選單">
        {ITEMS.map((it) => (
          <button key={it.id} type="button" onClick={() => (it.id === "wealth" ? openPersonal() : (groupWindow.value = { kind: it.id }))}>
            <span aria-hidden="true">{it.icon}</span>
            {it.label}
            {it.id === "todo" && todos.length > 0 && <b class="st-badge">{todos.length}</b>}
          </button>
        ))}
      </nav>
      <div class="st-root st-vars">
        {(win?.kind === "social" || win?.kind === "world") && <GameHub key={win.kind} hub={win.kind} badges={{}} onClose={close} />}
        {win?.kind === "todo" && (
          <Window title="待辦" icon="event" tabs={[]} tab="" onTab={() => {}} onClose={close}>
            {todos.length > 0 ? <GroupTodoList items={todos} /> : <Empty>目前沒有要處理的事。</Empty>}
          </Window>
        )}
        {win?.kind === "settings" &&
          (s.hq ? (
            <Window title="設定" icon="gear" tabs={[]} tab="" onTab={() => {}} onClose={close}>
              <NotifyCard />
              <DeviceCard />
              <AccountCard onDeleted={() => logout()} />
              <div class="row" style={{ gap: 8 }}>
                <Btn small onClick={() => leaveMall()}>
                  回大廳
                </Btn>
                <Btn small onClick={() => logout()}>
                  登出
                </Btn>
              </div>
            </Window>
          ) : (
            <MenuWindow page="settings" onClose={close} onOpenHub={() => {}} />
          ))}
        {(win?.kind === "event" || win?.kind === "inspection") && <PendingWindow kind={win.kind} uid={win.uid} onClose={close} />}
        <PersonalHost />
      </div>
    </>
  );
}
