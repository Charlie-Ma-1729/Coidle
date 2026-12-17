# 資安檢視報告（網址公開前）

> 日期：2026-12-17　範圍：程式碼與設定的**靜態檢視**（沒有對任何主機掃描或攻擊測試；沒有讀 `.env`、`data/`、`backups/`）。
> 沒有改任何程式或設定。下面標「高」的項目都**只標出來**，等你決定再修。

## 一、白話結論

**會不會害你的 Windows 電腦被攻擊？**
單純把遊戲網址公開，**玩家的瀏覽器碰不到你的電腦**：他們只連到伺服器的 80／443 port，由 nginx 轉給只聽 `127.0.0.1:2330` 的 Node 程式。就我讀到的程式碼，沒有發現「不用登入就能在伺服器上執行程式碼」的洞（SQL 全部參數化、前端沒有 `innerHTML`、有 CSP、輸入有總檢查、管理 API 一律要 Overseer）。

但你的電腦**不是完全無關**，風險來自「伺服器和你的電腦之間的連結」，不是遊戲本身：

1. `Z:\文件\github\Coidle` 是同一份資料夾，Windows 和 Ubuntu 互相可以寫。哪一邊被攻陷，另一邊就多一條路（見 H1）。
2. 伺服器若放在你家裡，和你的電腦同一個網段，伺服器被打下後可以在區網裡橫向移動。
3. 你在 Windows 上跑 `npm ci`／`tsx`／`vitest`（鏡像流程）等於執行 npm 上第三方套件的程式碼，這是任何 Node 專案都有的供應鏈風險，和公開網址無關，但公開後你更值得注意。

**最大的 3 個風險（依我的判斷）：**

1. **信任邊界合一（H1）**：共用資料夾裡有一支以 root 執行的腳本，Windows 端被入侵就能升到伺服器 root；反過來伺服器的登入帳號被入侵也能把惡意程式放進你會在 Windows 上執行的專案。
2. **登入／註冊沒有真正的速率限制（H2）**：限制綁在「IP＋帳號」，換帳號名就繞過；註冊密語可以無限次猜；每次登入都要跑一次 scrypt（吃 CPU），用大量請求就能把伺服器拖慢甚至打掛。
3. **推播訂閱網址可指定任意 https 位址（M1）**：伺服器會替玩家去連那個網址，可被用來探測伺服器所在的內網（盲打式的 SSRF）。

其餘多半是「中／低」的加固項目，見下方。

---

## 二、做得好的地方（不用動）

- 密碼用 scrypt（N=16384，`server/src/auth/password.ts`）、session token 只存雜湊、cookie 有 `httpOnly`＋`sameSite=lax`＋production 時 `secure`（`server/src/api/auth.ts:38-46`）。
- 登入失敗訊息一致，帳號不存在時也跑一次雜湊，避免用回應時間猜帳號（`routes.ts:252`）。
- Node 在 production 預設只聽 `127.0.0.1`（`server/src/config.ts:23`）；`trustProxy` 只信任本機 nginx（`app.ts:56`）。
- 權限判斷用 `req.routeOptions.url`；我用腳本對照 214 條路由：沒有登入檢查的只有 `/api/auth/*` 與 `/api/health`，其餘都經過 `requireUser`／`memberOf`／管理 hook。
- SQL 全部參數化；少數用到字串組合的地方（`repo.ts:568,580,737,821,1673`）插入的是程式內建的欄位名或 `Math.floor` 後的整數，不是玩家輸入。
- 前端沒有 `dangerouslySetInnerHTML`／`innerHTML`／`eval`；CSP 是 `script-src 'self'`（`static.ts:32`），就算有漏網的 XSS 也很難執行。
- `inputGuard`（`shared/src/game/inputGuard.ts`）擋原型鏈鍵名與非有限數字，HTTP 與遊戲指令共用。
- 請求內容上限 16 KB（`app.ts:56`）、nginx 64 KB（`nginx.conf:35`）；500 錯誤只回「伺服器發生錯誤」，不洩漏堆疊。
- Overseer 只能金鑰登入、5 次／15 分鐘、成功失敗都寫稽核；稽核與追蹤器會把 `pass|key|token|secret|cookie` 欄位遮成 `***`（`audit.ts:13`、`tracker.ts:16`）。
- 歷史 commit 沒有 `.env`、`*.db`、`data/`、`backups/`，也搜不到 `sk-or-` 開頭的金鑰；`.gitignore` 有擋 `.env*`、`*.db*`、`data/`。
- systemd 有 `NoNewPrivileges`、`ProtectSystem=strict`、`ProtectHome=read-only`、只給 `data/`、`backups/` 寫入、`MemoryMax=2G`（`deploy/coidle.service`）。
- 執行期套件 `npm audit --omit=dev`：**0 個漏洞**。

