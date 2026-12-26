import { ALL_VENTURE_DEFS, baseKind, instanceName, specOfKey, type GState, type PublicMallState } from "@coidle/shared";
import { enterMall } from "../groupNav";
import { groupPage, groupTab, groupWindow, holdings, myMalls, openPersonal, user } from "../store";

/** 集團首頁的「需要你處理」：總覽、下方待辦按鈕與 KPI 共用同一份清單 */
export interface GroupTodo {
  key: string;
  icon: string;
  title: string;
  action: string;
  go: () => void;
}

export function groupTodos(s: PublicMallState): GroupTodo[] {
  const out: GroupTodo[] = [];
  const home = () => {
    groupWindow.value = null;
    groupPage.value = "home";
  };
  const tab = (t: "malls" | "money") => () => {
    home();
    groupTab.value = t;
  };
  for (const [key, v] of Object.entries(s.ventures ?? {}) as [string, GState][]) {
    if (!v.event) continue;
    const spec = specOfKey(key);
    const def = ALL_VENTURE_DEFS.find((d) => d.kind === baseKind(key));
    out.push({ key, icon: def?.icon ?? "🏢", title: `${spec ? instanceName(spec, key, v) : (def?.name ?? key)}有狀況要決定`, action: "去處理", go: () => ((groupWindow.value = null), (groupPage.value = key)) });
  }
  if (s.hq) {
    if (s.hq.needPref) out.push({ key: "hq", icon: "🏯", title: "總部要重選所在縣", action: "去選", go: tab("malls") });
    for (const m of s.hq.list ?? []) {
      if (!m.pending || !myMalls.value.some((x) => x.id === m.id)) continue;
      out.push({ key: `m${m.id}`, icon: "🏬", title: `${m.name}有 ${m.pending} 件事等你決定`, action: "進入商場", go: () => void enterMall(m.id) });
    }
  } else {
    for (const p of s.pending) out.push({ key: p.uid, icon: "🏬", title: "商場有待決事件", action: "去處理", go: () => (groupWindow.value = { kind: "event", uid: p.uid }) });
    for (const n of s.inspections.pending.filter((x) => x.prep === null)) out.push({ key: n.uid, icon: "🧾", title: "商場收到稽查預告", action: "去處理", go: () => (groupWindow.value = { kind: "inspection", uid: n.uid }) });
  }
  const h = holdings.value;
  const gid = s.hq?.groupId;
  const waiting = h?.groups.find((g) => g.id === gid)?.waiting ?? 0;
  if (waiting > 0) out.push({ key: "req", icon: "📨", title: `${waiting} 件入股申請等你同意`, action: "去看", go: tab("money") });
  const invited = (h?.sales.length ?? 0) + (h?.apps.filter((a) => a.members.some((m) => m.userId === user.value?.id && !m.confirmed)).length ?? 0);
  if (invited > 0) out.push({ key: "inv", icon: "✉️", title: `${invited} 個集團邀請還沒回覆`, action: "去看", go: () => ((groupWindow.value = null), openPersonal("group")) });
  return out;
}

export function GroupTodoList({ items }: { items: GroupTodo[] }) {
  return (
    <div class="group-todos">
      {items.map((t) => (
        <button type="button" class="group-todo" key={t.key} onClick={t.go}>
          <span aria-hidden="true">{t.icon}</span>
          <span>{t.title}</span>
          <em>{t.action} ›</em>
        </button>
      ))}
    </div>
  );
}
