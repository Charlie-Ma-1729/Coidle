// 階段 7.5g：區域災害（大型天災＋一般區域事件）。排程是「伺服器 tick」的純函式（同供應衝擊）：
// 每座商場各自模擬都算出同一份，不需要信件或資料庫。位置功能關閉時一律不排程。
import { SITE_FEATURE } from "./assign";
import { stationById, type Station } from "./stations";
import { BASE_ZONE_IDS, EXTRA_ZONE_IDS, SITE_ZONES, SITE_ZONE_IDS, zoneOfStation, type SiteZoneId } from "./zones";

export type DisasterKind = "quake" | "tsunami" | "snow" | "typhoon";

export interface DisasterDef {
  label: string;
  icon: string;
  /** 大型天災（極低頻、有修繕費與上限）；否則是一般區域事件（只影響客流） */
  major: boolean;
  /** 停業（客流 ×CLOSED_MULT）遊戲日數 */
  days: [number, number];
  /** 預警提前的遊戲日 */
  warnDays: number;
  /** 一般事件期間的客流倍率（major 用 CLOSED_MULT） */
  mult: number;
  warnText: string;
  startText: string;
}

export const DISASTER_KINDS: Record<DisasterKind, DisasterDef> = {
  quake: { label: "大地震", icon: "🌐", major: true, days: [1, 2], warnDays: 1, mult: 0.02, warnText: "傳出強烈地震的警訊，請盡快確認館內設施與保險", startText: "發生大地震，全館停業檢查與修繕" },
  tsunami: { label: "海嘯", icon: "🌊", major: true, days: [2, 3], warnDays: 2, mult: 0.02, warnText: "沿海發布海嘯警報，臨海站前請做好撤離與防水準備", startText: "海嘯襲擊沿岸，站前停業整修" },
  snow: { label: "大雪停駛", icon: "❄️", major: false, days: [1, 1], warnDays: 1, mult: 0.55, warnText: "寒流與大雪預報，鐵路可能停駛", startText: "大雪造成列車停駛，客人大減" },
  typhoon: { label: "強颱登陸", icon: "🌀", major: false, days: [1, 2], warnDays: 1, mult: 0.6, warnText: "強颱逼近，交通與營業可能受影響", startText: "強颱登陸，外出的人變少了" },
};

/** 大型天災全服平均每 DISASTER.meanDays 遊戲日一次（使用者 2026-12-02 定案：50–60 真實日＝300–360 遊戲日） */
export const DISASTER = {
  meanDays: 330,
  /** 大型天災的修繕費上限＝商場估值的 2%；實際為上限 ×（0.5–1） */
  repairCap: 0.02,
  /** 一般事件：每區每天的機率（雪只在降雪月份、颱風只在 8–10 月，再乘區域係數） */
  snowPerDay: 0.03,
  typhoonPerDay: 0.02,
  /** 防災投資（儲能電池）後損失倍率 */
  prepMult: 0.5,
};
export const CLOSED_MULT = 0.02;

export interface Disaster {
  id: string;
  kind: DisasterKind;
  zone: SiteZoneId;
  /** 當天的第幾個 tick 發生（修繕與停業從這個遊戲日開始算） */
  day: number;
  days: number;
  /** 0.5–1：損失程度 */
  severity: number;
}

