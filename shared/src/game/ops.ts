// 事業的營運層（docs/reality-overhaul-plan.md §12、§13）：據點狀態、年度忙閒、偶爾要裁決的事件。
// 玩家是集團負責人：只看狀況、遇事裁決，不做逐店調價。純函式、決定性。

import { SITE_BY_ID } from "./deep/energyPool";
import { RAIL_NODE_BY_ID, railNetOf } from "./railLines";
import { STATIONS, stationById } from "./site/stations";
import type { GState } from "./ventureKit";
import { locFx, policyFx, repOf, styleFx, styleRevenue, type StyleState } from "./ventureStyle";

export type OpsTheme = "classroom" | "office" | "restaurant" | "factory" | "shelf" | "shop" | "clinic" | "warehouse" | "truck" | "lab" | "bank" | "street" | "station" | "depot" | "apartment" | "tower" | "hotel" | "bath" | "field" | "server" | "locker";

export interface OpsLoc {
  id: string;
  name: string;
  theme: OpsTheme;
  icon: string;
  /** 這一類的名字、這一間的補充說明（站級、開幕日…） */
  cat?: string;
  sub?: string;
}
export interface OpsCase {
  id: number;
  loc: string;
  ev: string;
  due: number;
}
export interface OpsState extends StyleState {
  /** 上一次合格發表 */
  exam?: { year: number; rate: number };
  /** 各據點的狀態 0–100（沒列＝80） */
  h?: Record<string, number>;
  q?: OpsCase[];
  seq?: number;
}
export interface OpsOption {
  id: string;
  label: string;
  hint: string;
  /** 花費＝事業一天固定成本的幾倍 */
  cost: number;
  /** 據點狀態變化 */
  health: number;
  /** 另有 p 的機率出狀況（再扣 extra） */
  risk?: { p: number; extra: number };
}
export interface OpsEvent {
  id: string;
  title: string;
  text: string;
  themes: OpsTheme[];
  options: [OpsOption, OpsOption];
}

export const OPS = { base: 80, expireDays: 5, maxCases: 3, chance: 0.12, drift: 0.4 } as const;

const fix = (label: string, hint: string, cost: number, health: number): OpsOption => ({ id: "fix", label, hint, cost, health });
const skip = (label: string, hint: string, health: number, p = 0, extra = 0): OpsOption => ({ id: "skip", label, hint, cost: 0, health, ...(p ? { risk: { p, extra } } : {}) });
const E = (id: string, themes: OpsTheme[], title: string, text: string, a: OpsOption, b: OpsOption): OpsEvent => ({ id, themes, title, text, options: [a, b] });

