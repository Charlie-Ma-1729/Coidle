// 經營風格（docs/reality-overhaul-plan.md §15）：經營方針、口碑、各據點的店長與本月重點。
// 同一種事業可以走量、走質、走穩、走險，結果不同。純資料與函式。

export interface StyleFx {
  /** 營收增減（0.06＝+6%） */
  rev: number;
  /** 額外支出占營收的比例（負數＝省錢） */
  cost: number;
  /** 據點狀態的目標值增減 */
  health: number;
  /** 突發事件機率增減（-0.2＝少兩成） */
  events: number;
  /** 口碑每天變化 */
  rep: number;
}
export interface StyleOption extends StyleFx {
  id: string;
  name: string;
  hint: string;
}
export interface StyleAxis {
  id: string;
  name: string;
  options: StyleOption[];
}

const O = (id: string, name: string, hint: string, rev = 0, cost = 0, health = 0, events = 0, rep = 0): StyleOption => ({ id, name, hint, rev, cost, health, events, rep });
const A = (id: string, name: string, ...options: StyleOption[]): StyleAxis => ({ id, name, options });
/** 每個方針的中間選項＝沒設定時的預設 */
const mid = (name: string, hint: string): StyleOption => O("std", name, hint);

export const STYLE_AXES: Record<string, StyleAxis[]> = {
  food: [
    A("pos", "店的定位", O("cheap", "平價快速", "翻桌快、客人多，容易忙中出錯", 0.1, 0.05, -6, 0.25, -0.05), mid("家常定食", "兩邊都不偏"), O("premium", "講究食材", "起步吃力，口碑養起來最賺", -0.04, 0.02, 4, 0, 0.18)),
    A("staff", "人力", O("lean", "精簡班表", "省人事，現場很累", 0, -0.05, -10, 0.2, -0.03), mid("標準班表", "剛好夠用"), O("care", "優待員工", "薪水高、人留得住", 0, 0.05, 10, -0.25, 0.05)),
    A("grow", "開發重心", O("new", "不斷出新品", "話題多、備料亂", 0.07, 0.03, -3, 0.15, 0.02), mid("穩定菜單", "照舊"), O("local", "在地食材合作", "進貨麻煩，地方很挺", -0.01, 0.02, 0, 0.05, 0.14)),
  ],
  pharma: [
    A("pos", "門市走向", O("discount", "折扣量販", "人潮多、毛利薄", 0.11, 0.06, -4, 0.15, -0.04), mid("社區藥妝", "均衡"), O("consult", "藥師諮詢", "人事貴、熟客黏著", -0.02, 0.03, 4, -0.1, 0.18)),
    A("season", "季節備貨", O("bet", "押寶旺季", "流感花粉押對大賺，壓貨風險高", 0.09, 0.04, -3, 0.35, 0), mid("照往年", "穩"), O("thin", "少量多次", "少賣一點，但很少報廢", -0.04, -0.04, 3, -0.2, 0)),
    A("clinic", "診所看診", O("fast", "看多一點", "收入高、病人覺得趕", 0.07, 0, -8, 0.15, -0.08), mid("一般", "照常"), O("careful", "問診仔細", "看得少、名聲好", -0.05, 0, 6, -0.15, 0.16)),
  ],
  logistics: [
    A("price", "接單策略", O("cut", "低價搶單", "量大、車與人吃緊", 0.12, 0.07, -8, 0.25, -0.04), mid("行情價", "均衡"), O("quality", "準時保證", "挑客戶，賠償少", -0.03, 0, 6, -0.2, 0.15)),
    A("fleet", "車輛保養", O("run", "能跑就跑", "省錢、容易拋錨", 0.02, -0.05, -10, 0.35, -0.02), mid("定期保養", "照規定"), O("new", "提早汰舊", "花錢買安心", 0, 0.06, 10, -0.35, 0.05)),
    A("driver", "司機待遇", O("piece", "按件計酬", "衝量快、流動高", 0.08, 0, -7, 0.2, -0.05), mid("月薪制", "穩"), O("rest", "嚴守休息", "運能少一點", -0.05, 0.02, 9, -0.3, 0.1)),
  ],
  finance: [
    A("credit", "授信態度", O("loose", "積極放款", "利息多、倒帳風險高", 0.14, 0.05, -5, 0.4, -0.05), mid("一般審查", "均衡"), O("tight", "保守審查", "賺得少、很少出事", -0.07, -0.02, 6, -0.35, 0.08)),
    A("sell", "分行業績", O("quota", "嚴格業績", "手續費多，客訴也多", 0.09, 0, -8, 0.25, -0.12), mid("合理目標", "照常"), O("advise", "顧問式服務", "慢熱但客戶不走", -0.04, 0.02, 3, -0.1, 0.18)),
    A("channel", "通路", O("app", "以網路為主", "省分行成本、系統要顧", 0.02, -0.04, -2, 0.1, -0.02), mid("實體與網路", "兩邊都做"), O("local", "深耕地方", "地方企業信任", 0, 0.03, 3, -0.05, 0.14)),
  ],
  ads: [
    A("client", "客戶取向", O("any", "有錢就接", "版位滿、街上很吵", 0.12, 0, -5, 0.2, -0.14), mid("一般審稿", "照常"), O("pick", "只接好品牌", "空檔多、媒體形象好", -0.08, -0.01, 4, -0.15, 0.2)),
    A("creative", "製作", O("cheap", "套版製作", "快又省", 0.02, -0.04, -2, 0.05, -0.04), mid("外包製作", "照行情"), O("art", "自家創意", "成本高、常被討論", 0.04, 0.05, 2, 0, 0.14)),
    A("maint", "面板維護", O("fix", "壞了再修", "省錢", 0, -0.04, -10, 0.35, -0.03), mid("定期巡檢", "照常"), O("watch", "全天監控", "幾乎不故障", 0, 0.05, 9, -0.35, 0.04)),
  ],
  tech: [
    A("growth", "成長策略", O("burn", "燒錢搶市占", "衝很快、很燒", 0.16, 0.12, -5, 0.2, 0.02), mid("穩健擴張", "均衡"), O("profit", "先求獲利", "成長慢、不亂花", -0.05, -0.07, 2, -0.1, 0)),
    A("data", "資料運用", O("push", "精準推播", "轉換高，使用者反感", 0.09, 0, -3, 0.15, -0.14), mid("一般行銷", "照常"), O("privacy", "重視隱私", "少賺，信任高", -0.04, 0.01, 2, -0.1, 0.18)),
    A("ops", "系統維運", O("ship", "快速上線", "功能多、常當機", 0.05, -0.02, -9, 0.4, -0.04), mid("排程更新", "照常"), O("stable", "穩定優先", "備援花錢", -0.02, 0.04, 10, -0.4, 0.07)),
  ],
  rail: [
    A("service", "運行方針", O("express", "快車優先", "長途客喜歡，小站抱怨", 0.08, 0.02, -3, 0.1, -0.05), mid("快慢並行", "均衡"), O("local", "各站密班", "沿線居民很挺，成本高", -0.01, 0.04, 2, 0, 0.18)),
    A("safety", "安全投資", O("min", "法規最低", "省錢、故障多", 0, -0.06, -10, 0.4, -0.06), mid("照計畫汰換", "照常"), O("max", "月台門與更新", "很花錢、很少出事", 0, 0.07, 10, -0.4, 0.12)),
    A("biz", "沿線經營", O("ride", "衝乘客", "觀光列車、企劃車票", 0.08, 0.04, -3, 0.15, 0.03), mid("一般營運", "照常"), O("save", "精實經營", "撙節支出，服務陽春", -0.04, -0.07, -4, 0.05, -0.08)),
  ],
  estate: [
    A("rent", "租金方針", O("high", "開高租金", "收得多、空得久", 0.1, 0, -5, 0.15, -0.08), mid("行情租金", "均衡"), O("full", "求滿租", "便宜一點、住很滿", -0.04, -0.02, 6, -0.1, 0.12)),
    A("care", "物業管理", O("out", "外包最低價", "省管理費", 0, -0.05, -10, 0.3, -0.06), mid("一般管理", "照常"), O("own", "自家管理員", "住戶黏著", 0.01, 0.05, 10, -0.3, 0.12)),
    A("tenant", "招租對象", O("any", "來者不拒", "很快租掉，糾紛多", 0.06, 0, -6, 0.3, -0.08), mid("一般審核", "照常"), O("strict", "嚴選房客", "空窗長、省事", -0.04, 0, 5, -0.3, 0.08)),
  ],
  hotel: [
    A("pos", "旅館性格", O("value", "平價多房", "住房率高、人手緊", 0.1, 0.05, -7, 0.2, -0.05), mid("溫泉旅館", "均衡"), O("retreat", "大人的隱居宿", "客單高、口碑慢慢養", -0.03, 0.03, 5, -0.1, 0.2)),
    A("guest", "主要客群", O("group", "團體客", "量穩、單價低、設備耗損", 0.08, 0, -7, 0.1, -0.06), mid("散客與家庭", "照常"), O("inbound", "海外旅客", "淡季也有人，溝通事故多", 0.07, 0.02, -2, 0.25, 0.04)),
    A("maint", "館內維護", O("patch", "修修補補", "省錢", 0, -0.05, -10, 0.35, -0.08), mid("年度保養", "照常"), O("renew", "持續翻新", "花大錢、評價好", 0.02, 0.07, 9, -0.3, 0.14)),
  ],
  energy: [
    A("sell", "賣電風格", O("spot", "追市價", "旺季賺、波動大", 0.09, 0.02, -2, 0.3, 0), mid("混合", "均衡"), O("fixed", "鎖長約", "少賺但穩", -0.04, -0.02, 2, -0.2, 0.04)),
    A("local", "地方關係", O("min", "照法規就好", "省回饋金", 0, -0.04, -4, 0.3, -0.12), mid("定期說明", "照常"), O("share", "收益回饋地方", "居民支持", 0, 0.05, 3, -0.3, 0.18)),
    A("om", "維運", O("run", "不停機", "發得多、壞得快", 0.07, 0, -10, 0.3, -0.02), mid("定檢", "照常"), O("predict", "預知保養", "投資監測系統", -0.01, 0.04, 10, -0.35, 0.04)),
  ],
  staffing: [
    A("market", "市場定位", O("mass", "大量派工", "量大利薄、流動高", 0.11, 0.05, -7, 0.25, -0.08), mid("綜合派遣", "均衡"), O("pro", "專業人才", "案子少、單價高", -0.02, 0, 4, -0.15, 0.15)),
    A("train", "研修投資", O("none", "即戰力就派", "省錢、客訴多", 0.03, -0.04, -8, 0.3, -0.08), mid("基本研修", "照常"), O("deep", "扎實培訓", "花錢養人", 0.02, 0.06, 8, -0.25, 0.15)),
    A("worker", "對派遣員", O("flex", "短約彈性", "淡季好收手", 0, -0.03, -6, 0.15, -0.08), mid("一般約", "照常"), O("perm", "轉正與福利", "人留得住", 0, 0.05, 9, -0.25, 0.14)),
  ],
};

