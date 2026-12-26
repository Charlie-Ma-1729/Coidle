// 自建軌道的伺服器端：施工、通車、沿線開發、每月使用費。車站是全服共用的，蓋好誰都能去開商場。
import { STATION_BUILD, TICKS_PER_DAY, baseKind, builtTier, dayOfTick, siteMonthlyRent, siteRentScale, stationById, type BuildKind, type MallState, type StationTier } from "@coidle/shared";
import type { Repo } from "../db/repo";
import { ServiceError } from "./errors";

export interface StationBuildHost {
  repo: Repo;
  sync(mallId: number): MallState;
  mutate(mallId: number, fn: (s: MallState) => void): void;
  assertAuthority(mallId: number, userId: number, what: string): void;
  serverTick(): number;
  mail(mallId: number, amount: number, label: string, venture?: string): void;
}

export interface StationBuildView {
  mode: BuildKind;
  ready: boolean;
  daysLeft: number;
  developed: boolean;
  builder: number;
}

const ventureKey = (s: MallState, kind: string): string | undefined => Object.keys(s.ventures ?? {}).find((k) => baseKind(k) === kind);

export class StationBuild {
  constructor(private host: StationBuildHost) {}

  view(): Record<string, StationBuildView> {
    const now = this.host.serverTick();
    return Object.fromEntries(
      this.host.repo.builtStations().map((r) => [r.station, { mode: r.mode, ready: r.ready_tick <= now, daysLeft: Math.max(0, Math.ceil((r.ready_tick - now) / TICKS_PER_DAY)), developed: !!r.developed, builder: r.hq_mall_id }]),
    );
  }

  /** 這一站能不能開商場；回傳通車後的分級（不用自建的站回傳 undefined） */
  assertOpen(stationId: string): StationTier | undefined {
    const st = stationById(stationId);
    if (!st?.build) return undefined;
    const r = this.host.repo.builtStation(st.id);
    if (!r || r.ready_tick > this.host.serverTick()) throw new ServiceError(409, `${st.name}還沒有軌道通車，要先由集團自建`);
    return builtTier(st.tier, r.mode, !!r.developed);
  }

  /** 從本部的鐵道事業付錢；回傳付款的事業 */
  private pay(hqId: number, userId: number, cost: number, what: string): void {
    this.host.assertAuthority(hqId, userId, what);
    const s = this.host.sync(hqId);
    const rail = ventureKey(s, "rail");
    if (!rail || !ventureKey(s, "estate")) throw new ServiceError(409, "要同時有不動產事業（取得站前用地）和私鐵事業（施工營運）");
    const cash = (s.ventures as Record<string, { cash?: number }>)[rail]!.cash;
    if ((cash ?? s.funds) < cost) throw new ServiceError(402, `要 ¥${cost.toLocaleString("en-US")}，私鐵事業的現金不足`);
    this.host.mutate(hqId, (m) => {
      const v = (m.ventures as Record<string, { cash?: number }>)[rail]!;
      if (v.cash !== undefined) v.cash -= cost;
      else m.funds -= cost;
    });
  }

  build(hqId: number, userId: number, stationId: string, mode: BuildKind): void {
    const st = stationById(stationId);
    if (!st?.build) throw new ServiceError(400, "這一站不需要自建");
    if (mode !== "rail" && mode !== "lrt") throw new ServiceError(400, "只能選鐵路或輕軌");
    if (mode === "rail" && st.build === "lrt") throw new ServiceError(409, `${st.name}的地形蓋不了鐵路，只能蓋輕軌`);
    if (this.host.repo.builtStation(st.id)) throw new ServiceError(409, `${st.name}已經有集團在蓋了`);
    const def = STATION_BUILD[mode];
    this.pay(hqId, userId, def.cost, "發包軌道工程");
    this.host.repo.addBuiltStation(st.id, mode, hqId, this.host.serverTick() + def.days * TICKS_PER_DAY);
  }

  develop(hqId: number, userId: number, stationId: string): void {
    const r = this.host.repo.builtStation(stationId);
    if (!r || r.hq_mall_id !== hqId) throw new ServiceError(403, "只有蓋這條線的集團可以做沿線開發");
    if (r.ready_tick > this.host.serverTick()) throw new ServiceError(409, "還沒通車");
    if (r.developed) throw new ServiceError(409, "這一站已經開發過了");
    this.pay(hqId, userId, STATION_BUILD.develop.cost, "沿線開發");
    this.host.repo.developStation(stationId);
    const st = stationById(stationId)!;
    for (const row of this.host.repo.allSites()) if (row.station === stationId) this.host.mutate(row.mallId, (m) => void (m.site && (m.site.tier = builtTier(st.tier, r.mode, true))));
  }

  /** 每個遊戲月收一次使用費（建設者自己集團的商場不收） */
  chargeFees(): void {
    const month = Math.floor(dayOfTick(this.host.serverTick()) / 30);
    for (const row of this.host.repo.allSites()) {
      const r = this.host.repo.builtStation(row.station);
      if (!r || this.host.repo.stationFeeMonth(row.mallId) === month) continue;
      const first = this.host.repo.stationFeeMonth(row.mallId) === undefined;
      this.host.repo.setStationFeeMonth(row.mallId, month);
      if (first || this.sameGroup(row.mallId, r.hq_mall_id)) continue; // 進駐的那個月不收
      const s = this.host.sync(row.mallId);
      const st = stationById(row.station)!;
      const fee = Math.round(siteMonthlyRent(siteRentScale(s.level), { ...st, tier: s.site?.tier ?? st.tier }, dayOfTick(s.tick), s.site?.crowd ?? 0) * STATION_BUILD.feeRate);
      if (fee <= 0) continue;
      this.host.mail(row.mallId, -fee, `${st.name}站軌道使用費`);
      const hq = this.host.sync(r.hq_mall_id);
      this.host.mail(r.hq_mall_id, fee, `${st.name}站軌道使用費收入`, ventureKey(hq, "rail"));
    }
  }

  private sameGroup(mallId: number, hqId: number): boolean {
    const gid = this.host.repo.groupOfHq(hqId);
    return mallId === hqId || (gid !== null && this.host.repo.mallInGroup(gid, mallId));
  }
}
