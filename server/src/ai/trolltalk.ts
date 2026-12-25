// 試寫：把匯出的原始貼文灌進暫時資料庫，讓真正的 AI 自己讀、自己判斷在吵什麼，再寫水軍留言。
// 需要專案資料夾裡的 social-export.txt。
// 用記憶體資料庫，不碰正式資料；會花一點點 AI 費用（約二、三十次呼叫）。
//   npx tsx --tsconfig tsconfig.json server/src/ai/trolltalk.ts
// 結果印在畫面上，也寫到 trolltalk-export.txt
import { readFileSync, writeFileSync } from "node:fs";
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
    if (purpose === "social_feud") {
      // 假裁判：有點名對方的就算在吵
      const j = JSON.parse(messages[1]!.content as string) as { 貼文資料: { id: number; 針對?: string }[] };
      return { situation: "假的情勢", posts: j.貼文資料.map((p) => ({ id: p.id, feud: !!p.針對, target: p.針對, news: "", argA: ["假論點甲一", "假論點甲二"], argB: ["假論點乙一", "假論點乙二"] })) };
    }
    if (purpose === "social_feud_check") {
      const j = JSON.parse(messages[1]!.content as string) as { 句子: { n: number }[] };
      return { items: j.句子.map((x) => ({ n: x.n, side: "甲", ok: true })) };
    }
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

// 匯出的一行：#編號 月-日 時:分 [類型] 名稱(帳號) →講誰 引#n 回#n: 內文
const LINE = /^#(\d+) (\d\d)-(\d\d) (\d\d):(\d\d) \[(\w+)\] (.+?)\(([mw]:\w+)\)(?: →(\S+))?(?: 引#(\d+))?(?: 回#(\d+))?: (.*)$/;
const rows = readFileSync("social-export.txt", "utf8")
  .split(/\r?\n/)
  .flatMap((line) => {
    const m = LINE.exec(line);
    if (!m) return [];
    const [, id, mm, dd, hh, mi, kind, name, key, about, quote, reply, text] = m;
    return [{ id: Number(id), at: Date.UTC(2026, Number(mm) - 1, Number(dd), Number(hh), Number(mi)), kind: kind!, name: name!, key: key!, about, quote: Number(quote ?? 0), reply: Number(reply ?? 0), text: text!.replaceAll(" / ", "\n") }];
  });
if (!rows.length) {
  console.error("social-export.txt 裡讀不到官方貼文");
  process.exit(1);
}

const clock = { t: WORLD_EPOCH_MS + 3 * 86_400_000 };
const app = buildApp({ config: { dbPath: ":memory:" }, now: () => clock.t });
const c = app.service.community;
const shift = clock.t - 60_000 - Math.max(...rows.map((r) => r.at));
const recent = rows.filter((r) => r.at + shift > clock.t - 2 * 86_400_000);

// 每個官方帳號建一座同名商場（改過名的用最新的名字）
const names = new Map<string, string>();
for (const r of recent) if (r.key.startsWith("m:")) names.set(r.key, r.name);
const keys = new Map<string, string>();
let n = 0;
for (const [key, name] of names) {
  const userId = app.repo.createUser(`trial${++n}`, `trial${n}`, "-", clock.t);
  keys.set(key, `m:${app.service.createMall(userId, name).mallId}`);
}
// 暫時資料庫沒有集團，照店名補上，跟正式遊戲裡 AI 看到的一樣
// （掛「宣伝擔當」的那家控制權正在爭，不算任何一邊）
const campOf = (name: string): string | undefined => (/宣伝|宣傳/.test(name) ? undefined : /楽座|樂座/.test(name) ? "楽座" : /艾諾森/.test(name) ? "艾諾森" : undefined);
const host = (c as unknown as { host: { entries(): { key: string; name: string; group?: string }[] } }).host;
const entries = host.entries.bind(host);
host.entries = () => entries().map((e) => ({ ...e, ...(campOf(e.name) ? { group: campOf(e.name)! } : {}) }));

