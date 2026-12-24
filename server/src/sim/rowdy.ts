import { GUARDS, ROWDY, ROWDY_SCALES, TICKS_PER_HOUR, guardOf, rowdyActive, techFx, type MallState, type RowdyOutcome, type RowdyScale } from "@coidle/shared";
import { applyEffects } from "./events";
import { createRng, hash32 } from "./rng";
import { addLog } from "./state";

type Riot = NonNullable<MallState["rowdy"]>;

function say(s: MallState, text: string): void {
  s.world.notices.unshift({ tick: s.tick, text });
  if (s.world.notices.length > 20) s.world.notices.length = 20;
  if (s.today.systemNotes.length < 8) s.today.systemNotes.push(text);
  addLog(s, "info", `🌐 ${text}`);
}

const rngOf = (s: MallState, salt: number) => createRng(hash32(s.seed ^ salt, s.tick));
/** 傷害倍率：規模、距離與道上關係已經算在 power；店長出面後打折 */
const strength = (r: Riot) => (r.power ?? 0) * (r.calmed ? ROWDY.calmMult : 1);
const escalated = (s: MallState, r: Riot) => s.tick - r.from >= ROWDY.escalateTicks;

function hurt(s: MallState, clean: number, rep: number): void {
  applyEffects(s, [{ t: "cleanliness", amount: -clean }, { t: "index", which: "localRep", amount: -rep }], rngOf(s, 0x2b41));
}

/** 客流影響掛成一個可撤掉的修正：鬧事散了就拿掉 */
function crowd(s: MallState, r: Riot): void {
  s.modifiers = s.modifiers.filter((m) => !(m.kind === "traffic" && m.tag === "rowdy"));
  const pct = (escalated(s, r) ? ROWDY.traffic.escalated : ROWDY.traffic.noisy) * strength(r);
  s.modifiers.push({ kind: "traffic", persona: "all", mult: 1 - Math.min(0.3, pct), endTick: r.until, tag: "rowdy" });
}

function begin(s: MallState, r: Riot): void {
  r.from = s.tick;
  r.until = s.tick + ROWDY.ticks;
  hurt(s, ROWDY.clean.start * strength(r), ROWDY.rep.start * strength(r));
  crowd(s, r);
  const level = guardOf(s);
  const p = level > 0 ? Math.min(0.95, GUARDS[level]!.catchP + techFx(s.tech.done).rowdyCatch) : 0;
  const rng = rngOf(s, 0x2b42);
  if (rng.next() < p) r.police = { at: s.tick + rng.int(ROWDY.police.min, ROWDY.police.max), by: "guard" };
}

/** 一群人開始在館內鬧事 */
export function startRowdy(s: MallState, o: { id: number; scale: RowdyScale; c: number; gang: boolean }): void {
  if (rowdyActive(s)) return;
  const r: Riot = { from: s.tick, until: s.tick + ROWDY.ticks, caught: false, id: o.id, scale: o.scale, power: ROWDY_SCALES[o.scale].power * o.c, gang: o.gang, closed: [] };
  s.rowdy = r;
  begin(s, r);
  say(s, `😠 ${o.scale === 3 ? "一大群人" : "有一群人"}在館內大聲嚷嚷、佔位不走。${r.police ? "保全已經報警。" : "沒有人報警，越放會越嚴重。"}`);
}

function end(s: MallState, r: Riot, outcome: RowdyOutcome): void {
  r.until = s.tick;
  r.done = outcome;
  r.caught = outcome === "arrested";
  r.record = outcome === "arrested" || (outcome === "persuaded" && guardOf(s) === 3);
  s.modifiers = s.modifiers.filter((m) => !(m.kind === "traffic" && m.tag === "rowdy"));
  for (const shop of s.shops) if (r.closed?.includes(shop.id)) shop.closedUntilTick = Math.min(shop.closedUntilTick, s.tick);
  r.closed = [];
  const rng = rngOf(s, 0x2b43);
  if (outcome !== "arrested" && !r.returned && rng.next() < (r.gang ? ROWDY.returnP.gang : ROWDY.returnP.plain)) r.returnAt = s.tick + rng.int(ROWDY.returnAfter.min, ROWDY.returnAfter.max);
  say(s, outcome === "arrested" ? "🚓 警察到場，當場把鬧事的人帶走。" : outcome === "persuaded" ? `👮 警察到場，但情節不重只能勸離。${r.record ? "保全室的錄影已經交給警方。" : ""}` : "那群人鬧夠了，自己散了。");
}

