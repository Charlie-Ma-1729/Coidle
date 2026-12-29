import { LEDGER_LABEL, CATEGORY_BY_ID, FACILITY_BY_KIND, STATION_BY_ID, TECH_BY_ID, TICKS_PER_DAY, specOfKey, stockGroupOf, actionLabel, PERSONAS, ROLES, type MallState } from "@coidle/shared";
import { AdminRepo, type Row } from "../db/adminRepo";
import type { Repo } from "../db/repo";
import type { MallService } from "./mallService";
import type { Tracker } from "./tracker";
import { reportExtra, type BalanceExtra } from "./balance";

// 管理室的唯讀畫面資料。統一回傳「區塊」：標題＋欄位＋列，畫面用同一個元件畫。

export type ColumnType = "text" | "num" | "yen" | "time" | "pct" | "bool";
export interface Column {
  key: string;
  label: string;
  type: ColumnType;
}
export interface Section {
  id: string;
  title: string;
  /** 分頁（同一個 tab 的區塊畫在一起） */
  tab: string;
  note?: string;
  columns: Column[];
  rows: Row[];
}

/** "key:標題:型別 …" → 欄位 */
const cols = (spec: string): Column[] =>
  spec.split("|").map((c) => {
    const [key, label, type] = c.split(":");
    return { key: key!, label: label!, type: (type as ColumnType) ?? "text" };
  });
const sec = (tab: string, id: string, title: string, spec: string, rows: Row[], note?: string): Section => ({ tab, id, title, columns: cols(spec), rows: zhCodes(rows), ...(note ? { note } : {}) });
/** 欄位／值兩欄的概況表 */
const facts = (tab: string, id: string, title: string, items: [string, string | number | null | undefined][]): Section => sec(tab, id, title, "k:項目|v:內容", items.map(([k, v]) => ({ k, v: v ?? "—" })));

/** 資料表裡的英文代碼 → 中文（只套在下面列的欄位） */
const CODE_KEYS = new Set(["status", "side", "kind", "type", "role", "ops", "fin", "phase"]);
const CODE_NAMES: Record<string, string> = {
  ...LEDGER_LABEL, // 股利、撤資、注資… 錢包流水類型一律中文
  open: "進行中", closed: "已結束", pending: "待處理", filled: "已成交", cancelled: "已取消", canceled: "已取消", rejected: "已駁回", approved: "已核准", accepted: "已接受", declined: "已婉拒", active: "生效中", ended: "已結束", expired: "已過期", done: "已完成", passed: "已通過", failed: "未通過", settled: "已結算", announced: "已公告", withdrawn: "已撤回", success: "成功",
  buy: "買進", sell: "賣出", funds: "匯款", goods: "送貨", commission: "事業委託", joint: "聯合投標", gm: "總經理", view: "只能檢視", operate: "經辦", decide: "可決定", none: "無",
  open_build: "開店", upgrade: "翻新", move: "搬遷", convert: "改建", enlarge: "擴大",
};
const zhCodes = (rows: Row[]): Row[] =>
  rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, x]) => [k, CODE_KEYS.has(k) && typeof x === "string" ? (CODE_NAMES[x] ?? specOfKey(x)?.name ?? x) : x])));

const yen = (n: number): string => `¥${Math.round(n).toLocaleString("en-US")}`;
const company = (k: unknown): string => (stockGroupOf(String(k)) as { name?: string } | undefined)?.name ?? String(k);
const withCompany = (rows: Row[]): Row[] => rows.map((r) => ({ ...r, company: company(r.company) }));
const categoryName = (id: string): string => CATEGORY_BY_ID[id]?.name ?? id;
const daysLeft = (tick: number, now: number): number => Math.max(0, Math.round(((tick - now) / TICKS_PER_DAY) * 10) / 10);

type VentureLike = { name?: string; cash?: number; profit?: number; since?: number; assets?: Record<string, number>; prices?: Record<string, number>; last?: { revenue: number; cost: number }; event?: { id: string } };