const ids = new Map<number, number>();
for (const r of [...recent].sort((x, y) => x.at - y.at || x.id - y.id)) {
  const media = !r.key.startsWith("m:");
  const key = media ? "w:weekly" : keys.get(r.key)!;
  const about = r.about && (keys.get(r.about) ?? r.about);
  ids.set(
    r.id,
    c.db.add({ ts: r.at + shift, visible_at: r.at + shift, author_key: key, author_name: r.name, handle: media ? "weekly" : key.replace(":", "_"), author_kind: media ? "media" : "mall", kind: r.kind, about_key: about ?? null, quote_of: ids.get(r.quote) ?? null, reply_to: ids.get(r.reply) ?? null, text: r.text, reviewed: 1 }),
  );
}
say(`讀了 ${recent.length} 則最近兩天的官方與週刊貼文（原文照灌）`);

// 讓 AI 自己判斷誰在跟誰吵
for (let i = 0; i < 16; i++) {
  const before = app.repo.getMeta("social_feud_done");
  await c.feuds(ask);
  if (app.repo.getMeta("social_feud_done") === before) break;
}
say("");
say(`AI 讀完後的情勢：${app.repo.getMeta("social_situation") ?? "（沒寫出來）"}`);

type Feud = { post: number; a: string; b: string; at: number; issue?: string; argA?: string[]; argB?: string[]; dropped?: string[] };
const nameOf = (key: string) => host.entries().find((e) => e.key === key)?.name ?? key;
const feuds = (JSON.parse(app.repo.getMeta("social_feuds_live") ?? "[]") as Feud[]).filter((f) => {
  const [x, y] = [campOf(nameOf(f.a)), campOf(nameOf(f.b))];
  return x !== undefined && y !== undefined && x !== y;
});
say(`AI 認定兩邊在吵的貼文有 ${feuds.length} 則，下面取最新 5 則`);

const main = (camp: string) => {
  const own = host.entries().filter((e) => e.group === camp);
  return (own.find((e) => e.name === "艾諾森財閥" || e.name === "イチャ・楽座京都") ?? own[0])?.key;
};
const takeSide = (c as unknown as { takeSide(run: object, f: Feud, now: number): number }).takeSide.bind(c);
const trolls = () => c.db.visible(clock.t + 86_400_000, 0, "kind = 'troll'", [], 1000).map((r) => r.id);
for (const [i, f] of feuds.slice(-5).entries()) {
  const post = c.db.get(f.post)!;
  say("");
  say(`━━ 話題 ${i + 1}：「${nameOf(f.a)}」對「${nameOf(f.b)}」`);
  say(`原文：${post.text.replaceAll("\n", " / ").slice(0, 300)}`);
  say(`AI 認為在爭：${f.issue ?? "（沒寫）"}`);
  say(`　挺${nameOf(f.a)}的論點：${f.argA?.join("／") ?? "（沒寫）"}`);
  say(`　挺${nameOf(f.b)}的論點：${f.argB?.join("／") ?? "（沒寫）"}`);
  if (f.dropped) say(`　查核丟掉（甲＝${nameOf(f.a)}、乙＝${nameOf(f.b)}）：${f.dropped.join("／")}`);
  for (const [buyer, other] of [["艾諾森", "楽座"], ["楽座", "艾諾森"]] as const) {
    const seen = new Set(trolls());
    for (const [camp, good] of [[buyer, true], [other, false]] as const) {
      const target = main(camp);
      if (target) takeSide({ target, good, at: clock.t, left: 3 }, f, clock.t);
    }
    const made = trolls().filter((id) => !seen.has(id)).sort((x, y) => x - y);
    for (let k = 0; k < 4; k++) if (!(await c.compose(ask))) break;
    say(`〔${buyer}買水軍〕`);
    for (const id of made) {
      const r = c.db.get(id)!;
      if (r.status !== "hidden") say(`  [${r.topic === "troll_good" ? "幫腔" : "開酸"}] ${r.author_name}：${r.text}`);
    }
    if (!made.length) say("  （沒有產生留言）");
  }
}

say("");
say(`模型 ${model}，呼叫 ${calls} 次，花費約 US$${cost.toFixed(4)}`);
writeFileSync("trolltalk-export.txt", `${out.join("\n")}\n`, "utf8");
await app.app.close();
process.exit(0);
