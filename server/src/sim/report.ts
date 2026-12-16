import { CATEGORY_BY_ID, CURRENCY, FACILITY_BY_KIND, PERSONA_IDS, categoryHasStock, conditionOf, dayLedger, fixedCostBreakdown, isBookable, isLeased, shopLedger, summarizeWeatherDay, weatherReportNote, type DailyReport, type MallState, type PersonaId, type ReportLine, type ReportPl, type ReportWhy, type ShopLedger } from "@coidle/shared";
import { flavor, type FlavorMood } from "./flavor";
import { hash32 } from "./rng";

const fmt = (n: number) => `${CURRENCY}${Math.round(n).toLocaleString("en-US")}`;

/** 從風味內容池挑一則符合今天氣氛的小快訊（沒有內容池就不加） */
function pickBlurb(s: MallState, profit: number, complaints: number, events: number): string | null {
  const h = hash32(s.seed ^ 0x51ab, s.tick);
  const mood: FlavorMood = profit < 0 || complaints >= 3 ? "bad" : profit > 0 && h % 3 === 0 ? "good" : h % 2 === 0 ? "season" : "neutral";
  const pool = flavor().news(events > 0 && mood === "neutral" ? "season" : mood);
  return pool.length > 0 ? (pool[(h >>> 4) % pool.length] ?? null) : null;
}

