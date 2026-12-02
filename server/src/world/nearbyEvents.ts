import { NEARBY_EVENT, NEARBY_EVENTS, publicKey, SITE_DIST, type NearbyEventKind } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { distanceOfKeys } from "./siteDist";
import type { WorldService } from "./world";

// 附近商場辦活動：NPC 偶爾辦、真人商場開促銷時辦，距離近的真人商場收到 `nearby_event` 信（客流小幅被吸走，暫時的）。
// 目前進行中的活動存在 meta（一個小 JSON、辦完就清掉），畫面的「附近的商場」用它顯示對方正在辦什麼。

export interface NearbyHost {
  deliver(mallId: number): void;
  /** 兩座真人商場是不是關係企業；是的話不互相影響 */
  related?(a: number, b: number): boolean;
}

interface Active {
  kind: NearbyEventKind;
  until: number;
}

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
    for (const [k, v] of Object.entries(all)) if (v.until > at && v.kind in NEARBY_EVENTS) out[k] = v;
    return out;
  }

  publicActive(at = this.now()): Record<string, Active> {
    const out: Record<string, Active> = {};
    for (const [k, v] of Object.entries(this.active(at))) out[publicKey(k)] = v;
    return out;
  }

  /** 這座商場（內部代號）辦起一場活動。回傳受影響的真人商場數。 */
  hold(sourceKey: string, sourceName: string, kind: NearbyEventKind, opts: { force?: boolean } = {}): number {
    const t = this.now();
    const cur = this.active(t);
    if (cur[sourceKey] && !opts.force) return 0; // 還在辦
    const def = NEARBY_EVENTS[kind];
    const realMs = (def.ticks / 288) * 4 * 3_600_000; // 1 遊戲日＝真實 4 小時
    cur[sourceKey] = { kind, until: t + realMs };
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
      this.repo.addMail(id, "nearby_event", { kind, c, who: sourceName }, t, t, atTick);
      this.host.deliver(id);
      n++;
    }
    return n;
  }

  /** 真人商場開了促銷：同一座商場一段時間內只對外觸發一次 */
  fromPlayerPromo(mallId: number, mallName: string, kind: NearbyEventKind): number {
    const key = `m:${mallId}`;
    const metaKey = `nearby_p:${mallId}`;
    const t = this.now();
    if (t - Number(this.repo.getMeta(metaKey) ?? 0) < NEARBY_EVENT.playerCooldownMs) return 0;
    this.repo.setMeta(metaKey, String(t));
    return this.hold(key, mallName, kind);
  }
}