---

## 三、發現（依嚴重度）

### 高

#### H1　共用資料夾把 Windows 與伺服器綁在同一條信任線上（條件式高風險）
- **位置**：`deploy/coidle.service:20`（`ExecStartPre=-+/bin/bash …/deploy/build-if-stale.sh`，`+` ＝以 **root** 執行）、`deploy/build-if-stale.sh:5-12`（root 腳本再用 `runuser` 降權做打包）、`scripts/mirror.ps1`。
- **怎麼被利用**：
  - 這支腳本放在可由 Windows 寫入的共用資料夾裡。任何能寫 `Z:` 的東西（你 Windows 上的惡意程式、被劫持的 npm 套件、別台能連到 SMB 的電腦）改掉它，下次 `systemctl restart coidle`（包含崩潰自動重啟、開機）就以 **root** 執行。這是 Windows → Ubuntu root。
  - 反方向：伺服器的登入帳號（`charliema`，同時是專案擁有者）若被入侵（例如 SSH 密碼被猜到），可以改專案裡的 `package.json`、`vite.config.ts`、測試檔。你在 Windows 跑 `scripts/mirror.ps1` → `npm ci`／`tsx`／`vitest` 時就在**你的 Windows 帳號**下執行這些程式碼。
  - 好消息：遊戲程式本身（Node 行程）因為 `ProtectHome=read-only`＋`ReadWritePaths` 只有 `data/`、`backups/`，**無法**改專案原始碼。所以「只靠遊戲漏洞」打不到這一步；要靠 SSH／OS 層被入侵，或 Windows 端先淪陷。
- **建議修法**：
  1. **最好**：停止共用「正在跑的那份」。正式機放 `/opt/coidle`、用專用 `coidle` 帳號（`deploy/README.md` 本來就是這樣設計），Windows 端用自己的 git clone，只靠 `git push` → 伺服器 `deploy/update.sh` 更新。這樣兩邊沒有共用的可執行檔。（工作量：半天～1 天，要搬資料與改 `coidle.service` 路徑）
  2. 退而求其次：把 `deploy/` 與 `package.json`、`vite.config.ts` 設成 root 擁有、一般帳號唯讀；Windows 端對共用資料夾**以唯讀掛載**，或只開 `data` 之外的唯讀分享。（1–2 小時）
  3. 確認 SMB／NFS **沒有**對外網或路由器開放（見第五節檢查清單）。
- **工作量**：見上。

#### H2　登入、註冊的速率限制可被繞過，且容易耗盡 CPU
- **位置**：
  - `server/src/api/routes.ts:246`：失敗計數的 key 是 `IP|帳號`。攻擊者每次換一個帳號名就從 0 開始算，等於**不限次數**對任何帳號噴灑密碼；也可以用「很多不同帳號名」讓每個請求都跑一次 scrypt。
  - `routes.ts:227-229`：註冊密語 `b.signupSecret !== config.signupSecret`，**沒有任何失敗計數**，也不是常數時間比較。密語只有 6 字元起跳（`deploy/setup-env.mjs:22`），可以被無限制猜。
  - `routes.ts:74`：`failures` 這個 Map 只在成功時刪除，不會清過期項目，攻擊者灌不同 key 會讓記憶體慢慢漲（低）。
  - `deploy/nginx.conf`：沒有 `limit_req`／`limit_conn`；全站（含 `/api/auth/*`）都沒有任何請求頻率限制。
