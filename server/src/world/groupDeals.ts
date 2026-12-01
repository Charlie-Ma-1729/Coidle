// 集團之間的往來（D3）：事業間委託、集團間聯合投標。規則與型別在 shared/src/game/groupDeals.ts；握手與時間在 group_deals 表，
// 錢與事業狀態在兩邊商場的狀態裡。全部零和：委託款從發包方集團庫付給承包事業（每天，信件 at_tick），聯合投標只是兩邊各付自己的保證金。
// 兩邊都要「在世界裡」（不是沙盒）、不是關係企業、關係值夠高、商場時間沒落後太多。
import {
  COMMISSION_BY_KIND,
  DEALS,
  JOINT,
  checkJointBid,
  commissionCost,
  commissionRange,
  depositFor,
  emptyJointBook,
  groupMode,
  h32,
  hs,
  jointById,
  jointScoreParts,
  memberPrice,
  normalMarginOf,
  scoreOf,
  specOfKey,
  TENDER,
  type GState,
  type GroupDealView,
  type MallState,
} from "@coidle/shared";
import type { GroupDealRow, Repo } from "../db/repo";
import { ServiceError } from "../services/errors";
import { credit, pay, walletOf } from "../sim/wallet";
import { addLog } from "../sim/state";
import { drainCmNotes } from "../sim/commission";
import { jointMemberOf } from "../sim/tenderJoint";
import type { RelationService } from "./relations";
import type { JvHost } from "./jv";
import type { TenderRivalService } from "./tenderRivals";

const keyOf = (id: number): string => `m:${id}`;
const mallIdOf = (key: string): number | null => (/^m:\d+$/.test(key) ? Number(key.slice(2)) : null);
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ventures = (s: MallState): Record<string, GState> => (s.ventures ?? {}) as Record<string, GState>;
const kindOf = (key: string): string => key.split("#")[0]!;

interface CmData {
  kind: string;
  rate: number;
  days: number;
  start?: number;
  end?: number;
  providerKey?: string;
}
interface JointData {
  tenderId: string;
  price: number;
  ownKey: string;
  ownKind: string;
  ownPct: number;
  partnerPct: number;
  partnerKey?: string;
  nonce?: number;
}

