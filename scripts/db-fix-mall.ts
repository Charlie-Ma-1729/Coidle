// 救援後補回「只剩名錄、沒有營運狀態」的虛擬玩家商場：用原本的種子與名稱重建一份。
// 用法：npx tsx --tsconfig tsconfig.json scripts/db-fix-mall.ts <救回的.db> <商場編號>
import { DEFAULT_CATCHUP_SPEED, INDEX_START } from "@coidle/shared";
import { openDb } from "../server/src/db/db";
import { Repo } from "../server/src/db/repo";
import { createInitialState } from "../server/src/sim/state";

const [path, idArg] = process.argv.slice(2);
const id = Number(idArg);
if (!path || !id) throw new Error("用法：scripts/db-fix-mall.ts <救回的.db> <商場編號>");
const db = openDb(path);
const repo = new Repo(db);
const mall = db.prepare("SELECT seed FROM malls WHERE id = ?").get(id) as { seed: number } | undefined;
if (!mall) throw new Error(`沒有商場 ${id}`);
if (repo.loadState(id)) throw new Error(`商場 ${id} 已經有營運狀態，不覆蓋`);
const owner = db.prepare("SELECT u.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.mall_id = ?").all(id) as { role: string }[];
if (!owner.length || owner.some((o) => o.role !== "virtual")) throw new Error(`商場 ${id} 有真人成員，不自動重建`);

const now = Date.now();
const s = createInitialState(mall.seed, repo.serverTick(now), now);
s.clock.speed = DEFAULT_CATCHUP_SPEED;
s.clock.lag = 0;
const dir = db.prepare("SELECT level, local_rep, tourist_heat FROM mall_directory WHERE mall_id = ?").get(id) as { level: number; local_rep: number; tourist_heat: number } | undefined;
if (dir) {
  s.level = dir.level;
  s.localRep = s.peakLocal = dir.local_rep ?? INDEX_START;
  s.touristHeat = s.peakTourist = dir.tourist_heat ?? INDEX_START;
}
const site = db.prepare("SELECT station, since FROM mall_sites WHERE mall_id = ?").get(id) as { station: string; since: number } | undefined;
if (site) s.site = { station: site.station, since: site.since };
repo.saveState(id, s.tick, JSON.stringify(s), now);
console.log(`已重建商場 ${id}：${dir?.level ?? 1} 級${site ? `，站點 ${site.station}` : ""}`);
db.close();