- **怎麼被利用**：公開宣傳後，機器人每秒送數百個 `/api/auth/login`，Node 的 libuv 執行緒池（預設 4 條）被 scrypt 塞滿，所有玩家的登入與（需要雜湊的）操作變慢；同時可以暴力猜註冊密語，猜中後無限制註冊帳號（每個帳號有一座免費商場，`routes.ts:348`）塞滿模擬。
- **建議修法**：
  1. nginx 加 `limit_req_zone`（例如 `/api/auth/` 每 IP 每分鐘 10 次、其他 `/api/` 每秒 20 次）與 `limit_conn`。（15 分鐘）
  2. 失敗計數另外加一個**只看 IP** 的計數（例如每 IP 每 10 分鐘 30 次失敗就擋），並且註冊密語錯誤也要計入；密語比較改 `timingSafeEqual`。（1–2 小時）
  3. `failures` 加定期清理（過期就刪、總數上限）。（15 分鐘）
  4. 若要真的「公開宣傳」，註冊密語不能再當唯一的門：改邀請碼制或加 email／驗證碼，並限制每 IP 每天新帳號數。（需你決定，見第六節）

### 中

#### M1　推播訂閱的網址沒有限制主機（盲打式 SSRF）
- **位置**：`routes.ts:750-752`——只檢查 `endpoint` 以 `https://` 開頭，長度 10–600。`services/push.ts:34` 用 `web-push` 對該網址送 POST。
- **怎麼被利用**：任何有帳號的人登錄 `https://192.168.1.10:8443/…` 之類的位址，之後只要觸發通知，伺服器就會替他去連那個位址（看不到回應，但可以從時間／錯誤行為探測內網有哪些 https 服務；也可能對內網管理介面送出一個固定格式的 POST）。若伺服器在你家，這就是進到你家區網的跳板。
- **建議修法**：訂閱時只接受已知推播服務的主機：`fcm.googleapis.com`、`*.push.services.mozilla.com`、`*.push.apple.com`、`*.notify.windows.com` 等；同時限制每位使用者最多 N 個訂閱。順便在伺服器端防火牆擋掉伺服器對私有網段（10/8、172.16/12、192.168/16、169.254/16）的外連。（1 小時）

#### M2　WebSocket 沒有連線數與訊息頻率上限
- **位置**：`server/src/api/ws.ts:24-62`——沒有每位使用者／每 IP 連線數上限；收到 `{"type":"sync"}` 就重新組一份完整狀態（`getState`＋`members`）送回，沒有節流；沒看到設定 `maxPayload`（`ws` 預設很大，建議明確設 64 KB 以內）。
- **怎麼被利用**：一個帳號開幾千條連線、每條狂送 `sync`，放大成大量序列化與頻寬消耗；每條連線還有一個 30 秒心跳計時器。
- **建議修法**：每使用者最多 5 條、每 IP 最多 20 條；`sync` 每條連線每秒最多 1 次；`maxPayload: 4096`。nginx 的 `/ws` 加 `limit_conn`。（1 小時）

#### M3　服務用你自己的登入帳號執行，而不是專用帳號
- **位置**：`deploy/coidle.service:12-13`（`User=charliema`）；`deploy/README.md` 建議的是專用 `coidle` 系統帳號。
- **風險**：若遊戲程式被攻破，攻擊者拿到的是你的帳號身分；`ProtectHome=read-only` 讓他仍然**讀得到**你家目錄下的東西（例如 `~/.ssh`、瀏覽器資料、其他專案）。
- **建議修法**：改用專用帳號（同 H1 的搬遷一起做）；再加 `InaccessiblePaths=/home/charliema/.ssh`（或搬遷後自然沒有）、`PrivateDevices=true`、`ProtectProc=invisible`、`RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX`、`SystemCallFilter=@system-service`、`CapabilityBoundingSet=`。（搬遷後 30 分鐘）