export function tickRowdy(s: MallState): void {
  const r = s.rowdy;
  if (!r?.power) return;
  if (r.done) {
    if (r.returnAt !== undefined && s.tick >= r.returnAt) {
      delete r.done;
      delete r.returnAt;
      delete r.police;
      delete r.calmed;
      r.returned = true;
      r.record = false;
      begin(s, r);
      say(s, "😠 剛剛那群人又回來鬧了。");
    }
    return;
  }
  if (r.police && s.tick >= r.police.at) return end(s, r, escalated(s, r) ? "arrested" : "persuaded");
  if (s.tick >= r.until) return end(s, r, "left");
  const since = s.tick - r.from;
  if (since === ROWDY.escalateTicks) {
    const open = s.shops.filter((x) => x.closedUntilTick <= s.tick);
    const rng = rngOf(s, 0x2b44);
    // 至少留一間店開著
    for (let i = 0; i < ROWDY_SCALES[r.scale ?? 2].shops && open.length > 1; i++) {
      const shop = open.splice(rng.int(0, open.length - 1), 1)[0]!;
      shop.closedUntilTick = r.until;
      r.closed!.push(shop.id);
    }
    crowd(s, r);
    hurt(s, ROWDY.burst.clean * strength(r), ROWDY.burst.rep * strength(r));
    const repair = Math.min(Math.max(0, s.funds), Math.round(ROWDY.burst.repair * s.level * strength(r)));
    s.funds -= repair;
    s.today.repairs += repair;
    say(s, `💥 鬧大了：開始砸東西、亂丟垃圾，附近的店被迫暫停營業。修理費 ¥${repair.toLocaleString("en-US")}。`);
  }
  if (since > 0 && since % TICKS_PER_HOUR === 0) {
    const hours = ROWDY.ticks / TICKS_PER_HOUR - 1;
    hurt(s, ((ROWDY.clean.total - ROWDY.clean.start - ROWDY.burst.clean) / hours) * strength(r), ((ROWDY.rep.total - ROWDY.rep.start - ROWDY.burst.rep) / hours) * strength(r));
  }
}

/** 玩家自己打 110 */
export function callPolice(s: MallState): string | null {
  const r = s.rowdy;
  if (!r || !rowdyActive(s)) return "現在沒有人在鬧事";
  if (r.police) return "已經報警了，警察在路上";
  const rng = rngOf(s, 0x2b45);
  r.police = { at: s.tick + rng.int(ROWDY.police.min, ROWDY.police.max), by: "manual" };
  say(s, "📞 已經打 110，警察在路上。");
  return null;
}

/** 店長出面安撫：趕不走人，但能壓低傷害 */
export function calmRowdy(s: MallState): string | null {
  const r = s.rowdy;
  if (!r || !rowdyActive(s)) return "現在沒有人在鬧事";
  if (r.calmed) return "店長已經在現場了";
  const cost = ROWDY.calmCost * s.level;
  if (s.funds < cost) return "資金不足";
  s.funds -= cost;
  s.today.repairs += cost;
  r.calmed = true;
  crowd(s, r);
  say(s, "🙇 店長帶著人手出面安撫，場面稍微緩下來。");
  return null;
}

/** 鬧事期間在町聲公開說明：說得好扳回口碑，硬拗更糟。一次事件只算一次 */
export function rowdyStatement(s: MallState, good: boolean): void {
  const r = s.rowdy;
  if (!r || !rowdyActive(s) || r.said) return;
  r.said = true;
  applyEffects(s, [{ t: "index", which: "localRep", amount: good ? ROWDY.statement.good : ROWDY.statement.bad }], rngOf(s, 0x2b46));
}
