// 查某座商場用過的名字（唯讀）。只能在伺服器本機跑。用法：node scripts/mall-names.mjs <商場編號>
import { DatabaseSync } from "node:sqlite";

if (process.platform === "win32") throw new Error("請在 Ubuntu 伺服器上執行這支腳本");
const id = Number(process.argv[2]);
if (!id) throw new Error("用法：node scripts/mall-names.mjs <商場編號>");
const db = new DatabaseSync(process.env.DB_PATH ?? "data/coidle.db", { readOnly: true });
const time = (c) => `datetime(${c}/1000, 'unixepoch', '+8 hours')`;
function show(title, sql, ...args) {
  console.log(`== ${title}`);
  try {
    const rows = db.prepare(sql).all(...args);
    for (const r of rows) console.log(Object.values(r).join(" | "));
    if (!rows.length) console.log("（沒有紀錄）");
  } catch (e) {
    console.log(e.message);
  }
}
show("現在店名、開店時間", `SELECT name, ${time("created_at")} FROM malls WHERE id = ?`, id);
show("用過的發文名稱（首次、最後）", `SELECT author_name, ${time("min(ts)")}, ${time("max(ts)")} FROM social_posts WHERE author_key = ? GROUP BY author_name ORDER BY min(ts)`, `m:${id}`);
show("商場動態裡的改名", `SELECT ${time("ts")}, actor, text FROM activity WHERE mall_id = ? AND text LIKE '%改名%' ORDER BY ts`, id);
show("改名操作紀錄", `SELECT ${time("ts")}, username, action, detail FROM track_actions WHERE mall_id = ? AND action LIKE '%rename%' ORDER BY ts`, id);
show("管理室改名", `SELECT * FROM audit_log WHERE action = 'mall.rename' AND target LIKE ? ORDER BY id`, `%${id}%`);