#### M4　設定漏掉 `NODE_ENV=production` 就會整套退回開發模式
- **位置**：`server/src/config.ts:23-26`、`routes.ts:146`、`ws.ts:27`、`app.ts:56`。
- **風險**：`NODE_ENV` 不是 production 時：Node 改聽 `0.0.0.0:2330`（若防火牆沒擋，**繞過 nginx 與 HTTPS 直接暴露**）、cookie 不加 `Secure`、WebSocket 不驗 Origin、`trustProxy` 關閉（所有人 IP 變成 `127.0.0.1`，登入限制全部共用同一個桶）。
- **建議修法**：`coidle.service` 已寫 `Environment=NODE_ENV=production`，請確認 `systemctl show coidle -p Environment` 看得到它；另外讓程式在偵測到「監聽 0.0.0.0 又不是開發機」時啟動就報錯。（15 分鐘；先請你確認，我沒有讀 `.env`）

#### M5　推播私鑰存在資料庫，備份等於帶著私鑰
- **位置**：`server/src/app.ts:37-49`（未設定 VAPID 時自動產生並存入 `meta` 表）、`deploy/backup.mjs`。
- **風險**：備份檔或資料庫外流 → 攻擊者可以冒用你的伺服器對所有訂閱者推送通知（釣魚）。
- **建議修法**：備份加密（`age`／`gpg`）再異地保存；備份目錄權限 700。這個資料夾又是共用的，備份檔也會出現在 Windows 端。（1 小時）

### 低

- **L1　帳號枚舉**：註冊時回 409「這個帳號已被使用」（`routes.ts:236`）可以探測帳號是否存在。遊戲內本來就看得到名字，影響很小，可接受。
- **L2　`sameSite=lax`、沒有 CSRF token**：目前靠「API 只收 JSON，跨站表單無法送 `application/json` 且 Fastify 會拒收其他類型」擋住。維持現狀沒問題；日後若新增接受表單／純文字的端點要記得。
- **L3　CSP 稍寬**：`connect-src ... ws: wss:` 允許連任何主機的 WebSocket、`style-src 'unsafe-inline'`（`static.ts:32-33`）。可改成 `connect-src 'self'`（同源的 `wss:` 會被涵蓋）。若 Pixi 需要 inline 樣式再保留。
- **L4　HSTS 沒有 `includeSubDomains`**（`nginx.conf:29`）：單一子網域可以不加；若你要整個 `imatw.org` 都強制 HTTPS 才加，注意會影響其他子站。
- **L5　WebSocket 允許沒有 Origin 的連線**（`ws.ts:28-29`）：仍需要有效的 session cookie，風險很低。
- **L6　伺服器上用 `npm ci` 並執行安裝腳本、正式環境用 `tsx` 直接跑原始碼**：套件供應鏈面較大。可以在伺服器用 `npm ci --ignore-scripts`（要確認 esbuild 等仍能運作，必要時單獨 rebuild）。目前 `package.json` 本身沒有 `preinstall`／`postinstall`。
- **L7　開發依賴有 5 個中度漏洞**（`css-select` → `node-html-parser` → `vite-prerender-plugin` → `@preact/preset-vite` 這條）：只在建置時用，不進正式執行環境。等上游更新即可。
- **L8　稽核與日誌含 IP**（`audit.record(..., req.ip)`）：屬個資；若對外公開，請在隱私說明寫明、並定期清理舊稽核。
- **L9　註冊／建商場沒有每日總量上限**：每個帳號有一座免費商場（`routes.ts:348`），沒有「全服商場數上限」。搭配 H2 才有實際風險。

---

## 四、「對外公開」的場景假設

我沒有辦法確認伺服器放在哪裡。下列兩種情況風險差很多，**請你告訴我是哪一種**：

| | 家裡的機器（同一個路由器後面） | 雲端主機／VPS |
|---|---|---|
| 伺服器被入侵後 | 可橫向移動到你的 Windows 電腦與其他裝置 | 只能影響那台機器 |
| 你的家用 IP | 會被公開網域直接曝光 | 不暴露 |
| DDoS | 打滿你的家用頻寬 | 供應商會幫你吸收一部分 |
| 建議 | 一定要放 DMZ／獨立 VLAN；路由器只轉發 80／443 到伺服器；絕對不轉發 445／139／22（SSH 最好只開金鑰＋限來源） | 防火牆只開 80／443／22（限來源） |

### 四之一、已確認：伺服器在家裡，`imatw.org` 底下還有其他東西（2026-12-17 使用者補充）

這讓上面幾項的優先順序往上調：

