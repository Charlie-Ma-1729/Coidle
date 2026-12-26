// 建立本機測試服的帳號與商場：Lv7、資金與個人錢包各 100B。帳密只用在本機測試資料庫。
//   TEST_SERVER=1 DB_PATH=data-test/coidle.db npx tsx --tsconfig tsconfig.json server/src/dev/seed.ts
import { LEVELS, type MallState } from "@coidle/shared";
import { hashPassword } from "../auth/password";
import { loadConfig } from "../config";
import { openDb } from "../db/db";
import { Repo } from "../db/repo";
import { MallService } from "../services/mallService";
import { testClock, testModeEnabled } from "./testServer";

export const TEST_USER = "tester";
export const TEST_PASSWORD = "coidle-local-test";
const MONEY = 100_000_000_000;
const LEVEL = 7;

if (!testModeEnabled()) throw new Error("只能在 TEST_SERVER=1 的本機測試資料庫執行");
const config = loadConfig();
if (!config.dbPath.includes("data-test")) throw new Error(`DB_PATH 要在 data-test 底下（現在是 ${config.dbPath}）`);

const repo = new Repo(openDb(config.dbPath));
if (repo.userByName(TEST_USER)) {
  console.log("測試帳號已經存在，沒有改動。要重來就刪掉 data-test 資料夾。");
  process.exit(0);
}
const clock = testClock(config.dbPath);
const service = new MallService(repo, clock.now);
const userId = repo.createUser(TEST_USER, "測試者", await hashPassword(TEST_PASSWORD), clock.now());
const { mallId } = service.adminCreateTestMall(userId, "七級測試商場");

const internal = service as unknown as { mutate(id: number, fn: (s: MallState) => void): void };
internal.mutate(mallId, (s) => {
  s.level = LEVEL;
  s.totalRevenue = LEVELS.find((l) => l.level === LEVEL)!.minRevenue;
  s.funds = MONEY;
  // 快轉時不要因為「太久沒上線」或突發事件而自己暫停
  s.clock.idlePauseDays = null;
  s.clock.pauseOnEvents = false;
});
repo.addCash(userId, MONEY, { kind: "capital", note: "測試服起始資金", at: clock.now() });
console.log(`已建立帳號 ${TEST_USER}、商場 #${mallId}（Lv.${LEVEL}，資金與錢包各 100B）`);
process.exit(0);
