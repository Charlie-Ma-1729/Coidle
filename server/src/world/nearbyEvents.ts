import { NEARBY_EVENT, PROMO_BY_ID, publicKey, SITE_DIST, TICKS_PER_DAY, type MallState } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { distanceOfKeys } from "./siteDist";
import type { WorldService } from "./world";

// 附近商場辦行銷活動：NPC 偶爾辦、真人商場的活動開始時（含排程、AI 副手辦的），距離近的真人商場收到 `nearby_event` 信（客流小幅被吸走，暫時的）。
// 目前進行中的活動存在 meta（一個小 JSON、辦完就清掉），畫面的「附近的商場」用它顯示對方正在辦什麼。

export interface NearbyHost {
  deliver(mallId: number): void;
  /** 兩座真人商場是不是關係企業；是的話不互相影響 */
  related?(a: number, b: number): boolean;
}

interface Active {
  /** 行銷活動 id（PROMOS） */
  kind: string;
  until: number;
}

export interface HeldPromo {
  defId: string;
  /** 活動還剩幾個遊戲 tick（不給＝整個活動長度） */
  ticks?: number;
  /** 辦的一方的疲勞打折（不給＝1） */
  factor?: number;
}

/** 1 遊戲日＝真實 4 小時 */
export const REAL_MS_PER_TICK = (4 * 3_600_000) / TICKS_PER_DAY;

const META = "nearby_events";
const keyToId = (key: string): number | null => (/^m:\d+$/.test(key) ? Number(key.slice(2)) : null);

export class NearbyEventService {
  constructor(
    private readonly repo: Repo,
    private readonly world: WorldService,
    private readonly now: () => number,
    private readonly host: NearbyHost,
  ) {}

  private load(): Record<string, Active> {
    try {
      return JSON.parse(this.repo.getMeta(META) ?? "{}") as Record<string, Active>;
    } catch {
      return {};
    }
  }

  /** 目前還在進行的活動（對外代號 → 活動與結束時間）；順手清掉過期的 */
  active(at = this.now()): Record<string, Active> {
    const all = this.load();
    const out: Record<string, Active> = {};
    for (const [k, v] of Object.entries(all)) if (v.until > at && v.kind in PROMO_BY_ID) out[k] = v;
    return out;
  }

  publicActive(at = this.now()): Record<string, Active> {
    const out: Record<string, Active> = {};
    for (const [k, v] of Object.entries(this.active(at))) out[publicKey(k)] = v;
    return out;
  }

  /** 這座商場（內部代號）辦起一場行銷活動。回傳寄給幾座真人商場。 */
  hold(sourceKey: string, sourceName: string, promo: HeldPromo): number {
    const def = PROMO_BY_ID[promo.defId];
    if (!def) return 0;
    const t = this.now();
    const ticks = Math.max(1, Math.round(promo.ticks ?? def.durationTicks));
    const factor = promo.factor ?? 1;
    const cur = this.active(t);
    const until = t + ticks * REAL_MS_PER_TICK;
    // 同時辦兩個活動時，名錄上顯示比較晚結束的那個
    if (!cur[sourceKey] || cur[sourceKey].until < until) cur[sourceKey] = { kind: def.id, until };
    this.repo.setMeta(META, JSON.stringify(cur));
    const atTick = this.repo.serverTick(t);
    const srcId = keyToId(sourceKey);
    let n = 0;
    for (const p of this.world.playerEntries()) {
      if (p.key === sourceKey) continue;
      const id = keyToId(p.key)!;
      if (srcId !== null && this.host.related?.(srcId, id)) continue;
      const d = distanceOfKeys(this.repo, sourceKey, p.key);
      if (!d) continue; // 沒有位置就不知道誰離誰近，不波及
      const c = SITE_DIST.compete[d];
      if (c < NEARBY_EVENT.minCoef) continue;
      this.repo.addMail(id, "nearby_event", { defId: def.id, c, factor, ticks, who: sourceName }, t, t, atTick);
      this.host.deliver(id);
      n++;
    }
    return n;
  }

  /** 真人商場的行銷活動：每一檔剛開始的活動對外送一次（用活動的 uid 記住送過了） */
  fromPlayer(mallId: number, mallName: string, s: Pick<MallState, "tick" | "promos">): number {
    if (s.promos.active.length === 0) return 0;
    const metaKey = `nearby_p:${mallId}`;
    let seen: string[] = [];
    try {
      const v = JSON.parse(this.repo.getMeta(metaKey) ?? "[]") as unknown;
      if (Array.isArray(v)) seen = v as string[];
    } catch {
      // 舊格式就當沒送過
    }
    const fresh = s.promos.active.filter((a) => !seen.includes(a.uid) && a.endTick > s.tick);
    if (fresh.length === 0) return 0;
    // 先記下再寄信：寄信會觸發別座商場推進，避免繞回來重複送
    this.repo.setMeta(metaKey, JSON.stringify([...seen, ...fresh.map((a) => a.uid)].slice(-12)));
    let n = 0;
    for (const a of fresh) n += this.hold(`m:${mallId}`, mallName, { defId: a.defId, ticks: a.endTick - s.tick, factor: a.factor });
    return n;
  }
}
