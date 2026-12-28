import {
  CLASS_OPEN_COST,
  CONSUMPTION_STANDARD,
  GROUP_FEE,
  GROUP_MIN_LEVEL,
  GROUP_MIN_REVENUE,
  STAFFING_EVENTS,
  STAFFING_EVENT_BY_ID,
  STAFFING_EVENT_DAYS,
  STAFFING_EVENT_PCT,
  STAFF_HIRE_COST,
  STAFF_RELEASE_DAYS,
  STAFF_WAGE,
  ALL_VENTURE_BY_KIND,
  EXTRA_MIN_LEVEL,
  EXTRA_PROFIT_MULT,
  MAX_INSTANCES,
  groupMode,
  FIN,
  finBizGateOf,
  instanceCost,
  instanceKeys,
  instanceName,
  nextInstanceKey,
  specOfKey,
  SPECS,
  cleanGroupName,
  maxClasses,
  maxWorkers,
  staffingDay,
  dayOfTick,
  staffClientsDaily,
  acceptStaffOffer,
  STAFF_JOBS,
  hasCert,
  type StaffJob,
  distressRevenue,
  staffingPayroll,
  taxPortion,
  type MallState,
  type StaffingLine,
  type StaffingState,
  type TimeInfo,
  rollIssue,
  settleIssues,
  type GState,
} from "@coidle/shared";
import { createRng, hash32 } from "./rng";
import { addLog } from "./state";
import { genericVenturesDaily, initGeneric } from "./ventureKit";
import { distressDaily } from "./distress";
import { opsVenturesDaily } from "./ops";
import { groupFinanceDaily } from "./groupFinance";
import { deliverOrders } from "./orders";
import { addTo, balanceOf, credit, pay, walletOf } from "./wallet";

type Err = string | null;

const HIST_DAYS = 30;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

/** 設立集團：商場成為母公司。條件＝等級、累計營收、設立費 */
export function foundGroup(s: MallState, rawName: string): Err {
  if (s.group) return "已經設立過集團了";
  const name = cleanGroupName(rawName);
  if (!name) return "集團名稱要 1–16 個字";
  if (s.level < GROUP_MIN_LEVEL) return `商場要達到 Lv.${GROUP_MIN_LEVEL} 才能設立集團`;
  if (s.totalRevenue < GROUP_MIN_REVENUE) return `累計營收要達到 ${money(GROUP_MIN_REVENUE)} 才能設立集團（目前 ${money(s.totalRevenue)}）`;
  if (s.funds < GROUP_FEE) return `資金不足（設立費 ${money(GROUP_FEE)}）`;
  s.funds -= GROUP_FEE;
  s.today.fixed += GROUP_FEE;
  s.group = { name, foundedTick: s.tick, treasury: 0 };
  addLog(s, "build", `🏢 設立集團「${name}」！商場成為母公司，之後可以開辦事業。`);
  return null;
}

export function renameGroup(s: MallState, rawName: string): Err {
  if (!s.group) return "還沒有設立集團";
  const name = cleanGroupName(rawName);
  if (!name) return "集團名稱要 1–16 個字";
  s.group.name = name;
  return null;
}

/** 集團裡已經用掉的名稱（事業實例名稱不能重複） */
export function takenNames(s: MallState, except?: string): Set<string> {
  const out = new Set<string>();
  for (const [key, raw] of Object.entries(s.ventures ?? {})) {
    if (key === except) continue;
    const spec = specOfKey(key);
    const def = ALL_VENTURE_BY_KIND[key.split("#")[0]!];
    out.add(spec ? instanceName(spec, key, raw as { name?: string }) : ((raw as { name?: string }).name ?? def?.name ?? key));
  }
  return out;
}

