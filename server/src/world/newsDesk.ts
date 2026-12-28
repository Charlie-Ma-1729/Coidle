import { eventText } from "./cityNews";
import { TICKS_PER_HOUR, stationById, worldEventsOnDay, dayOfTick, type DirectoryEntry } from "@coidle/shared";

// 週刊町角的遊玩新聞：拿現在的名錄和上次看到的比，有變化就是一則新聞。純函式，發文由 community 負責。

const PRO_ZONES = new Set(["hk", "th", "kt", "hs", "tk", "ks", "cs", "ky"]);

export interface NewsItem {
  /** 同一件事只報一次 */
  id: string;
  /** 相關商場（名錄代號） */
  about: string | null;
  /** AI 不能用時直接刊出的句子 */
  text: string;
  /** 排隊的時間：放太久的舊聞不報 */
  at: number;
}

export interface NewsState {
  malls: Record<string, { level: number; station: string; group: string; star: boolean }>;
  ventures: string[];
  /** 近 30 天營收第一名 */
  top: string;
  /** 報過的共同事件與鬧事（id → 時間） */
  seen: Record<string, number>;
}

export interface NewsInput {
  now: number;
  serverTick: number;
  entries: DirectoryEntry[];
  ventures: { kind: string; name: string; mallKey: string }[];
  /** 現在館內有人鬧事的商場 */
  rowdy: string[];
}

const DAY = 86_400_000;
const STAR_NEWS = 4.5;

export function collectNews(prev: NewsState | null, x: NewsInput): { items: NewsItem[]; next: NewsState } {
  const items: NewsItem[] = [];
  const add = (id: string, about: string | null, text: string) => items.push({ id, about, text: text.startsWith("【") ? text : `【${about ? "商圈" : "活動"}】${text}`, at: x.now });
  const seen = Object.fromEntries(Object.entries(prev?.seen ?? {}).filter(([, t]) => x.now - t < 3 * DAY));
  const once = (id: string): boolean => {
    if (seen[id]) return false;
    seen[id] = x.now;
    return true;
  };

  const malls: NewsState["malls"] = {};
  for (const e of x.entries) {
    const was = prev?.malls[e.key];
    const station = e.station ?? "";
    const group = e.group ?? "";
    const star = was?.star || e.stars >= STAR_NEWS;
    malls[e.key] = { level: Math.max(e.level, was?.level ?? 0), station, group, star };
    if (!prev) continue;
    const st = stationById(e.station);
    const where = st ? `${st.name}站前` : "站前";
    if (!was) {
      add(`open:${e.key}`, e.key, `新面孔：「${e.name}」在${where}開張了。`);
      continue;
    }
    if (e.level > was.level) add(`level:${e.key}:${e.level}`, e.key, `「${e.name}」擴建完成，升上第 ${e.level} 級。`);
    if (station && was.station && station !== was.station) add(`move:${e.key}:${station}`, e.key, `「${e.name}」搬到${where}了。`);
    if (group && group !== was.group) add(`group:${e.key}:${group}`, e.key, `「${e.name}」掛上了「${group}」的招牌。`);
    if (star && !was.star) add(`star:${e.key}`, e.key, `口碑快報：「${e.name}」的評價衝上 ${STAR_NEWS} 星。`);
  }

  const ventures = x.ventures.map((v) => `${v.kind}|${v.mallKey}|${v.name}`);
  if (prev) {
    for (const [i, id] of ventures.entries()) {
      const v = x.ventures[i]!;
      if (!prev.ventures.includes(id)) add(`venture:${id}`, v.mallKey, `跨足新事業：「${v.name}」正式開始營運。`);
    }
  }

  const best = x.entries.filter((e) => e.revenue30 > 0).sort((a, b) => b.revenue30 - a.revenue30)[0];
  let top = prev?.top ?? "";
  // 第一名換人：一天最多報一次（沒報到的下次再比）
  if (best && best.key !== top) {
    if (!prev || !top) top = best.key;
    else if (once(`top:${Math.floor(x.now / DAY)}`)) {
      add(`top:${best.key}:${x.now}`, best.key, `營收龍頭換人：「${best.name}」拿下近 30 天第一。`);
      top = best.key;
    }
  }

  for (const key of x.rowdy) {
    const e = x.entries.find((m) => m.key === key);
    if (e && once(`rowdy:${key}`) && prev) add(`rowdy:${key}:${x.now}`, key, `「${e.name}」館內傳出騷動，有客人大聲爭吵。`);
  }

  // 今天已經發生的全國／區域事件
  for (const h of worldEventsOnDay(dayOfTick(x.serverTick))) {
    if (h.def.scope === "supplier" || h.tick > x.serverTick || x.serverTick - h.tick > 6 * TICKS_PER_HOUR) continue;
    if (h.def.scope === "region" && !h.zone) continue;
    // 有球隊的地區，球賽由球界版照實際賽果報（world/sportsPress.ts）
    if (h.def.id === "team_win" && PRO_ZONES.has(h.zone ?? "")) continue;
    const id = `world:${h.def.id}:${h.zone ?? ""}:${h.tick}`;
    if (once(id) && prev) add(id, null, eventText(h));
  }

  return { items, next: { malls, ventures, top, seen } };
}
