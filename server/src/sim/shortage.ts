// 現金為負的每日結算：薪水遲發、供應商緊縮、缺工與恢復。町聲由 world/community.ts 讀 cashTrouble.talk 發文。
import { SHORTAGE, TICKS_PER_DAY, dayOfTick, shopWagePerDay, type MallState, type Shop } from "@coidle/shared";
import { addLog } from "./state";

/** 招募費：滿編時幾天的薪水 */
export const rehireCost = (s: MallState, shop: Shop): number => Math.round(SHORTAGE.rehireDays * shopWagePerDay(s, { ...shop, understaffed: false }));

/** 供應商賒帳天數 */
export const creditDaysFor = (s: Pick<MallState, "cashTrouble">, normal: number): number => ((s.cashTrouble?.days ?? 0) >= SHORTAGE.creditDays ? 1 : normal);

function talk(s: MallState, stage: 1 | 2 | 3 | 4): void {
  const c = s.cashTrouble!;
  const day = dayOfTick(s.tick);
  const last = c.posted?.[stage];
  if (last !== undefined && day - last < SHORTAGE.talkCooldown) return;
  (c.posted ??= {})[stage] = day;
  c.talk = { stage, id: s.tick };
}

export function shortageDaily(s: MallState): void {
  // 招募到人的店隔天復工
  for (const shop of s.shops) {
    if (shop.returning !== undefined && s.tick >= shop.returning) {
      delete shop.returning;
      delete shop.understaffed;
    }
  }
  const st = s.insolvency?.stage;
  if (st === "bankrupt" || st === "closed") {
    delete s.cashTrouble;
    return;
  }
  if (s.funds >= 0) {
    const c = s.cashTrouble;
    if (!c || c.days === 0) return;
    if (c.days >= SHORTAGE.creditDays) {
      s.localRep = Math.min(100, s.localRep + (c.rep ?? 0));
      s.touristHeat = Math.min(100, s.touristHeat + (c.heat ?? 0));
      talk(s, 4);
      addLog(s, "info", "💴 資金轉正：欠薪補上，供應商恢復原本的賒帳條件。缺工的店要到店面裡重新招募。");
    }
    c.days = 0;
    delete c.rep;
    delete c.heat;
    return;
  }
  const c = (s.cashTrouble ??= { days: 0 });
  c.days++;
  if (c.days === SHORTAGE.lateDays) {
    addLog(s, "warn", "💴 現金連續 3 天為負：薪水遲發，店員士氣下降，服務變差。");
    talk(s, 1);
  }
  if (c.days === SHORTAGE.creditDays) {
    c.rep = Math.min(SHORTAGE.rep, s.localRep);
    s.localRep -= c.rep;
    addLog(s, "warn", "📦 供應商收緊條件：賒帳額度減半。");
    talk(s, 2);
  }
  if (c.days >= SHORTAGE.staffDays && (c.days - SHORTAGE.staffDays) % SHORTAGE.every === 0) {
    const direct = s.shops.filter((x) => x.mode === "direct");
    const gone = direct.filter((x) => x.understaffed).length;
    if (gone >= Math.ceil(direct.length * SHORTAGE.maxShare)) return;
    // 薪水最高的店先走人（同額照 id，保持決定性）
    const shop = direct.filter((x) => !x.understaffed).sort((a, b) => shopWagePerDay(s, b) - shopWagePerDay(s, a) || a.id.localeCompare(b.id))[0];
    if (!shop) return;
    shop.understaffed = true;
    addLog(s, "warn", `🚶 「${shop.name}」有店員離職，缺工中：接客上限降低，到店面裡可以重新招募。`);
    if (c.heat === undefined) {
      c.heat = Math.min(SHORTAGE.heat, s.touristHeat);
      s.touristHeat -= c.heat;
      talk(s, 3);
    }
  }
}

/** 招募缺工的店：付錢後隔天復工 */
export function rehire(s: MallState, shopId: string): { ok: true } | { ok: false; error: string } {
  const shop = s.shops.find((x) => x.id === shopId);
  if (!shop?.understaffed) return { ok: false, error: "這間店沒有缺工" };
  if (shop.returning !== undefined) return { ok: false, error: "已經在招募中" };
  const cost = rehireCost(s, shop);
  if (s.funds < cost) return { ok: false, error: `資金不足（招募費 ¥${cost.toLocaleString("en-US")}）` };
  s.funds -= cost;
  shop.returning = s.tick + TICKS_PER_DAY;
  return { ok: true };
}