export const OPS_EVENTS: OpsEvent[] = [
  E("teacher", ["classroom"], "王牌講師被挖角", "對面的補習班開高薪挖人，家長也在打聽。", fix("加薪慰留", "講師留下", 0.6, 8), skip("放他走", "由其他講師代課", -18)),
  E("enroll", ["classroom"], "招生季詢問爆滿", "電話接不完，教室快塞不下。", fix("加開班次", "臨時聘兼任講師", 0.8, 14), skip("維持原班數", "排不進來的只好婉拒", -5)),
  E("parent", ["classroom"], "家長客訴", "成績沒進步，要求退費。", fix("安排面談與補課", "花時間處理", 0.3, 6), skip("照合約回覆", "有可能在網路上發文", -6, 0.4, -15)),
  E("absent", ["office"], "派遣員工無故缺勤", "客戶打電話來抱怨現場缺人。", fix("臨時調人頂班", "多付加班費", 0.5, 8), skip("請客戶等明天", "客戶不太高興", -14)),
  E("cut", ["office"], "客戶想砍單價", "續約前突然要求降價。", fix("加派督導、爭取原價", "服務升級", 0.6, 10), skip("讓步接受", "現場士氣下滑", -10)),
  E("staffshort", ["restaurant", "shop"], "人手不足", "打工的學生考試週一起請假。", fix("提高時薪急徵", "很快補到人", 0.6, 9), skip("店長硬撐", "出餐變慢、客人抱怨", -15)),
  E("remodel", ["restaurant", "shop"], "店面老舊要不要改裝", "桌椅和招牌都舊了，客人變少。", fix("整間改裝", "停業幾天、煥然一新", 1.6, 18), skip("再撐一陣子", "看起來越來越舊", -10)),
  E("hygiene", ["restaurant", "factory"], "保健所臨檢通知", "下週要來查衛生。", fix("停半天大掃除", "安全過關", 0.5, 8), skip("照常營業", "有被限期改善的風險", 0, 0.45, -25)),
  E("claim", ["restaurant", "shop", "shelf"], "客訴在網路上延燒", "有人貼出照片說品質很差。", fix("公開道歉並補償", "風波平息", 0.5, 7), skip("不回應", "可能越滾越大", -6, 0.5, -16)),
  E("leak", ["restaurant", "shop", "apartment", "tower", "hotel", "classroom"], "漏水", "天花板滲水，營業受影響。", fix("整批換管", "一次解決", 0.7, 8), skip("先拿水桶接", "很可能再漏", -10, 0.5, -10)),
  E("line", ["factory"], "產線故障", "主力機台停了。", fix("叫原廠急修", "當天復工", 0.9, 8), skip("等排程維修", "出貨延遲", -20)),
  E("delist", ["shelf"], "通路警告要下架", "這季銷量沒達標。", fix("自費做促銷", "保住櫃位", 0.8, 14), skip("讓它下架一陣子", "鋪貨縮水", -20)),
  E("shortage", ["shelf"], "缺貨被通路罰款", "訂單比預期多，架上空了。", fix("加班趕工補貨", "通路滿意", 0.7, 9), skip("照正常產能", "吃罰款、櫃位變差", -14)),
  E("flavor", ["shelf"], "開發部提案：期間限定口味", "通路願意給一個檔期的好位置。", fix("核准上市", "有機會大賣", 0.9, 16), skip("這次先不做", "檔期讓給別人", -3)),
  E("expiry", ["shop", "clinic"], "一批藥品接近效期", "庫存太多賣不完。", fix("退回盤商換貨", "付手續費", 0.4, 6), skip("打折出清", "毛利與形象受損", -10)),
  E("crowd", ["clinic"], "掛號大塞車", "流感季，候診超過兩小時。", fix("支援醫師加診", "病人滿意", 0.8, 12), skip("限號", "有人轉去別家", -12)),
  E("overflow", ["warehouse"], "爆倉", "送禮季的貨堆到走道上。", fix("租臨時倉", "順利消化", 0.8, 10), skip("疊高一點", "破損與延誤", -12, 0.4, -14)),
  E("bigorder", ["warehouse", "truck"], "荷主臨時大單", "三天內要多送一倍的量。", fix("調外車支援", "荷主滿意", 0.8, 14), skip("婉拒", "荷主找上別家", -5)),
  E("accident", ["truck"], "配送車擦撞", "對方要求和解。", fix("保險加和解金", "盡快了結", 0.6, 6), skip("走正式程序", "拖很久、荷主不安", -12)),
  E("quit", ["truck", "warehouse", "depot"], "資深人員提離職", "連續加班，撐不住了。", fix("調整班表、發慰勞金", "留下來", 0.6, 9), skip("送別", "新人上手前效率變差", -16)),
  E("vehicle", ["truck", "depot"], "車檢發現問題", "有幾部需要更換零件。", fix("現在就換", "安全無虞", 0.7, 8), skip("延到下次定檢", "有拋錨風險", 0, 0.4, -22)),
  E("fraud", ["bank"], "高齡客戶要匯大筆款", "櫃員懷疑是詐騙。", fix("通報警察、勸阻", "守住客戶的錢", 0.2, 10), skip("照客戶意思辦", "事後可能上新聞", 0, 0.5, -25)),
  E("loan", ["bank"], "大額融資案送審", "地方企業要借一筆大的。", fix("完整徵信後核貸", "穩健成交", 0.5, 10), skip("婉拒", "客戶轉往他行", -6)),
  E("audit", ["bank", "server"], "主管機關要來檢查", "文件得整理齊全。", fix("全員備查", "順利過關", 0.6, 8), skip("照常營業", "可能被要求改善", 0, 0.35, -20)),
  E("outage", ["server", "locker"], "系統當機", "使用者在社群上抱怨。", fix("緊急擴充並補償點數", "很快恢復", 0.8, 9), skip("慢慢修", "商家開始考慮別家", -18)),
  E("locker", ["locker"], "取貨櫃被塞爆", "逾期沒領的包裹占滿櫃位。", fix("派人清櫃並加開", "恢復順暢", 0.4, 7), skip("放著", "客人拿不到貨", -12)),
  E("signbroken", ["street"], "看板面板故障", "廣告主傳來黑掉一半的照片。", fix("連夜更換", "客戶諒解", 0.6, 8), skip("排隊維修", "客戶要求扣款", -15)),
  E("pitch", ["street"], "大客戶邀請比稿", "品牌在找合作媒體。", fix("做提案簡報", "拿下好印象", 0.7, 14), skip("不參加", "客戶記住了別家", -3)),
  E("delay", ["station", "depot"], "列車嚴重誤點", "號誌故障，月台擠滿人。", fix("安排代行巴士並道歉", "乘客諒解", 0.6, 7), skip("廣播道歉就好", "上了晚間新聞", -14)),
  E("platform", ["station"], "地方要求裝月台門", "町內會來陳情。", fix("編列預算施作", "安全與口碑提升", 1.2, 16), skip("回覆研議中", "地方有怨言", -6)),
  E("through", ["station"], "鄰線公司提議直通運轉", "兩邊的車可以直接開進對方路線。", fix("簽直通協定", "號誌與車輛要改造", 2, 18), skip("維持轉乘", "乘客繼續在月台換車", -2)),
  E("overhaul", ["depot"], "車輛大修期到了", "幾組編成該進廠全般檢查。", fix("照期進廠", "故障少", 1, 10), skip("延後半年", "路上拋錨的風險高", 0, 0.45, -24)),
  E("tenant", ["apartment"], "房客反映噪音與設備", "好幾戶說要搬走。", fix("整修公設", "續約率提高", 0.7, 12), skip("先發公告", "空房變多", -12)),
  E("renew", ["tower"], "主力租戶要談續約", "對方開口要三個月免租。", fix("給租金優待", "簽下長約", 0.8, 12), skip("不讓步", "可能整層搬走", 0, 0.5, -28)),
  E("repair", ["apartment", "tower"], "大規模修繕期", "外牆和防水到了該做的年限。", fix("這次就做", "資產狀態回升", 1.5, 18), skip("延後", "住戶開始抱怨", -9)),
  E("review", ["hotel"], "旅遊網站出現一星評價", "說熱水不穩、隔音差。", fix("檢修並親自回覆", "評價回升", 0.5, 9), skip("不理它", "訂房變少", -12)),
  E("springheat", ["bath"], "源泉溫度下降", "浴場水溫不太夠。", fix("清洗管線與加溫", "恢復正常", 0.7, 8), skip("先兌熱水", "常客發現了", -13)),
  E("typhoon", ["field"], "颱風接近", "設備要不要先固定？", fix("停機固定", "平安度過", 0.6, 4), skip("照常發電", "可能吹壞", 0, 0.4, -30)),
  E("neighbor", ["field", "factory", "warehouse"], "附近居民抗議", "嫌噪音和反光。", fix("開說明會、加裝遮蔽", "取得諒解", 0.6, 10), skip("依法回應", "地方關係變僵", -11)),
  E("gear", ["lab"], "研究員想要更好的設備", "現有儀器常出錯。", fix("汰換儀器", "研究順利", 0.9, 12), skip("再撐一年", "士氣低落", -9)),
];
export const OPS_EVENT_BY_ID: Record<string, OpsEvent> = Object.fromEntries(OPS_EVENTS.map((e) => [e.id, e]));