export function foundVenture(s: MallState, kind: string, time: { day: number }, opts: { name?: string; from?: "mall" | "treasury" } = {}): Err {
  const def = ALL_VENTURE_BY_KIND[kind];
  if (!def) return "沒有這種事業";
  if (!s.group) return "要先設立集團才能開辦事業";
  if (s.hq?.needPref) return "總部所在縣已經沒有旗下商場，請先重選總部";
  if (s.hq && s.hq.malls === 0) return "集團目前沒有持股過半的商場，不能開新事業";
  if (s.level < def.minLevel) return `商場要達到 Lv.${def.minLevel} 才能開辦「${def.name}」`;
  const spec = SPECS[def.kind];
  const have = instanceKeys(s.ventures, def.kind);
  if (have.length > 0 && (!spec || spec.unique)) return `已經開辦「${def.name}」了`;
  const cost = instanceCost(def.cost, have.length);
  // 金融業：門檻特別高，且要同時鎖定一筆準備金（不是開辦費、鎖在事業帳上）
  const isFin = def.kind === "finance";
  const reserve = isFin ? FIN.reserveBase : 0;
  if (isFin) {
    const why = finBizGateOf(s);
    if (why.length > 0) return `金融業門檻還沒到：${why.join("；")}`;
    if (!groupMode(s)) return "金融業要資金分配制的集團（準備金要鎖在事業帳上）";
  }
  if (have.length > 0) {
    // 多開的門檻極高：商場 Lv.8、同類最近一間累計淨利達開辦費的 5 倍、開辦費 ×3／×9、最多 3 間
    if (have.length >= MAX_INSTANCES) return `「${def.name}」最多開 ${MAX_INSTANCES} 間`;
    if (s.level < EXTRA_MIN_LEVEL) return `再開第 ${have.length + 1} 間「${def.name}」要商場 Lv.${EXTRA_MIN_LEVEL}`;
    const last = (s.ventures as Record<string, { profit: number }>)[have[have.length - 1]!]!;
    const need = def.cost * EXTRA_PROFIT_MULT;
    if (last.profit < need) return `再開第 ${have.length + 1} 間要先讓上一間累計淨利達到 ${money(need)}（目前 ${money(last.profit)}）`;
  }
  // 名稱：可以自己取（1–16 字、集團內不重複）；沒取就用規格名（第 2 間起加序號）
  const key = nextInstanceKey(s.ventures, def.kind);
  let name: string | undefined;
  if (opts.name !== undefined && opts.name.trim() !== "") {
    const n = cleanGroupName(opts.name);
    if (!n) return "事業名稱要 1–16 個字";
    if (takenNames(s).has(n)) return "集團裡已經有同名的事業了";
    name = n;
  }
  // 開辦費誰出：分配制可以選集團庫或商場（預設集團庫夠就用集團庫）；舊集團一律商場
  const mode = groupMode(s);
  const from = !mode ? "mall" : s.hq ? "treasury" : (opts.from ?? ((s.group.treasury ?? 0) >= cost ? "treasury" : "mall"));
  if (from !== "mall" && from !== "treasury") return "開辦費的出資方無效";
  if ((balanceOf(s, from) ?? 0) < cost + reserve) return `${from === "treasury" ? "集團庫" : "商場"}資金不足（開辦費 ${money(cost)}${reserve > 0 ? `＋鎖定準備金 ${money(reserve)}` : ""}）`;
  if (mode) addTo(s, from, -(cost + reserve));
  else s.funds -= cost;
  s.today.fixed += cost; // 準備金不是花掉：它原封不動進事業帳、鎖定，不算費用
  if (spec) {
    initGeneric(s, spec, key, time.day, cost);
    const gv = (s.ventures as Record<string, { name?: string; cash?: number; deep?: Record<string, unknown> }>)[key]!;
    if (name) gv.name = name;
    if (mode) gv.cash = reserve;
    if (isFin) gv.deep = { ...(gv.deep ?? {}), finance: { reserve, opened: time.day } };
    addLog(s, "build", `${def.icon} 集團開辦${have.length > 0 ? `第 ${have.length + 1} 間` : "新事業"}「${name ?? def.name}」！`);
    return null;
  }
  s.ventures ??= {};
  const v: StaffingState = { since: time.day, workers: 0, classes: 0, xp: { dispatch: 0, training: 0 }, hist: [], profit: -def.cost, ...(name ? { name } : {}), ...(mode ? { cash: 0 } : {}) };
  s.ventures.staffing = v;
  addLog(s, "build", `${def.icon} 集團開辦新事業「${name ?? def.name}」！`);
  return null;
}

