import {
  BONUS_FACTOR,
  BONUS_MONTHS,
  CONSUMPTION_STANDARD,
  EMPLOYER_SOCIAL_RATE,
  LATE_FEE_PER_DAY,
  LOSS_CARRY_LIMIT,
  OBLIGATION_NAMES,
  PROPERTY_MONTHS,
  PROPERTY_TAX_RATE,
  SPECIAL_BUSINESS_RATE,
  ROYALTY_RATE,
  assessedValue,
  billOutstanding,
  corporateTax,
  dailyOverhead,
  dailyWages,
  taxPortion,
  TICKS_PER_DAY,
  dayOfTick,
  siteMonthlyRent,
  siteOf,
  siteRentScale,
  isTaiwanSite,
  taiwanCorporateTax,
  TW_TAX,
  TW_VAT_SCALE,
  type DayStats,
  type MallState,
  type Obligation,
  type ObligationKind,
  type TaxState,
} from "@coidle/shared";
import { addLog, nextId } from "./state";
import { forceBankruptcy } from "./bankruptcy";
import type { TimeInfo } from "./time";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const MAX_HISTORY = 40;

export function newTaxState(): TaxState {
  return {
    rev: 2,
    quarter: { outputTax: 0, inputTax: 0 },
    fy: { profit: 0, interimPaid: 0 },
    lossCarry: 0,
    lastYearCorporate: 0,
    monthPayroll: 0,
    lastMonthPayroll: 0,
    monthRoyaltyBase: 0,
    bills: [],
    history: [],
    totalPaid: { consumption: 0, corporate: 0, corporate_interim: 0, property: 0, social: 0, bonus: 0, royalty: 0, site_rent: 0, founding_levy: 0 },
  };
}

// 每日薪資與營運支出的算式在 shared/ledger.ts（畫面要拿來顯示固定成本明細）；這裡照舊匯出給模擬與測試用
export { dailyOverhead, dailyWages };

function note(s: MallState, text: string): void {
  if (s.today.systemNotes.length < 8) s.today.systemNotes.push(text);
}

/** 上個月的地租（依在站天數按比例；沒有位置、自有地、沙盒試用站為 0） */
function siteRentBill(s: MallState): number {
  const st = siteOf(s.site);
  if (!st || s.site?.owned) return 0;
  const days = (s.tick - s.site!.since) / TICKS_PER_DAY;
  if (days < 1) return 0;
  return Math.round(siteMonthlyRent(siteRentScale(s.level), st, dayOfTick(s.tick), s.site?.crowd ?? 0) * Math.min(1, days / 30));
}

function addBill(s: MallState, kind: ObligationKind, label: string, amount: number, dueInTicks: number): Obligation | null {
  const a = Math.round(amount);
  if (a <= 0) return null;
  const b: Obligation = { uid: nextId(s, "tx"), kind, label, amount: a, createdTick: s.tick, dueTick: s.tick + dueInTicks, paid: 0, lateFee: 0 };
  s.tax.bills.push(b);
  return b;
}

/** 稅費、社保、獎金、地租等帳單都是可列的費用：開立時從稅前所得扣掉（合併申報的併給本部） */
function deduct(s: MallState, bill: Obligation): void {
  if (s.consolidated) s.consolidatedProfit = (s.consolidatedProfit ?? 0) - bill.amount;
  else s.tax.fy.profit -= bill.amount;
}

const DEDUCTIBLE: ObligationKind[] = ["property", "social", "bonus", "royalty"];

/** 修正前的稅額（事業稅沒含特別法人事業稅）反推當年課稅所得 */
function oldTaxableIncome(total: number): number {
  const old = (i: number) => {
    const c = corporateTax(i);
    return c.total - (c.business * SPECIAL_BUSINESS_RATE) / (1 + SPECIAL_BUSINESS_RATE);
  };
  if (total <= old(0) + 1) return 0;
  let lo = 0;
  let hi = 1e13;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (old(mid) < total) lo = mid;
    else hi = mid;
  }
  return Math.round(hi);
}

/**
 * 2026-12-05 稅務修正：舊存檔只做一次。未繳的決算帳單依「該年度可列費用＋新事業稅」重算；
 * 其他未繳的稅費、社保、獎金帳單補列為本年度費用。
 */
