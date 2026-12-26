// 各事業「現場狀況」：偶爾冒一件要你去處理的事，冒出的隔天結算前沒處理就少收一點。
// 處理費按昨天營收算，大小事業都划得來處理。賽馬有自己的開賽日版本（deep/keibaRules）。
import { outletsOf, plantsOf, shelvesOf } from "./deep/foodRules";
import { clinicsOf, depotsOf, labsOf, storesOf } from "./deep/pharmaRules";
import { fcOf, hubsOf, lockersOf, towersOf } from "./deep/techRules";
import type { GState } from "./ventureKit";

export interface VentureIssue {
  id: string;
  icon: string;
  title: string;
  /** 冒在哪一個房間（剖面事業）；地圖類事業不用 */
  room?: string;
  /** 沒處理時那天的營收少幾成 */
  penalty: number;
  options: [string, string];
  /** 第二個辦法處理得好，反而比平常多賺 */
  bonus?: boolean;
  need?: (v: GState) => boolean;
}

/** 兩個辦法。ratio＝處理費佔可能損失的比例；keep＝處理後還剩幾成損失，負的是多賺 */
export const ISSUE_CHOICES = [
  { ratio: 0.4, keep: 0.3, note: "解決大半" },
  { ratio: 0.8, keep: 0, note: "完全解決" },
] as const;
/** 有賺頭的狀況：砸錢的那個辦法扣掉費用還比平常多賺 */
export const BONUS_CHOICES = [
  { ratio: 0.4, keep: 0.2, note: "解決大半" },
  { ratio: 0.7, keep: -1, note: "處理得好反而多賺" },
] as const;
export const choicesOf = (issue: VentureIssue): readonly { ratio: number; keep: number; note: string }[] => (issue.bonus ? BONUS_CHOICES : ISSUE_CHOICES);

const has = (id: string) => (v: GState) => (v.assets[id] ?? 0) > 0;
const n = (f: (v: GState) => number) => (v: GState) => f(v) > 0;

