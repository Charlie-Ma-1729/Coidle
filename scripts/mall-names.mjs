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

// ── 開店當時：改名紀錄查不到最早的名字時，從開店那一刻留下的東西找
show("開店前後兩分鐘的開店操作", `SELECT ${time("t.ts")}, t.username, t.action, t.detail FROM track_actions t JOIN malls m ON m.id = ? WHERE t.action LIKE '%malls' AND abs(t.ts - m.created_at) < 120000`, id);
show("開店者最早的操作紀錄時間", `SELECT ${time("min(ts)")} FROM track_actions WHERE user_id IN (SELECT user_id FROM memberships WHERE mall_id = ?)`, id);
show("商場動態最早 8 筆", `SELECT ${time("ts")}, actor, text FROM activity WHERE mall_id = ? ORDER BY id LIMIT 8`, id);
show("最早提到這座商場的貼文", `SELECT ${time("ts")}, author_name, substr(text, 1, 120) FROM social_posts WHERE about_key = ? ORDER BY ts LIMIT 8`, `m:${id}`);