function mix(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
const unit = (a: number, b: number): number => mix(a, b) / 4294967296;
const MAJOR_SEED = 0x71d15a57;
const MINOR_SEED = 0x3f9a2b61;

/** 第 day 天（伺服器日）發生的大型天災：全服同一天最多一件、只會落在一區（臨海才有海嘯）。 */
export function majorOnDay(day: number): Disaster | null {
  if (!SITE_FEATURE.enabled || day < 0) return null;
  return majorIn(day, BASE_ZONE_IDS, 0, 1 / DISASTER.meanDays) ?? majorIn(day, EXTRA_ZONE_IDS, 16, (1 / DISASTER.meanDays) * (EXTRA_ZONE_IDS.length / BASE_ZONE_IDS.length));
}

function majorIn(day: number, zones: SiteZoneId[], salt: number, chance: number): Disaster | null {
  if (unit(MAJOR_SEED + salt, day) >= chance) return null;
  const kind: DisasterKind = unit(MAJOR_SEED + salt + 1, day) < 0.6 ? "quake" : "tsunami";
  const w = zones.map((z) => (kind === "quake" ? SITE_ZONES[z].quake : SITE_ZONES[z].tsunami));
  let x = unit(MAJOR_SEED + salt + 2, day) * w.reduce((a, b) => a + b, 0);
  let zone = zones[zones.length - 1]!;
  for (let i = 0; i < w.length; i++) {
    x -= w[i]!;
    if (x < 0) {
      zone = zones[i]!;
      break;
    }
  }
  const def = DISASTER_KINDS[kind];
  const days = def.days[0] + Math.floor(unit(MAJOR_SEED + salt + 3, day) * (def.days[1] - def.days[0] + 1));
  return { id: `M${day}`, kind, zone, day, days, severity: 0.5 + 0.5 * unit(MAJOR_SEED + salt + 4, day) };
}

/** 第 day 天發生的一般區域事件（可同時多區） */
export function minorOnDay(day: number): Disaster[] {
  if (!SITE_FEATURE.enabled || day < 0) return [];
  const month = new Date(day * 86_400_000).getUTCMonth() + 1; // day＝日曆日序（同 timeInfo(tick).day）
  const out: Disaster[] = [];
  SITE_ZONE_IDS.forEach((zone, i) => {
    const z = SITE_ZONES[zone];
    if (z.snowMonths.includes(month) && unit(MINOR_SEED + i, day) < DISASTER.snowPerDay) out.push({ id: `S${day}.${zone}`, kind: "snow", zone, day, days: 1, severity: 1 });
    if (month >= 8 && month <= 10 && unit(MINOR_SEED + 100 + i, day) < DISASTER.typhoonPerDay * z.typhoon) {
      out.push({ id: `T${day}.${zone}`, kind: "typhoon", zone, day, days: 1 + Math.floor(unit(MINOR_SEED + 200 + i, day) * 2), severity: 1 });
    }
  });
  return out;
}

/** 這個災害會不會波及這座車站（海嘯只打臨海站） */
export function disasterHits(d: Pick<Disaster, "kind" | "zone">, st: Station | undefined): boolean {
  if (!st || zoneOfStation(st) !== d.zone) return false;
  return d.kind === "tsunami" ? st.coastal : true;
}

export const disasterHitsSite = (d: Pick<Disaster, "kind" | "zone">, site?: { station: string }): boolean => disasterHits(d, stationById(site?.station));

/**
 * NPC 商場沒有狀態、不模擬每一天，所以用「近 30 遊戲日裡被災害波及的天數」折成營收損失比例（0–0.3）：
 * 每個受災日損失 (1 − 當日客流倍率)／30。沒給站（或功能關閉＝majorOnDay／minorOnDay 不排程）＝0。
 */
const NPC_LOSS_CACHE = new Map<string, number>();
export function npcDisasterLoss(stationId: string | undefined, day: number): number {
  const st = stationById(stationId);
  if (!st) return 0;
  const key = `${st.id}:${day}:${SITE_FEATURE.enabled ? 1 : 0}`;
  const hit = NPC_LOSS_CACHE.get(key);
  if (hit !== undefined) return hit;
  let loss = 0;
  for (let back = 0; back < 30; back++) {
    const d = day - back;
    const list = [majorOnDay(d), ...minorOnDay(d)].filter((x): x is Disaster => !!x && disasterHits(x, st));
    for (const x of list) {
      const def = DISASTER_KINDS[x.kind];
      const mult = def.major ? CLOSED_MULT : def.mult;
      // 災害從 d 起持續 x.days 天；今天（back）落在期間內才算
      if (back < x.days) loss += (1 - mult) / 30;
    }
  }
  const out = Math.min(0.3, loss);
  if (NPC_LOSS_CACHE.size > 5000) NPC_LOSS_CACHE.clear();
  NPC_LOSS_CACHE.set(key, out);
  return out;
}
