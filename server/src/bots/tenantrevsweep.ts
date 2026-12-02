// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/tenantrevsweep.ts [--write=<lease.ts 路徑>]
// 量每個業態「租戶店實際營收 ÷ 基準營收」，填進 shared/lease.ts 的 TENANT_REV_RATIO（改了租戶加成、業態需求後要重跑；
// tenantrev.test.ts 會抽樣檢查表有沒有過期）。每 6 間一組、全招商、24 天取後 10 天。--write 直接寫回那張表。
import { readFileSync, writeFileSync } from "node:fs";
import { CATEGORIES } from "@coidle/shared";
import { measureTenantRev } from "./tenantrev";

const all = CATEGORIES.filter((c) => !c.facility).map((c) => c.id);
const out: string[] = [];
for (let i = 0; i < all.length; i += 6) {
  const r = measureTenantRev(all.slice(i, i + 6));
  for (const [c, v] of Object.entries(r)) out.push(`${c} ${v.toFixed(2)}`);
}
console.log(out.join("\n"));

const w = process.argv.find((a) => a.startsWith("--write="));
if (w) {
  const file = w.slice("--write=".length);
  const lines: string[] = [];
  for (const l of out) {
    const [c, v] = l.split(" ");
    const item = `${c}: ${v}`;
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + item.length < 108) lines[lines.length - 1] = `${last}, ${item}`;
    else lines.push(item);
  }
  const body = lines.map((l) => `  ${l},`).join("\n");
  const src = readFileSync(file, "utf8");
  const nl = src.includes("\r\n") ? "\r\n" : "\n";
  const re = /(export const TENANT_REV_RATIO: Record<string, number> = \{\r?\n)[\s\S]*?(\r?\n\};)/;
  if (!re.test(src)) throw new Error("找不到 TENANT_REV_RATIO 表");
  writeFileSync(file, src.replace(re, (_m, a: string, b: string) => a + body.replace(/\n/g, nl) + b));
  console.log(`已寫回 ${file}`);
}