/** 資產 → 據點的樣子與稱呼 */
const ASSET_LOC: Record<string, { theme: OpsTheme; name: string; icon: string; max: number; per?: number }> = {
  plant: { theme: "factory", name: "食品工廠", icon: "🏭", max: 2 },
  shelf: { theme: "shelf", name: "通路櫃位", icon: "🛒", max: 2 },
  outlet: { theme: "restaurant", name: "外食分店", icon: "🍜", max: 4 },
  lab: { theme: "lab", name: "研發中心", icon: "🔬", max: 1, per: 100 },
  store: { theme: "shop", name: "藥妝店", icon: "🏪", max: 3 },
  clinic: { theme: "clinic", name: "診所", icon: "🩺", max: 3 },
  depot: { theme: "warehouse", name: "配送倉", icon: "📦", max: 1 },
  trucks: { theme: "truck", name: "車隊", icon: "🚚", max: 2, per: 4 },
  cold: { theme: "warehouse", name: "冷鏈倉庫", icon: "🧊", max: 2 },
  screens: { theme: "street", name: "看板街區", icon: "📺", max: 3, per: 4 },
  studio: { theme: "office", name: "製作室", icon: "🎬", max: 1 },
  branch: { theme: "bank", name: "分行", icon: "🏦", max: 4 },
  broker: { theme: "bank", name: "證券營業所", icon: "📈", max: 2 },
  center: { theme: "server", name: "發卡中心", icon: "💳", max: 1 },
  fc: { theme: "warehouse", name: "物流中心", icon: "🏭", max: 2 },
  locker: { theme: "locker", name: "取貨櫃站", icon: "📦", max: 2 },
  hub: { theme: "server", name: "支付營運中心", icon: "🏧", max: 1 },
  tower: { theme: "server", name: "基地台", icon: "📡", max: 1, per: 100 },
  buy: { theme: "office", name: "採購中心", icon: "🧩", max: 1 },
  solar: { theme: "field", name: "太陽能場", icon: "☀️", max: 3, per: 4 },
  battery: { theme: "field", name: "蓄電站", icon: "🔋", max: 1, per: 100 },
  stations: { theme: "station", name: "車站", icon: "🚉", max: 4 },
  trains: { theme: "depot", name: "車輛基地", icon: "🚃", max: 1, per: 1000 },
  housing: { theme: "apartment", name: "住宅大樓", icon: "🏢", max: 4 },
  offices: { theme: "tower", name: "商辦大樓", icon: "🏬", max: 3 },
  rooms: { theme: "hotel", name: "飯店本館", icon: "🛏️", max: 1, per: 1000 },
  onsen: { theme: "bath", name: "溫泉浴場", icon: "♨️", max: 2 },
};