/** 替事業實例改名（掌權者）：1–16 字、集團內不重複 */
export function renameVenture(s: MallState, key: string, rawName: string): Err {
  const v = (s.ventures as Record<string, { name?: string }> | undefined)?.[key];
  if (!v) return "找不到這個事業";
  const name = cleanGroupName(rawName);
  if (!name) return "事業名稱要 1–16 個字";
  if (takenNames(s, key).has(name)) return "集團裡已經有同名的事業了";
  v.name = name;
  return null;
}

/**
 * 集團撥款：在商場現金、集團庫與各事業現金之間搬錢（總量不變）。
 * 來源要有足夠的錢（事業現金為負＝欠集團，不能再撥出）；商場撥出後自己的現金不能低於 0。
 */
export function groupTransfer(s: MallState, from: string, to: string, amount: number): Err {
  if (s.hq && (from === "mall" || to === "mall")) return "集團本部沒有商場現金，只能在集團庫和事業之間撥款";
  if (!s.group) return "還沒有設立集團";
  if (!groupMode(s)) return "這個集團還沒啟用資金分配（掌權者要先「升級成資金分配制」）";
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 100_000_000_000) return "金額要是正整數";
  if (from === to) return "來源和目的不能相同";
  if ((s.ventures as Record<string, { jv?: unknown } | undefined> | undefined)?.[from]?.jv) return "合資事業的現金不能轉出（利潤依合資約定分配給夥伴）";
  const a = balanceOf(s, from);
  const b = balanceOf(s, to);
  if (a === null) return "來源帳戶不存在";
  if (b === null) return "目的帳戶不存在";
  if (a < amount) return `${from === "mall" ? "商場" : from === "treasury" ? "集團庫" : "這個事業"}的現金不夠（目前 ${money(a)}）`;
  addTo(s, from, -amount);
  addTo(s, to, amount);
  const label = (n: string) => (n === "mall" ? "商場" : n === "treasury" ? "集團庫" : "事業");
  addLog(s, "info", `🏦 集團撥款：${label(from)} → ${label(to)} ${money(amount)}。`);
  return null;
}

/** 舊集團升級成資金分配制：集團庫從 0 開始、每個事業有自己的現金（0）。已經進商場現金的錢留在商場 */
export function upgradeGroupFunds(s: MallState): Err {
  if (!s.group) return "還沒有設立集團";
  if (groupMode(s)) return "已經是資金分配制了";
  s.group.treasury = 0;
  for (const raw of Object.values(s.ventures ?? {})) (raw as { cash?: number }).cash ??= 0;
  addLog(s, "build", "🏦 集團改為資金分配制：商場、集團庫與各事業各有自己的現金。");
  return null;
}

export interface StaffingOpsCmd {
  workers?: number;
  classes?: number;
  priceMult?: number;
  tuitionMult?: number;
  focus?: StaffingLine | "none";
  /** 接下一個派遣邀約 */
  accept?: number;
  /** 開某個職種的研修講座 */
  cert?: string;
}

