import { Btn, Card, Chip } from "./ui";
import { canInstall, installed, promptInstall } from "../pwa";

/** 這台裝置的設定：安裝成 App（通知另外在「通知設定」） */
export function DeviceCard() {
  const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return (
    <Card title="📲 這台裝置" right={installed.value ? <Chip tone="green">已安裝成 App</Chip> : undefined}>
      <div class="stack">
        {!installed.value && (
          <div class="row between">
            <span class="small">
              {canInstall.value ? "安裝後像一般 App 一樣從桌面開啟，不用每次找網址。" : iOS ? "iPhone／iPad：點分享按鈕 →「加入主畫面」就能安裝。" : "從瀏覽器選單選「安裝應用程式」或「加到主畫面」。"}
            </span>
            {canInstall.value && (
              <Btn small kind="primary" onClick={() => promptInstall()}>
                安裝
              </Btn>
            )}
          </div>
        )}
        <p class="small dim">想收到手機通知（暫停、客訴、缺貨…）請到設定的「通知」分頁，逐項選要通知哪些事。</p>
      </div>
    </Card>
  );
}