/** 把「剛結束的這一天」結算成日報。呼叫時 s.today 仍是該日資料。 */
export function buildReport(s: MallState): DailyReport {
  const d = s.today;
  const facilities = (s.facilities ?? [])
    .filter((f) => f.units > 0 && FACILITY_BY_KIND[f.kind])
    .map((f) => {
      const t = f.today?.day === d.day ? f.today : undefined;
      const op = f.ops?.operator;
      return {
        kind: f.kind,
        name: FACILITY_BY_KIND[f.kind]!.name,
        leased: isLeased(f),
        revenue: Math.round(op ? (t?.income ?? 0) + op.rent : (t?.revenue ?? 0)),
        cost: Math.round(t?.cost ?? 0),
        visitors: Math.round(t?.viewers ?? 0),
        turned: Math.round(t?.turned ?? 0),
        ...(t?.personas ? { personas: Object.fromEntries(Object.entries(t.personas).map(([k, v]) => [k, Math.round(v)])) } : {}),
      };
    });
  // 設施營運商的日租金在日報之後才入帳（facilityDaily），這裡一併算進今天
  const rentIncome = d.rentIncome + (s.facilities ?? []).reduce((a, f) => a + (f.units > 0 ? (f.ops?.operator?.rent ?? 0) : 0), 0);
  const profit = d.revenue + rentIncome - d.purchases - d.fixed - d.repairs + (d.invest ?? 0);
  const avgSat = Object.fromEntries(
    PERSONA_IDS.map((p) => [p, d.satN[p] > 0 ? d.satSum[p] / d.satN[p] : null]),
  ) as Record<PersonaId, number | null>;

  const shops = s.shops.map((sh) => ({
    id: sh.id,
    name: sh.name,
    category: sh.category,
    revenue: sh.day.revenue,
    ...(sh.mode === "lease" ? { leaseIncome: Math.round(sh.day.revenue * sh.commission + sh.rent) } : {}),
    units: sh.day.units,
    stockouts: sh.day.stockouts,
    lost: sh.day.lost,
    level: sh.level,
    price: sh.price,
    refPrice: CATEGORY_BY_ID[sh.category]?.refPrice,
    priceWalks: sh.day.priceWalks ?? 0,
  }));

  // ───── 損益拆項與原因：讓玩家知道錢從哪來、花去哪、為什麼賺或賠 ─────
  const ledgers = s.shops.map((sh) => shopLedger(s, sh, 1));
  for (const sh of shops) {
    const lg = ledgers.find((x) => x.id === sh.id);
    if (!lg) continue;
    Object.assign(sh, { cost: Math.round(lg.cost), wage: Math.round(lg.wage), net: Math.round(lg.net) });
    const reason = lg.reasons[0]?.text;
    if (reason && lg.verdict !== "profit") Object.assign(sh, { reason });
  }
  const pl = buildPl(s, d, shops, facilities, rentIncome);
  const why = buildWhy(s, d, shops, ledgers, pl, profit, facilities, rentIncome);

  const notes: string[] = [];
  // 天氣放在最前面：解釋今天客流為什麼特別多或少
  const weather = summarizeWeatherDay(d.wx, d.temp);
  const weatherNote = weather ? weatherReportNote(weather, s.crew?.cleaners === undefined ? s.cleaningLevel : 0) : null;
  if (weatherNote) notes.push(weatherNote);
  // 冠軍店比你實際進帳的錢：出租店算房東收入，不算租戶營業額
  const best = shops.slice().sort((a, b) => (b.leaseIncome ?? b.revenue) - (a.leaseIncome ?? a.revenue))[0];
  if (best && best.revenue > 0) notes.push(`「${best.name}」是今日冠軍店，${best.leaseIncome === undefined ? `賣了 ${fmt(best.revenue)}` : `出租收入 ${fmt(best.leaseIncome)}`}。`);
  for (const sh of shops) {
    if (sh.stockouts >= 3) notes.push(`「${sh.name}」缺貨 ${sh.stockouts} 次，客人只好跑去別家了。`);
    if (sh.lost >= 5) notes.push(`「${sh.name}」忙不過來，${sh.lost} 組客人排不到位子。`);
    if ((sh.priceWalks ?? 0) >= 5) notes.push(`「${sh.name}」標價太高，${sh.priceWalks} 組客人看了價格就走。`);
  }
  for (const x of facilities) {
    const f = s.facilities!.find((v) => v.kind === x.kind)!;
    if (x.turned >= 20) notes.push(`「${x.name}」客滿，約 ${x.turned} 人沒擠進來。`);
    if (!x.leased && isBookable(f.kind) && x.visitors === 0) notes.push(`「${x.name}」今天沒有任何預約。`);
    if (!x.leased && x.kind !== "parking" && conditionOf(f) < 50) notes.push(`「${x.name}」設備老舊，營收在打折，該維護了。`);
  }
  for (const sh of s.shops) {
    if (sh.mode === "direct" && sh.freshness < 50) notes.push(`「${sh.name}」有點老氣了，客人覺得沒新鮮感，可以辦場新鮮活動。`);
  }
  const dl = s.localRep - d.startIndex.localRep;
  const dt = s.touristHeat - d.startIndex.touristHeat;
  if (Math.abs(dl) >= 1) notes.push(`在地口碑 ${dl > 0 ? "上升" : "下滑"} ${Math.abs(dl).toFixed(1)}。`);
  if (Math.abs(dt) >= 1) notes.push(`觀光熱度 ${dt > 0 ? "上升" : "下滑"} ${Math.abs(dt).toFixed(1)}。`);
  if (s.cleanliness < 40) notes.push("館內越來越髒了，客人開始皺眉頭。");
  if (s.equipment < 40) notes.push("設備老舊，再不維護恐怕會出狀況。");
  if (s.funds < 0) notes.push("帳上資金為負，自動補貨只剩供應商賒帳的額度，快想辦法周轉！可以到「財務 → 融資與保險」看能向哪家金融機構借款。");
  if (s.finance?.restructure) notes.push("🏦 重整中：擴建與大額支出凍結，貸款還清後解除。");
  if ((d.invest ?? 0) !== 0) notes.push(`📈 今天的投資損益 ${(d.invest ?? 0) >= 0 ? "+" : "−"}${fmt(Math.abs(d.invest ?? 0))}（賣股損益與配息，年度決算時併入所得課稅）。`);
  if ((d.interestCost ?? 0) > 0) notes.push(`🏦 今天付了貸款利息 ${fmt(d.interestCost ?? 0)}。`);
  if ((d.reitRent ?? 0) > 0) notes.push(`🏢 今天付了 REIT 租金 ${fmt(d.reitRent ?? 0)}（售後租回的店面）。`);
  for (const n of d.systemNotes.slice(0, 4)) notes.push(n);
  const blurb = pickBlurb(s, profit, d.complaints, d.events.length);
  if (blurb) notes.push(`📰 ${blurb}`);
  if (d.regularVisits > 0) notes.push(`常客造訪 ${d.regularVisits} 次。`);
  for (const n of d.regularNotes.slice(0, 3)) notes.push(n);
  if (d.complaints > 0) notes.push(`收到 ${d.complaints} 則客訴。`);
  if ((d.legalCost ?? 0) > 0) notes.push(`⚖️ 法律糾紛支出 ${fmt(d.legalCost ?? 0)}（和解金、判決金、律師費，已扣掉保險給付）。`);
  if (s.patrol) {
    const known = s.patrol.issues.filter((i) => i.status !== "hidden");
    const worst = known.slice().sort((a, b) => b.severity - a.severity)[0];
    if (known.length > 0) notes.push(`🚶 已知還沒處理的問題 ${known.length} 件${worst && worst.severity >= 4 ? "，其中有嚴重的，再不處理就要出事了" : ""}。`);
  }
  if (s.members && s.members.count > 0) {
    const m = s.members;
    notes.push(`🪪 會員 ${m.count.toLocaleString("en-US")} 人，今天發出點數 ${fmt(s.today.memberIssued ?? 0)}、兌換 ${fmt(s.today.memberCost ?? 0)}（未使用點數累計 ${fmt(m.points)}）${m.link ? `，集團共用會員（友店加成 ${m.link.pool.toLocaleString("en-US")} 人）` : ""}。`);
  }
  for (const c of s.legal?.cases ?? []) notes.push(`⚖️ 「${c.shopName}」的糾紛還在處理中，記得在期限內回應。`);
  if (d.reviews > 0) notes.push(`網路上多了 ${d.reviews} 則評價，平均 ${(d.starsSum / d.reviews).toFixed(1)} 顆星。`);
  if (d.events.length > 0) notes.push(`今日事件：${d.events.join("、")}。`);

  let headline: string;
  if (d.groups === 0) headline = "整天沒客人上門，營業時間是不是設錯啦？";
  else if (profit > 0) headline = `進帳 ${fmt(profit)}，ぼちぼち賺到了！`;
  else headline = `今天虧了 ${fmt(-profit)}……明天再加油啦。`;

  return {
    day: d.day,
    date: new Date(d.day * 86_400_000).toISOString().slice(0, 10),
    revenue: d.revenue,
    rentIncome,
    purchases: d.purchases,
    fixed: d.fixed,
    repairs: d.repairs,
    profit,
    ...(d.invest ? { invest: d.invest } : {}),
    stockBought: d.stockBought ?? 0,
    stockCost: d.stockCost ?? 0,
    groups: d.groups,
    units: d.units,
    walkouts: d.walkouts,
    priceWalks: d.priceWalks ?? 0,
    avgSat,
    shops,
    pl,
    why,
    ...(facilities.length ? { facilities } : {}),
    localRep: { start: d.startIndex.localRep, end: s.localRep },
    touristHeat: { start: d.startIndex.touristHeat, end: s.touristHeat },
    events: d.events.slice(),
    headline,
    notes,
    guest: { complaints: d.complaints, reviews: d.reviews, avgStars: d.reviews > 0 ? d.starsSum / d.reviews : null },
    weather,
    groupsByPersona: { ...d.groupsByPersona },
  };
}

