// 虛擬玩家名字庫生成器：一次性離線批次（不在遊戲執行期呼叫）。用 OpenRouter 的 anthropic/claude-haiku-5.5 生成暱稱、
// 商場名、集團名，程式驗證（長度、品牌詞表、去重）後輸出到 shared/src/game/virtual.names.json，由人（Claude）審過再上線。
//
// 用法（在 Windows 鏡像資料夾內；金鑰只由 --env-file 載入、不印出）：
//   npx tsx --env-file=<專案>\.env --tsconfig tsconfig.json server/src/ai/virtualnames.ts [--rounds 2] [--max-usd 0.05] [--out path]
import fs from "node:fs";
import { chat, extractJson } from "./openrouter";
import { findBrandWord } from "../../../shared/src/game/brandWords";

const MODEL = "anthropic/claude-haiku-5.5";
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1]! : d;
};
const key = process.env.OPENROUTER_API_KEY ?? process.env.OPENROUTER_KEY ?? process.env.OPENROUTER_TEST_KEY;
if (!key) {
  console.error("沒有設定 OpenRouter 金鑰環境變數（OPENROUTER_API_KEY）");
  process.exit(1);
}
const maxUsd = Number(arg("max-usd", "0.05"));
const rounds = Number(arg("rounds", "2"));
const out = arg("out", "shared/src/game/virtual.names.json");

const KINDS: Record<string, { prompt: string; min: number; max: number }> = {
  nick: {
    min: 2,
    max: 10,
    prompt:
      "請想 120 個「商場經營遊戲玩家會取的暱稱」。混合：日文名字（平假名／漢字）、日系英文代號、台灣網友風（小動物、食物、阿X、X仔）、可愛隨性的詞、偶爾夾數字或底線。每個 2–10 字，不要真實存在的名人或品牌，不要髒話。風格要像真人隨手取的、長短不一。",
  },
  mall: {
    min: 3,
    max: 14,
    prompt:
      "請想 100 個虛構的商場名稱，日本現代商場旁的昭和老街風格：地名感＋「廣場／商店街／百貨／Mall／Terrace／橫丁」等。不要使用任何真實企業或商場品牌，不要真實存在的商場名。有些純中文、有些日文、有些英文，長短不一。",
  },
  group: {
    min: 3,
    max: 14,
    prompt: "請想 50 個虛構的企業集團名稱（日系風：控股、商事、興業、Holdings、Group 結尾或混搭），不要任何真實企業或品牌名，要像真的會有的公司名。",
  },
};

async function main(): Promise<void> {
  const pool: Record<string, Set<string>> = { nick: new Set(), mall: new Set(), group: new Set() };
  if (fs.existsSync(out)) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(out, "utf8")) as Record<string, string[]>)) for (const s of v) pool[k]?.add(s);
  let spent = 0;
  for (let r = 0; r < rounds; r++) {
    for (const [kind, spec] of Object.entries(KINDS)) {
      if (spent >= maxUsd) break;
      const res = await chat({
        apiKey: key!,
        model: MODEL,
        maxTokens: 3000,
        temperature: 1,
        json: true,
        messages: [
          { role: "system", content: '你是遊戲內容設計師。只輸出 JSON：{"names":[字串,...]}，不要其他文字。' },
          { role: "user", content: `${spec.prompt}（第 ${r + 1} 批，請與常見的取法錯開，多樣化。）` },
        ],
      });
      spent += res.costUsd ?? 0.003;
      const j = extractJson(res.text) as { names?: unknown };
      const list = Array.isArray(j.names) ? j.names.filter((x): x is string => typeof x === "string") : [];
      let kept = 0;
      for (const raw of list) {
        const s = raw.trim();
        if (s.length < spec.min || s.length > spec.max || /[\n\r<>]/.test(s) || findBrandWord(s)) continue;
        if (pool[kind]!.has(s)) continue;
        pool[kind]!.add(s);
        kept++;
      }
      console.log(`${kind} 第 ${r + 1} 批：模型 ${list.length}，通過 ${kept}，累計花費約 US$${spent.toFixed(4)}`);
    }
  }
  fs.writeFileSync(out, JSON.stringify(Object.fromEntries(Object.entries(pool).map(([k, v]) => [k, [...v]])), null, 1));
  console.log("已寫入", out, Object.fromEntries(Object.entries(pool).map(([k, v]) => [k, v.size])));
}
main().catch((e) => {
  console.error("失敗：", e instanceof Error ? e.message : e);
  process.exit(1);
});
