// 匯出最近幾天的町聲貼文與 AI 呼叫紀錄（唯讀，不含任何帳號資料）。用法：node scripts/export-social.mjs [天數]
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";

// 只能在伺服器本機跑：跨電腦透過網路共用開正在使用的資料庫，會把它弄壞
if (process.platform === "win32") throw new Error("請在 Ubuntu 伺服器上執行這支腳本");

const days = Number(process.argv[2] ?? 3);
const since = Date.now() - days * 86_400_000;
const db = new DatabaseSync(process.env.DB_PATH ?? "data/coidle.db", { readOnly: true });
const time = (t) => new Date(t).toLocaleString("sv-SE", { timeZone: "Asia/Taipei" }).slice(5, 16);
const posts = db.prepare("SELECT id, ts, author_name, author_key, kind, about_key, reply_to, quote_of, status, text FROM social_posts WHERE ts >= ? ORDER BY id").all(since);
const ai = db.prepare("SELECT ts, purpose, ok, note, cost_usd FROM llm_ledger WHERE ts >= ? ORDER BY id").all(since);
// 玩家上傳的頭像橫幅：只列帳號代號、狀態與大小，不含圖
const uploads = db.prepare("SELECT a.id, a.tag, a.ts, length(a.data) AS bytes, f.slot, f.status FROM social_art a LEFT JOIN social_faces f ON f.art_id = a.id WHERE a.tag LIKE 'user:%' ORDER BY a.id").all();
for (const u of uploads) console.log(`上傳 #${u.id} ${u.tag} ${new Date(u.ts).toTimeString().slice(0, 8)} ${u.bytes} bytes ${u.slot ?? "（沒有在用）"} ${u.status ?? ""}`);
const lines = posts.map((p) => {
  const tag = p.status === "ok" ? p.kind : p.kind + "/" + p.status;
  const links = (p.about_key ? " →" + p.about_key : "") + (p.reply_to ? " 回#" + p.reply_to : "") + (p.quote_of ? " 引#" + p.quote_of : "");
  return `#${p.id} ${time(p.ts)} [${tag}] ${p.author_name}(${p.author_key})${links}: ${p.text.replace(/\s*\n\s*/g, " / ")}`;
});
const calls = ai.map((a) => `${time(a.ts)} ${a.purpose} ${a.ok ? "ok" : "失敗"} $${a.cost_usd.toFixed(5)} ${a.note ?? ""}`);
writeFileSync("social-export.txt", [...lines, "", "── AI 呼叫", ...calls].join("\n"));
console.log(`已寫出 social-export.txt：${posts.length} 則貼文、${ai.length} 次 AI 呼叫`);