// ───────── 損益拆項與「為什麼賺／賠」 ─────────
type DayS = MallState["today"];
type ReportShops = DailyReport["shops"];
type ReportFacilities = NonNullable<DailyReport["facilities"]>;

const line = (label: string, amount: number, hint?: string): ReportLine => ({ label, amount: Math.round(amount), ...(hint ? { hint } : {}) });
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
const keep = (xs: ReportLine[]) => xs.filter((x) => Math.abs(x.amount) >= 1);

function buildPl(s: MallState, d: DayS, shops: ReportShops, facilities: ReportFacilities, rentIncome: number): ReportPl {
  const led = dayLedger({ revenue: d.revenue, rentIncome, purchases: d.purchases, fixed: d.fixed, repairs: d.repairs, stockBought: d.stockBought, stockCost: d.stockCost, fixedClosed: d.fixedClosed });

  // 收入：哪裡賺來的
  const directRev = sum(shops.filter((x) => x.leaseIncome === undefined), (x) => x.revenue);
  const facRev = sum(facilities.filter((f) => !f.leased), (f) => f.revenue);
  const revenueParts = keep([
    line("直營店鋪", directRev),
    line("自營設施", facRev),
    line("其他（連鎖分店、事業、常客小費、貿易…）", Math.max(0, d.revenue - directRev - facRev)),
  ]);
  const leaseRent = sum(shops, (x) => x.leaseIncome ?? 0);
  const rentParts = keep([line("出租店鋪（抽成＋日租）", leaseRent), line("其他租金與清算款", Math.max(0, rentIncome - leaseRent))]);

  // 變動支出（扣掉進貨）：服務耗材、設施變動成本、其餘
  const stockBought = led.stockBought;
  const serviceCost = sum(s.shops.filter((sh) => sh.mode !== "lease" && !categoryHasStock(CATEGORY_BY_ID[sh.category]!)), (sh) => sh.day.cost ?? 0);
  const facCost = sum(facilities, (f) => f.cost);
  const otherRest = Math.max(0, led.otherCosts - serviceCost - facCost);
  const otherParts = keep([
    line("服務耗材（沒有庫存的業態，賣一份扣一份）", Math.min(serviceCost, led.otherCosts)),
    line("設施變動成本", Math.min(facCost, Math.max(0, led.otherCosts - serviceCost))),
    line("活動、研發、新鮮活動等其他", otherRest),
  ]);

  // 固定成本：水電、清潔維護、薪資、專屬座位，其餘（雨天加派、設施、保險、總部…）
  const fc = fixedCostBreakdown({ ...s, regulars: s.regulars ?? [] } as never);
  let parts = [
    { label: "員工薪資（直營店店員，整天均攤）", v: fc.wages },
    { label: "水電", v: fc.utilities },
    { label: "清潔與維護團隊", v: fc.upkeep },
    { label: "常客專屬座位維持費", v: fc.reserved },
  ];
  const base = sum(parts, (x) => x.v);
  const rest = d.fixed - base;
  if (rest < 0 && base > 0) parts = parts.map((x) => ({ ...x, v: (x.v * d.fixed) / base })); // 營業時間等有變動：照比例縮到實際總額
  const fixedParts = keep([...parts.map((x) => line(x.label, x.v)), line("其他固定（雨天加派清潔、設施、保險、總部地租、事業…）", Math.max(0, rest))]);

  // 維修與罰款：利息、法務、REIT、會員兌點、保險給付、其餘
  const interest = d.interestCost ?? 0;
  const legal = d.legalCost ?? 0;
  const reit = d.reitRent ?? 0;
  const member = d.memberCost ?? 0;
  const claim = d.insuranceClaim ?? 0;
  const repairRest = d.repairs - interest - legal - reit - member + claim;
  const repairParts = keep([
    line("貸款利息", interest),
    line("法律糾紛（和解、判決、律師費）", legal),
    line("REIT 租金（售後租回）", reit),
    line("會員點數兌換", member),
    line("保險理賠（抵減）", -claim),
    line("設備維修、故障、罰款、擴建等", repairRest),
  ]);

  // 毛利率與損益兩平點
  const grossCost = led.stockCost + serviceCost;
  const gross = d.revenue > 0 ? (d.revenue - grossCost) / d.revenue : undefined;
  const fixedLoad = d.fixed + d.repairs + (led.otherCosts - serviceCost > 0 ? led.otherCosts - serviceCost : 0) - rentIncome;
  const breakEven = gross !== undefined && gross > 0.02 ? Math.max(0, fixedLoad) / gross : undefined;

  return {
    revenueParts,
    rentParts,
    stockCost: led.stockCost,
    stockBought,
    otherParts,
    fixedParts,
    fixedClosed: led.fixedClosed,
    repairParts,
    operating: led.operating,
    ...(gross !== undefined ? { grossMargin: gross } : {}),
    ...(breakEven !== undefined ? { breakEven: Math.round(breakEven) } : {}),
  };
}