export function reviseOpenBills(s: MallState): void {
  const t = s.tax;
  if (t.rev) return;
  t.rev = 2;
  const corp = t.bills.find((b) => b.kind === "corporate");
  const open = t.bills.filter((b) => DEDUCTIBLE.includes(b.kind));
  for (const b of open) if (!corp || b.createdTick > corp.createdTick) deduct(s, b);
  if (!corp) return;
  const from = corp.createdTick - 365 * TICKS_PER_DAY;
  const inYear = (tick: number) => tick > from && tick <= corp.createdTick;
  const spent =
    t.history.filter((h) => DEDUCTIBLE.includes(h.kind) && inYear(h.tick)).reduce((a, h) => a + h.amount, 0) +
    open.filter((b) => inYear(b.createdTick)).reduce((a, b) => a + b.amount, 0);
  const oldTotal = t.lastYearCorporate;
  const income = oldTaxableIncome(oldTotal);
  const ct = corporateTax(Math.max(0, income - spent));
  t.lossCarry += Math.max(0, spent - income);
  const interim = Math.max(0, oldTotal - corp.amount);
  const next = Math.max(corp.paid, ct.total - interim, 0);
  if (next !== corp.amount) addLog(s, "info", `🏛 稅務計算修正：${corp.label} ${money(corp.amount)} → ${money(next)}。`);
  corp.amount = next;
  t.lastYearCorporate = ct.total;
}

