// 商場位置卡（階段 7.5d）：目前所在站、月租、搬遷（費用與條件）
import { useEffect, useState } from "preact/hooks";
import { dayOfTick } from "@coidle/shared";
import { api, type SiteInfo, type SiteStation } from "../api";
import { errMsg, mallId, spectating, state, toast } from "../store";
import { moneyShort } from "../format";
import { ask } from "./ConfirmHost";
import { SiteEffects, SitePicker } from "./SitePicker";
import { Btn, Card, Chip, Sheet } from "./ui";

export function SiteCard() {
  const id = mallId.value;
  const [info, setInfo] = useState<SiteInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (id === null) return;
    try {
      setInfo((await api.siteInfo(id)).site);
    } catch {
      setInfo(null);
    }
  };
  useEffect(() => {
    void load();
  }, [id]);
  if (!info || id === null) return null;
  const pick = async (st: SiteStation) => {
    if (st.id === info.station) return;
    const msg = info.freeMove
      ? `搬到 ${st.name} 站？\n公告期內有一次免費重選，不用付費、也不停業。`
      : `搬到 ${st.name} 站？\n搬遷費用 ${moneyShort(info.moveCost)}（商場估值 15% 或近期 100 日利潤，取較大者），停業 ${info.closedDays} 遊戲日，本地口碑減半、觀光熱度歸零，之後 30 遊戲日內不能再搬。`;
    if (!(await ask(msg, { danger: !info.freeMove, ok: "搬遷" }))) return;
    setBusy(true);
    try {
      await api.chooseSite(id, st.id);
      toast(`已搬到 ${st.name} 站`, "ok");
      setOpen(false);
      await load();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      title="📍 商場位置"
      right={
        !info.sandbox && !spectating.value && (
          <Btn small onClick={() => setOpen(true)}>
            搬遷
          </Btn>
        )
      }
    >
      <div class="stack">
        <div>
          <b>{info.name}站</b> <Chip tone="cyan">{info.tierName}站</Chip> <Chip tone="dim">{info.typeName}</Chip>
          <div class="small dim">
            {info.prefName}・{info.zoneName}
            {info.crowd > 0 ? `・同站還有 ${info.crowd} 座商場` : ""}
          </div>
        </div>
        <div class="small">
          {info.sandbox ? "測試商場使用試用站，不收地租。" : info.owned ? `自有地（買價 ${moneyShort(info.landPrice)}），免付地租；要搬遷得先請不動產事業賣回土地。` : `每月地租約 ${moneyShort(info.monthlyRent)}（每月 1 日開立上個月的帳單，可抵所得）。集團的不動產事業可以用 ${moneyShort(info.landPrice)} 買下這塊地，之後免付地租。`}
        </div>
        <SiteEffects st={{ id: info.station, used: info.crowd }} day={state.value ? dayOfTick(state.value.tick) : 1} />
        {!info.sandbox && (
          <div class="small dim">{info.freeMove ? "公告期內還有一次免費重選。" : `搬遷費用約 ${moneyShort(info.moveCost)}${info.cooldownLeft > 0 ? `；剛搬來，還要 ${info.cooldownLeft} 遊戲日才能再搬` : ""}。`}</div>
        )}
      </div>
      {open && (
        <Sheet title="搬到哪一站？" onClose={() => setOpen(false)}>
          <SitePicker onPick={pick} busy={busy} selected={info.station} pickLabel="搬到這站" />
        </Sheet>
      )}
    </Card>
  );
}
