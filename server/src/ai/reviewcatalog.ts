// 評價句庫生成器：一次性離線批次，用 OpenRouter 的 anthropic/claude-haiku-5.5 替「每個業態」寫符合主題的線上評價，
// 驗證、去重後由人（Claude）審核，最後組成 shared/src/game/reviews.generated.json。不在遊戲執行期呼叫。
//
// 用法（在 Windows 鏡像資料夾內執行，金鑰只由 --env-file 載入、絕不印出）：
//   npx tsx --env-file=<專案>\.env --tsconfig tsconfig.json server/src/ai/reviewcatalog.ts <指令> [選項]
//
// 指令：
//   check                                       用 OPENROUTER_TEST_KEY 打一次最小的呼叫，確認金鑰還能用（只印狀態與花費）
//   gen   --dir <暫存資料夾> [--per 8] [--max-usd 0.3] [--rounds 3] [--only <業態 id 正規式>]
//                          每個業態每個星等補到 per 句，可續跑
//   dump  --dir <暫存資料夾>                     依業態列出候選供審核（編號 1..N）
//   build --dir <暫存資料夾> --out <path> [--drop 3,17,40-45]   組成最終 JSON
//   stats --dir <暫存資料夾>                     每個業態數量、拒收原因、花費
import fs from "node:fs";
import path from "node:path";
import { CATEGORIES, type CategoryGroup } from "@coidle/shared";
import { chat, extractJson, LlmError } from "./openrouter";
import { checkReview, REVIEW_TIERS, type ReviewTier } from "./content";
import { textSimilarity } from "./validate";
import { WORLD } from "./prompts";

const MODEL = "anthropic/claude-haiku-5.5";
const GN: Record<CategoryGroup, string> = { food: "餐飲", retail: "零售", entertainment: "娛樂", service: "服務" };
const TIER_ZH: Record<ReviewTier, string> = { high: "好評（4–5 星）", mid: "普通（3 星）", low: "差評（1–2 星）" };
/** 非餐飲店不能出現的吃喝用語 */
const EAT = /好吃|吃了|吃到|吃的|美味|味道|口味|嚐|品嚐|料理|餐點|菜色|食材|飽|點餐|上菜|吃飯|吃起來/;

interface Cand {
  category: string;
  tier: ReviewTier;
  text: string;
}
interface Store {
  cands: Cand[];
  rejects: { category: string; text: string; reason: string }[];
  spend: number;
  calls: number;
}

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}
function load(dir: string): Store {
  const f = path.join(dir, "reviews.json");
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as Store) : { cands: [], rejects: [], spend: 0, calls: 0 };
}
function save(dir: string, s: Store): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "reviews.json"), JSON.stringify(s, null, 1));
}

const cats = CATEGORIES.filter((c) => !c.facility);

function missing(store: Store, cat: string, per: number): ReviewTier[] {
  const out: ReviewTier[] = [];
  for (const t of REVIEW_TIERS) {
    const have = store.cands.filter((x) => x.category === cat && x.tier === t).length;
    for (let i = have; i < per; i++) out.push(t);
  }
  return out;
}

function prompt(batch: { id: string; name: string; group: CategoryGroup; need: Record<ReviewTier, number> }[]) {
  const list = batch.map((c) => `- ${c.id}（${c.name}・${GN[c.group]}）：${REVIEW_TIERS.map((t) => `${TIER_ZH[t]}×${c.need[t]}`).join("、")}`).join("\n");
  return [
    { role: "system" as const, content: WORLD },
    {
      role: "user" as const,
      content: `遊戲裡，客人逛完商場後會在網路上留一則評價，玩家再決定怎麼回覆。請替下面每一種店各寫指定數量的評價（每則一個人、一個觀點）：
${list}
規則：
- 每則 20–70 字，口語、像真的客人寫的，語氣和星等相符；句子裡必須有一次「{shop}」（店名佔位符，原樣輸出）
- **必須符合那一種店會發生的事**：賣的是什麼、客人在那裡做什麼、怎麼結帳／等候／被服務。例如藥妝店談商品、成分、店員建議、價格、貨架；電影院談片子、座位、音響；髮廊談設計師、剪得好不好、等候；不是餐飲的店**絕對不能說好吃、味道、料理、點餐**
- 好評可以提到「下次還會再來／帶朋友來」這類話，但用詞要符合那種店（藥妝店是「來買」「來逛」，不是「來吃」）
- 同一種店的幾則評價，角度和用字都要不同（價格、服務、環境、商品、等候、設備、氣氛……輪流）
- 不可以出現真實存在的品牌、連鎖店、企業或真實地名
- 不要使用表情符號與標籤
輸出格式：{"items":[{"category":"上面列的 id","tier":"high|mid|low","text":"..."}]}`,
    },
  ];
}

async function check(): Promise<void> {
  const key = process.env.OPENROUTER_TEST_KEY;
  if (!key) {
    console.log("沒有設定 OPENROUTER_TEST_KEY");
    process.exitCode = 1;
    return;
  }
  try {
    const res = await chat({ apiKey: key, model: MODEL, messages: [{ role: "user", content: "只回覆兩個字：好的" }], maxTokens: 20, temperature: 0, timeoutMs: 30_000 });
    console.log(`金鑰可用。模型 ${res.model}，回覆「${res.text.trim().slice(0, 10)}」，花費 $${(res.costUsd ?? 0).toFixed(6)}，${res.ms}ms`);
  } catch (e) {
    console.log(`金鑰不能用：${e instanceof LlmError ? `${e.status ?? "無狀態"} ${e.message}` : String(e).slice(0, 120)}`);
    process.exitCode = 1;
  }
}