export interface ManagerType {
  id: string;
  name: string;
  hint: string;
  fx: Partial<StyleFx>;
  /** 忙季（忙閒係數 ≥1.3）另外加的營收 */
  busyRev?: number;
}
export const MANAGER_TYPES: ManagerType[] = [
  { id: "sharp", name: "手腕型", hint: "營收好，底下人比較累", fx: { rev: 0.06, health: -4 } },
  { id: "careful", name: "細心型", hint: "出狀況少，做事慢一點", fx: { rev: -0.01, health: 6, events: -0.3 } },
  { id: "mentor", name: "帶人型", hint: "現場穩、越待越好", fx: { health: 10 } },
  { id: "frugal", name: "節約型", hint: "省得很兇", fx: { cost: -0.03, health: -4 } },
  { id: "rush", name: "旺季戰將", hint: "忙季特別能衝", fx: { health: -5 }, busyRev: 0.12 },
  { id: "local", name: "人面廣", hint: "街坊都認識，口碑慢慢變好", fx: { rep: 0.1 } },
];
export const MANAGER_BY_ID: Record<string, ManagerType> = Object.fromEntries(MANAGER_TYPES.map((m) => [m.id, m]));
const SURNAMES = ["佐藤", "鈴木", "高橋", "田中", "伊藤", "渡邊", "山本", "中村", "小林", "加藤", "吉田", "山田", "松本", "井上", "木村", "林", "清水", "森", "池田", "橋本"];

