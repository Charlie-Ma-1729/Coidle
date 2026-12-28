import { buildApp } from "./app";
import { loadConfig } from "./config";
import { registerTestRoutes, testClock, testModeEnabled } from "./dev/testServer";

// 開發時讀取 .env（正式環境由 systemd 的 EnvironmentFile 提供）
try {
  process.loadEnvFile();
} catch {
  // 沒有 .env 也沒關係
}

// 開發用：DEV_CLOCK_OFFSET_HOURS 讓伺服器的時鐘往前撥（快轉測試離線／日報）。正式環境請勿設定。
const clockOffsetMs = Number(process.env.DEV_CLOCK_OFFSET_HOURS ?? 0) * 3_600_000;
// 本機測試服（TEST_SERVER=1）：時鐘可以在執行中往前撥
const test = testModeEnabled() ? testClock(loadConfig().dbPath) : null;
const { app, service, repo, config, content, metrics, tracker, health } = buildApp({ now: () => (test ? test.now() : Date.now()) + clockOffsetMs });
if (test) registerTestRoutes(app, { repo, service, clock: test });

// 虛擬玩家：啟動後在背景回填起始 10 位（8 位舊 NPC 就地轉換）；總開關與人數上限在管理室
service.virtual.autoStart = true;

// 排程：每 30 秒把所有商場推進到「現在」——玩家離線時商場照樣營業
const timedTick = () => {
  const t0 = performance.now();
  service.tickAll();
  metrics.tick(performance.now() - t0);
};
timedTick();
const ticker = setInterval(timedTick, 30_000);
// 營運數據：每分鐘取一筆樣本（線上人數、活躍玩家、請求、tick 耗時、記憶體…）
const sampler = setInterval(() => metrics.sample(), 60_000);
// AI 內容：每 30 分鐘看一次內容池，不足就（在預算內）補一批；沒有金鑰就什麼都不做
const aiTimer = setInterval(() => void content.topUp().then((r) => r && console.log("[ai]", r.kind, r.ok ? `收 ${r.accepted}` : `略過：${r.error ?? "無新內容"}`, `$${r.costUsd.toFixed(5)}`)), 30 * 60_000);
setTimeout(() => void content.topUp(), 20_000);
// 町聲：每 10 分鐘看一次——到時間就請 AI 寫一批貼文，順便補審（沒有金鑰就只用範本）
const socialTimer = setInterval(() => {
  const ask = content.ask.bind(content);
  void service.community
    .aiBatch(ask)
    .catch((e) => console.error("[social]", e));
}, 10 * 60_000);
// 玩家的貼文要很快上線、很快有人接話：每分鐘審一次、回一次（沒有待辦就不叫 AI）
const talkTimer = setInterval(() => {
  const ask = content.ask.bind(content);
  // 先寫、再審、最後接話
  void service.community
    .compose(ask)
    .then(() => service.community.review(ask))
    .then(() => service.community.feuds(ask))
    .then(() => service.community.converse(ask))
    .then(() => service.community.remember(ask))
    .then(() => service.community.interviews(ask))
    .then(() => service.press.write(ask))
    .then(() => service.community.rewriteOld(ask))
    .catch((e) => console.error("[social]", e));
}, 60_000);
// 町聲頭像與橫幅：開機後先畫一張，之後每 30 分鐘最多一張（週刊優先）
const paint = (): void => void service.community.art.step(content).then((what) => {
  if (what) console.log("[art]", what);
  // 週刊的頭像畫完接著畫橫幅，不要隔半小時
  if (what === "週刊頭像") setTimeout(paint, 5_000);
}).catch((e) => console.error("[art]", e));
const artTimer = setInterval(paint, 30 * 60_000);
setTimeout(paint, 45_000);
// 玩家自訂店名：離線批次請 AI 評分，結果寫回商場（好店名小幅加客流）；沒有金鑰、預算不夠就維持規則分
const nameTimer = setInterval(
  () =>
    void content.scoreNames(service.nameScoreJobs(12)).then((r) => {
      if (!r) return;
      const n = service.applyNameScores(r.results);
      if (n > 0 || r.error) console.log("[ai] 店名評分", r.error ? `略過：${r.error}` : `評 ${n} 間`, `$${r.costUsd.toFixed(5)}`);
    }),
  10 * 60_000,
);
// 股市：每 10 秒處理到期的預約單與配息（買賣與列表前也會先處理，所以不依賴這個排程的準時）
const marketTimer = setInterval(() => {
  try {
    service.tickMarket();
  } catch (e) {
    console.error("[market]", e);
  }
}, 10_000);
const healthTimer = setInterval(() => void health.check(), 3600_000);
const janitor = setInterval(() => repo.purgeExpiredSessions(Date.now()), 3600_000);
// 追蹤器：彙總每日動作、清掉過期的原始紀錄、更新今天的全服經濟快照
const trackHourly = () => tracker.hourly({ marketHalted: service.market.haltInfo() ? 1 : 0 });
trackHourly();
const trackTimer = setInterval(trackHourly, 3600_000);

const shutdown = async () => {
  clearInterval(ticker);
  clearInterval(sampler);
  clearInterval(janitor);
  clearInterval(healthTimer);
  clearInterval(trackTimer);
  clearInterval(marketTimer);
  clearInterval(aiTimer);
  clearInterval(socialTimer);
  clearInterval(talkTimer);
  clearInterval(artTimer);
  clearInterval(nameTimer);
  await app.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

app.listen({ port: config.port, host: config.host }).then(() => {
  console.log(`Coidle server listening on ${config.host}:${config.port}`);
});
