// 還沒有位置的商場：提醒選站（公告期內可選一次；期限到會自動分配）
import { useState } from "preact/hooks";
import { api } from "../api";
import { errMsg, mallId, state, toast } from "../store";
import { SitePicker } from "./SitePicker";
import { Btn, Sheet } from "./ui";

export function SiteBanner() {
  const s = state.value;
  const id = mallId.value;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!s || id === null || s.site) return null;
  const pick = async (st: { id: string; name: string }) => {
    setBusy(true);
    try {
      await api.chooseSite(id, st.id);
      state.value = await api.state(id);
      toast(`商場開在 ${st.name} 站`, "ok");
      setOpen(false);
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div class="clock-banner">
        <div class="cb-head">
          <b>📍 商場還沒選車站</b>
          <span class="small dim">位置決定客群、天氣與觀光季節。公告期內可免費選一次，逾期會自動分配。</span>
          <Btn small kind="primary" onClick={() => setOpen(true)}>
            選擇車站
          </Btn>
        </div>
      </div>
      {open && (
        <Sheet title="選擇商場所在的車站" onClose={() => setOpen(false)}>
          <SitePicker onPick={pick} busy={busy} />
        </Sheet>
      )}
    </>
  );
}
