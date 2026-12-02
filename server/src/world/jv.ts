// 合資事業（JV）的伺服器端：邀請 → 同意 → 兩邊出資、經營者開辦 → 定期分配利潤 → 解散清算。規格見 docs/venture-jv.md。
// 零和、守恆：夥伴出資從夥伴集團庫扣、進事業現金；分配與清算由事業現金（清算不夠時由經營者集團庫補）付給夥伴，扣 5% 手續費回收進系統。
// 兩邊商場的狀態各自由自己的時鐘推進，所以夥伴收到的錢一律走信箱（at_tick＝伺服器 tick，落後的商場照自己的時鐘入帳）。
import {
  ALL_VENTURE_BY_KIND,
  JV,
  SPECS,
  dayOfTick,
  groupMode,
  instanceKeys,
  jvAssetValue,
  jvDeepValue,
  jvCapitalSplit,
  jvLiquidation,
  jvMinCapital,
  jvNet,
  type GState,
  type JvInfo,
  type JvStake,
  type JvView,
  type MallState,
} from "@coidle/shared";
import type { JvRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { foundVenture, groupTransfer } from "../sim/ventures";
import { addLog } from "../sim/state";
import type { RelationService } from "./relations";

export interface JvHost {
  /** 把商場推進到現在，回傳（未複製的）狀態；只讀 */
  peek(mallId: number): MallState;
  /** 在商場上做一次同步修改：fn 丟出 ServiceError 就整個取消 */
  mutate(mallId: number, fn: (s: MallState) => void): void;
  deliver(mallId: number): void;
  assertCanInteract?(mallId: number): void;
  /** 兩座真人商場是不是關係企業（有共同的經營者） */
  related?(a: number, b: number): boolean;
  /** 沙盒商場不進合資 */
  assertInWorld(mallId: number): void;
}

const keyOf = (id: number): string => `m:${id}`;
const mallIdOf = (key: string): number | null => (/^m:\d+$/.test(key) ? Number(key.slice(2)) : null);
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;

export class JvService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: JvHost,
    private readonly relations: RelationService,
    private readonly nameOf: (mallId: number) => string,
  ) {}

  // ───────── 發起 ─────────
  propose(opMall: number, partnerKey: string, kind: string, sharePct: number, total: number): JvView {
    const partner = mallIdOf(partnerKey);
    if (partner === null) throw new ServiceError(404, "合資只能和真人商場（集團）進行");
    if (partner === opMall) throw new ServiceError(400, "請選擇另一座商場");
    if (!this.repo.mallById(partner)) throw new ServiceError(404, "找不到這座商場");
    this.host.assertInWorld(opMall);
    this.host.assertInWorld(partner);
    this.host.assertCanInteract?.(opMall);
    if (this.host.related?.(opMall, partner)) throw new ServiceError(400, "關係企業（有共同經營者）之間不能合資");
    if (!JV.kinds.includes(kind)) throw new ServiceError(400, "這種事業不能合資");
    if (!Number.isInteger(sharePct) || sharePct < JV.minSharePct || sharePct > JV.maxSharePct) throw new ServiceError(400, `夥伴出資比例要 ${JV.minSharePct}–${JV.maxSharePct}%（整數）`);
    const def = ALL_VENTURE_BY_KIND[kind]!;
    const min = jvMinCapital(def.cost);
    if (!Number.isInteger(total) || total < min) throw new ServiceError(400, `總出資至少要 ${money(min)}（開辦費的 ${JV.minCapitalMult} 倍）`);
    if (total > def.cost * 100) throw new ServiceError(400, "總出資太大了");
    if (!this.relations.meetsJointVenture(keyOf(opMall), keyOf(partner))) throw new ServiceError(400, "雙方關係還不夠好（關係值要 60 以上，多辦聯名、貿易累積）");
    const t = this.now();
    if (t - this.repo.lastJvProposed(opMall) < JV.cooldownMs) throw new ServiceError(429, "剛發起過合資，要隔一陣子（約 30 個遊戲日）才能再發起");
    for (const m of [opMall, partner]) {
      const open = this.repo.jvOpenOf(m);
      if (open.length >= JV.maxPerGroup) throw new ServiceError(400, `${m === opMall ? "你們" : "對方"}已經有 ${JV.maxPerGroup} 個合資了（含邀請中）`);
      if (open.some((d) => d.kind === kind && (d.op_mall === opMall ? d.partner_mall : d.op_mall) === (m === opMall ? partner : opMall) && d.status === "pending")) throw new ServiceError(400, "已經有一份同樣的邀請在等回覆");
    }
    const split = jvCapitalSplit(total, sharePct);
    const me = this.host.peek(opMall);
    this.requireGroup(me, "你們");
    if ((me.group!.treasury ?? 0) < split.operator) throw new ServiceError(400, `集團庫不夠：你們要出 ${money(split.operator)}`);
    const other = this.host.peek(partner);
    this.requireGroup(other, "對方");
    // 用真實的開辦規則先試一次（等級、同類事業多開門檻、名稱…）：失敗就在發起時講清楚
    const probe = structuredClone(me);
    probe.group!.treasury = (probe.group!.treasury ?? 0) + split.partner;
    const e = foundVenture(probe, kind, { day: dayOfTick(probe.tick) }, { from: "treasury" });
    if (e) throw new ServiceError(400, e);
    const id = this.repo.addJv(opMall, partner, kind, sharePct, split.partner, t, t + JV.inviteMs);
    return this.view(this.repo.jvById(id)!, opMall);
  }

  private requireGroup(s: MallState, who: string): void {
    if (!s.group || !groupMode(s)) throw new ServiceError(400, `${who}要先設立集團並啟用資金分配`);
  }

  // ───────── 回覆 ─────────
  respond(mall: number, id: number, accept: boolean): JvView {
    const d = this.deal(id);
    if (d.partner_mall !== mall) throw new ServiceError(403, "只有被邀請的集團能回覆");
    if (d.status !== "pending") throw new ServiceError(400, "這份邀請已經處理過了");
    const t = this.now();
    if (t >= d.expires_at) {
      this.repo.setJv(id, { status: "expired" });
      throw new ServiceError(400, "這份邀請已經過期了");
    }
    if (!accept) {
      this.repo.setJv(id, { status: "declined", ended_at: t });
      return this.view(this.repo.jvById(id)!, mall);
    }
    this.host.assertCanInteract?.(mall);
    this.activate(d);
    return this.view(this.repo.jvById(id)!, mall);
  }

  /** 邀請方撤回還沒回覆的邀請 */
  cancel(mall: number, id: number): JvView {
    const d = this.deal(id);
    if (d.op_mall !== mall) throw new ServiceError(403, "只有發起的集團能撤回");
    if (d.status !== "pending") throw new ServiceError(400, "這份邀請已經處理過了");
    this.repo.setJv(id, { status: "cancelled", ended_at: this.now() });
    return this.view(this.repo.jvById(id)!, mall);
  }

  /** 生效：夥伴出資（從集團庫扣）→ 經營者開辦、注入總出資、記合資資料。先驗證兩邊，再依序修改，任何一步失敗都還原已扣的錢 */
  private activate(d: JvRow): void {
    const op = d.op_mall;
    const partner = d.partner_mall;
    this.host.assertInWorld(op);
    this.host.assertInWorld(partner);
    if (this.host.related?.(op, partner)) throw new ServiceError(400, "關係企業之間不能合資");
    if (!this.relations.meetsJointVenture(keyOf(op), keyOf(partner))) throw new ServiceError(400, "雙方關係已經低於合資的門檻");
    if (this.repo.jvOpenOf(op).filter((x) => x.status !== "pending").length >= JV.maxPerGroup || this.repo.jvOpenOf(partner).filter((x) => x.status !== "pending").length >= JV.maxPerGroup) throw new ServiceError(400, `雙方各最多 ${JV.maxPerGroup} 個合資`);
    const split = jvCapitalSplit(Math.round((d.capital * 100) / d.share_pct), d.share_pct);
    const total = split.partner + split.operator;
    const t = this.now();
    const partnerName = this.nameOf(partner);
    const opName = this.nameOf(op);
    const rel = this.relations.value(keyOf(op), keyOf(partner));
    const pre = this.host.peek(partner);
    this.requireGroup(pre, "夥伴");
    if ((pre.group!.treasury ?? 0) < split.partner) throw new ServiceError(400, `集團庫不夠：要出 ${money(split.partner)}`);
    let key = "";
    let ventureName = "";
    // 1. 夥伴：扣集團庫、記持分
    this.host.mutate(partner, (s) => {
      if (!s.group || (s.group.treasury ?? 0) < split.partner) throw new ServiceError(400, "集團庫不夠");
      s.group.treasury! -= split.partner;
      (s.group.jvStakes ??= {})[String(d.id)] = { dealId: d.id, operator: op, operatorName: opName, kind: d.kind, ventureName: "", share: d.share_pct / 100, contributed: split.partner, since: dayOfTick(s.tick), received: 0 } satisfies JvStake;
    });
    // 2. 經營者：收夥伴的錢、開辦、注入事業現金；失敗就把夥伴的錢退回
    try {
      this.host.mutate(op, (s) => {
        if (!s.group || !groupMode(s)) throw new ServiceError(400, "經營者還沒有資金分配制");
        if ((s.group.treasury ?? 0) < split.operator) throw new ServiceError(400, `經營者集團庫不夠（要出 ${money(split.operator)}）`);
        s.group.treasury! += split.partner;
        const day = dayOfTick(s.tick);
        const e = foundVenture(s, d.kind, { day }, { from: "treasury" });
        if (e) throw new ServiceError(400, e);
        const keys = instanceKeys(s.ventures, d.kind);
        key = keys[keys.length - 1]!;
        const v = ventures(s)[key]!;
        const cost = -v.profit; // 開辦後累計淨損益 ＝ −開辦費（事業從負的開辦費起算）
        const pool = total - cost;
        const err = groupTransfer(s, "treasury", key, pool);
        if (err) throw new ServiceError(400, err);
        const info: JvInfo = { dealId: d.id, partner, partnerName, share: d.share_pct / 100, capital: split.partner, total, hwm: v.profit, lastPay: day, paidOut: 0, outbox: [], rel };
        v.jv = info;
        ventureName = v.name ?? SPECS[d.kind]?.name ?? d.kind;
        addLog(s, "build", `🤝 與「${partnerName}」合資開辦「${ventureName}」（夥伴出資 ${d.share_pct}%、總出資 ${money(total)}）。`);
      });
    } catch (e) {
      this.host.mutate(partner, (s) => {
        s.group!.treasury! += split.partner;
        delete s.group!.jvStakes?.[String(d.id)];
      });
      throw e;
    }
    this.host.mutate(partner, (s) => {
      const st = s.group?.jvStakes?.[String(d.id)];
      if (st) st.ventureName = ventureName;
      addLog(s, "build", `🤝 與「${opName}」合資開辦「${ventureName}」：你們出資 ${money(split.partner)}（${d.share_pct}%）。`);
    });
    this.repo.setJv(d.id, { status: "active", vkey: key, started_at: t });
  }

  // ───────── 解散 ─────────
  requestEnd(mall: number, id: number): JvView {
    const d = this.deal(id);
    if (d.op_mall !== mall && d.partner_mall !== mall) throw new ServiceError(403, "這不是你們的合資");
    if (d.status !== "active") throw new ServiceError(400, d.status === "ending" ? "已經提出解散了" : "這個合資不在營運中");
    this.host.assertCanInteract?.(mall);
    const t = this.now();
    this.repo.setJv(id, { status: "ending", end_by: mall, end_deadline: t + JV.endGraceMs });
    return this.view(this.repo.jvById(id)!, mall);
  }

  /** 對方同意解散（立刻清算）；提出解散的人不能自己同意 */
  agreeEnd(mall: number, id: number): JvView {
    const d = this.deal(id);
    if (d.op_mall !== mall && d.partner_mall !== mall) throw new ServiceError(403, "這不是你們的合資");
    if (d.status !== "ending") throw new ServiceError(400, "還沒有人提出解散");
    if (d.end_by === mall) throw new ServiceError(400, "要由對方同意（對方沒回應 7 個遊戲日會視為同意）");
    this.settle(d);
    return this.view(this.repo.jvById(id)!, mall);
  }

  /** 清算：夥伴應得＝（事業現金＋資產清算價值）× 夥伴比例；先從事業現金付，不夠的由經營者集團庫補（最多到有的錢）；事業從此是經營者獨資 */
  private settle(d: JvRow): void {
    const op = d.op_mall;
    const partner = d.partner_mall;
    let paid = 0;
    let outbox: { gross: number; day: number }[] = [];
    let ventureName = SPECS[d.kind]?.name ?? "合資事業";
    this.host.mutate(op, (s) => {
      const v = d.vkey ? ventures(s)[d.vkey] : undefined;
      if (!v?.jv || v.jv.dealId !== d.id) return; // 事業已經不在了：只結案
      const spec = SPECS[d.kind];
      const cash = v.cash ?? 0;
      const due = jvLiquidation(cash, (spec ? jvAssetValue(spec.assets, v.assets) : 0) + jvDeepValue(d.kind, v), v.jv.share, v.jv.paidOut);
      const fromVenture = Math.min(Math.max(0, cash), due);
      const fromTreasury = Math.min(Math.max(0, due - fromVenture), Math.max(0, s.group?.treasury ?? 0));
      v.cash = cash - fromVenture;
      if (s.group && s.group.treasury !== undefined) s.group.treasury -= fromTreasury;
      paid = fromVenture + fromTreasury;
      outbox = v.jv.outbox;
      ventureName = v.name ?? spec?.name ?? ventureName;
      delete v.jv;
      addLog(s, "info", `🤝 合資事業「${ventureName}」已解散，付給夥伴 ${money(paid)}（手續費前），事業之後由你們獨資經營。`);
    });
    this.repo.setJv(d.id, { status: "ended", ended_at: this.now() });
    this.mailPayouts(d, outbox, ventureName);
    const t = this.now();
    this.repo.addMail(partner, "jv_settle", { dealId: d.id, net: jvNet(paid), ventureName }, t, t, this.repo.serverTick(t));
    this.host.deliver(partner);
  }

  private mailPayouts(d: JvRow, outbox: { gross: number; day: number }[], ventureName: string): void {
    const t = this.now();
    for (const o of outbox) this.repo.addMail(d.partner_mall, "jv_payout", { dealId: d.id, net: jvNet(o.gross), ventureName }, t, t, this.repo.serverTick(t));
    if (outbox.length > 0) this.host.deliver(d.partner_mall);
  }

  // ───────── 排程（每次 tickAll）：邀請逾時、解散逾時視為同意、把經營者事業待分配的利潤寄給夥伴 ─────────
  tick(): void {
    const t = this.now();
    for (const d of this.repo.jvRunning()) {
      try {
        if (d.status === "pending") {
          if (t >= d.expires_at) this.repo.setJv(d.id, { status: "expired", ended_at: t });
          continue;
        }
        if (d.status === "ending" && d.end_deadline !== null && t >= d.end_deadline) {
          this.settle(d);
          continue;
        }
        this.flush(d);
      } catch (e) {
        console.error(`jv tick failed for deal ${d.id}`, e);
      }
    }
  }

  /** 把事業 outbox 裡的分配寄給夥伴（先清空事業的 outbox 再寄信：寧可漏寄也不重寄，不會憑空多出錢） */
  private flush(d: JvRow): void {
    if (!d.vkey) return;
    const v = ventures(this.host.peek(d.op_mall))[d.vkey];
    if (!v?.jv || v.jv.outbox.length === 0) return;
    let taken: { gross: number; day: number }[] = [];
    let name = SPECS[d.kind]?.name ?? "合資事業";
    this.host.mutate(d.op_mall, (s) => {
      const x = ventures(s)[d.vkey!];
      if (!x?.jv) return;
      taken = x.jv.outbox;
      x.jv.outbox = [];
      name = x.name ?? name;
    });
    this.mailPayouts(d, taken, name);
  }

  // ───────── 查詢 ─────────
  private deal(id: number): JvRow {
    const d = Number.isInteger(id) ? this.repo.jvById(id) : undefined;
    if (!d) throw new ServiceError(404, "找不到這份合資");
    return d;
  }

  list(mall: number): JvView[] {
    return this.repo.jvAllOf(mall).map((d) => this.view(d, mall));
  }

  view(d: JvRow, mall: number): JvView {
    const role = d.op_mall === mall ? "operator" : "partner";
    const other = role === "operator" ? d.partner_mall : d.op_mall;
    const total = Math.round((d.capital * 100) / d.share_pct);
    const out: JvView = {
      id: d.id,
      role,
      status: d.status,
      kind: d.kind,
      kindName: ALL_VENTURE_BY_KIND[d.kind]?.name ?? d.kind,
      ventureKey: d.vkey,
      otherName: this.nameOf(other),
      sharePct: d.share_pct,
      capital: d.capital,
      total,
      createdAt: d.created_at,
      expiresAt: d.expires_at,
      endBy: d.end_by === null ? null : d.end_by === mall ? "me" : "other",
      endDeadline: d.end_deadline,
    };
    if ((d.status === "active" || d.status === "ending") && d.vkey) {
      const v = ventures(this.host.peek(d.op_mall))[d.vkey];
      if (v?.jv) {
        const last = v.hist.slice(-7);
        const stake = this.host.peek(d.partner_mall).group?.jvStakes?.[String(d.id)];
        out.report = {
          cash: v.cash ?? 0,
          profit: v.profit,
          revenue7: last.reduce((a, r) => a + r.revenue, 0),
          cost7: last.reduce((a, r) => a + r.cost, 0),
          paidOut: v.jv.paidOut,
          received: stake?.received ?? 0,
        };
      }
    }
    return out;
  }
}