export interface OpsVenture {
  assets?: Record<string, number>;
  ops?: OpsState;
  agency?: import("./agency").AgencyState;
  /** 事業的深度資料（逐間分店、地塊、場址…） */
  deep?: Record<string, unknown>;
  classes?: number;
  contracts?: { id: number; client: string }[];
}

/** 這個事業現在有哪些據點 */
/** 一間一間算的據點：店名＝站名＋這個字尾 */
const BRANCH_SUFFIX: Record<string, string> = { plant: "工廠", shelf: "超市櫃位", store: "店", clinic: "診所", depot: "配送倉", branch: "支店", broker: "營業所", center: "發卡中心", fc: "物流中心", locker: "取貨櫃站", hub: "支付中心", cold: "冷鏈倉庫" };

function branchStation(seed: string, i: number): string {
  let h = 2166136261;
  for (let k = 0; k < seed.length; k++) h = Math.imul(h ^ seed.charCodeAt(k), 16777619) >>> 0;
  return STATIONS[(h + i * 37) % STATIONS.length]!.name;
}

export function opsLocations(kind: string, v: OpsVenture): OpsLoc[] {
  const out: OpsLoc[] = [];
  if (kind === "staffing") {
    for (const c of (v.contracts ?? []).slice(0, 5)) out.push({ id: `c${c.id}`, name: `派駐：${c.client}`, theme: "office", icon: "💼" });
    for (let i = 0; i < Math.min(4, v.classes ?? 0); i++) out.push({ id: `class${i}`, name: `教室 ${i + 1}`, theme: "classroom", icon: "📚" });
    return out;
  }
  if (kind === "talent" || kind === "keiba") return out;
  if (kind === "tech") for (const d of v.agency?.deals ?? []) out.push({ id: `ag_${d.brand}`, name: `代理專櫃：${d.brand}`, theme: "shop", icon: "🌐" });
  // 有逐間資料的事業直接用實際的分店、地塊、場址、車站
  const deep = v.deep;
  const real = new Set<string>();
  if (kind === "food") {
    real.add("outlet");
    for (const o of (deep?.food as { outlets?: { st: string }[] } | undefined)?.outlets ?? []) {
      const st = stationById(o.st);
      out.push({ id: `outlet_${o.st}`, name: `${st?.name ?? o.st}店`, theme: "restaurant", icon: "🍜", cat: "外食分店" });
    }
  }
  if (kind === "estate") {
    real.add("housing").add("offices").add("lots");
    for (const l of (deep?.estate as { lots?: { id: string; pref?: string; building?: string }[] } | undefined)?.lots ?? [])
      if (l.building) out.push({ id: `lot_${l.id}`, name: `${l.id}・${l.building === "housing" ? "住宅大樓" : "商辦大樓"}`, theme: l.building === "housing" ? "apartment" : "tower", icon: "🏢", cat: "大樓" });
  }
  if (kind === "energy") {
    real.add("solar").add("battery");
    for (const x of (deep?.energy as { sites?: { id: string; pool: string }[] } | undefined)?.sites ?? []) out.push({ id: `site_${x.id}`, name: SITE_BY_ID[x.pool]?.name ?? x.id, theme: "field", icon: "⚡", cat: "場址" });
  }
  if (kind === "rail") {
    real.add("stations");
    for (const id of railNetOf(v as unknown as GState).stations) out.push({ id: `sta_${id}`, name: `${RAIL_NODE_BY_ID[id]?.name ?? id}站`, theme: "station", icon: "🚉", cat: "車站" });
  }
  for (const [asset, n] of Object.entries(v.assets ?? {})) {
    if (real.has(asset)) continue;
    const d = ASSET_LOC[asset];
    if (!d || n <= 0) continue;
    const suffix = BRANCH_SUFFIX[asset];
    const count = suffix ? Math.min(60, n) : Math.min(d.max, Math.ceil(n / (d.per ?? 1)));
    for (let i = 0; i < count; i++) {
      // 逐間的據點各配一個站名（由事業與順位決定，不用存檔；收掉時從最後一間收）
      // 開店時選過站的用那一站；舊據點照固定規則配站名
      const chosen = stationById((v as { places?: Record<string, string[]> }).places?.[asset]?.[i] || undefined);
      const st = suffix ? (chosen?.name ?? branchStation(`${kind}|${(v as { since?: number }).since ?? 0}|${asset}`, i)) : undefined;
      out.push(st ? { id: chosen ? `${asset}_${chosen.id}` : `${asset}${i}`, name: `${st}${suffix}`, cat: d.name, theme: d.theme, icon: d.icon } : { id: `${asset}${i}`, name: d.max > 1 ? `${d.name} ${i + 1}號` : d.name, theme: d.theme, icon: d.icon });
    }
  }
  return out.slice(0, 200);
}

