// 試寫：讓真正的 AI 寫幾批水軍留言，看口氣像不像人、有沒有答非所問。
// 用記憶體資料庫，不碰正式資料；會花一點點 AI 費用（約十次呼叫）。
//   npx tsx --tsconfig tsconfig.json server/src/ai/trolltalk.ts
// 結果印在畫面上，也寫到 trolltalk-export.txt
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { WORLD_EPOCH_MS } from "@coidle/shared";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import type { ChatMessage } from "./openrouter";
import { chat, extractJson } from "./openrouter";

try {
  process.loadEnvFile();
} catch {
  /* 沒有 .env 就靠現有的環境變數 */
}
const dry = process.env.TROLLTALK_DRY === "1";
const { apiKey, model } = loadConfig().ai;
if (!dry && !apiKey) {
  console.error("沒有設定 OPENROUTER_API_KEY，無法試寫");
  process.exit(1);
}

let cost = 0;
let calls = 0;
const out: string[] = [];
const say = (line: string) => {
  out.push(line);
  console.log(line);
};

async function ask(purpose: string, messages: ChatMessage[], maxTokens: number): Promise<unknown> {
  calls++;
  if (dry) {
    if (purpose !== "social_talk") return null;
    const input = JSON.parse(messages[1]!.content as string) as { id: number }[];
    return { posts: input.map((x) => ({ id: x.id, text: `假裝寫好的第 ${x.id} 則` })) };
  }
  try {
    const r = await chat({ apiKey: apiKey!, model, messages, maxTokens, json: true });
    cost += r.costUsd ?? 0;
    return extractJson(r.text);
  } catch (e) {
    say(`（AI 呼叫失敗：${e instanceof Error ? e.message : "error"}）`);
    return null;
  }
}

/** a＝雇水軍的那邊（灌它好評），b＝發文的對手（灌它負評）。專案資料夾有 trolltalk-cases.json 就改用那份 */
const SAMPLE = [
  { a: "町角商場", b: "河岸商場", text: "町角商場最近一直學我們辦集點活動，連海報顏色都一樣，有點誇張了吧。" },
  { a: "町角商場", b: "河岸商場", text: "聽說町角商場的美食街上週缺貨缺一整天，還敢說自己是站前第一。要吃東西歡迎來我們這裡。" },
  { a: "町角商場", b: "河岸商場", text: "我們跟町角商場的合作到這個月底結束。原因我們不多說，懂的人就懂。" },
];
const CASES: { a: string; b: string; text: string }[] = existsSync("trolltalk-cases.json") ? JSON.parse(readFileSync("trolltalk-cases.json", "utf8")) : SAMPLE;

for (const [n, k] of CASES.entries()) {
  const clock = { t: WORLD_EPOCH_MS + 86_400_000 + 4 * 3_600_000 };
  const app = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
  const open = async (username: string, mall: string) => {
    const res = await app.app.inject({ method: "POST", url: "/api/auth/register", payload: { username, password: "trial-only-123", ...(app.config.signupSecret ? { signupSecret: app.config.signupSecret } : {}) } });
    const me = await app.app.inject({ method: "GET", url: "/api/me", headers: { cookie: `coidle_sid=${res.cookies[0]!.value}` } });
    const userId = (me.json() as { user: { id: number } }).user.id;
    return { userId, mallId: app.service.createMall(userId, mall).mallId };
  };
  const a = await open("trial_a", k.a);
  const b = await open("trial_b", k.b);
  const c = app.service.community;
  const id = c.post(b, { text: k.text, type: "talk" });
  await c.review(async () => ({ bad: [] }));
  clock.t += 600_000;
  if (!(await c.feuds(ask))) await c.feuds(async () => ({ posts: [{ id, feud: true, target: k.a }] }));
  // 上面沒判定成吵架時，換一則同內容的再判一次
  c.trollBurst(`m:${a.mallId}`, true);
  c.trollBurst(`m:${b.mallId}`, false);
  const drafted = c.db.visible(clock.t + 86_400_000, 0, "kind = 'troll'", [], 100);
  const before = new Map(drafted.map((r) => [r.id, r.text]));
  for (let i = 0; i < 8; i++) if (!(await c.compose(ask))) break;

  say("");
  say(`━━ 情境 ${n + 1}：「${k.a}」雇水軍；「${k.b}」發文：${k.text}`);
  for (const r of c.db.visible(clock.t + 86_400_000, 0, "kind = 'troll'", [], 100).reverse()) {
    const side = r.topic === "troll_good" ? `挺${k.a}` : `酸${k.b}`;
    say(`[${r.reply_to ? "串內站隊" : "一般評價"}・${side}・${r.text === before.get(r.id) ? "預寫" : "AI"}] ${r.author_name}：${r.text}`);
  }
  const hidden = drafted.length - c.db.visible(clock.t + 86_400_000, 0, "kind = 'troll'", [], 100).length;
  if (hidden > 0) say(`（另有 ${hidden} 則 AI 沒寫出可用的內容，沒貼）`);
  await app.app.close();
}

say("");
say(`模型 ${model}，呼叫 ${calls} 次，花費約 US$${cost.toFixed(4)}`);
writeFileSync("trolltalk-export.txt", `${out.join("\n")}\n`, "utf8");
process.exit(0);