export interface Manager {
  type: string;
  name: string;
}
const h = (str: string): number => {
  let x = 2166136261;
  for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 16777619) >>> 0;
  return x;
};
/** 這個據點這個月的三位店長人選（決定性） */
export function managerCands(key: string, loc: string, month: number): Manager[] {
  const out: Manager[] = [];
  for (let i = 0; out.length < 3; i++) {
    const n = h(`${key}|${loc}|${month}|${i}`);
    const type = MANAGER_TYPES[n % MANAGER_TYPES.length]!.id;
    if (out.some((m) => m.type === type)) continue;
    out.push({ type, name: SURNAMES[(n >>> 8) % SURNAMES.length]! });
  }
  return out;
}

export const FOCUS: StyleOption[] = [O("push", "衝業績", "營收多、人很累", 0.07, 0.01, -9, 0.2), mid("穩健經營", "照平常做"), O("train", "培訓新人", "暫時少賺，狀態回升", -0.05, 0.01, 10, -0.15, 0.03)];

export interface StyleState {
  policy?: Record<string, string>;
  /** 方針上次變更日 */
  policyAt?: Record<string, number>;
  rep?: number;
  mgr?: Record<string, Manager>;
  focus?: Record<string, string>;
}
export const STYLE = { repBase: 50, policyCooldown: 30, hireCost: 1.2 } as const;