/** 各事業的忙閒：12 個月（1.0＝平常）與說明 */
export const OPS_CALENDAR: Record<string, { busy: number[]; note: string }> = {
  staffing: { busy: [1.0, 1.4, 1.7, 1.7, 0.9, 0.8, 1.3, 1.3, 0.8, 0.9, 1.1, 1.4], note: "2–4 月招生與新年度派遣、7–8 月夏期講習、年末人力吃緊；學期中較安穩" },
  food: { busy: [1.0, 0.8, 1.1, 1.1, 1.2, 0.8, 1.1, 1.2, 0.9, 1.0, 1.1, 1.6], note: "歲末與連假最忙，2、6 月清淡" },
  pharma: { busy: [1.5, 1.6, 1.5, 1.1, 0.8, 0.8, 0.9, 0.9, 0.9, 1.0, 1.1, 1.4], note: "冬季流感、春季花粉症" },
  logistics: { busy: [0.8, 0.8, 1.6, 1.5, 0.9, 1.0, 1.5, 1.1, 0.9, 1.0, 1.3, 1.7], note: "搬家季、中元與歲末送禮" },
  finance: { busy: [1.0, 1.1, 1.7, 1.2, 0.8, 1.3, 1.1, 0.8, 1.3, 0.9, 0.9, 1.5], note: "3 月年度末、6 與 12 月獎金季" },
  ads: { busy: [0.7, 0.8, 1.3, 1.3, 1.0, 0.9, 1.1, 0.8, 1.1, 1.3, 1.4, 1.6], note: "春季新生活、歲末商戰" },
  tech: { busy: [1.1, 0.8, 1.2, 1.0, 0.9, 1.0, 1.1, 0.9, 1.6, 1.3, 1.3, 1.6], note: "9 月新機上市、年末大促" },
  rail: { busy: [1.4, 0.8, 1.2, 1.4, 1.5, 0.9, 1.1, 1.5, 0.9, 1.1, 1.1, 1.4], note: "連假、盂蘭盆與年末年始" },
  estate: { busy: [1.0, 1.4, 1.7, 1.2, 0.8, 0.8, 0.8, 0.8, 1.3, 1.1, 0.9, 0.8], note: "2–3 月搬遷旺季、9 月人事異動" },
  hotel: { busy: [1.3, 1.0, 1.2, 1.1, 1.4, 0.7, 1.2, 1.6, 0.9, 1.4, 1.3, 1.5], note: "連假、紅葉與冬季溫泉" },
  energy: { busy: [1.3, 1.1, 0.8, 0.8, 0.9, 1.1, 1.4, 1.5, 1.4, 1.0, 0.8, 1.2], note: "盛夏嚴冬用電高峰、秋季颱風" },
};
export const busyOf = (kind: string, month: number): number => OPS_CALENDAR[kind]?.busy[month - 1] ?? 1;
export const healthOf = (ops: OpsState | undefined, loc: string): number => ops?.h?.[loc] ?? OPS.base;

