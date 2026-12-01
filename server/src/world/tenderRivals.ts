// 玩家集團互搶標案（D3）：集團投標、撤標時，模擬端把「我投了、評分多少」放進 outbox；這裡取走後寄信給其他玩家集團。
// 收信的商場在自己的時鐘走到那一刻才記下（at_tick＝寄出時的伺服器 tick），開標時 NPC 與其他玩家一起比分；
// 每座商場拿到同一份名單、同一個排序規則（同分看投標識別碼），所以各自算出同一個得標者。
// 信件不給錢、不給對方狀態：只有名稱與評分。沙盒商場不參與。
import type { RivalNote } from "@coidle/shared";
import type { Repo } from "../db/repo";
import type { JvHost } from "./jv";

export class TenderRivalService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: Pick<JvHost, "assertInWorld" | "related">,
    private readonly nameOf: (mallId: number) => string,
  ) {}

  /** 其他可互搶的玩家商場：在世界裡（不是沙盒）、不是關係企業 */
  private others(mallId: number): number[] {
    const out: number[] = [];
    for (const id of this.repo.allMallIds()) {
      if (id === mallId) continue;
      try {
        this.host.assertInWorld(id);
      } catch {
        continue;
      }
      if (this.host.related?.(mallId, id)) continue;
      out.push(id);
    }
    return out;
  }

  /** 寄出通知（沒有人可寄就算了）；回傳寄給幾座商場 */
  publish(mallId: number, notes: RivalNote[], opts: { exclude?: number[]; label?: string } = {}): number {
    if (notes.length === 0) return 0;
    try {
      this.host.assertInWorld(mallId);
    } catch {
      return 0;
    }
    const name = opts.label ?? this.nameOf(mallId);
    const t = this.now();
    const at = this.repo.serverTick(t);
    const to = this.others(mallId).filter((id) => !opts.exclude?.includes(id)); // 共同投標的夥伴不算對手
    for (const id of to) for (const n of notes) this.repo.addMail(id, "tender_rival", { ...n, name }, t, t, at);
    return to.length;
  }
}