export class AdminViews {
  readonly db: AdminRepo;
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
    private readonly service: MallService,
    private readonly tracker: Tracker,
  ) {
    this.db = new AdminRepo(repo.db);
  }

  private mallName(id: number): string {
    return this.repo.mallDisplayName(id);
  }

  /** 聯名／搶客用的商場代號 → 名稱 */
  private keyName(key: unknown): string {
    const k = String(key ?? "");
    if (k.startsWith("m:")) return `${this.mallName(Number(k.slice(2)))}${this.repo.isVirtualMall(Number(k.slice(2))) ? "（NPC 玩家）" : ""}`;
    if (k.startsWith("n:")) return `${this.service.world.npc.entryAny(k.slice(2))?.name ?? k.slice(2)}（NPC 商場）`;
    return this.service.world.entries().find((e) => e.key === k)?.name ?? k;
  }

  mall(id: number): Section[] {
    const s = this.service.peek(id);
    if (!s) return [];
    const db = this.db;
    const share = db.mallShareInfo(id)[0];
    const shopById = new Map(s.shops.map((x) => [x.id, x]));
    const station = s.site ? (STATION_BY_ID[s.site.station]?.name ?? s.site.station) : "（沒有位置）";
    return [
      facts("概況", "base", "基本", [
        ["等級", s.level],
        ["資金", yen(s.funds)],
        ["累計營收", yen(s.totalRevenue)],
        ["遊戲日", Math.floor(s.tick / TICKS_PER_DAY)],
        ["在地口碑", Math.round(s.localRep)],
        ["觀光熱度", Math.round(s.touristHeat)],
        ["營業時間", `${s.hours.open}–${s.hours.close}${s.hours.holiday ? `（假日 ${s.hours.holiday.open}–${s.hours.holiday.close}）` : ""}`],
        ["車站", station],
        ["自有地", s.site?.owned ? "是" : "否"],
        ["待決事件", s.pending.length],
        ["測試商場", this.repo.isSandbox(id) ? "是" : "否"],
      ]),
      sec("店鋪與招商", "shops", "店鋪", "name:店名|category:業態|mode:經營|level:等級:num|span:格數:num|fresh:新鮮感:num|tenant:租戶|rent:日租:yen|commission:抽成:pct|left:租約剩餘(遊戲日):num|satisfaction:租戶滿意:num", s.shops.map((x) => ({
        name: x.name,
        category: categoryName(x.category),
        mode: x.mode === "lease" ? "出租" : "直營",
        level: x.level,
        span: x.span ?? 1,
        fresh: Math.round(x.freshness),
        tenant: x.tenant?.brand ?? null,
        rent: x.tenant?.rent ?? null,
        commission: x.tenant?.commission ?? null,
        left: x.tenant ? daysLeft(x.tenant.endTick, s.tick) : null,
        satisfaction: x.tenant ? Math.round(x.tenant.satisfaction) : null,
      }))),
      sec("店鋪與招商", "legacy", "舊裝潢（空店面）", "slot:格位:num|category:業態|level:等級:num|from:來源|left:剩餘(遊戲日):num", s.slots.flatMap((x) => (x.legacy ? [{ slot: x.id, category: categoryName(x.legacy.category), level: x.legacy.level, from: x.legacy.fromLease ? "招商撤租" : "直營歇業", left: daysLeft(x.legacy.expireTick, s.tick) }] : []))),
      sec("店鋪與招商", "builds", "施工中", "kind:工程|category:業態|cost:費用:yen|left:剩餘(遊戲日):num", s.builds.map((b) => ({ kind: b.kind === "open" ? "開店" : b.kind, category: b.category ? categoryName(b.category) : (shopById.get(b.shopId ?? "")?.name ?? null), cost: b.cost, left: daysLeft(b.completeTick, s.tick) }))),
      facts("營運", "upkeep", "清潔與維護", [
        ["清潔度", Math.round(s.cleanliness)],
        ["清潔等級", s.cleaningLevel],
        ["清潔人手", s.crew?.cleaners],
        ["設備狀況", Math.round(s.equipment)],
        ["維護等級", s.maintenanceLevel],
        ["技師", s.crew?.techs],
      ]),
      sec("營運", "tech", "科技", "name:科技|state:狀態", [...s.tech.done.map((t) => ({ name: TECH_BY_ID[t]?.name ?? t, state: s.tech.grades?.[t] ? `完成（${s.tech.grades[t]}）` : "完成" })), ...s.tech.jobs.map((j) => ({ name: TECH_BY_ID[j.id]?.name ?? j.id, state: "研發中" }))]),
      sec("營運", "facilities", "大型設施", "name:設施|units:規模:num|state:狀態", (s.facilities ?? []).map((f) => ({ name: FACILITY_BY_KIND[f.kind]?.name ?? f.kind, units: f.units, state: f.building ? "施工中" : "營運中" }))),
      facts("財務", "tax", "稅務", [
        ["本季銷項消費稅", yen(s.tax.quarter.outputTax)],
        ["本季進項消費稅", yen(s.tax.quarter.inputTax)],
        ["本年度稅前損益", yen(s.tax.fy.profit)],
        ["可扣抵虧損", yen(s.tax.lossCarry)],
        ["累計已繳", yen(Object.values(s.tax.totalPaid).reduce((a, n) => a + n, 0))],
      ]),
      sec("財務", "bills", "待繳帳單", "label:項目|amount:金額:yen|lateFee:滯納金:yen|paid:已繳:yen|left:期限剩餘(遊戲日):num", s.tax.bills.map((b) => ({ label: b.label, amount: b.amount, lateFee: b.lateFee, paid: b.paid, left: daysLeft(b.dueTick, s.tick) }))),
      sec("財務", "loans", "貸款", "product:產品|principal:本金:yen|outstanding:未還:yen|rate:日利率:pct|missed:逾期天數:num", (s.finance?.loans ?? []).map((l) => ({ product: l.product, principal: l.principal, outstanding: l.outstanding, rate: l.dailyRate, missed: l.missedDays })), s.finance ? `信用分 ${Math.round(s.finance.score)}・營業中斷險方案 ${s.finance.insurance}${s.finance.restructure ? "・重整中" : ""}` : undefined),
      sec("財務", "reports", "最近日報", "date:日期|revenue:營收:yen|rent:租金收入:yen|purchases:進貨:yen|fixed:固定開銷:yen|profit:利潤:yen|groups:來客組:num|walkouts:離場:num", [...s.reports].reverse().map((r) => ({ date: r.date, revenue: r.revenue, rent: r.rentIncome, purchases: r.purchases, fixed: r.fixed, profit: r.profit, groups: r.groups, walkouts: r.walkouts }))),
      sec("股權與授權", "holders", "股東", "name:股東|shares:股數:num", [...db.mallHolders(id), ...db.mallGroupHolders(id).map((r) => ({ name: `${r.name}（集團）`, shares: r.shares ?? null }))], share ? `總股數 ${share.total_shares}・庫藏股 ${share.treasury_shares}` : undefined),
      sec("股權與授權", "positions", "公司持有的股票", "company:標的|shares:股數:num|cost_total:成本:yen", withCompany(db.mallPositions(id))),
      sec("股權與授權", "perms", "授權", "name:成員|ops:營運|fin:財務|ops_limit:營運額度:yen|fin_limit:財務額度:yen", db.mallPerms(id)),
      sec("股權與授權", "approvals", "核准申請", "created_at:時間:time|name:申請人|label:內容|cost:金額:yen|status:狀態|note:備註", db.mallApprovals(id)),
      sec("紀錄", "actions", "玩家動作（最近 100 筆）", "ts:時間:time|username:玩家|action:動作|ok:成功:bool|error:失敗原因", this.tracker.db.actions({ mall: id, limit: 100 }).map((a) => ({ ts: a.ts, username: a.username, action: actionLabel(a.action), ok: a.ok, error: a.error }))),
      sec("紀錄", "activity", "商場動態", "ts:時間:time|actor:誰|text:內容", db.mallActivity(id)),
      sec("紀錄", "log", "模擬紀錄", "day:遊戲日:num|text:內容", [...s.log].reverse().slice(0, 100).map((l) => ({ day: Math.floor(l.tick / TICKS_PER_DAY), text: l.text }))),
    ];
  }

  private ventures(s: MallState): Row[] {
    return Object.entries((s.ventures ?? {}) as Record<string, VentureLike | undefined>).flatMap(([key, v]) =>
      v
        ? [
            {
              name: v.name ?? specOfKey(key)?.name ?? key,
              kind: specOfKey(key)?.name ?? key,
              cash: Math.round(v.cash ?? 0),
              profit: Math.round(v.profit ?? 0),
              revenue: Math.round(v.last?.revenue ?? 0),
              cost: Math.round(v.last?.cost ?? 0),
              assets: Object.entries(v.assets ?? {})
                .filter(([, n]) => n > 0)
                .map(([a, n]) => `${(specOfKey(key)?.assets.find((x) => x.id === a) as { name?: string } | undefined)?.name ?? a}×${n}`)
                .join("、"),
              prices: Object.values(v.prices ?? {}).map((p) => `×${Math.round(p * 100) / 100}`).join(" "),
              event: v.event?.id ?? null,
            },
          ]
        : [],
    );
  }

  groups(): Section[] {
    const db = this.db;
    const info = db.groupInfo();
    const states = info.map((g) => ({ g, s: g.hq ? this.service.peek(Number(g.hq)) : null }));
    return [
      sec("集團", "groups", "集團", "name:集團|founder:創辦人|founded_at:成立:time|treasury:集團庫:yen|ventures:事業數:num", states.map(({ g, s }) => ({ name: g.name!, founder: g.founder!, founded_at: g.founded_at!, treasury: Math.round(s?.group?.treasury ?? 0), ventures: s ? this.ventures(s).length : 0 }))),
      sec("集團", "apps", "成立中的申請", "founder:發起人|expires_at:到期:time|data:內容", db.groupApps()),
      sec("事業", "ventures", "事業現況", "grp:集團|name:事業|kind:種類|cash:現金:yen|profit:累計損益:yen|revenue:昨日營收:yen|cost:昨日成本:yen|assets:資產|prices:報價倍率|event:待處理事件", states.flatMap(({ g, s }) => (s ? this.ventures(s).map((v) => ({ grp: g.name!, ...v })) : []))),
      sec("股東與旗下商場", "holders", "股東", "grp:集團|name:股東|shares:股數:num", db.groupHolders()),
      sec("股東與旗下商場", "malls", "旗下商場持股", "grp:集團|mall:商場|shares:股數:num", db.groupMalls()),
    ];
  }

  user(id: number): Section[] {
    const db = this.db;
    return [
      facts("使用者", "wallet", "錢包", [["現金", yen(db.userWallet(id))]]),
      sec("使用者", "malls", "所在商場", "mall:商場|role:角色|is_owner:代表:bool|shares:持股:num|active_days:活躍遊戲日:num|last_active_at:最後在場:time", db.userMalls(id).map((r) => ({ ...r, role: ROLES.find((x) => x.id === r.role)?.name ?? r.role! }))),
      sec("使用者", "stocks", "股票持倉", "company:標的|shares:股數:num|cost_total:成本:yen", withCompany(db.userStocks(id))),
      sec("使用者", "ledger", "錢包流水（最近 100 筆）", "at:時間:time|kind:類型|amount:金額:yen|balance_after:餘額:yen|note:備註", db.userLedger(id)),
      sec("使用者", "actions", "最近動作（最近 100 筆）", "ts:時間:time|action:動作|ok:成功:bool|error:失敗原因", this.tracker.db.actions({ user: id, limit: 100 }).map((a) => ({ ts: a.ts, action: actionLabel(a.action), ok: a.ok, error: a.error }))),
    ];
  }

  /** 全部玩家的個人財務總覽（現金＋最近一次資產快照） */
  usersFinance() {
    return this.repo
      .allUsers()
      .filter((u) => u.role !== "overseer")
      .map((u) => {
        const snaps = this.repo.wealthSnapshots(u.id, 8);
        const last = snaps[snaps.length - 1];
        const first = snaps.length >= 2 ? snaps[0] : undefined;
        const cash = this.db.userWallet(u.id);
        const total = (last ? last.total - last.cash : 0) + cash;
        const firstTotal = first ? first.total : null;
        return {
          id: u.id,
          name: u.display_name,
          username: u.username,
          cash,
          stakes: last?.stakes ?? 0,
          stocks: last?.stocks ?? 0,
          corporate: last?.corporate ?? 0,
          total,
          change: firstTotal === null ? null : total - firstTotal,
          snapDays: snaps.length,
          lastSeen: u.last_seen_at,
          malls: this.db.userMalls(u.id).length,
        };
      })
      .sort((a, b) => b.total - a.total);
  }

  /** 單一玩家的財務詳情：資產走勢、現金流水分類、各項資產 */
  userFinance(id: number) {
    const db = this.db;
    const snaps = this.repo.wealthSnapshots(id, 400);
    let wealth: ReturnType<MallService["wealth"]> | null = null;
    try {
      wealth = this.service.wealth(id);
    } catch {
      wealth = null;
    }
    const kindName = (k: unknown): string => (LEDGER_LABEL as Record<string, string>)[String(k)] ?? String(k);
    const agg = db.userLedgerAgg(id).map((r) => ({ kind: String(r.kind), label: kindName(r.kind), inflow: Number(r.inflow), outflow: Number(r.outflow), n: Number(r.n) }));
    return {
      cash: db.userWallet(id),
      wealth: wealth && { cash: wealth.cash, portfolio: wealth.portfolio, corporate: wealth.corporate, total: wealth.totalValue, stakes: wealth.stakes.map((s) => ({ mall: s.mallName, shares: s.shares, pct: s.pct, value: s.value })), groups: wealth.groups ?? [] },
      snapshots: snaps,
      balanceSeries: db.userBalanceSeries(id),
      ledgerAgg: agg.sort((a, b) => b.inflow + b.outflow - (a.inflow + a.outflow)),
      ledger: db.userLedgerN(id, 200).map((r) => ({ at: Number(r.at), kind: String(r.kind), label: kindName(r.kind), amount: Number(r.amount), balance: Number(r.balance_after), note: String(r.note ?? "") })),
      malls: db.userMalls(id).map((r) => ({ id: Number(r.mall_id), mall: String(r.mall), role: ROLES.find((x) => x.id === r.role)?.name ?? String(r.role), owner: !!r.is_owner, shares: Number(r.shares ?? 0), activeDays: Number(r.active_days ?? 0), lastActive: Number(r.last_active_at ?? 0) })),
      stocks: withCompany(db.userStocks(id)),
    };
  }

  /** 單一商場的財務：每日資金走勢（沒有紀錄的日子用利潤倒推）與收支明細 */
  mallFinance(id: number) {
    const s = this.service.peek(id);
    const rows = this.repo.balanceRows(0, 1e9, id).slice(-400);
    const byReport = new Map((s?.reports ?? []).map((r) => [r.day, r]));
    const parse = (j?: string): Partial<BalanceExtra> => {
      try {
        return JSON.parse(j || "{}") as Partial<BalanceExtra>;
      } catch {
        return {};
      }
    };
    const days = rows.map((r) => {
      const e = { ...(byReport.has(r.day) ? reportExtra(byReport.get(r.day)!) : {}), ...parse(r.extra_json) };
      return { day: r.day, revenue: r.revenue, profit: r.profit, purchases: r.purchases, fixed: r.fixed, rent: e.rent ?? 0, repairs: e.repairs ?? 0, invest: e.invest ?? 0, facCost: e.facCost ?? 0, facRev: e.facRev ?? 0, funds: r.funds as number | null, est: false };
    });
    // 資金：有記錄就用；沒有的從現在往回用「前一天資金＝今天資金－今天利潤」推（標示為推算）
    let cur = s?.funds ?? 0;
    for (let i = days.length - 1; i >= 0; i--) {
      const d = days[i]!;
      if (d.funds !== null) cur = d.funds;
      else {
        d.funds = Math.round(cur);
        d.est = true;
      }
      cur -= d.profit;
    }
    return {
      funds: s?.funds ?? null,
      level: s?.level ?? null,
      days,
      /** 逐筆資金流水（新的在前；從這個功能上線後才有紀錄） */
      flows: this.repo.mallFlows(id, 1000).map((f) => ({ tick: f.tick, day: Math.floor(f.tick / TICKS_PER_DAY), label: f.label, amount: f.amount, n: f.n, note: f.note, by: f.by_name })),
      loans: (s?.finance?.loans ?? []).map((l) => ({ product: l.product, outstanding: l.outstanding, rate: l.dailyRate })),
      bills: (s?.tax.bills ?? []).map((b) => ({ label: b.label, amount: b.amount, paid: b.paid, lateFee: b.lateFee })),
      builds: (s?.builds ?? []).map((b) => ({ kind: CODE_NAMES[b.kind] ?? b.kind, cost: b.cost, left: s ? daysLeft(b.completeTick, s.tick) : 0 })),
    };
  }

  stocks(): Section[] {
    const db = this.db;
    return [
      sec("成交", "trades", "最近成交", "at:時間:time|name:玩家|company:標的|side:買賣|shares:股數:num|price:價格:yen|fee:手續費:yen|tax:稅:yen|gain:損益:yen", withCompany(db.stockTrades())),
      sec("成交", "orders", "預約單", "created_at:時間:time|name:玩家|company:標的|side:買賣|shares:股數:num|status:狀態|note:備註", withCompany(db.stockOrders())),
      sec("持股", "holdings", "各標的玩家持股", "company:標的|holders:人數:num|shares:股數:num|cost_total:成本:yen", withCompany(db.stockHoldings())),
      sec("持股", "disclosures", "大戶揭露", "at:時間:time|company:標的|holder:持有人|pct:持股比例:num|kind:類型", withCompany(db.disclosures())),
    ];
  }

  equity(): Section[] {
    const db = this.db;
    const insurers = this.service.insurance.adminView();
    const lenders = this.service.lending.adminView();
    return [
      sec("上市與交易", "ipo", "IPO", "opened_at:開始:time|mall:商場|status:狀態|price:價格:yen|offered:發行:num|sold:售出:num|raised:募得:yen|fees:手續費:yen|closes_at:截止:time", db.ipos()),
      sec("上市與交易", "orders", "限價簿掛單", "created_at:時間:time|mall:標的商場|name:下單者|side:買賣|price:價格:yen|remaining:剩餘:num|reserved:預扣:yen", db.bookOrders()),
      sec("上市與交易", "trades", "限價簿成交", "at:時間:time|mall:標的商場|price:價格:yen|shares:股數:num|buyer:買方|seller:賣方|fees:手續費:yen|tax:稅:yen", db.bookTrades()),
      sec("收購與股東會", "tob", "公開收購", "created_at:時間:time|mall:標的|bidder:收購方|status:狀態|price:價格:yen|max_shares:上限:num|accepted:應賣:num|bought:買到:num|paid:支付:yen|closes_at:截止:time", db.tobs()),
      sec("收購與股東會", "resolutions", "股東會議案", "created_at:時間:time|mall:商場|kind:議案|name:提案人|status:狀態|votes:投票數:num|closes_at:截止:time|note:備註", db.resolutions()),
      sec("REIT", "units", "REIT 持有", "mall:商場|name:持有人|units:口數:num", db.reits()),
      sec("REIT", "asks", "REIT 掛賣", "created_at:時間:time|mall:商場|name:賣方|units:口數:num|price:價格:yen", db.reitAsks()),
      sec("保險與放款", "insurers", "玩家保險公司", "mallName:公司|open:販售中:bool|policies:保單:num|exposure:承保:yen|limit:承保上限:yen|premiums:保費:yen|claims:理賠:yen|lossRatio:損失率:pct|weekNet:7 天淨額:yen|advance:墊付未還:yen", insurers.map((i) => ({ mallName: i.mallName, open: i.open ? 1 : 0, policies: i.policies, exposure: i.exposure, limit: i.limit, premiums: i.premiums, claims: i.claims, lossRatio: i.lossRatio, weekNet: i.week.net, advance: i.advance }))),
      sec("保險與放款", "lenders", "玩家放款", "mallName:放款方|open:開放中:bool|minGrade:最低評等|outstanding:餘額:yen|limit:上限:yen|interest:利息收入:yen|losses:呆帳:yen|defaults:呆帳筆數:num", lenders.map((l) => ({ mallName: l.mallName, open: l.open ? 1 : 0, minGrade: String(l.minGrade), outstanding: l.outstanding, limit: l.limit, interest: l.interest, losses: l.losses, defaults: l.defaults }))),
      sec("保險與放款", "loans", "逐筆借款", "lender:放款方|name:借款人|principal:本金:yen|outstanding:未還:yen|dailyRate:日利率:pct", lenders.flatMap((l) => l.loans.map((x) => ({ lender: l.mallName, name: x.name, principal: x.principal, outstanding: x.outstanding, dailyRate: x.dailyRate })))),
    ];
  }

  interMall(): Section[] {
    const db = this.db;
    const name = (r: Row, ...keys: string[]): Row => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, this.keyName(r[k])])) });
    const pair = "src:發起方|dst:對象";
    return [
      sec("聯名與競爭", "alliances", "聯名協議", "created_at:時間:time|a_key:甲方|b_key:乙方|status:狀態|ends_at:結束:time", db.alliances().map((r) => name(r, "a_key", "b_key"))),
      sec("聯名與競爭", "attacks", "搶客", "ts:時間:time|attacker:出手方|target_key:目標|persona:客群", db.attacks().map((r) => ({ ...r, attacker: r.attacker_key ? this.keyName(r.attacker_key) : this.mallName(Number(r.attacker)), target_key: this.keyName(r.target_key), persona: PERSONAS.find((p) => p.id === r.persona)?.name ?? r.persona! }))),
      sec("聯名與競爭", "seasons", "賽季結算", "season:賽季:num|settled_at:結算:time|result:結果", db.seasons()),
      sec("貿易與合作", "trades", "貿易", `ts:時間:time|${pair}|kind:種類|amount:金額:yen|detail:明細`, db.trades()),
      sec("貿易與合作", "jv", "合資", `created_at:時間:time|${pair}|kind:事業|share_pct:持分%:num|capital:出資:yen|status:狀態`, db.jvs()),
      sec("貿易與合作", "deals", "委託與聯合投標", `created_at:時間:time|type:類型|${pair}|status:狀態|data:內容`, db.groupDeals()),
      sec("貿易與合作", "sales", "事業出售", `created_at:時間:time|${pair}|kind:事業|price:價格:yen|status:狀態`, db.ventureSales()),
      sec("進駐與版權", "brand", "品牌進駐", `created_at:時間:time|${pair}|brand:品牌|status:狀態`, db.brandEntries()),
      sec("進駐與版權", "media", "藝人作品首發", `created_at:時間:time|${pair}|work_id:作品:num|status:狀態`, db.mediaDeals()),
      sec("進駐與版權", "rail", "私鐵路線", "line_id:路線|mall:經營者|vkey:事業|since:起始:time", db.railLines()),
    ];
  }

  dashboard(extra: { pendingAi: number }) {
    const t = this.now();
    const attention: { level: "warn" | "bad"; text: string; mall?: number }[] = [];
    for (const m of this.repo.allMalls()) {
      if (m.sandbox) continue;
      const s = this.service.summary(m.id);
      if (!s) continue;
      const who = this.repo.isVirtualMall(m.id) ? "（NPC 玩家）" : "";
      if (s.paused) attention.push({ level: "warn", text: `「${m.name}」${who}暫停中`, mall: m.id });
      else if ((s.lag ?? 0) > TICKS_PER_DAY) attention.push({ level: "warn", text: `「${m.name}」${who}落後伺服器 ${Math.round((s.lag ?? 0) / TICKS_PER_DAY)} 個遊戲日`, mall: m.id });
      if (s.funds < 0) attention.push({ level: "bad", text: `「${m.name}」${who}資金為負（${yen(s.funds)}）`, mall: m.id });
    }
    for (const g of this.db.groupInfo()) {
      const s = g.hq ? this.service.peek(Number(g.hq)) : null;
      for (const v of s ? this.ventures(s) : []) {
        if (Number(v.cash) < 0) attention.push({ level: "bad", text: `${g.name}的事業「${v.name}」現金為負（${yen(Number(v.cash))}）` });
      }
    }
    if (extra.pendingAi > 0) attention.push({ level: "warn", text: `有 ${extra.pendingAi} 則 AI 內容待審` });
    for (const e of this.db.errorActions(t - 86_400_000)) attention.push({ level: "bad", text: `24 小時內伺服器錯誤：${actionLabel(String(e.action))} ×${e.count}` });
    return {
      attention,
      actions24h: this.db.actionCounts(t - 86_400_000),
      economy: this.tracker.db.economy(30).map((r) => ({ day: r.day, ...r.data })),
    };
  }
}
