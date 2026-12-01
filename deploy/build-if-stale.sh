#!/usr/bin/env bash
# 啟動服務前，如果前端程式比 client/dist 新才重新打包（systemd 的 ExecStartPre 會呼叫它）。
# - 崩潰自動重啟時來源沒變，會直接跳過，不會每次都重打包。
# - 打包失敗就把舊的 dist 放回去，服務照常啟動，不會變成空白頁。
# - 以 root 執行（ExecStartPre 的 + 前綴），實際打包用「這個資料夾的擁有者」做，檔案擁有者才不會變成 root。
set -uo pipefail

cd "$(dirname "$0")/.."
export PATH=/usr/local/bin:/usr/bin:/bin:/usr/local/sbin:/usr/sbin:/sbin
OWNER=$(stat -c %U .)
OWNER_HOME=$(getent passwd "$OWNER" | cut -d: -f6)
run() { runuser -u "$OWNER" -- env PATH="$PATH" HOME="$OWNER_HOME" "$@"; }

STAMP=client/dist/version.json
if [ -f "$STAMP" ] && [ -z "$(find client/src client/index.html client/vite.config.ts shared/src package.json -newer "$STAMP" -type f -print -quit 2>/dev/null)" ]; then
  echo "前端沒有更新，跳過打包"
  exit 0
fi

echo "前端有更新，打包中…"
rm -rf client/dist.prev
[ -d client/dist ] && run cp -a client/dist client/dist.prev
if run npm run build:client; then
  rm -rf client/dist.prev
  echo "打包完成"
else
  echo "打包失敗，還原舊的前端" >&2
  if [ -d client/dist.prev ]; then
    rm -rf client/dist
    mv client/dist.prev client/dist
  fi
fi
exit 0