/** 調整人力派遣・教育：人數、班數、報價、學費、專攻。一次只能做合法的組合；錢一次扣完 */
export function staffingOps(s: MallState, cmd: StaffingOpsCmd): Err {
  const v = s.ventures?.staffing;
  if (!v) return "還沒有開辦這個事業";
  if (cmd.accept !== undefined) return acceptStaffOffer(v, Number(cmd.accept), dayOfTick(s.tick));
  if (cmd.cert !== undefined) {
    const job = cmd.cert as StaffJob;
    const j = STAFF_JOBS[job];
    if (!j?.cert) return "這個職種不用開講座";
    if (hasCert(v, job)) return "已經開過了";
    if (walletOf(s, v) < j.cert) return "事業的資金不足";
    pay(s, v, j.cert);
    s.today.fixed += j.cert;
    (v.certs ??= []).push(job);
    return null;
  }
  const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
  let cost = 0;
  let workers = v.workers;
  let classes = v.classes;
  if (cmd.workers !== undefined) {
    if (!isNum(cmd.workers) || !Number.isInteger(cmd.workers) || cmd.workers < 0) return "人數無效";
    if (cmd.workers > maxWorkers(s.level)) return `以現在的規模，派遣人員最多 ${maxWorkers(s.level)} 人`;
    if (cmd.workers > v.workers) cost += (cmd.workers - v.workers) * STAFF_HIRE_COST;
    else cost += (v.workers - cmd.workers) * STAFF_WAGE * STAFF_RELEASE_DAYS;
    workers = cmd.workers;
  }
  if (cmd.classes !== undefined) {
    if (!isNum(cmd.classes) || !Number.isInteger(cmd.classes) || cmd.classes < 0) return "班數無效";
    if (cmd.classes > maxClasses(s.level)) return `以現在的規模，最多開 ${maxClasses(s.level)} 班`;
    if (cmd.classes > v.classes) cost += (cmd.classes - v.classes) * CLASS_OPEN_COST;
    classes = cmd.classes;
  }
  if (cmd.priceMult !== undefined && (!isNum(cmd.priceMult) || cmd.priceMult < 0.7 || cmd.priceMult > 1.5)) return "報價倍率要在 0.7–1.5 之間";
  if (cmd.tuitionMult !== undefined && (!isNum(cmd.tuitionMult) || cmd.tuitionMult < 0.7 || cmd.tuitionMult > 1.5)) return "學費倍率要在 0.7–1.5 之間";
  if (cmd.focus !== undefined && cmd.focus !== "none" && cmd.focus !== "dispatch" && cmd.focus !== "training") return "專攻無效";
  if (cost > 0 && walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  if (cost > 0) {
    pay(s, v, cost);
    s.today.fixed += cost;
    v.profit -= cost;
  }
  v.workers = workers;
  v.classes = classes;
  if (cmd.priceMult !== undefined) v.priceMult = Math.round(cmd.priceMult * 100) / 100;
  if (cmd.tuitionMult !== undefined) v.tuitionMult = Math.round(cmd.tuitionMult * 100) / 100;
  if (cmd.focus !== undefined) {
    if (cmd.focus === "none") delete v.focus;
    else v.focus = cmd.focus;
  }
  return null;
}

/** 處理事件：付費、風險用 (種子, 日, 選項) 的雜湊決定（重放結果相同） */
function applyStaffingOption(s: MallState, v: StaffingState, optionId: string, day: number, auto: boolean): Err {
  const ev = v.event && STAFFING_EVENT_BY_ID[v.event.id];
  const opt = ev?.options.find((o) => o.id === optionId);
  if (!ev || !opt) return "沒有這個選項";
  const payroll = Math.max(staffingPayroll(v), STAFF_WAGE);
  const cost = Math.round(opt.costDays * payroll);
  if (cost > 0) {
    if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
    pay(s, v, cost);
    s.today.fixed += cost;
    v.profit -= cost;
  }
  let note = "";
  if (opt.risk) {
    const roll = createRng(hash32(hash32(s.seed ^ 0x57a9, day), opt.id.length * 977 + opt.id.charCodeAt(0))).next();
    if (roll < opt.risk.p) {
      if (opt.risk.effect === "fine") {
        const fine = Math.round(opt.risk.value * payroll);
        pay(s, v, fine);
        s.today.fixed += fine;
        v.profit -= fine;
        note = `，被罰款 ${money(fine)}`;
      } else if (opt.risk.effect === "quit") {
        const gone = Math.floor(v.workers * opt.risk.value);
        v.workers -= gone;
        note = gone > 0 ? `，走了 ${gone} 位人員` : "";
      } else {
        v.slump = { until: day + 3, mult: opt.risk.value };
        note = "，接下來幾天營收變少";
      }
    }
  }
  delete v.event;
  addLog(s, "info", `${ev.icon} 人力派遣・教育：${ev.title}→${opt.label}${auto ? "（沒人處理，自動採預設）" : ""}${note}。`);
  return null;
}

export function resolveStaffingEvent(s: MallState, optionId: string, time: { day: number }): Err {
  const v = s.ventures?.staffing;
  if (!v) return "還沒有開辦這個事業";
  if (!v.event) return "現在沒有待處理的事";
  return applyStaffingOption(s, v, String(optionId), time.day, false);
}

/** 每日結算（在日報之前）：營收與成本進同一套每日帳，事件出現與逾時處理，專精度累積 */
export function venturesDaily(s: MallState, time: TimeInfo): void {
  deliverOrders(s, time.day); // 工期到了的訂單先到貨
  genericVenturesDaily(s, time); // 階段 4 的事業（通用框架）
  distressDaily(s, time.day); // 事業沒錢的後果（四階段）
  groupFinanceDaily(s, time.day); // 集團借款攤還
  staffingOwnDaily(s, time);
  opsVenturesDaily(s, time); // 各事業的營運看板：事件與狀態影響
}

function staffingOwnDaily(s: MallState, time: TimeInfo): void {
  const v = s.ventures?.staffing;
  if (!v) return;
  const day = time.day;
  // 逾時的事件：採預設
  if (v.event && v.event.deadline <= day) {
    const ev = STAFFING_EVENT_BY_ID[v.event.id];
    if (ev) applyStaffingOption(s, v, ev.defaultOption, day, true);
    else delete v.event;
  }
  if (v.slump && v.slump.until <= day) delete v.slump;
  if (v.promo && v.promo.until <= day) delete v.promo;
  for (const line of staffClientsDaily(v, day, s.seed, s.shops.length)) addLog(s, "info", line);
  const r = staffingDay(v, day, s.shops.length, (v.slump?.mult ?? 1) * (v.promo?.mult ?? 1) * distressRevenue(v, day));
  const g = v as unknown as GState;
  r.revenue -= settleIssues("staffing", g, day, r.revenue);
  credit(s, v, r.revenue - r.cost); // 分配制：進事業自己的現金；舊事業進商場現金
  s.today.revenue += r.revenue;
  s.totalRevenue += r.revenue;
  s.today.fixed += r.cost;
  s.today.outTax += taxPortion(r.revenue, CONSUMPTION_STANDARD);
  v.profit += r.revenue - r.cost;
  v.last = r;
  rollIssue("staffing", g, day, s.seed);
  v.hist.push(r);
  if (v.hist.length > HIST_DAYS) v.hist.splice(0, v.hist.length - HIST_DAYS);
  // 專精度：有開的線每天累積，專攻的線快一些
  if (v.workers > 0) v.xp.dispatch += v.focus === "dispatch" ? 1.5 : 1;
  if (v.classes > 0) v.xp.training += v.focus === "training" ? 1.5 : 1;
  // 新事件（只有手上有人才會被查或被挖）
  if (!v.event && v.workers > 0) {
    const h = hash32(s.seed ^ 0x3c71, day);
    if (h % 100 < STAFFING_EVENT_PCT) {
      const ev = STAFFING_EVENTS[hash32(h, 17) % STAFFING_EVENTS.length]!;
      v.event = { id: ev.id, deadline: day + STAFFING_EVENT_DAYS };
      addLog(s, "info", `${ev.icon} 人力派遣・教育：${ev.title}。${STAFFING_EVENT_DAYS} 天內處理，沒處理就採預設。`);
    }
  }
}