export const VENTURE_ISSUES: Record<string, VentureIssue[]> = {
  food: [
    { id: "fridge", icon: "🧊", title: "中央廚房冷藏庫溫度升高", room: "kitchen", penalty: 0.04, options: ["移到備用冰箱", "叫原廠維修"], need: n(plantsOf) },
    { id: "facing", icon: "🛒", title: "超市櫃位被別家擠到角落", room: "shelf", penalty: 0.03, options: ["派人理貨", "談回好位置"], bonus: true, need: n(shelvesOf) },
    { id: "rush", icon: "🧍", title: "外食分店排到店外", room: "diner", penalty: 0.03, options: ["調人支援", "加聘臨時工"], bonus: true, need: n((v) => outletsOf(v).length) },
    { id: "inspect", icon: "📋", title: "衛生單位臨時抽查", room: "office", penalty: 0.04, options: ["自己先盤點", "請顧問陪檢"] },
    { id: "buzz", icon: "📸", title: "店裡的菜在網路上爆紅", room: "diner", penalty: 0.02, options: ["照常出餐", "推限定版"], bonus: true, need: n((v) => outletsOf(v).length) },
    { id: "supply", icon: "🥬", title: "食材供應商缺貨", room: "kitchen", penalty: 0.03, options: ["換菜單頂著", "跨區調貨"], need: n(plantsOf) },
  ],
  pharma: [
    { id: "stockout", icon: "📭", title: "藥妝店熱銷品缺貨", room: "drugstore", penalty: 0.03, options: ["跨店調貨", "緊急空運補貨"], need: n(storesOf) },
    { id: "wait", icon: "🪑", title: "診所候診室擠滿人", room: "clinic", penalty: 0.03, options: ["改預約制", "請支援醫師"], bonus: true, need: n(clinicsOf) },
    { id: "damp", icon: "💧", title: "倉庫濕度超標", room: "depot", penalty: 0.04, options: ["開除濕機", "整修空調"], need: n(depotsOf) },
    { id: "gear", icon: "🔬", title: "研發儀器故障", room: "lab", penalty: 0.02, options: ["自己修", "送原廠校正"], need: n(labsOf) },
    { id: "flu", icon: "🤧", title: "流感季提早到", room: "drugstore", penalty: 0.03, options: ["照常備貨", "設口罩專區"], bonus: true, need: n(storesOf) },
    { id: "recall", icon: "⚠️", title: "原料廠通知回收", room: "depot", penalty: 0.04, options: ["下架清點", "逐批追蹤通知"], need: n(depotsOf) },
  ],
  tech: [
    { id: "jam", icon: "📦", title: "物流中心分揀機卡住", room: "fulfil", penalty: 0.04, options: ["人工分揀", "請工程師搶修"], need: n(fcOf) },
    { id: "full", icon: "🔒", title: "取貨櫃塞滿沒人領", room: "locker", penalty: 0.02, options: ["簡訊催領", "派車改配到府"], bonus: true, need: n(lockersOf) },
    { id: "pay", icon: "💳", title: "支付終端連線不穩", room: "pay", penalty: 0.03, options: ["遠端重啟", "到點更換設備"], need: n(hubsOf) },
    { id: "heat", icon: "🌡️", title: "基地台機房過熱", room: "server", penalty: 0.04, options: ["降載運轉", "加裝冷卻"], need: n(towersOf) },
    { id: "sale", icon: "🛍️", title: "網購大促訂單暴增", room: "fulfil", penalty: 0.03, options: ["加班出貨", "租臨時倉搶單"], bonus: true, need: n(fcOf) },
    { id: "phish", icon: "🎣", title: "假冒公司的釣魚簡訊流傳", room: "office", penalty: 0.03, options: ["發公告提醒", "請資安公司下架"] },
  ],
  finance: [
    { id: "queue", icon: "🧍", title: "分行櫃台大排長龍", room: "teller", penalty: 0.03, options: ["加開臨時窗口", "調派行員支援"], bonus: true, need: has("branch") },
    { id: "fraud", icon: "🚨", title: "發卡中心偵測到盜刷", room: "cards", penalty: 0.04, options: ["暫停可疑卡片", "請資安公司追查"], need: has("center") },
    { id: "claim", icon: "☔", title: "保險理賠件數暴增", room: "insurance", penalty: 0.03, options: ["加班審件", "委外處理"] },
    { id: "audit", icon: "📑", title: "放款文件有缺漏", room: "loan", penalty: 0.02, options: ["自行補件", "請律師複核"] },
    { id: "bonusday", icon: "💴", title: "發薪日存提款暴增", room: "teller", penalty: 0.02, options: ["照常受理", "擺理財諮詢桌"], bonus: true, need: has("branch") },
    { id: "system", icon: "🖧", title: "帳務系統變慢", room: "vault", penalty: 0.04, options: ["限流處理", "連夜擴容"] },
  ],
  staffing: [
    { id: "absent", icon: "🤒", title: "派遣人員臨時請假", room: "dispatch", penalty: 0.04, options: ["找人代班", "動用備援名單"], need: (v) => ((v as { workers?: number }).workers ?? 0) > 0 },
    { id: "projector", icon: "📽️", title: "補習教室投影機壞了", room: "classroom", penalty: 0.03, options: ["借一台頂著", "換新的"], need: (v) => ((v as { classes?: number }).classes ?? 0) > 0 },
    { id: "paper", icon: "🗂️", title: "營運室的合約堆積", room: "office", penalty: 0.02, options: ["加班整理", "請工讀生建檔"] },
    { id: "season", icon: "🌸", title: "招生季詢問電話不斷", room: "classroom", penalty: 0.02, options: ["輪流接聽", "加開體驗班"], bonus: true, need: (v) => ((v as { classes?: number }).classes ?? 0) > 0 },
    { id: "rushjob", icon: "📨", title: "客戶臨時要大量人手", room: "dispatch", penalty: 0.03, options: ["盡量湊人", "緊急招募接下"], bonus: true, need: (v) => ((v as { workers?: number }).workers ?? 0) > 0 },
    { id: "claimjob", icon: "😠", title: "客戶抱怨派遣人員態度", room: "office", penalty: 0.03, options: ["電話道歉", "親自拜訪加訓練"] },
  ],
  logistics: [
    { id: "breakdown", icon: "🚚", title: "貨車在路上拋錨", penalty: 0.04, options: ["就地搶修", "派車接駁"] },
    { id: "misload", icon: "📦", title: "倉庫裝錯貨", penalty: 0.02, options: ["明天補送", "立刻專車追回"] },
    { id: "driver", icon: "🥱", title: "司機工時快超標", penalty: 0.03, options: ["調整班表", "找支援司機"] },
    { id: "peak", icon: "🎁", title: "年節包裹爆量", penalty: 0.04, options: ["延後配送", "租車加開班次"], bonus: true },
    { id: "weather", icon: "🌨️", title: "路面結冰", penalty: 0.03, options: ["減速行駛", "換雪胎繞道"] },
    { id: "lost", icon: "🔍", title: "貨件下落不明", penalty: 0.02, options: ["道歉賠償", "全倉清查"] },
  ],
  ads: [
    { id: "black", icon: "🖥️", title: "街頭螢幕黑屏", penalty: 0.04, options: ["遠端重啟", "派人更換面板"] },
    { id: "typo", icon: "✏️", title: "廣告素材有錯字", penalty: 0.02, options: ["臨時換版", "重製並補播"] },
    { id: "client", icon: "📞", title: "廣告主臨時要改檔期", penalty: 0.03, options: ["挪出時段", "加班重排"], bonus: true },
    { id: "trend", icon: "📈", title: "時事話題爆紅", penalty: 0.02, options: ["照原檔期", "插播應景廣告"], bonus: true },
    { id: "permit", icon: "📋", title: "看板使用許可快到期", penalty: 0.04, options: ["趕件送審", "請代辦處理"] },
    { id: "wind", icon: "🌬️", title: "強風吹歪看板", penalty: 0.03, options: ["暫時固定", "整組補強"] },
  ],
  energy: [
    { id: "dust", icon: "🌫️", title: "太陽能板積塵", penalty: 0.03, options: ["灑水沖洗", "請清潔公司"] },
    { id: "inverter", icon: "⚡", title: "逆變器跳脫", penalty: 0.05, options: ["重置觀察", "更換零件"] },
    { id: "weed", icon: "🌿", title: "場址雜草遮到面板", penalty: 0.02, options: ["自己除草", "外包整地"] },
    { id: "heatwave", icon: "🔥", title: "熱浪讓電價飆高", penalty: 0.03, options: ["照常供電", "調度蓄電趁高賣"], bonus: true },
    { id: "typhoon", icon: "🌀", title: "颱風接近", penalty: 0.05, options: ["固定面板", "加固並停機巡檢"] },
    { id: "cable", icon: "🔌", title: "併聯電纜被動物咬壞", penalty: 0.03, options: ["臨時接線", "更換整段"] },
  ],
  rail: [
    { id: "signal", icon: "🚦", title: "號誌故障，班車誤點", penalty: 0.05, options: ["改手動閉塞", "搶修號誌"] },
    { id: "crowd", icon: "🚉", title: "車站月台擁擠", penalty: 0.03, options: ["加派站務員", "加開臨時班次"], bonus: true },
    { id: "leaves", icon: "🍂", title: "落葉讓車輪打滑", penalty: 0.02, options: ["減速運轉", "清軌作業"] },
    { id: "festival", icon: "🎆", title: "沿線舉辦花火大會", penalty: 0.03, options: ["照常班表", "加開臨時列車"], bonus: true },
    { id: "lostitem", icon: "🎒", title: "遺失物堆滿站務室", penalty: 0.02, options: ["集中送警", "建檔通知失主"] },
    { id: "crossing", icon: "🚧", title: "平交道柵欄故障", penalty: 0.04, options: ["派人看守", "換新控制盒"] },
  ],
  estate: [
    { id: "leak", icon: "💧", title: "大樓漏水住戶抱怨", penalty: 0.03, options: ["先行堵漏", "整層防水"] },
    { id: "lift", icon: "🛗", title: "電梯故障停用", penalty: 0.04, options: ["臨時修復", "更換主機"] },
    { id: "noise", icon: "🔊", title: "工地噪音被投訴", penalty: 0.02, options: ["調整工時", "加裝隔音牆"] },
    { id: "viewing", icon: "🏠", title: "看屋的人突然變多", penalty: 0.02, options: ["照常接待", "辦開放參觀日"], bonus: true },
    { id: "parkfull", icon: "🅿️", title: "停車位被外車占用", penalty: 0.02, options: ["張貼警告", "裝車牌辨識"] },
    { id: "arrears", icon: "📨", title: "租客遲繳房租", penalty: 0.03, options: ["打電話催繳", "委託保證公司"] },
  ],
  hotel: [
    { id: "boiler", icon: "♨️", title: "熱水供應不穩", penalty: 0.05, options: ["錯開供水時段", "叫鍋爐技師"] },
    { id: "linen", icon: "🧺", title: "布巾送洗延誤", penalty: 0.03, options: ["自己加洗", "找別家洗衣廠"] },
    { id: "double", icon: "🛎️", title: "訂房重複賣出", penalty: 0.04, options: ["送招待券道歉", "安排同級旅館"] },
    { id: "group", icon: "🚌", title: "旅行團臨時加訂", penalty: 0.02, options: ["婉拒一部分", "加床加餐全接"], bonus: true },
    { id: "review", icon: "⭐", title: "網路出現負評", penalty: 0.03, options: ["公開回覆", "招待重新體驗"] },
    { id: "foreign", icon: "🗣️", title: "外國客人語言不通", penalty: 0.02, options: ["用翻譯軟體", "請通譯支援"] },
  ],
};