export class GroupDealService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly host: JvHost,
    private readonly relations: RelationService,
    private readonly nameOf: (mallId: number) => string,
    private readonly rivals: TenderRivalService,
    private readonly serverDay: () => number,
  ) {}

  // ───────── 共用檢查 ─────────
  private assertPair(a: number, b: number, minRelation: number): void {
    if (a === b) throw new ServiceError(400, "請選擇另一座商場");
    if (!this.repo.mallById(b)) throw new ServiceError(404, "找不到這座商場");
    this.host.assertInWorld(a);
    this.host.assertInWorld(b);
    this.host.assertCanInteract?.(a);
    if (this.host.related?.(a, b)) throw new ServiceError(400, "關係企業（有共同經營者）之間不能往來");
    if (this.relations.value(keyOf(a), keyOf(b)) < minRelation) throw new ServiceError(400, `雙方關係值要 ${minRelation} 以上（多辦聯名、貿易累積）`);
  }
  private deal(id: number): GroupDealRow {
    const d = Number.isInteger(id) ? this.repo.groupDealById(id) : undefined;
    if (!d) throw new ServiceError(404, "找不到這份往來");
    return d;
  }
  private data<T>(d: GroupDealRow): T {
    return JSON.parse(d.data) as T;
  }
  private avgRevenue(s: MallState): number {
    const last = s.reports.slice(-7);
    return last.length === 0 ? 0 : last.reduce((a, r) => a + r.revenue, 0) / last.length;
  }

  // ───────── 事業間委託 ─────────
  proposeCommission(from: number, targetKey: string, kind: string, rate: number, days: number): GroupDealView {
    const to = mallIdOf(targetKey);
    if (to === null) throw new ServiceError(404, "委託只能對真人集團發出");
    this.assertPair(from, to, DEALS.minRelation);
    if (!COMMISSION_BY_KIND[kind]) throw new ServiceError(400, "這種事業不接商場委託");
    if (!Number.isInteger(days) || days < DEALS.cmDays[0] || days > DEALS.cmDays[1]) throw new ServiceError(400, `委託天數要 ${DEALS.cmDays[0]}–${DEALS.cmDays[1]} 天`);
    const s = this.host.peek(from);
    if (!s.group || !groupMode(s)) throw new ServiceError(400, "要有分配制集團才能發包委託");
    const range = commissionRange(kind, this.avgRevenue(s));
    if (!Number.isInteger(rate) || rate < range.min || rate > range.max) throw new ServiceError(400, `每日委託款要在 ${money(range.min)}–${money(range.max)}（市價 ${money(range.market)} 的 ${DEALS.cmPriceMin * 100}%–${DEALS.cmPriceMax * 100}%）`);
    if ((s.group.treasury ?? 0) < rate * 7) throw new ServiceError(400, `集團庫至少要有 7 天的委託款（${money(rate * 7)}）`);
    const open = (s.group.cmOut?.length ?? 0) + this.repo.groupDealsOf(from, 60).filter((d) => d.type === "commission" && d.from_mall === from && d.status === "pending").length;
    if (open >= DEALS.cmMaxOut) throw new ServiceError(400, `同時最多發包 ${DEALS.cmMaxOut} 份委託`);
    const t = this.now();
    const id = this.repo.addGroupDeal("commission", from, to, { kind, rate, days } satisfies CmData, t, t + DEALS.inviteMs);
    return this.view(this.repo.groupDealById(id)!, from);
  }

  private respondCommission(mall: number, d: GroupDealRow, vkey: string): void {
    const cm = this.data<CmData>(d);
    const client = d.from_mall;
    this.assertPair(mall, client, DEALS.minRelation);
    const pre = this.host.peek(mall);
    const v = ventures(pre)[vkey];
    if (!v || kindOf(vkey) !== cm.kind) throw new ServiceError(400, `要選一個「${COMMISSION_BY_KIND[cm.kind]?.name ?? cm.kind}」對口的事業來承包`);
    if (v.hist === undefined || v.hist.length === 0) throw new ServiceError(400, "這個事業還沒有營運紀錄，不能承包");
    if ((v.cmIn?.deals.length ?? 0) >= DEALS.cmMaxIn) throw new ServiceError(400, `一個事業同時最多承包 ${DEALS.cmMaxIn} 份委託`);
    const cs = this.host.peek(client);
    if (!cs.group || !groupMode(cs) || (cs.group.treasury ?? 0) < cm.rate * 7) throw new ServiceError(400, "發包方的集團庫已經不夠付委託款了");
    if ((cs.group.cmOut?.length ?? 0) >= DEALS.cmMaxOut) throw new ServiceError(400, "發包方同時發包的委託已滿");
    const providerName = v.name ?? specOfKey(vkey)?.name ?? vkey;
    const clientName = this.nameOf(client);
    const providerMallName = this.nameOf(mall);
    const start = this.serverDay() + 1;
    const end = start + cm.days - 1;
    const cost = commissionCost(cm.rate, normalMarginOf(v.hist));
    this.host.mutate(client, (s) => {
      s.group!.cmOut = [...(s.group!.cmOut ?? []), { id: d.id, kind: cm.kind, provider: `${providerMallName}的${providerName}`, rate: cm.rate, start, end, paid: 0 }];
      addLog(s, "info", `🤝 委託「${providerMallName}」的${providerName}（${COMMISSION_BY_KIND[cm.kind]!.name}）：每日 ${money(cm.rate)}、${cm.days} 天。`);
    });
    try {
      this.host.mutate(mall, (s) => {
        const x = ventures(s)[vkey];
        if (!x) throw new ServiceError(400, "找不到這個事業");
        x.cmIn = { deals: [...(x.cmIn?.deals ?? []), { id: d.id, client: clientName, rate: cm.rate, cost, start, end, earned: 0 }], inbox: x.cmIn?.inbox ?? 0 };
        addLog(s, "info", `🤝 承包「${clientName}」的${COMMISSION_BY_KIND[cm.kind]!.name}：每日收 ${money(cm.rate)}、履約成本約 ${money(cost)}、${cm.days} 天。`);
      });
    } catch (e) {
      this.host.mutate(client, (s) => {
        s.group!.cmOut = (s.group!.cmOut ?? []).filter((x) => x.id !== d.id);
      });
      throw e;
    }
    this.repo.setGroupDeal(d.id, "active", null, { ...cm, start, end, providerKey: vkey });
  }

  // ───────── 集團間聯合投標 ─────────
  proposeJoint(from: number, targetKey: string, tenderId: string, price: number, ownKey: string, ownPct: number): GroupDealView {
    const to = mallIdOf(targetKey);
    if (to === null) throw new ServiceError(404, "聯合投標只能找真人集團");
    this.assertPair(from, to, 60);
    const tender = jointById(String(tenderId));
    if (!tender) throw new ServiceError(404, "找不到這份共同企業體標案");
    const today = this.serverDay();
    if (today < tender.announced) throw new ServiceError(400, "這份標案還沒公告");
    if (tender.closes < today + 1) throw new ServiceError(400, "這份標案快截止了，來不及邀請夥伴（至少要在截止前一天發出邀請）");
    const s = this.host.peek(from);
    if (!s.group) throw new ServiceError(400, "要先開設集團");
    const spec = specOfKey(ownKey);
    if (!spec || !ventures(s)[ownKey]) throw new ServiceError(400, "找不到你的事業");
    if (!tender.kinds.includes(spec.kind)) throw new ServiceError(400, `這個案子只收 ${tender.kinds.join("、")} 這幾種事業`);
    if (!Number.isInteger(ownPct) || ownPct < JOINT.minSharePct || ownPct > 100 - JOINT.minSharePct) throw new ServiceError(400, `雙方出資比例各至少 ${JOINT.minSharePct}%（整數）`);
    if (!Number.isInteger(price) || price > tender.budget || price < Math.ceil(tender.budget * TENDER.floorRatio)) throw new ServiceError(400, "全案報價不在合理範圍");
    if (s.group.tj?.bids[tender.id]) throw new ServiceError(400, "你的集團已經對這份標案投過標了");
    if (this.repo.groupDealsByStatus("pending", "active").some((x) => x.type === "joint" && (x.from_mall === from || x.to_mall === from) && this.data<JointData>(x).tenderId === tender.id)) throw new ServiceError(400, "這份標案你已經有一份往來在進行");
    const t = this.now();
    const data: JointData = { tenderId: tender.id, price, ownKey, ownKind: spec.kind, ownPct, partnerPct: 100 - ownPct };
    const id = this.repo.addGroupDeal("joint", from, to, data, t, Math.min(t + DEALS.inviteMs, t + Math.max(1, tender.closes - today) * 4 * 3_600_000));
    return this.view(this.repo.groupDealById(id)!, from);
  }

  private respondJoint(mall: number, d: GroupDealRow, vkey: string): void {
    const jd = this.data<JointData>(d);
    const leader = d.from_mall;
    this.assertPair(mall, leader, 60);
    const tender = jointById(jd.tenderId);
    const today = this.serverDay();
    if (!tender || tender.closes < today) throw new ServiceError(400, "這份標案已經截止");
    const ls = this.host.peek(leader);
    const ps = this.host.peek(mall);
    const lm = jointMemberOf(ls, jd.ownKey, `L:${jd.ownKey}`);
    const pm = jointMemberOf(ps, vkey, `P:${vkey}`);
    if (!lm) throw new ServiceError(400, "領銜集團的事業已經不在了");
    if (!pm) throw new ServiceError(400, "找不到你的事業，或它還沒有營運紀錄");
    if (!tender.kinds.includes(pm.kind) || pm.kind === lm.kind) throw new ServiceError(400, `夥伴要是不同種類、且在 ${tender.kinds.join("、")} 之內的事業`);
    for (const [who, s] of [["領銜集團", ls], ["你的集團", ps]] as const) {
      if (!s.group) throw new ServiceError(400, `${who}要先開設集團`);
      if (s.group.tj?.bids[tender.id]) throw new ServiceError(400, `${who}已經對這份標案投過標了`);
      if (Object.keys(s.group.tj?.bids ?? {}).length >= JOINT.maxOpenBids) throw new ServiceError(400, `${who}同時投的共同標案已達上限 ${JOINT.maxOpenBids} 件`);
    }
    const shares = { [lm.key]: jd.ownPct / 100, [pm.key]: jd.partnerPct / 100 };
    const err = checkJointBid(undefined, tender, jd.price, shares, [lm, pm], today);
    if (err) throw new ServiceError(400, err);
    const parts = jointScoreParts([lm, pm], shares);
    const nonce = h32(d.id * 7919 + 13, hs(tender.id));
    const leaderName = this.nameOf(leader);
    const partnerName = this.nameOf(mall);
    const place = (s: MallState, key: string, pct: number, withName: string, otherPct: number): number => {
      const dep = depositFor(memberPrice(jd.price, pct / 100), tender.period);
      const v = ventures(s)[key];
      if (!v) throw new ServiceError(400, "找不到事業");
      if (walletOf(s, v) < dep) throw new ServiceError(400, `保證金不足：要 ${money(dep)}`);
      pay(s, v, dep);
      const book = (s.group!.tj ??= emptyJointBook());
      book.bids[tender.id] = { tenderId: tender.id, price: jd.price, shares: { [key]: pct / 100 }, deposits: { [key]: dep }, quality: parts.quality, credit: parts.credit, at: today, nonce, ext: { with: withName, pct: otherPct, dealId: d.id } };
      addLog(s, "info", `🏗️ 和「${withName}」組成跨集團共同企業體，對「${tender.issuer.name}」的「${tender.title}」投標：全案每日 ${money(jd.price)}、我方 ${pct}%、保證金 ${money(dep)}。${tender.closes} 日開標。`);
      return dep;
    };
    let leaderDep = 0;
    this.host.mutate(leader, (s) => {
      leaderDep = place(s, jd.ownKey, jd.ownPct, partnerName, jd.partnerPct);
    });
    try {
      this.host.mutate(mall, (s) => {
        place(s, vkey, jd.partnerPct, leaderName, jd.ownPct);
      });
    } catch (e) {
      this.host.mutate(leader, (s) => {
        delete s.group!.tj!.bids[tender.id];
        const v = ventures(s)[jd.ownKey];
        if (v) credit(s, v, leaderDep);
      });
      throw e;
    }
    // 這個共同企業體對其他玩家集團是一個對手（夥伴不算）
    this.rivals.publish(leader, [{ tenderId: tender.id, score: scoreOf(tender.weights, jd.price, tender.budget, parts.quality, parts.credit), nonce }], { exclude: [mall], label: `${leaderName}×${partnerName}` });
    this.repo.setGroupDeal(d.id, "active", null, { ...jd, partnerKey: vkey, nonce });
  }

  // ───────── 回覆／撤回／結束 ─────────
  respond(mall: number, id: number, accept: boolean, vkey?: string): GroupDealView {
    const d = this.deal(id);
    if (d.to_mall !== mall) throw new ServiceError(403, "只有被邀請的集團能回覆");
    if (d.status !== "pending") throw new ServiceError(400, "這份邀請已經處理過了");
    const t = this.now();
    if (t >= d.expires_at) {
      this.repo.setGroupDeal(id, "expired", t);
      throw new ServiceError(400, "這份邀請已經過期了");
    }
    if (!accept) {
      this.repo.setGroupDeal(id, "declined", t);
      return this.view(this.repo.groupDealById(id)!, mall);
    }
    if (!vkey) throw new ServiceError(400, "請選一個事業");
    this.host.assertCanInteract?.(mall);
    if (d.type === "commission") this.respondCommission(mall, d, vkey);
    else this.respondJoint(mall, d, vkey);
    return this.view(this.repo.groupDealById(id)!, mall);
  }

  /** 撤回邀請（發起方、還沒回覆）；或結束進行中的往來（任何一方）：委託立刻停止付款；聯合投標沒收保證金的 20%（開標當天不能撤） */
  cancel(mall: number, id: number): GroupDealView {
    const d = this.deal(id);
    if (d.from_mall !== mall && d.to_mall !== mall) throw new ServiceError(403, "這不是你的往來");
    const t = this.now();
    if (d.status === "pending") {
      if (d.from_mall !== mall) throw new ServiceError(403, "只有發起的一方能撤回邀請（對方可以婉拒）");
      this.repo.setGroupDeal(id, "cancelled", t);
      return this.view(this.repo.groupDealById(id)!, mall);
    }
    if (d.status !== "active") throw new ServiceError(400, "這份往來已經結束了");
    this.host.assertCanInteract?.(mall);
    if (d.type === "commission") {
      const cm = this.data<CmData>(d);
      this.host.mutate(d.from_mall, (s) => {
        s.group!.cmOut = (s.group!.cmOut ?? []).filter((x) => x.id !== id);
        if (s.group!.cmOut.length === 0) delete s.group!.cmOut;
        addLog(s, "info", `🤝 結束了「${this.nameOf(d.to_mall)}」的委託。`);
      });
      this.host.mutate(d.to_mall, (s) => {
        const v = cm.providerKey ? ventures(s)[cm.providerKey] : undefined;
        if (v?.cmIn) v.cmIn.deals = v.cmIn.deals.filter((x) => x.id !== id);
        addLog(s, "info", `🤝 「${this.nameOf(d.from_mall)}」的委託結束了。`);
      });
    } else {
      const jd = this.data<JointData>(d);
      const tender = jointById(jd.tenderId);
      if (tender && this.serverDay() >= tender.closes) throw new ServiceError(400, "開標當天不能撤標");
      for (const m of [d.from_mall, d.to_mall]) {
        this.host.mutate(m, (s) => {
          const b = s.group?.tj?.bids[jd.tenderId];
          if (!b || b.ext?.dealId !== id) return;
          for (const [k, dep] of Object.entries(b.deposits)) {
            const v = ventures(s)[k];
            if (v) credit(s, v, dep - Math.round(dep * 0.2));
          }
          delete s.group!.tj!.bids[jd.tenderId];
          addLog(s, "info", `🏗️ 撤回跨集團共同投標「${tender?.title ?? jd.tenderId}」，沒收保證金 20%。`);
        });
      }
      this.rivals.publish(d.from_mall, [{ tenderId: jd.tenderId, score: 0, nonce: jd.nonce ?? 0, withdraw: true }], { exclude: [d.to_mall] });
    }
    this.repo.setGroupDeal(id, "cancelled", t);
    return this.view(this.repo.groupDealById(id)!, mall);
  }

  // ───────── 排程 ─────────
  tick(): void {
    const t = this.now();
    for (const d of this.repo.groupDealsByStatus("pending")) if (t >= d.expires_at) this.repo.setGroupDeal(d.id, "expired", t);
    const day = this.serverDay();
    const active = this.repo.groupDealsByStatus("active");
    for (const d of active) {
      if (d.type === "joint") {
        const tender = jointById(this.data<JointData>(d).tenderId);
        if (!tender || tender.closes + 2 < day) this.repo.setGroupDeal(d.id, "done", t);
      } else {
        const cm = this.data<CmData>(d);
        if (cm.end !== undefined && cm.end + 3 < day) this.repo.setGroupDeal(d.id, "done", t);
      }
    }
    // 委託款：取走發包方的付款通知，寄給承包方（先清空再寄：寧可漏寄也不重寄）
    for (const mall of new Set(active.filter((d) => d.type === "commission").map((d) => d.from_mall))) {
      let notes: ReturnType<typeof drainCmNotes> = [];
      try {
        if (!this.host.peek(mall).group?.cmOutbox?.length) continue;
        this.host.mutate(mall, (s) => {
          notes = drainCmNotes(s);
        });
      } catch {
        continue;
      }
      const at = this.repo.serverTick(t);
      for (const n of notes) {
        const row = this.repo.groupDealById(n.id);
        if (!row) continue;
        this.repo.addMail(row.to_mall, "cm_pay", { dealId: n.id, amount: n.amount, ended: n.ended === true }, t, t, at);
        this.host.deliver(row.to_mall);
        if (n.ended && row.status === "active") this.repo.setGroupDeal(row.id, "done", t);
      }
    }
  }

  // ───────── 查詢 ─────────
  list(mall: number): GroupDealView[] {
    return this.repo.groupDealsOf(mall).map((d) => this.view(d, mall));
  }

  view(d: GroupDealRow, mall: number): GroupDealView {
    const role = d.from_mall === mall ? "from" : "to";
    const base = { id: d.id, type: d.type, status: d.status, role, otherName: this.nameOf(role === "from" ? d.to_mall : d.from_mall), createdAt: d.created_at, expiresAt: d.expires_at } as const;
    if (d.type === "commission") {
      const cm = this.data<CmData>(d);
      const providerKey = cm.providerKey && (role === "to" || d.status === "active") ? cm.providerKey : undefined;
      return { ...base, commission: { kind: cm.kind, kindName: COMMISSION_BY_KIND[cm.kind]?.name ?? cm.kind, rate: cm.rate, days: cm.days, start: cm.start, end: cm.end, ...(providerKey && role === "to" ? { providerKey } : {}) } };
    }
    const jd = this.data<JointData>(d);
    const tender = jointById(jd.tenderId);
    const mine = role === "from";
    return {
      ...base,
      joint: {
        tenderId: jd.tenderId,
        title: tender?.title ?? jd.tenderId,
        closes: tender?.closes ?? 0,
        price: jd.price,
        ownKind: jd.ownKind,
        ownPct: mine ? jd.ownPct : jd.partnerPct,
        partnerKinds: (tender?.kinds ?? []).filter((k) => k !== jd.ownKind),
        partnerPct: mine ? jd.partnerPct : jd.ownPct,
        ...(mine ? { ownKey: jd.ownKey } : { partnerKey: jd.partnerKey }),
      },
    };
  }
}