/** 營收係數：據點狀態（80＝持平）＋經營方針、店長、口碑 */
export function opsMult(kind: string, v: OpsVenture, month = 1): number {
  if (!v.ops) return 1;
  const locs = opsLocations(kind, v);
  if (!locs.length) return 1;
  const avg = locs.reduce((n, l) => n + healthOf(v.ops, l.id), 0) / locs.length;
  const fx = styleFx(kind, v.ops, locs.map((l) => l.id), busyOf(kind, month));
  return 1 + (avg - OPS.base) * 0.002 + styleRevenue(fx, repOf(v.ops));
}

const h32 = (a: number, b: number): number => {
  let x = Math.imul((a ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ (b >>> 0);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};
const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n * 10) / 10));

/** 套用一個處理方式（不含付錢）；回傳要記的話 */
export function applyOpsChoice(v: OpsVenture, c: OpsCase, optionId: string, seed: number): string {
  const ops = (v.ops ??= {});
  const ev = OPS_EVENT_BY_ID[c.ev];
  const opt = ev?.options.find((o) => o.id === optionId) ?? ev?.options[1];
  ops.q = (ops.q ?? []).filter((x) => x.id !== c.id);
  if (!ev || !opt) return "";
  const bad = !!opt.risk && h32(seed ^ c.id, c.due) < opt.risk.p;
  (ops.h ??= {})[c.loc] = clamp(healthOf(ops, c.loc) + opt.health + (bad ? opt.risk!.extra : 0));
  return `${ev.title}：${opt.label}${bad ? "，結果出事了" : ""}`;
}