export const optionOf = (kind: string, axis: string, st: StyleState | undefined): StyleOption | undefined => {
  const a = STYLE_AXES[kind]?.find((x) => x.id === axis);
  return a && (a.options.find((o) => o.id === st?.policy?.[axis]) ?? a.options.find((o) => o.id === "std"));
};
const zero = (): StyleFx => ({ rev: 0, cost: 0, health: 0, events: 0, rep: 0 });
const add = (a: StyleFx, b: Partial<StyleFx> | undefined, w = 1): void => {
  for (const k of Object.keys(a) as (keyof StyleFx)[]) a[k] += (b?.[k] ?? 0) * w;
};

/** 全事業的方針效果 */
export function policyFx(kind: string, st: StyleState | undefined): StyleFx {
  const fx = zero();
  for (const a of STYLE_AXES[kind] ?? []) add(fx, optionOf(kind, a.id, st));
  return fx;
}
/** 單一據點（店長＋本月重點）的效果 */
export function locFx(st: StyleState | undefined, loc: string, busy = 1): StyleFx {
  const fx = zero();
  const m = st?.mgr?.[loc];
  const t = m && MANAGER_BY_ID[m.type];
  if (t) {
    add(fx, t.fx);
    if (busy >= 1.3) fx.rev += t.busyRev ?? 0;
  }
  add(fx, FOCUS.find((o) => o.id === st?.focus?.[loc]));
  return fx;
}
/** 整個事業：方針＋各據點平均 */
export function styleFx(kind: string, st: StyleState | undefined, locs: string[], busy = 1): StyleFx {
  const fx = policyFx(kind, st);
  for (const l of locs) add(fx, locFx(st, l, busy), 1 / locs.length);
  return fx;
}
export const repOf = (st: StyleState | undefined): number => st?.rep ?? STYLE.repBase;
export const repName = (rep: number): string => (rep >= 80 ? "名門" : rep >= 65 ? "有口皆碑" : rep >= 40 ? "普通" : rep >= 25 ? "風評不佳" : "惡名");
/** 方針與口碑合起來對利潤的影響（占營收） */
export const styleRevenue = (fx: StyleFx, rep: number): number => fx.rev - fx.cost + (rep - STYLE.repBase) * 0.003;