1. **H1、M1 升為「公開前必做」**：被入侵後可以橫向移動到你的 Windows 電腦與家裡其他裝置。M1（推播 SSRF）直接能探測你家區網的 https 服務，要在伺服器上加外連防火牆（擋 10/8、172.16/12、192.168/16、169.254/16、127/8），並限定推播網域。
2. **隔離**：伺服器放獨立網段（路由器的訪客網路／VLAN／DMZ 都行），讓它**連不到**你的 Windows 與其他裝置；Windows 要能連它（SSH、git）就好，反向不通。這比修任何單一程式漏洞都有效。
3. **同網域的其他服務是共同風險**：
   - 若它們在**同一台機器**：任何一個被打下，coidle 與它們一起淪陷（共用 nginx、共用使用者權限）。各服務要用不同系統帳號、各自的 systemd 沙箱，nginx 每個站台分開設定檔。
   - 若在**不同機器**但同一個家用網路：同上，靠隔離。
   - **Cookie 與子網域**：`coidle_sid` 目前沒有設 `Domain`（只送給 `coidle.imatw.org`），這是對的，**不要加 `Domain=imatw.org`**。但兄弟子網域若被入侵（例如有 XSS），可以替 `.imatw.org` 種同名 cookie 來干擾登入（cookie tossing）。建議把 session cookie 改名加 `__Host-` 前綴（要求 `Secure`、`Path=/`、沒有 `Domain`，兄弟網域無法覆蓋），工作量約 15 分鐘＋讓舊 session 重新登入一次。
   - **HSTS**：維持現狀（不加 `includeSubDomains`／`preload`）。一加就會強迫整個 `imatw.org` 所有子網域都走 HTTPS，萬一其他站有 HTTP-only 的會直接壞掉。
   - **憑證**：目前只對 `coidle.imatw.org` 申請，這是對的；不要用萬用字元憑證（`*.imatw.org`），否則 coidle 的伺服器被入侵就能冒充你所有子網域。
   - **管理端**：若 Overseer 與其他你的服務共用密碼或金鑰，請分開。
4. **你的家用 IP 會透過 DNS 曝光**：公開宣傳後，`coidle.imatw.org`（以及同網域的其他子網域，若指向同一個 IP）會被大量掃描與 DDoS。**建議放 Cloudflare 或類似代理**（見第七節），並在路由器／ufw 只放行代理的 IP 段，這樣你家的真實 IP 不外露、其他子網域也不用公開指向它。
5. **路由器**：只轉發 80／443 到伺服器，其餘全關（尤其 22、445、139、2330）；不要開 UPnP 自動轉發。若 SSH 必須從外面連，改成只允許金鑰、換非預設 port 或走 VPN（WireGuard／Tailscale）。

---

## 五、你需要自己檢查的清單（我不能掃描）

在 Ubuntu 伺服器上：
```bash
sudo ufw status verbose            # 只應該有 22(OpenSSH)、80、443；不要有 2330、445、139
sudo ss -tlnp | grep -E ':(2330|445|139|2049)\b'   # 2330 應該只綁 127.0.0.1；445／2049 若存在要確認防火牆有擋外網
sudo systemctl show coidle -p Environment          # 要看到 NODE_ENV=production
sudo stat -c '%a %U' /home/charliema/文件/github/Coidle/.env   # 600
grep -E '^(PasswordAuthentication|PermitRootLogin)' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/* 2>/dev/null   # 都應是 no
systemctl status unattended-upgrades fail2ban --no-pager
```
在路由器：確認**沒有**把 445、139、22、2330 轉發出去；只轉發 80、443（若伺服器在家）。
在 Windows：`Z:` 的連線方式（SMB 帳密是否為強密碼、是否只限區網）、Windows 防火牆是否沒有對外開 445。

---

## 六、公開前必做清單

