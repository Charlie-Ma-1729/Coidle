import { DISASTER, DISASTER_KINDS, CLOSED_MULT, TICKS_PER_DAY, disasterHitsSite, majorOnDay, mallBookValue, minorOnDay, stationById, techFx, type Disaster, type MallState } from "@coidle/shared";
import { noteClosure } from "./finance";
import { addLog } from "./state";

// 階段 7.5g：區域災害對商場的影響。排程見 shared/game/site/disaster.ts（伺服器日的純函式）。
// 只動「客流（停業）／修繕費」，不動資產、不毀店面；大型天災修繕費上限＝估值 2%、有儲能電池減半、有營業中斷險理賠。
// 沒有位置（含功能關閉）的商場完全不受影響。

function note(s: MallState, text: string): void {
  if (s.today.systemNotes.length < 8) s.today.systemNotes.push(text);
}

/** 防災投資的損失倍率：儲能電池 ×0.5、物聯網感測網（地震預警）×0.85、數位孿生（演練）×0.9，可疊加 */
export function disasterPrep(s: Pick<MallState, "tech">): number {
  const done = s.tech.done as readonly string[];
  return (techFx(s.tech.done).outageShield ? DISASTER.prepMult : 1) * (done.includes("t_iot") ? 0.85 : 1) * (done.includes("t_digital_twin") ? 0.9 : 1);
}

/** 新的一天開始時呼叫（day＝日曆日序，同 timeInfo().day） */
export function disasterDaily(s: MallState, day: number): void {
  if (!s.site) return;
  const st = stationById(s.site.station);
  if (!st) return;
  const where = `${st.name}站一帶`;
  // 預警：幾天後發生的，在今天提醒
  for (const w of [1, 2]) {
    const list = [majorOnDay(day + w), ...minorOnDay(day + w)].filter((d): d is Disaster => !!d && DISASTER_KINDS[d.kind].warnDays === w && disasterHitsSite(d, s.site));
    for (const d of list) {
      const def = DISASTER_KINDS[d.kind];
      const text = `${def.icon} ${def.label}預警：${def.warnText}（${w} 遊戲日後，${where}）。`;
      addLog(s, "info", text);
      note(s, text);
    }
  }
  // 今天發生的
  for (const d of [majorOnDay(day), ...minorOnDay(day)]) {
    if (!d || !disasterHitsSite(d, s.site)) continue;
    const def = DISASTER_KINDS[d.kind];
    const mult = def.major ? CLOSED_MULT : def.mult;
    s.modifiers.push({ kind: "traffic", persona: "all", mult, endTick: s.tick + d.days * TICKS_PER_DAY });
    let text = `${def.icon} ${def.startText}（${where}，影響 ${d.days} 遊戲日）。`;
    if (def.major) {
      const shield = disasterPrep(s);
      const cost = Math.round(mallBookValue(s) * DISASTER.repairCap * d.severity * shield);
      if (cost > 0) {
        s.funds -= cost;
        s.today.repairs += cost;
        text += `修繕費 ¥${cost.toLocaleString("en-US")}${shield < 1 ? "（防災投資減輕了損失）" : ""}。`;
      }
      // 營業中斷險：全部直營店停業這幾天，依投保方案理賠
      for (const shop of s.shops) noteClosure(s, shop, d.days * TICKS_PER_DAY);
    }
    addLog(s, "info", text);
    note(s, text);
  }
}
