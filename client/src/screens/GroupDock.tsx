import { useState } from "preact/hooks";
import { Btn, Sheet } from "../components/ui";
import { enterMall, type GroupJump } from "../groupNav";
import { mallId, myMalls, openPersonal, state, toast } from "../store";
import { PersonalHost } from "./Personal";

// 集團頁下方的主選單：和商場畫面一樣隨時開得了社群、世界、股市、待辦、設定。

const ITEMS: { id: GroupJump | "wealth"; icon: string; label: string }[] = [
  { id: "social", icon: "💬", label: "社群" },
  { id: "world", icon: "🌐", label: "世界" },
  { id: "wealth", icon: "📈", label: "股市資產" },
  { id: "pending", icon: "🔔", label: "待辦" },
  { id: "settings", icon: "⚙️", label: "設定" },
];

export function GroupDock() {
  const s = state.value;
  const [picking, setPicking] = useState<GroupJump | null>(null);
  if (!s) return null;
  // 本部要先決定看哪一座商場（只列自己進得去的）
  const malls = s.hq ? (s.hq.list ?? []).filter((m) => myMalls.value.some((x) => x.id === m.id)) : null;
  const pick = (id: GroupJump | "wealth") => {
    if (id === "wealth") return openPersonal();
    if (!malls) return void enterMall(mallId.value!, id);
    if (malls.length === 0) return toast("還沒有進得去的旗下商場", "error");
    if (malls.length === 1) return void enterMall(malls[0]!.id, id);
    setPicking(id);
  };
  return (
    <>
      <nav class="gdock" aria-label="主選單">
        {ITEMS.map((it) => (
          <button key={it.id} type="button" onClick={() => pick(it.id)}>
            <span aria-hidden="true">{it.icon}</span>
            {it.label}
          </button>
        ))}
      </nav>
      {picking && malls && (
        <Sheet title={`看哪一座商場的${ITEMS.find((x) => x.id === picking)!.label}？`} onClose={() => setPicking(null)}>
          {malls.map((m) => (
            <Btn
              key={m.id}
              onClick={() => {
                const jump = picking;
                setPicking(null);
                void enterMall(m.id, jump);
              }}
            >
              🏬 {m.name}
            </Btn>
          ))}
        </Sheet>
      )}
      <div class="st-root st-vars">
        <PersonalHost />
      </div>
    </>
  );
}