async function gen(): Promise<void> {
  const key = process.env.OPENROUTER_TEST_KEY;
  if (!key) throw new Error("沒有設定 OPENROUTER_TEST_KEY");
  const dir = arg("dir")!;
  const per = Number(arg("per", "8"));
  const maxUsd = Number(arg("max-usd", "0.3"));
  const rounds = Number(arg("rounds", "3"));
  const only = arg("only") ? new RegExp(arg("only")!) : null;
  const store = load(dir);

  for (let r = 1; r <= rounds; r++) {
    const todo = cats.filter((c) => (!only || only.test(c.id)) && missing(store, c.id, per).length > 0);
    if (todo.length === 0) break;
    console.log(`第 ${r} 輪：${todo.length} 個業態有缺`);
    for (let i = 0; i < todo.length; i += 4) {
      if (store.spend >= maxUsd) {
        console.log(`花費已達 $${store.spend.toFixed(4)}，停止`);
        save(dir, store);
        return;
      }
      const slice = todo.slice(i, i + 4);
      const batch = slice.map((c) => {
        const m = missing(store, c.id, per);
        return { id: c.id, name: c.name, group: c.group, need: { high: m.filter((t) => t === "high").length, mid: m.filter((t) => t === "mid").length, low: m.filter((t) => t === "low").length } };
      });
      try {
        const res = await chat({ apiKey: key, model: MODEL, messages: prompt(batch), maxTokens: 6000, temperature: 0.95, json: true, timeoutMs: 150_000 });
        store.spend += res.costUsd ?? 0.004;
        store.calls++;
        const raw = extractJson(res.text) as { items?: unknown[] } | null;
        const items = Array.isArray(raw?.items) ? raw!.items! : [];
        for (const it of items) {
          const o = it as Record<string, unknown>;
          const category = String(o.category ?? "");
          const b = batch.find((x) => x.id === category);
          const chk = checkReview(o);
          const text = String(o.text ?? "");
          const reject = (reason: string) => store.rejects.push({ category, text, reason });
          if (!b) { reject("不在這批的業態"); continue; }
          if (!chk.ok) { reject(chk.reason); continue; }
          const { tier, text: t } = chk.value;
          if (b.group !== "food" && EAT.test(t)) { reject("非餐飲店出現吃喝用語"); continue; }
          if (!missing(store, category, per).includes(tier)) { reject("這個星等已經滿了"); continue; }
          const same = store.cands.filter((x) => x.category === category);
          if (same.some((x) => textSimilarity(x.text, t) >= 0.55)) { reject("與同業態評價太像"); continue; }
          store.cands.push({ category, tier, text: t });
        }
        console.log(`  [${slice.map((c) => c.id).join(",")}] 收 ${items.length} 筆，累計花費 $${store.spend.toFixed(4)}`);
      } catch (e) {
        console.log(`  批次失敗：${e instanceof LlmError ? e.message : String(e).slice(0, 80)}`);
      }
      save(dir, store);
    }
  }
  save(dir, store);
  const left = cats.filter((c) => (!only || only.test(c.id)) && missing(store, c.id, per).length > 0);
  console.log(left.length ? `仍有缺：${left.map((c) => `${c.id}(${missing(store, c.id, per).length})`).join(" ")}` : "全部業態都補滿了");
}

function dump(): void {
  const store = load(arg("dir")!);
  let n = 0;
  for (const c of cats) {
    const mine = store.cands.filter((x) => x.category === c.id);
    if (!mine.length) continue;
    console.log(`\n【${c.id}】${c.name}（${GN[c.group]}）`);
    for (const m of mine) console.log(`${++n}. [${m.tier}] ${m.text}`);
  }
}

function build(): void {
  const store = load(arg("dir")!);
  const drop = new Set<number>();
  for (const part of (arg("drop", "") ?? "").split(",").filter(Boolean)) {
    const [a, b] = part.split("-").map(Number);
    for (let i = a!; i <= (b ?? a!); i++) drop.add(i);
  }
  let n = 0;
  const out: Record<string, Record<ReviewTier, string[]>> = {};
  for (const c of cats) {
    for (const m of store.cands.filter((x) => x.category === c.id)) {
      n++;
      if (drop.has(n)) continue;
      (out[c.id] ??= { high: [], mid: [], low: [] })[m.tier].push(m.text);
    }
  }
  fs.writeFileSync(arg("out")!, JSON.stringify(out, null, 1) + "\n");
  console.log(`已輸出 ${Object.keys(out).length} 個業態、${n - drop.size} 句 → ${arg("out")}`);
}

function stats(): void {
  const store = load(arg("dir")!);
  console.log(`候選 ${store.cands.length} 句，拒收 ${store.rejects.length}，呼叫 ${store.calls} 次，花費 $${store.spend.toFixed(4)}`);
  const why: Record<string, number> = {};
  for (const r of store.rejects) why[r.reason] = (why[r.reason] ?? 0) + 1;
  console.log("拒收原因：", why);
  for (const c of cats) {
    const n = store.cands.filter((x) => x.category === c.id).length;
    if (n < 24) console.log(`  ${c.id}: ${n}`);
  }
}

const cmd = process.argv[2];
const run: Record<string, () => void | Promise<void>> = { check, gen, dump, build, stats };
if (!cmd || !run[cmd]) {
  console.error("用法：check | gen | dump | build | stats（見檔案開頭）");
  process.exit(1);
}
await run[cmd]!();