1. **（H2）** nginx 加 `limit_req`／`limit_conn`；登入加「只看 IP」的失敗上限；註冊密語加失敗計數與常數時間比較。
2. **（H1／M3）** 把正式機搬到 `/opt/coidle`＋專用帳號；Windows 與伺服器之間改走 git，不再共用同一份資料夾。做不到前，至少把 `deploy/` 設成 root 擁有的唯讀、Windows 端唯讀掛載。
3. **（M1）** 推播訂閱限定已知推播服務網域＋每人上限；伺服器防火牆擋對私有網段的外連。
4. **（M2）** WebSocket 每人／每 IP 連線上限、`sync` 節流、`maxPayload`。
5. **（M4）** 確認 `NODE_ENV=production`、`.env` 權限 600、2330 只綁本機。
6. 防火牆 `ufw`（只開 22／80／443）、SSH 關閉密碼登入、`fail2ban`、`unattended-upgrades`。
7. 備份**異地、加密**；測一次還原。
8. 把 `/api/admin/` 在 nginx 加 `allow 你的IP; deny all;`（Overseer 只有你用的話，這一招幾乎免費，管理端就算金鑰外流也打不進來）。
9. 決定公開時的註冊制度（見第七節）。

## 七、之後再做

- 專用帳號搬遷完成後補 systemd 加固（M3 的那一串）、CSP 收緊（L3）。
- `failures` Map 定期清理；稽核紀錄保存期限；隱私說明。
- 依賴更新流程：定期 `npm audit --omit=dev`（可放進 `deploy/update.sh` 最後一步，只警告不擋）；考慮 Dependabot。
- 伺服器端 `npm ci --ignore-scripts`（L6）。
- 全站商場／帳號總量上限與異常註冊告警（L9）。
- 管理室加第二道門（nginx IP 白名單之外，可再加 Basic Auth 或 VPN 才能進 `/api/admin/`）。
- 評估放 Cloudflare（見下）。

### 要不要放 Cloudflare 這類代理？
- **好處**：隱藏來源 IP、吸收一般 DDoS、有 WAF 與速率限制規則、憑證與快取省事；對「家裡的機器」特別有用。
- **代價**：
  - 流量會經過第三方（它能看到明文）。
  - 必須把來源伺服器的防火牆**只放行 Cloudflare 的 IP 段**，否則人家直接打你的 IP 就繞過了。
  - 程式目前 `trustProxy: "loopback"`，經過 Cloudflare 後 `req.ip` 會變成 Cloudflare 的位址，登入限制會失準；要改成信任 `CF-Connecting-IP`（並確認只有 Cloudflare 能連進來）。
  - WebSocket 可用，但要留意連線逾時設定。
- **我的建議**：家裡的機器 → 值得用；VPS → 可以先不用，先做第六節的項目。

## 八、需要你決定的事

1. **伺服器放在哪裡**（家裡還是雲端）？這決定第四節的建議。
2. **要不要搬到 `/opt/coidle`＋專用帳號，並停止共用資料夾**（我建議要，這是消除 H1 的根本辦法）。若你想繼續用共用資料夾開發，就至少採「唯讀掛載＋`deploy/` 設為 root 擁有」。
3. **註冊制度**：維持「共用註冊密語」（公開宣傳時等於沒有門）？改邀請碼（每個玩家發有限張）？或開放註冊但加驗證與每日上限？
4. **要不要放 Cloudflare**。
5. 以上「高」項目要不要我接著動手改（H2、M1、M2 都是小改動，可以一起做並補測試）？

---

## 附：檢視方式與限制
- 讀過：`CLAUDE.md`、`docs/settings.md`「安全」、`deploy/*`、`server/src/{app,static,config,index}.ts`、`api/{auth,routes,ws}.ts`、`auth/password.ts`、`services/push.ts` 與稽核／追蹤遮罩、`shared/src/game/inputGuard.ts`、`scripts/mirror.ps1`，並用 Grep 檢查 `repo.ts` 的字串組 SQL、client 的危險 DOM API、路由是否都有驗證。
- 執行過：在 Windows 鏡像資料夾 `npm audit --omit=dev`（連 npm 登錄庫查已知漏洞，沒有對任何伺服器掃描）。
- **沒有**驗證：伺服器上的實際設定（`.env`、ufw、sshd、SMB／NFS、路由器）、遊戲數值層面的整數溢位與競態（只確認輸入總檢查存在；Node 是單執行緒、指令處理為同步，雙重花費風險低，但未逐條審）、`sim/` 的長時間運算耗時。這些請依第五節自行確認，或另開 session 逐項審。
