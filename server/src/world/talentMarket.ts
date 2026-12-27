// 藝人跳槽：離開的人自己決定下一家。多半去了虛擬事務所；也可能找上別的玩家（在櫃台出現「自薦」）。
// 反過來，虛擬事務所出走的藝人偶爾也會找上玩家。
import { CAREER, NPC_AGENCIES, WALKIN, areasOf, artistsOf, dayOfTick, entryKindOf, rosterMax, talentOf, type GState, type MallState, type TalentArtist, type TalentOut } from "@coidle/shared";
import { TALENT_BY_ID, activeAt, candOf } from "../../../shared/src/game/talent/pool";
import type { Repo } from "../db/repo";
import { hash32 } from "../sim/rng";
import { addLog } from "../sim/state";
import type { BrandEntryHost } from "./brandEntry";

export interface TalentMarketHooks {
  /** 不推進時鐘的讀取 */
  read(mallId: number): MallState | null;
}

const agencies = (s: MallState): [string, GState][] => Object.entries((s.ventures ?? {}) as Record<string, GState | undefined>).filter((e): e is [string, GState] => !!e[1] && entryKindOf(e[0]) === "talent");
const room = (v: GState, a: TalentArtist): boolean => {
  const t = talentOf(v);
  return areasOf(t).includes(a.area) && artistsOf(v).length < rosterMax(v) && !artistsOf(v).some((x) => x.id === a.id) && !t.walkins?.some((w) => w.a.id === a.id);
};

export class TalentMarketService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: BrandEntryHost,
    private readonly hooks: TalentMarketHooks,
  ) {}

  /** 存檔前：把剛離開的藝人記下來（測試商場直接丟掉） */
  collect(mallId: number, s: MallState): void {
    for (const [vkey, v] of agencies(s)) {
      const t = (v as { deep?: { talent?: { out?: TalentOut[] } } }).deep?.talent;
      if (!t?.out?.length) continue;
      if (!this.repo.isSandbox(mallId)) {
        const name = (v as { name?: string }).name ?? `${s.group?.name ?? this.host.nameOf(mallId)}的藝人事務所`;
        for (const o of t.out) this.repo.addTalentListing(mallId, vkey, name, o.why, JSON.stringify(o), this.now());
      }
      delete t.out;
    }
  }

  private players(): { mall: number; vkey: string; v: GState; day: number }[] {
    const sandbox = new Set(this.repo.sandboxIds());
    return this.repo.allMallIds().flatMap((mall) => {
      const s = sandbox.has(mall) ? null : this.hooks.read(mall);
      return s ? agencies(s).map(([vkey, v]) => ({ mall, vkey, v, day: dayOfTick(s.tick) })) : [];
    });
  }

  private knock(mall: number, vkey: string, a: TalentArtist, from: string, month?: number): void {
    this.host.mutate(mall, (s) => {
      const v = agencies(s).find(([k]) => k === vkey)?.[1];
      if (!v) return;
      const t = talentOf(v);
      if (month !== undefined) t.walkinMonth = month;
      if (!room(v, a)) return;
      const day = dayOfTick(s.tick);
      t.walkins = [...(t.walkins ?? []), { a, from, until: day + WALKIN.days }].slice(-4);
      addLog(s, "info", `🚪 ${TALENT_BY_ID[a.id]?.name ?? a.id} 離開了${from}，主動上門自薦（櫃台，${WALKIN.days} 天內回覆）。`);
    });
  }

  tick(): void {
    const all = this.players();
    // 玩家事務所出走的人：三個虛擬事務所和其他玩家一起挑，選中誰就去誰那裡
    for (const r of this.repo.openTalentListings()) {
      const o = JSON.parse(r.data) as TalentOut;
      const picks = all.filter((p) => !(p.mall === r.from_mall && p.vkey === r.vkey) && room(p.v, o.a));
      const i = hash32(r.id, 0x7a1e) % (picks.length + NPC_AGENCIES.length);
      const p = picks[i];
      if (p) this.knock(p.mall, p.vkey, o.a, r.from_name);
      this.repo.closeTalentListing(r.id);
    }
    // 虛擬事務所出走的人
    for (const p of all) {
      const t = talentOf(p.v);
      const month = Math.floor(p.day / WALKIN.npcEvery);
      if (t.walkinMonth === month || !t.area) continue;
      const h = hash32(month, p.mall);
      const ids = h % 3 === 0 ? Object.keys(TALENT_BY_ID).filter((id) => activeAt(id, p.day)).sort() : [];
      const c = ids.length ? candOf(ids[hash32(h, 0x11) % ids.length]!, h % 2 === 0 ? 3 : 2) : undefined;
      if (!c) continue;
      const a: TalentArtist = { id: c.id, area: c.area, pop: c.pop, skill: c.skill, pot: c.pot, stamina: 85, morale: 60, loyalty: 45, since: p.day, end: p.day, stage: c.tier === 3 ? "regular" : "junior", ...(c.tier === 3 ? { debut: p.day - CAREER.newRankDays, done: 12 } : {}) };
      if (room(p.v, a)) this.knock(p.mall, p.vkey, a, NPC_AGENCIES[h % NPC_AGENCIES.length]!, month);
    }
  }
}
