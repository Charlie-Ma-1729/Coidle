// 私鐵路線登記：每條預設路線全服只有一家（或一組合資）經營。規格見 docs/venture-rail.md「路線目錄」。
// 上市私鐵占用的路線是靜態的（shared/src/game/railLines.ts 的 listed）；玩家事業取得許可後登記在 rail_lines 表（主鍵＝路線代號，後到的被擋）。
// 事業被撤退或合資解散後登記變舊：驗證時發現「那個商場已經沒有這個事業、或事業的路線不是它」就視為空線，下次有人申請時清掉。
// 路線的許可不能轉讓（事業出售被擋），所以登記不會因為搬家而過期。
import { RAIL_LINES, RAIL_LINE_BY_ID, type GState, type MallState, type RailLineView } from "@coidle/shared";
import type { RailLineRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { grantLicense, licenseBlocker } from "../sim/deep/rail";
import type { JvHost } from "./jv";

const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;
const lineOf = (v: GState | undefined): string | undefined => (v?.deep?.rail as { line?: string } | undefined)?.line;

export class RailLineService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: JvHost,
    private readonly nameOf: (mallId: number) => string,
  ) {}

  /** 登記還有效嗎（那個商場還有這個事業、事業也還在這條線上） */
  private valid(row: RailLineRow): boolean {
    try {
      const s = this.host.peek(row.mall_id);
      return lineOf(ventures(s)[row.vkey]) === row.line_id;
    } catch {
      return false;
    }
  }

  /** 全部路線現在誰在經營（給地圖用）；順便清掉過期的登記 */
  list(mallId: number): RailLineView[] {
    const rows = new Map(this.repo.railLineAll().map((r) => [r.line_id, r]));
    return RAIL_LINES.map((def): RailLineView => {
      if (def.listed) return { id: def.id, segs: def.nodes.length - 1, owner: { kind: "listed", name: def.listed.company } };
      const row = rows.get(def.id);
      if (!row) return { id: def.id, segs: 0 };
      if (!this.valid(row)) {
        this.repo.railLineDelete(def.id);
        return { id: def.id, segs: 0 };
      }
      const s = this.host.peek(row.mall_id);
      const v = ventures(s)[row.vkey]!;
      const segs = typeof (v.deep?.rail as { segs?: unknown } | undefined)?.segs === "number" ? Number((v.deep!.rail as { segs: number }).segs) : 0;
      return { id: def.id, segs, owner: { kind: "group", name: s.group?.name ?? this.nameOf(row.mall_id), ...(v.jv ? { partner: v.jv.partnerName } : {}), mine: row.mall_id === mallId, ...(row.mall_id === mallId ? { vkey: row.vkey } : {}) } };
    });
  }

  /** 事業 vkey 領這條線的營業許可：全服先到先得，一個事業只經營一條線 */
  claim(mallId: number, vkey: string, lineId: string): RailLineView[] {
    this.host.assertInWorld(mallId);
    this.host.assertCanInteract?.(mallId);
    const def = RAIL_LINE_BY_ID[lineId];
    if (!def) throw new ServiceError(404, "沒有這條路線");
    if (def.listed) throw new ServiceError(400, `${def.name}已經由上市的${def.listed.company}經營`);
    if (vkey.split("#")[0] !== "rail") throw new ServiceError(400, "只有鐵道事業能領路線許可");
    const s = this.host.peek(mallId);
    const v = ventures(s)[vkey];
    if (!v) throw new ServiceError(404, "找不到這個事業");
    const why = licenseBlocker(s, v, lineId);
    if (why) throw new ServiceError(400, why);
    const old = this.repo.railLineGet(lineId);
    if (old) {
      if (this.valid(old)) throw new ServiceError(409, "這條路線已經有人在經營了");
      this.repo.railLineDelete(lineId);
    }
    try {
      this.repo.railLineInsert(lineId, mallId, vkey, this.now());
    } catch {
      throw new ServiceError(409, "這條路線已經有人在經營了");
    }
    try {
      this.host.mutate(mallId, (st) => {
        const v2 = ventures(st)[vkey];
        if (!v2) throw new ServiceError(404, "找不到這個事業");
        const w = licenseBlocker(st, v2, lineId);
        if (w) throw new ServiceError(400, w);
        grantLicense(st, v2, lineId);
      });
    } catch (e) {
      this.repo.railLineDelete(lineId);
      throw e;
    }
    return this.list(mallId);
  }
}