function buildWhy(s: MallState, d: DayS, shops: ReportShops, ledgers: ShopLedger[], pl: ReportPl, profit: number, facilities: ReportFacilities, rentIncome: number): ReportWhy[] {
  const out: ReportWhy[] = [];
  const op = pl.operating;
  const add = (tone: ReportWhy["tone"], text: string) => out.push({ tone, text });
  const income = d.revenue + rentIncome;
  const prev = s.reports[s.reports.length - 1];

  // 1. 結論：賺賠主因
  const costTotal = pl.stockCost + sum(pl.otherParts, (x) => x.amount) + d.fixed + d.repairs;
  if (d.groups === 0) {
    add("bad", "今天一組客人也沒有，營收是零，但薪資、水電照常在走，所以整天都在燒錢。先檢查營業時間、店面有沒有開張。");
  } else if (op >= 0) {
    add("good", `營運賺 ${fmt(op)}：營收 ${fmt(income)}，扣掉賣出成本 ${fmt(pl.stockCost)}、固定成本 ${fmt(d.fixed)}${d.repairs > 0 ? `、維修等 ${fmt(d.repairs)}` : ""} 後還有剩。`);
  } else {
    add("bad", `營運虧 ${fmt(-op)}：營收 ${fmt(income)}，但總支出 ${fmt(costTotal)}，差了 ${fmt(costTotal - income)}。`);
  }

  // 2. 最大的支出項目
  const biggest = [...pl.fixedParts.map((x) => ({ ...x, kind: "固定" })), ...pl.repairParts.filter((x) => x.amount > 0).map((x) => ({ ...x, kind: "維修" })), ...pl.otherParts.map((x) => ({ ...x, kind: "變動" }))].sort((a, b) => b.amount - a.amount)[0];
  if (biggest && costTotal > 0 && biggest.amount / costTotal >= 0.25 && op < 0) add("bad", `最大的一筆支出是「${biggest.label}」${fmt(biggest.amount)}，占總支出 ${Math.round((biggest.amount / costTotal) * 100)}%。`);

  // 3. 打平點：客人夠不夠
  if (pl.breakEven !== undefined && pl.grossMargin !== undefined) {
    const need = pl.breakEven;
    if (d.revenue >= need) add("good", `毛利率約 ${Math.round(pl.grossMargin * 100)}%，今天要賣到 ${fmt(need)} 才打平，實際賣了 ${fmt(d.revenue)}，超過了。`);
    else add("bad", `毛利率約 ${Math.round(pl.grossMargin * 100)}%，今天要賣到 ${fmt(need)} 才打平，實際只賣了 ${fmt(d.revenue)}（差 ${fmt(need - d.revenue)}）：客人不夠多，或單價太低。`);
  }

  // 4. 固定成本在打烊時段也照算
  if (pl.fixedClosed > 0 && d.fixed > 0 && pl.fixedClosed / d.fixed >= 0.3) add("info", `固定成本有 ${Math.round((pl.fixedClosed / d.fixed) * 100)}% 花在打烊時段（水電、薪資整天均攤），營業時間越長越能攤平。`);

  // 5. 漏掉的生意
  const stockouts = sum(shops, (x) => x.stockouts);
  const lost = sum(shops, (x) => x.lost);
  const priceWalks = d.priceWalks ?? 0;
  if (stockouts >= 3) add("bad", `缺貨 ${stockouts} 次，這些客人直接錯過了（看「各店損益」找哪間缺貨）。`);
  if (lost >= 5) add("bad", `${lost} 組客人排不到位子，座位或人手不夠，可以升級店面。`);
  if (priceWalks >= 5) add("bad", `${priceWalks} 組客人嫌標價太貴走掉，價格高過參考價約 1.2 倍客人就不買了。`);
  if (d.walkouts - priceWalks - stockouts - lost >= 10) add("info", `另有 ${d.walkouts - priceWalks - stockouts - lost} 組客人沒買就離開（口碑、新鮮感或店家類型不合）。`);

  // 6. 賠錢與賺錢的店
  const losers = ledgers.filter((x) => x.verdict === "loss").sort((a, b) => a.net - b.net);
  const winners = ledgers.filter((x) => x.verdict === "profit").sort((a, b) => b.net - a.net);
  if (losers.length > 0) {
    const w = losers[0]!;
    add("bad", `${losers.length} 間店賠錢，最慘的是「${w.name}」虧 ${fmt(-w.net)}：${w.reasons[0]?.text ?? "營收蓋不過薪資"}`);
  }
  if (winners.length > 0) {
    const t = winners[0]!;
    add("good", `最賺的是「${t.name}」賺 ${fmt(t.net)}（毛利＝營收扣賣出成本與薪資）。`);
  }
  const bestFac = facilities.filter((f) => !f.leased).sort((a, b) => b.revenue - b.cost - (a.revenue - a.cost))[0];
  if (bestFac && bestFac.revenue - bestFac.cost > 0 && bestFac.revenue > d.revenue * 0.1) add("good", `設施「${bestFac.name}」貢獻 ${fmt(bestFac.revenue)}，扣變動成本後淨賺 ${fmt(bestFac.revenue - bestFac.cost)}。`);

  // 7. 一次性大額
  if (interest(d) > 0 && interest(d) >= d.fixed * 0.1) add("info", `貸款利息 ${fmt(interest(d))} 吃掉不少，早點還款可以省。`);
  if ((d.legalCost ?? 0) > 0) add("bad", `法律糾紛花了 ${fmt(d.legalCost ?? 0)}，是一次性的大筆支出。`);
  if ((d.repairs - (d.interestCost ?? 0) - (d.legalCost ?? 0) - (d.reitRent ?? 0) - (d.memberCost ?? 0)) >= 30_000) add("bad", `設備故障或罰款等維修花了 ${fmt(d.repairs - (d.interestCost ?? 0) - (d.legalCost ?? 0) - (d.reitRent ?? 0) - (d.memberCost ?? 0))}。`);
  if ((d.invest ?? 0) !== 0) add((d.invest ?? 0) > 0 ? "good" : "bad", `投資${(d.invest ?? 0) > 0 ? "賺" : "賠"}了 ${fmt(Math.abs(d.invest ?? 0))}，算在今天的利潤裡，但跟店面經營無關。`);
  if (stockBoughtBig(pl, op, profit)) add("info", `現金損益（${fmt(profit)}）比營運損益（${fmt(op)}）差，是因為今天進了 ${fmt(pl.stockBought)} 的貨，這些變成庫存，不是虧損。`);

  // 8. 跟前一天比
  if (prev && prev.day === d.day - 1 && d.groups > 0) {
    const dg = d.groups - prev.groups;
    const dr = d.revenue - prev.revenue;
    if (prev.groups > 0 && Math.abs(dg) / prev.groups >= 0.15) add(dg > 0 ? "good" : "bad", `客人比昨天${dg > 0 ? "多" : "少"} ${Math.abs(dg)} 組（${dg > 0 ? "+" : "−"}${Math.round((Math.abs(dg) / prev.groups) * 100)}%），營收${dr >= 0 ? "多" : "少"}了 ${fmt(Math.abs(dr))}。`);
    const dp = profit - prev.profit;
    if (Math.abs(dp) >= Math.max(50_000, Math.abs(prev.profit) * 0.3)) add("info", `利潤比昨天${dp > 0 ? "多" : "少"} ${fmt(Math.abs(dp))}（昨天 ${prev.profit >= 0 ? "賺" : "虧"} ${fmt(Math.abs(prev.profit))}）。`);
  }
  return out.slice(0, 10);
}

const interest = (d: DayS) => d.interestCost ?? 0;
const stockBoughtBig = (pl: ReportPl, op: number, profit: number) => pl.stockBought > 0 && Math.abs(profit - op) >= Math.max(30_000, Math.abs(op) * 0.2);
