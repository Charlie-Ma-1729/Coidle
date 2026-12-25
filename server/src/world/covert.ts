import { PERSONA_BY_ID, ROWDY_SCALES, type PersonaId, type RowdyScale } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { MOLE_PERSONA, ROWDY_PERSONA, SMEAR_PERSONA, TIP_PERSONA, TROLL_PERSONA } from "./compete";

/** 管理室「暗潮」的一筆：誰、在什麼時候、對誰做了什麼、後來怎樣 */
export interface CovertRow {
  id: string;
  ts: number;
  kind: string;
  label: string;
  attacker: string;
  /** 下手的玩家帳號（搶客等紀錄沒有記是誰按的） */
  user: string;
  target: string;
  cost: number | null;
  outcome: string;
}

const LABEL: Record<string, string> = { rowdy: "派人鬧場", smear: "做文章", troll: "雇水軍灌負評", troll_praise: "雇水軍灌好評", mole: "收買內線", probe: "查帳", poach: "搶客促銷", expose: "爆集團黑料", tip: "檢舉逃稅／請官員關照", special: "事業出手" };

type Incident = ReturnType<Repo["covertIncidents"]>[number];

function outcome(i: Incident): string {
  if (i.kind === "probe") return i.caught ? (i.asked ? "查到逃稅，已拿去檢舉" : "查到逃稅") : "沒查到東西";
  if (i.kind === "mole") return i.caught ? "收買失敗，當場曝光" : "內線安插成功";
  if (i.kind === "rowdy" && !i.result) return "還在鬧";
  if (i.kind === "rowdy" && i.result.endsWith("-cold")) return (i.result.startsWith("arrested") ? "警察當場帶走人；" : "警察勸離；") + (i.done ? "偵辦完沒供出主使" : "追查中（查不出）");
  const held = i.kind !== "rowdy" ? "" : i.result === "old" ? (i.caught ? "保全當場抓到人；" : "") : i.result === "arrested" ? "警察當場帶走人；" : i.result === "persuaded" ? "警察勸離；" : i.result === "left" ? "鬧夠了自己散；" : "";
  if (i.solve_at > 0) return held + (i.done ? "查出主使，已曝光受罰" : "追查中，之後會曝光");
  return held + (i.asked ? "對方找律師查過，沒查到" : "沒被查出");
}

/** nameOf：商場鍵（m:／n:）換成名稱 */
export function covertLog(repo: Repo, nameOf: (key: string) => string, attackerKey: (id: number) => string, limit = 300): CovertRow[] {
  const incidents = repo.covertIncidents(limit);
  const rows: CovertRow[] = incidents.map((i) => ({
    id: `i${i.id}`,
    ts: i.ts,
    kind: i.kind,
    label: i.kind === "rowdy" ? `${LABEL.rowdy}（${ROWDY_SCALES[i.scale as RowdyScale]?.name ?? "中"}）` : (LABEL[i.kind] ?? i.kind),
    attacker: nameOf(attackerKey(i.attacker)),
    user: i.user_name ?? "",
    target: i.kind === "troll_praise" ? "自己" : nameOf(i.target_key),
    cost: i.cost,
    outcome: outcome(i),
  }));
  // 出手紀錄表另外記了搶客、檢舉等沒有案件的招式；有案件的不重複列
  const cased = new Set(incidents.filter((i) => i.kind === "smear").map((i) => `${i.ts}:${i.attacker}:${i.target_key}`));
  for (const a of repo.covertAttacks(limit)) {
    if (a.persona === ROWDY_PERSONA || a.persona === TROLL_PERSONA || a.persona === MOLE_PERSONA) continue;
    let kind: string;
    if (a.persona === SMEAR_PERSONA) {
      if (cased.has(`${a.ts}:${a.attacker}:${a.target_key}`)) continue;
      kind = "expose";
    } else kind = a.persona === TIP_PERSONA ? "tip" : a.persona === "special" ? "special" : "poach";
    const persona = PERSONA_BY_ID[a.persona as PersonaId]?.name;
    rows.push({
      id: `a${a.id}`,
      ts: a.ts,
      kind,
      label: kind === "poach" && persona ? `${LABEL.poach}（${persona}）` : LABEL[kind]!,
      attacker: nameOf(attackerKey(a.attacker)),
      user: "",
      target: nameOf(a.target_key),
      cost: null,
      outcome: "",
    });
  }
  return rows.sort((x, y) => y.ts - x.ts).slice(0, limit);
}
