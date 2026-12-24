// 匯出最近幾天的町聲貼文與 AI 呼叫紀錄（唯讀，不含任何帳號資料）。用法：node scripts/export-social.mjs [天數]
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";

const days = Number(process.argv[2] ?? 3);
const since = Date.now() - days * 86_400_000;
const db = new DatabaseSync(process.env.DB_PATH ?? "data/coidle.db", { readOnly: true });
const time = (t) => new Date(t).toLocaleString("sv-SE", { timeZone: "Asia/Taipei" }).slice(5, 16);
const posts = db.prepare("SELECT id, ts, author_name, author_key, kind, about_key, reply_to, quote_of, status, text FROM social_posts WHERE ts >= ? ORDER BY id").all(since);
const ai = db.prepare("SELECT ts, purpose, ok, note, cost_usd FROM llm_ledger WHERE ts >= ? ORDER BY id").all(since);
const lines = posts.map((p) => {
  const tag = p.status === "ok" ? p.kind : p.kind + "/" + p.status;
  const links = (p.about_key ? " →" + p.about_key : "") + (p.reply_to ? " 回#" + p.reply_to : "") + (p.quote_of ? " 引#" + p.quote_of : "");
  return `#${p.id} ${time(p.ts)} [${tag}] ${p.author_name}(${p.author_key})${links}: ${p.text.replace(/\s*\n\s*/g, " / ")}`;
});
const calls = ai.map((a) => `${time(a.ts)} ${a.purpose} ${a.ok ? "ok" : "失敗"} $${a.cost_usd.toFixed(5)} ${a.note ?? ""}`);
writeFileSync("social-export.txt", [...lines, "", "── AI 呼叫", ...calls].join("\n"));
console.log(`已寫出 social-export.txt：${posts.length} 則貼文、${ai.length} 次 AI 呼叫`);
