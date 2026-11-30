import { useEffect, useState } from "preact/hooks";
import { NOTIFY_CATS, NOTIFY_GROUPS, type NotifyGroup, type NotifyPrefs } from "@coidle/shared";
import { Btn, Card, Chip } from "./ui";
import { request } from "../api";
import { disablePush, enablePush, pushOn, pushPermission, pushSupported, refreshPushState } from "../pwa";
import { errMsg, mallId, mallInfo, toast } from "../store";

interface PrefsResp {
  prefs: NotifyPrefs;
  /** 伺服器有沒有設定推播金鑰（沒設就怎麼開都收不到） */
  serverReady: boolean;
  /** 這個帳號有幾台裝置訂閱了推播 */
  devices: number;
}

/**
 * 通知設定：先在「這台裝置」允許推播，再逐項選要通知哪些事。
 * 預設全部關閉——什麼都沒打開就不會有任何通知。分類是跟著帳號走的（換裝置不用重選），裝置要各自允許。
 */
export function NotifyCard() {
  const [data, setData] = useState<PrefsResp | null>(null);
  const [working, setWorking] = useState(false);
  const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const supported = pushSupported();

  const load = async () => {
    try {
      await refreshPushState();
      setData(await request<PrefsResp>("GET", `/api/malls/${mallId.value}/notify/prefs`));
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const save = async (cats: NotifyPrefs["cats"]) => {
    if (!data) return;
    setData({ ...data, prefs: { cats } }); // 先更新畫面，失敗再還原
    try {
      const r = await request<{ prefs: NotifyPrefs }>("PUT", `/api/malls/${mallId.value}/notify/prefs`, { cats });
      setData((d) => (d ? { ...d, prefs: r.prefs } : d));
    } catch (e) {
      toast(errMsg(e), "error");
      void load();
    }
  };

  const toggleDevice = async () => {
    setWorking(true);
    try {
      if (pushOn.value) {
        await disablePush();
        toast("已關閉這台裝置的通知");
      } else {
        const err = await enablePush();
        toast(err ?? "這台裝置可以收通知了，記得在下面選要通知哪些事", err ? "error" : "info");
      }
      await load();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setWorking(false);
    }
  };

  const test = async () => {
    setWorking(true);
    try {
      await request("POST", "/api/notify/test", {});
      toast("已送出測試通知，幾秒內應該會跳出來");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setWorking(false);
    }
  };

  const cats = data?.prefs.cats ?? {};
  const onCount = NOTIFY_CATS.filter((c) => cats[c.id]).length;
  const groups = Object.keys(NOTIFY_GROUPS) as NotifyGroup[];

  return (
    <Card title={`🔔 通知設定・${mallInfo.value?.name ?? ""}`} right={<Chip tone={onCount > 0 && pushOn.value ? "green" : "dim"}>{onCount > 0 ? `已開 ${onCount} 項` : "全部關閉"}</Chip>}>
      <div class="stack">
        <p class="small dim">
          下面的分類只管「{mallInfo.value?.name ?? "這座商場"}」，每座商場各自設定、預設全部關閉。每台裝置要各自允許一次（裝置設定所有商場共用）。
        </p>

        <div class="row between">
          <span class="small">
            📲 這台裝置：{pushOn.value ? "已允許" : "尚未允許"}
            {!supported && <span class="dim">（{iOS ? "iPhone 要先把網頁安裝到主畫面才能收通知" : "這個瀏覽器不支援推播"}）</span>}
            {pushPermission.value === "denied" && <span class="dim">（通知被瀏覽器封鎖了，請到網站設定開啟）</span>}
            {data && !data.serverReady && <span class="dim">（伺服器還沒有推播金鑰，請管理員重啟伺服器一次，會自動產生）</span>}
          </span>
          <span class="row" style={{ gap: "6px" }}>
            {pushOn.value && (
              <Btn small disabled={working || !data?.serverReady} onClick={test} title="送一則測試通知給你所有已允許的裝置，確認收得到">
                送測試通知
              </Btn>
            )}
            <Btn small kind={pushOn.value ? "ghost" : "primary"} disabled={!supported || working || pushPermission.value === "denied"} onClick={toggleDevice}>
              {pushOn.value ? "關閉這台裝置" : "允許這台裝置"}
            </Btn>
          </span>
        </div>

        {groups.map((g) => (
          <div key={g} class="stack">
            <div>
              <b class="small">{NOTIFY_GROUPS[g].label}</b> <span class="small dim">{NOTIFY_GROUPS[g].hint}</span>
            </div>
            {NOTIFY_CATS.filter((c) => c.group === g).map((c) => (
              <label key={c.id} class="row" style={{ alignItems: "flex-start", gap: "8px" }}>
                <input type="checkbox" checked={cats[c.id] === true} disabled={!data} onChange={(e) => void save({ ...cats, [c.id]: (e.target as HTMLInputElement).checked })} />
                <span class="small">
                  {c.icon} <b>{c.label}</b>
                  <span class="dim">　{c.hint}</span>
                </span>
              </label>
            ))}
          </div>
        ))}

        <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
          <Btn small onClick={() => void save(Object.fromEntries(NOTIFY_CATS.filter((c) => c.group === "urgent").map((c) => [c.id, true])))} disabled={!data}>
            只開「需要你決定的事」
          </Btn>
          <Btn small kind="ghost" onClick={() => void save({})} disabled={!data || onCount === 0}>
            全部關閉
          </Btn>
        </div>
        {data && data.devices === 0 && onCount > 0 && <p class="small">⚠️ 你的帳號還沒有任何裝置允許通知，上面勾了也收不到，先按「允許這台裝置」。</p>}
      </div>
    </Card>
  );
}