/** 每日：逾期照「放著不管」處理、狀態慢慢回復、依忙閒冒出新事件。回傳紀錄 */
export function opsDaily(kind: string, key: number, v: OpsVenture, day: number, month: number, seed: number): string[] {
  const locs = opsLocations(kind, v);
  if (!locs.length) return [];
  const ops = (v.ops ??= {});
  const logs: string[] = [];
  const name = (id: string): string => locs.find((l) => l.id === id)?.name ?? "";
  ops.q = (ops.q ?? []).filter((c) => locs.some((l) => l.id === c.loc));
  for (const c of [...ops.q]) if (c.due <= day) logs.push(`⌛ ${name(c.loc)}・${applyOpsChoice(v, c, "skip", seed)}（逾期未處理）`);
  const policy = policyFx(kind, ops);
  const busy = busyOf(kind, month);
  // 狀態往「方針＋店長＋本月重點」決定的水準靠近
  for (const l of locs) {
    const h = healthOf(ops, l.id);
    const goal = clamp(OPS.base + policy.health + locFx(ops, l.id, busy).health);
    if (h !== goal) (ops.h ??= {})[l.id] = clamp(h + Math.sign(goal - h) * Math.min(OPS.drift, Math.abs(goal - h)));
  }
  // 口碑：方針慢慢累積，據點狀態太差會掉
  const fx = styleFx(kind, ops, locs.map((l) => l.id), busy);
  const avg = locs.reduce((n, l) => n + healthOf(ops, l.id), 0) / locs.length;
  const drift = fx.rep + (avg < 60 ? -0.15 : avg > 85 ? 0.04 : 0);
  if (drift) ops.rep = Math.max(0, Math.min(100, Math.round((repOf(ops) + drift) * 100) / 100));
  const p = OPS.chance * busy * Math.max(0.2, 1 + fx.events) * Math.min(1.5, 0.5 + locs.length / 6);
  if ((ops.q?.length ?? 0) < OPS.maxCases && h32(seed ^ (key * 7919), day) < p) {
    const free = locs.filter((l) => !ops.q!.some((c) => c.loc === l.id));
    const loc = free[Math.floor(h32(seed ^ 0x10c, day + key) * free.length)];
    const pool = loc ? OPS_EVENTS.filter((e) => e.themes.includes(loc.theme)) : [];
    if (loc && pool.length) {
      const ev = pool[Math.floor(h32(seed ^ 0xe7, day + key) * pool.length)]!;
      ops.q = [...(ops.q ?? []), { id: (ops.seq = (ops.seq ?? 0) + 1), loc: loc.id, ev: ev.id, due: day + OPS.expireDays }];
      logs.push(`📌 ${loc.name}：${ev.title}（${OPS.expireDays} 天內處理）。`);
    }
  }
  return logs;
}

type OpsGroup = OpsVenture & { cash?: number; profit?: number; last?: { revenue: number; cost: number } };
/** 處理一件事要多少錢：以事業昨天的固定成本為單位 */
export const opsCost = (v: { last?: { cost: number } }, opt: OpsOption, floor: number): number => Math.round(opt.cost * Math.max(floor, v.last?.cost ?? 0) * 0.5);
export type { OpsGroup };