/** 每日結算：累積稅前損益，並依日曆產生帳單、處理到期的扣款。closed 是剛結束的那一天。 */
export function taxDaily(s: MallState, time: TimeInfo, closed: DayStats): void {
  const t = s.tax;
  reviseOpenBills(s);
  // 集團本部上面的店面只是過半商場的合計（給事業讀），薪資、固定資產稅、地租都由商場自己付
  const wages = s.hq ? 0 : dailyWages(s);
  const pretax = closed.revenue + closed.rentIncome - closed.outTax - (closed.purchases - closed.inTax) - (closed.fixed - closed.fixedCredit) - closed.repairs + (closed.invest ?? 0) - (closed.investExempt ?? 0);
  if (s.consolidated) s.consolidatedProfit = (s.consolidatedProfit ?? 0) + pretax;
  else t.fy.profit += pretax;
  t.quarter.outputTax += closed.outTax;
  t.quarter.inputTax += closed.inTax + closed.fixedCredit;
  t.monthPayroll += wages;

  const tw = isTaiwanSite(s.site) && !s.hq;
  if (tw) {
    // 帳上累積的是日本式消費稅額，換成台灣營業稅 5%
    t.quarter.outputTax -= closed.outTax * (1 - TW_VAT_SCALE);
    t.quarter.inputTax -= (closed.inTax + closed.fixedCredit) * (1 - TW_VAT_SCALE);
  }

  const first = time.date.endsWith("-01");
  if (first) {
    const m = time.month;
    const socialRate = tw ? TW_TAX.social : EMPLOYER_SOCIAL_RATE;
    // 商場地租（階段 7.5d）：開立上個月的地租；視為費用，可抵所得
    const rent = s.hq ? 0 : siteRentBill(s);
    if (rent > 0) {
      const b = addBill(s, "site_rent", `${prevMonthLabel(m)}商場地租`, rent, 10 * TICKS_PER_DAY);
      if (b) {
        deduct(s, b);
        note(s, `📍 ${b.label} ${money(b.amount)} 已開立`);
      }
    }
    // 社會保險：上個月薪資的雇主負擔，月底前繳
    t.lastMonthPayroll = t.monthPayroll;
    const social = addBill(s, "social", `${prevMonthLabel(m)}社會保險`, t.monthPayroll * socialRate, 25 * TICKS_PER_DAY);
    t.monthPayroll = 0;
    if (social) deduct(s, social);
    if (social) note(s, `🧑‍💼 ${social.label}帳單 ${money(social.amount)} 已開立`);
    // 著作權使用費
    const royalty = addBill(s, "royalty", `${prevMonthLabel(m)}著作權使用費`, t.monthRoyaltyBase * ROYALTY_RATE, 25 * TICKS_PER_DAY);
    if (royalty) deduct(s, royalty);
    t.monthRoyaltyBase = 0;
    // 固定資產稅（6、9、12、2 月，各四分之一）
    if (tw && (m === 5 || m === 11)) {
      const rate = m === 5 ? TW_TAX.houseRate : TW_TAX.landRate;
      const p = addBill(s, "property", m === 5 ? "房屋稅" : "地價稅", assessedValue(s) * TW_TAX.assessedRatio * rate, 30 * TICKS_PER_DAY);
      if (p) deduct(s, p);
      if (p) note(s, `🏢 ${p.label} ${money(p.amount)}`);
    }
    if (tw && m === 1) {
      const b = addBill(s, "bonus", "年終獎金", t.lastMonthPayroll * TW_TAX.yearEndMonths * (1 + socialRate), 7 * TICKS_PER_DAY);
      if (b) deduct(s, b);
      if (b) note(s, `🎁 ${b.label} ${money(b.amount)} 將於本週發放`);
    }
    if (!tw && !s.hq && (PROPERTY_MONTHS as readonly number[]).includes(m)) {
      const p = addBill(s, "property", `${m} 月固定資產稅・都市計畫稅（第 ${PROPERTY_MONTHS.indexOf(m as never) + 1} 期）`, (assessedValue(s) * PROPERTY_TAX_RATE) / 4, 28 * TICKS_PER_DAY);
      if (p) deduct(s, p);
      if (p) note(s, `🏢 ${p.label} ${money(p.amount)}`);
    }
    // 夏冬獎金（以上個月薪資為基準，含社會保險負擔）
    if (!tw && (BONUS_MONTHS as readonly number[]).includes(m)) {
      const b = addBill(s, "bonus", `${m === 6 ? "夏季" : "冬季"}獎金`, t.lastMonthPayroll * BONUS_FACTOR * (1 + EMPLOYER_SOCIAL_RATE), 7 * TICKS_PER_DAY);
      if (b) deduct(s, b);
      if (b) note(s, `🎁 ${b.label} ${money(b.amount)} 將於本週發放`);
    }
    // 消費稅：每季（1、4、7、10 月）結算上一季，下個月底前繳；進項大於銷項就是還付
    if ((tw ? [1, 3, 5, 7, 9, 11] : [1, 4, 7, 10]).includes(m)) {
      const due = t.quarter.outputTax - t.quarter.inputTax;
      t.quarter = { outputTax: 0, inputTax: 0 };
      if (due > 0) {
        const c = addBill(s, "consumption", tw ? `${prevMonthLabel(m)}為止兩個月營業稅` : `${prevQuarterLabel(m)}消費稅`, due, 30 * TICKS_PER_DAY);
        if (c) note(s, `🧾 ${c.label} ${money(c.amount)}（銷項 − 進項）`);
      } else if (due < 0) {
        s.funds += -due;
        record(s, "consumption", `${prevQuarterLabel(m)}消費稅（還付）`, due, false);
        note(s, `🧾 ${prevQuarterLabel(m)}消費稅進項大於銷項，退稅 ${money(-due)}`);
      }
    }
    // 法人稅等：4 月結算上一個會計年度（可用累積虧損抵），5 月底前繳
    if (m === (tw ? 5 : 4)) {
      const income = t.fy.profit;
      let taxable = Math.max(0, income);
      if (income <= 0) t.lossCarry += -income;
      else {
        const use = Math.min(t.lossCarry, income * LOSS_CARRY_LIMIT);
        taxable = income - use;
        t.lossCarry -= use;
      }
      const total = tw ? taiwanCorporateTax(taxable) : corporateTax(taxable).total;
      t.lastYearCorporate = total;
      const c = addBill(s, "corporate", `${time.date.slice(0, 4)} ${tw ? "年營利事業所得稅（結算）" : "年度法人稅等（決算）"}`, total - t.fy.interimPaid, (tw ? 27 : 58) * TICKS_PER_DAY);
      t.fy = { profit: 0, interimPaid: 0 };
      addLog(s, "info", `🏛 年度決算：所得 ${money(income)}，${tw ? "營所稅" : "法人稅等"} ${money(total)}（實質稅率 ${income > 0 ? Math.round((total / income) * 100) : 0}%）。`);
      if (c) note(s, `🏛 ${c.label} ${money(c.amount)}，5 月底前繳納`);
    }
    // 中間申報（10 月）：預繳上一年稅額的一半
    if (m === (tw ? 9 : 10) && t.lastYearCorporate > 0) {
      const half = t.lastYearCorporate / 2;
      const c = addBill(s, "corporate_interim", tw ? "營所稅（暫繳）" : "法人稅等（中間申報）", half, 28 * TICKS_PER_DAY);
      if (c) {
        t.fy.interimPaid += c.amount;
        note(s, `🏛 ${c.label} ${money(c.amount)}`);
      }
    }
  }
  settleBills(s);
}

function prevMonthLabel(m: number): string {
  return `${m === 1 ? 12 : m - 1} 月份`;
}
function prevQuarterLabel(m: number): string {
  return { 1: "10–12 月", 4: "1–3 月", 7: "4–6 月", 10: "7–9 月" }[m] ?? "上一季";
}