export const issuesOf = (kind: string): VentureIssue[] => VENTURE_ISSUES[kind] ?? [];
export const issueById = (kind: string, id: string): VentureIssue | undefined => issuesOf(kind).find((x) => x.id === id);

/** 處理費：按昨天營收的可能損失抓比例，取整百，至少 1,000 */
export const issueCost = (v: GState, issue: VentureIssue, choice: number): number =>
  Math.max(1000, Math.round(((v.last?.revenue ?? 0) * issue.penalty * choicesOf(issue)[choice]!.ratio) / 100) * 100);

/** 結算這天：到期沒處理的扣營收、處理過的照選的辦法扣一部分。回傳要少收多少（負數＝多賺） */
export function settleIssues(kind: string, v: GState, day: number, revenue: number): number {
  const due = (v.issues ?? []).filter((x) => x.day <= day);
  const handled = v.handled && v.handled.day <= day ? v.handled.rate : 0;
  const rate = due.reduce((a, x) => a + (issueById(kind, x.id)?.penalty ?? 0), 0) + handled;
  if (due.length) v.issues = (v.issues ?? []).filter((x) => x.day > day);
  if (v.handled && v.handled.day <= day) delete v.handled;
  return Math.round(revenue * Math.min(rate, 0.5));
}

/** 有在營業的事業，約三天來一波，一波 2–3 件（下一天結算前處理） */
export function rollIssue(key: string, v: GState, day: number, seed: number): void {
  const kind = key.split("#")[0]!;
  if (!v.last || v.last.revenue <= 0 || v.issues?.length) return;
  let h = (seed ^ (day * 2654435761)) >>> 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(h ^ key.charCodeAt(i), 1597334677) >>> 0) ^ (h >>> 13);
  if (h % 100 >= 35) return;
  const pool = issuesOf(kind).filter((x) => !x.need || x.need(v));
  if (!pool.length) return;
  const left = [...pool];
  const count = 2 + ((h >>> 3) % 3 === 0 ? 1 : 0);
  const out: { id: string; day: number }[] = [];
  for (let i = 0; i < count && left.length; i++) {
    h = Math.imul(h ^ (i + 1), 1597334677) >>> 0;
    out.push({ id: left.splice((h >>> 7) % left.length, 1)[0]!.id, day: day + 1 });
  }
  v.issues = out;
}
