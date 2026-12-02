// 還沒有位置的商場：從待辦中心「選擇車站」開啟這個視窗（公告期內可選一次；期限到會自動分配）
import { useState } from "preact/hooks";
import { api } from "../api";
import { errMsg, mallId, sitePickerOpen, state, toast } from "../store";
import { SitePicker } from "./SitePicker";
import { Sheet } from "./ui";

export function SitePickerSheet() {
  const s = state.value;
  const id = mallId.value;
  const [busy, setBusy] = useState(false);
  if (!s || id === null || s.site || !sitePickerOpen.value) return null;
  const pick = async (st: { id: string; name: string }) => {
    setBusy(true);
    try {
      await api.chooseSite(id, st.id);
      state.value = await api.state(id);
      toast(`商場開在 ${st.name} 站`, "ok");
      sitePickerOpen.value = false;
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="選擇商場所在的車站" onClose={() => (sitePickerOpen.value = false)}>
      <SitePicker onPick={pick} busy={busy} confirmFirst />
    </Sheet>
  );
}