function record(s: MallState, kind: ObligationKind, label: string, amount: number, late: boolean): void {
  s.tax.history.unshift({ tick: s.tick, kind, label, amount: Math.round(amount), late });
  if (s.tax.history.length > MAX_HISTORY) s.tax.history.length = MAX_HISTORY;
  if (amount > 0 && kind !== "site_rent" && kind !== "founding_levy") s.tax.totalPaid[kind] = (s.tax.totalPaid[kind] ?? 0) + amount; // 地租不是稅，不算進納稅成就
  // 國庫：稅款才算（地租、社會保險、獎金、著作權使用費不是付給政府的稅）
  if (amount > 0 && (kind === "consumption" || kind === "corporate" || kind === "corporate_interim" || kind === "property")) s.govTax = (s.govTax ?? 0) + amount;
}

/** 到期的帳單自動扣款；錢不夠就先繳一部分，餘額每天加收延滯稅，並拉低合規分數 */
export function settleBills(s: MallState): void {
  const t = s.tax;
  let overdue = false;
  for (const b of t.bills.slice().sort((x, y) => x.dueTick - y.dueTick)) {
    if (b.dueTick > s.tick) continue;
    // 追徵規費（特案）：到期全額扣，不夠就扣成負數並直接進清算
    if (b.kind === "founding_levy") {
      const owe = billOutstanding(b);
      s.funds -= owe;
      record(s, b.kind, b.label, owe, false);
      note(s, `${OBLIGATION_NAMES[b.kind].icon} 強制扣繳：${b.label} ${money(owe)}`);
      t.bills = t.bills.filter((x) => x.uid !== b.uid);
      if (s.funds < 0) forceBankruptcy(s);
      continue;
    }
    if (b.dueTick + TICKS_PER_DAY <= s.tick && billOutstanding(b) > 0) b.lateFee += Math.round((b.amount - b.paid) * LATE_FEE_PER_DAY);
    const owe = billOutstanding(b);
    const pay = Math.min(owe, Math.max(0, Math.floor(s.funds)));
    if (pay > 0) {
      s.funds -= pay;
      b.paid += pay;
    }
    if (billOutstanding(b) <= 0) {
      const late = s.tick > b.dueTick + TICKS_PER_DAY;
      record(s, b.kind, b.label, b.paid, late);
      note(s, `${OBLIGATION_NAMES[b.kind].icon} 已繳納：${b.label} ${money(b.paid)}${late ? "（含延滯稅）" : ""}`);
      t.bills = t.bills.filter((x) => x.uid !== b.uid);
    } else {
      overdue = true;
      (s.taxRec ??= { since: dayOfTick(s.tick) }).late = dayOfTick(s.tick);
      if (b.lateFee === 0 || pay > 0 || s.tick - b.dueTick < TICKS_PER_DAY) {
        addLog(s, "warn", `${OBLIGATION_NAMES[b.kind].icon} 資金不足！「${b.label}」還差 ${money(billOutstanding(b))}，逾期每天加收延滯稅。`);
      }
    }
  }
  if (overdue) s.inspections.compliance = Math.max(0, s.inspections.compliance - 1.5);
}

/** 玩家手動提前繳清一張帳單（含已累積的延滯稅）；資金不足就不動，避免半繳又把帳弄亂 */
export function payBillNow(s: MallState, uid: string): { ok: true } | { ok: false; error: string } {
  reviseOpenBills(s);
  const b = s.tax.bills.find((x) => x.uid === uid);
  if (!b) return { ok: false, error: "找不到這張帳單（可能已經繳過了）" };
  const owe = billOutstanding(b);
  if (owe <= 0) return { ok: false, error: "這張帳單已經繳清" };
  if (Math.floor(s.funds) < owe) return { ok: false, error: `資金不足：要 ${money(owe)}，帳上只有 ${money(Math.max(0, Math.floor(s.funds)))}` };
  s.funds -= owe;
  b.paid += owe;
  record(s, b.kind, b.label, b.paid, s.tick > b.dueTick + TICKS_PER_DAY);
  note(s, `${OBLIGATION_NAMES[b.kind].icon} 已提前繳納：${b.label} ${money(b.paid)}`);
  s.tax.bills = s.tax.bills.filter((x) => x.uid !== b.uid);
  return { ok: true };
}

/** 已經辦理但還沒繳的稅，加上預估 30 天內到期的金額（給介面提醒「現金夠不夠」用） */
export function upcomingCash(s: MallState, ticks = 30 * TICKS_PER_DAY): number {
  return s.tax.bills.filter((b) => b.dueTick <= s.tick + ticks).reduce((a, b) => a + billOutstanding(b), 0);
}

/** 目前會計年度到今天的稅額預估（給稅務畫面） */
export function corporateEstimate(s: MallState) {
  const income = Math.max(0, s.tax.fy.profit - s.tax.lossCarry * LOSS_CARRY_LIMIT);
  return corporateTax(income);
}

export const STANDARD_RATE = CONSUMPTION_STANDARD;
export { taxPortion };
