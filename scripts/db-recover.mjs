// 損壞資料庫救援：只讀來源，把讀得出來的資料搬到新檔。
// 用法：node scripts/db-recover.mjs <損壞的複本.db> <新檔.db>
// 請餵「複本」，不要直接餵正式資料庫。
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";

const [srcPath, dstPath] = process.argv.slice(2);
if (!srcPath || !dstPath) throw new Error("用法：node scripts/db-recover.mjs <來源.db> <新檔.db>");
if (existsSync(dstPath)) throw new Error(`新檔已存在，不覆蓋：${dstPath}`);

const src = new DatabaseSync(srcPath, { readOnly: true });
const dst = new DatabaseSync(dstPath);
dst.exec("PRAGMA foreign_keys = OFF");
const q = (name) => `"${name.replaceAll('"', '""')}"`;
const schema = src.prepare("SELECT type, name, tbl_name, rootpage, sql FROM sqlite_schema WHERE sql IS NOT NULL").all();
const tables = schema.filter((s) => s.type === "table" && !s.name.startsWith("sqlite_"));
console.log("第 13 號樹 =", schema.filter((s) => s.rootpage === 13).map((s) => `${s.type} ${s.name}`).join() || "（不在清單）");
for (const t of tables) dst.exec(t.sql);

/** 逐列走訪；讀到壞頁就停，回傳有沒有出錯 */
function walk(sql, params, each) {
  try {
    const st = src.prepare(sql);
    st.setReadBigInts(true);
    for (const row of st.iterate(...params)) each(row);
    return null;
  } catch (e) {
    return e.message;
  }
}

const damaged = [];
for (const t of tables) {
  const cols = src.prepare(`PRAGMA table_info(${q(t.name)})`).all().map((c) => c.name);
  const hasRowid = !/WITHOUT\s+ROWID/i.test(t.sql);
  const names = [...(hasRowid ? ["rowid"] : []), ...cols.map(q)];
  const select = `SELECT ${[...(hasRowid ? ["rowid AS __rowid"] : []), ...cols.map(q)].join(", ")} FROM ${q(t.name)} NOT INDEXED`;
  const insert = dst.prepare(`INSERT OR IGNORE INTO ${q(t.name)} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`);
  const got = new Set();
  let max = 0n;
  const put = (row) => {
    const values = [...(hasRowid ? [row.__rowid] : []), ...cols.map((c) => row[c])];
    insert.run(...values);
    if (hasRowid) {
      got.add(row.__rowid);
      if (row.__rowid > max) max = row.__rowid;
    }
  };
  dst.exec("BEGIN");
  const err = walk(select, [], put);
  if (err) {
    damaged.push(t.name);
    console.log(`! ${t.name}：${err}，改用逐筆搶救`);
    if (hasRowid) {
      walk(`${select} ORDER BY rowid DESC`, [], put);
      let top = max;
      walk("SELECT seq FROM sqlite_sequence WHERE name = ?", [t.name], (r) => r.seq > top && (top = r.seq));
      top += 1000n;
      for (let id = 1n; id <= top; id++) if (!got.has(id)) walk(`${select} WHERE rowid = ?`, [id], put);
    } else walk(`${select} ORDER BY ${cols.map((_, i) => i + 1).join(", ")} DESC`, [], put);
  }
  dst.exec("COMMIT");
  console.log(`${t.name}: ${dst.prepare(`SELECT count(*) AS n FROM ${q(t.name)}`).get().n} 列${err ? "（有損壞）" : ""}`);
}

// 自動編號不能倒退，否則新資料會撞到舊編號
walk("SELECT name, seq FROM sqlite_sequence", [], (r) => {
  const hit = dst.prepare("UPDATE sqlite_sequence SET seq = max(seq, ?) WHERE name = ?").run(r.seq, r.name);
  if (!hit.changes) dst.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)").run(r.name, r.seq);
});
for (const s of schema.filter((s) => s.type !== "table")) {
  try {
    dst.exec(s.sql);
  } catch (e) {
    console.log(`! 建不回 ${s.type} ${s.name}：${e.message}`);
  }
}
dst.exec(`PRAGMA user_version = ${src.prepare("PRAGMA user_version").get().user_version}`);

console.log("\n新檔檢查：", dst.prepare("PRAGMA integrity_check").all().slice(0, 5).map((r) => r.integrity_check).join(" / "));
try {
  const lost = dst.prepare("SELECT id FROM malls WHERE id NOT IN (SELECT mall_id FROM mall_state)").all().map((r) => r.id);
  console.log("缺少營運狀態的商場：", lost.length ? lost.join(", ") : "沒有");
} catch (e) {
  console.log("無法比對商場狀態：", e.message);
}
console.log("有損壞的資料表：", damaged.length ? damaged.join(", ") : "沒有");
dst.close();
src.close();
