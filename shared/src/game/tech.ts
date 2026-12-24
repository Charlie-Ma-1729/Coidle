import type { MallState, PersonaId, TechState } from "./types";
import { ECON } from "./economy";

// 科技樹：用資金與（真實）時間研發，離線也會繼續。效果都是「資料」，由模擬統一套用。

export type TechBranch = "guide" | "ops" | "energy" | "tenant" | "pr";

export interface TechFx {
  /** 薪資倍率（無人結帳、自動化） */
  wageMult?: number;
  /** 水電與清潔維護費倍率 */
  overheadMult?: number;
  cleaningRestoreMult?: number;
  equipmentRestoreMult?: number;
  /** 設備故障機率倍率（越小越穩） */
  breakdownMult?: number;
  /** 各店服務容量倍率 */
  capacityMult?: number;
  /** 客流倍率：all 是所有客人 */
  traffic?: Partial<Record<PersonaId | "all", number>>;
  /** 滿意度加成（0–1 尺度） */
  satBonus?: number;
  /** 常客親密度增加倍率 */
  regularGainMult?: number;
  /** 業態多樣性加成（逛一家帶動逛下一家） */
  diversityBonus?: number;
  /** 客訴累積倍率（越小越少） */
  complaintMult?: number;
  /** 每日人氣 */
  dailyIdx?: { localRep?: number; touristHeat?: number };
  /** 租戶滿意度加成 */
  tenantSat?: number;
  /** 招商候選的品質加成 */
  candidateQuality?: number;
  /** 功能旗標 */
  forecast?: boolean;
  autoRefresh?: boolean;
  autoInspection?: boolean;
  autoPricing?: boolean;
  /** 解鎖會員制（自家點數卡）：沒研發前不能發點數 */
  memberCard?: boolean;
  /** 停電時有備用電力：店面照常營業、庫存也不會因斷電報廢 */
  outageShield?: boolean;
  /** 保全攔下鬧事者的機率加成 */
  rowdyCatch?: number;
  /** 水軍與爆料造成傷害的倍率（越小越輕） */
  rumorMult?: number;
  /** 律師追查匿名貼文的成功率加成 */
  discloseBonus?: number;
}

export interface TechDef {
  id: string;
  name: string;
  icon: string;
  branch: TechBranch;
  desc: string;
  /** 效果的白話說明 */
  effectText: string;
  cost: number;
  /** 研發所需 tick（真實時間依流速換算） */
  ticks: number;
  minLevel: number;
  requires: string[];
  fx: TechFx;
}

export const TECH_BRANCHES: Record<TechBranch, { name: string; icon: string }> = {
  guide: { name: "導覽與客流", icon: "🧭" },
  ops: { name: "營運自動化", icon: "🤖" },
  energy: { name: "能源與永續", icon: "🌱" },
  tenant: { name: "租戶與營收", icon: "🏪" },
  pr: { name: "公關與資安", icon: "🛡️" },
};

const TECHS_RAW: TechDef[] = [
  { id: "t_app", name: "智慧導覽 App", icon: "📱", branch: "guide", desc: "館內導覽、優惠推播與樓層查詢，客人更容易找到想去的店。", effectText: "客流 +3%（觀光客 +6%）", cost: 4_000_000, ticks: 288, minLevel: 1, requires: [], fx: { traffic: { all: 1.03, tourist: 1.06 } } },
  { id: "t_member", name: "會員與點數系統", icon: "💳", branch: "guide", desc: "集點、會員價與生日禮，把路過的客人變成熟客。研發完成後，「熟客 → 會員制」才能開始發點數。", effectText: "解鎖會員制（點數卡）；常客親密度成長 +25%；在地客與家庭客流 +5%", cost: 6_000_000, ticks: 432, minLevel: 2, requires: ["t_app"], fx: { memberCard: true, regularGainMult: 1.25, traffic: { local: 1.05, family: 1.05 } } },
  { id: "t_coupon", name: "電子優惠券", icon: "🎟️", branch: "guide", desc: "App 推播限時券與到店禮，離峰時段也有人願意出門。", effectText: "客流 +2%；在地客與通勤客流 +3%", cost: 5_000_000, ticks: 288, minLevel: 2, requires: ["t_app"], fx: { traffic: { all: 1.02, local: 1.03, commuter: 1.03 } } },
  { id: "t_crm", name: "顧客關係管理（CRM）", icon: "🗂️", branch: "guide", desc: "把會員的購買紀錄整理成一張張顧客卡，記得誰愛吃什麼、什麼時候生日。", effectText: "常客親密度成長再 +15%；客訴累積 −10%；滿意度 +1%", cost: 9_000_000, ticks: 504, minLevel: 3, requires: ["t_member", "t_data"], fx: { regularGainMult: 1.15, complaintMult: 0.9, satBonus: 0.01 } },
  { id: "t_voice", name: "多語言語音導覽", icon: "🗣️", branch: "guide", desc: "日、英、中、韓四種語言的語音與字幕導覽，外國旅客不再迷路。", effectText: "觀光客客流 +5%；家庭客流 +2%", cost: 8_000_000, ticks: 432, minLevel: 3, requires: ["t_ar"], fx: { traffic: { tourist: 1.05, family: 1.02 } } },
  { id: "t_data", name: "大數據客流分析", icon: "📊", branch: "guide", desc: "即時掌握各時段、各客群的人流，「營運 → 營業與定價」解鎖客流預測。", effectText: "解鎖客流預測；滿意度 +2%", cost: 7_500_000, ticks: 432, minLevel: 3, requires: ["t_app"], fx: { forecast: true, satBonus: 0.02 } },
  { id: "t_ar", name: "AR 導覽", icon: "🥽", branch: "guide", desc: "用手機看見每間店的特色與排隊狀況，逛完一家自然想再逛一家。", effectText: "業態多樣性加成 +0.15；觀光客客流 +6%", cost: 10_000_000, ticks: 576, minLevel: 3, requires: ["t_app"], fx: { diversityBonus: 0.15, traffic: { tourist: 1.06 } } },

  { id: "t_checkout", name: "無人結帳", icon: "🧾", branch: "ops", desc: "自助結帳與行動支付，櫃台人力大幅減少、結帳更快。", effectText: "薪資 −15%；服務容量 +8%；設備故障機率 ×1.4", cost: 7_500_000, ticks: 432, minLevel: 2, requires: [], fx: { wageMult: 0.85, capacityMult: 1.08, breakdownMult: 1.4 } },
  { id: "t_robot", name: "機器人清潔與巡檢", icon: "🧹", branch: "ops", desc: "清潔機器人與巡檢機器人在夜間作業，沒人在的時候也能維持品質。", effectText: "清潔人手需求 −33%、維修人手需求 −20%；客訴 −20%", cost: 6_000_000, ticks: 432, minLevel: 2, requires: [], fx: { cleaningRestoreMult: 1.5, equipmentRestoreMult: 1.25, complaintMult: 0.8 } },
  { id: "t_predict", name: "預知保養", icon: "🔧", branch: "ops", desc: "感測器預測設備何時會壞，先修再壞，故障大幅減少。", effectText: "設備故障機率 ×0.4", cost: 7_500_000, ticks: 432, minLevel: 3, requires: ["t_robot"], fx: { breakdownMult: 0.4 } },
  { id: "t_ai", name: "自動化營運（AI 副手）", icon: "🧠", branch: "ops", desc: "AI 副手會在你離線時自動辦新鮮活動、為稽查做全力準備，讓放著不管也不容易出事。", effectText: "新鮮感太低會自動更新；稽查自動全力備戰", cost: 20_000_000, ticks: 864, minLevel: 4, requires: ["t_checkout", "t_data"], fx: { autoRefresh: true, autoInspection: true } },
  { id: "t_iot", name: "物聯網感測網", icon: "📡", branch: "ops", desc: "每台電梯、冷凍櫃、空調都裝上感測器，異常馬上通報，維修更有效率。", effectText: "設備故障機率 ×0.85；服務容量 +4%", cost: 6_500_000, ticks: 432, minLevel: 3, requires: ["t_robot"], fx: { breakdownMult: 0.85, capacityMult: 1.04 } },
  { id: "t_roster", name: "智慧排班", icon: "🗓️", branch: "ops", desc: "依預測人流自動排班，尖峰不缺人、離峰不養閒人。", effectText: "薪資再 −7%；服務容量 +3%", cost: 6_000_000, ticks: 360, minLevel: 3, requires: ["t_checkout"], fx: { wageMult: 0.93, capacityMult: 1.03 } },
  { id: "t_digital_twin", name: "數位孿生商場", icon: "🧬", branch: "ops", desc: "在雲端複製一座一模一樣的商場，先模擬動線與人流，再調整現場，顧客更滿意、客訴更少。", effectText: "服務容量 +5%；滿意度 +2%；客訴累積 −10%", cost: 18_000_000, ticks: 720, minLevel: 5, requires: ["t_iot", "t_data"], fx: { capacityMult: 1.05, satBonus: 0.02, complaintMult: 0.9 } },

  { id: "t_pricing", name: "AI 動態定價", icon: "🏷️", branch: "ops", desc: "每天把直營店的標價訂在收益最高的位置（客人不嫌貴的最高價），新開、改建的店也會自動跟上。", effectText: "直營店每天自動定價（可逐店關閉）", cost: 30_000_000, ticks: 864, minLevel: 7, requires: ["t_data"], fx: { autoPricing: true } },
  { id: "t_bms", name: "智慧能源管理", icon: "💡", branch: "energy", desc: "依人流調整空調與照明，省下一大筆電費。", effectText: "水電與清潔維護費 −15%", cost: 5_000_000, ticks: 288, minLevel: 2, requires: [], fx: { overheadMult: 0.85 } },
  { id: "t_solar", name: "太陽能屋頂", icon: "☀️", branch: "energy", desc: "屋頂鋪滿太陽能板，既省電又成為形象。", effectText: "水電與清潔維護費再 −20%；觀光熱度每日 +0.05", cost: 15_000_000, ticks: 720, minLevel: 4, requires: ["t_bms"], fx: { overheadMult: 0.8, dailyIdx: { touristHeat: 0.05 } } },
  { id: "t_esg", name: "ESG 永續報告", icon: "🌍", branch: "energy", desc: "公開永續報告與碳足跡，贏得在地與國際的好感。", effectText: "在地口碑與觀光熱度每日各 +0.08；觀光客客流 +4%", cost: 12_500_000, ticks: 576, minLevel: 5, requires: ["t_solar"], fx: { dailyIdx: { localRep: 0.08, touristHeat: 0.08 }, traffic: { tourist: 1.04 } } },
  { id: "t_ev", name: "電動車充電站", icon: "🔌", branch: "energy", desc: "停車場加裝充電樁，充電的一小時剛好逛一圈。", effectText: "家庭與通勤客流 +4%；在地口碑每日 +0.03", cost: 7_000_000, ticks: 432, minLevel: 3, requires: ["t_bms"], fx: { traffic: { family: 1.04, commuter: 1.04 }, dailyIdx: { localRep: 0.03 } } },
  { id: "t_storage", name: "儲能電池與離峰用電", icon: "🔋", branch: "energy", desc: "夜間充電、尖峰放電，電費帳單再瘦一圈，停電時也撐得住。", effectText: "水電與清潔維護費再 −10%；設備故障機率 ×0.9；遇到停電店面照常營業、庫存不報廢", cost: 11_000_000, ticks: 576, minLevel: 4, requires: ["t_solar"], fx: { overheadMult: 0.9, breakdownMult: 0.9, outageShield: true } },

  { id: "t_portal", name: "租戶入口網站", icon: "🖥️", branch: "tenant", desc: "租戶能線上看銷售、報修與申請，滿意度提升，也更容易招到好品牌。", effectText: "租戶滿意度 +8；候選品牌品質 +0.05", cost: 9_000_000, ticks: 432, minLevel: 3, requires: [], fx: { tenantSat: 8, candidateQuality: 0.05 } },
  { id: "t_epos", name: "共用收銀與電子發票", icon: "🧾", branch: "tenant", desc: "全館共用的收銀與電子發票平台，租戶不用自己採購設備，對帳也更快。", effectText: "租戶滿意度 +4；候選品牌品質 +0.03；服務容量 +2%", cost: 6_500_000, ticks: 360, minLevel: 3, requires: ["t_portal"], fx: { tenantSat: 4, candidateQuality: 0.03, capacityMult: 1.02 } },
  { id: "t_popup", name: "快閃店平台", icon: "🎪", branch: "tenant", desc: "空檔期出租給新創與地方品牌，常有新鮮話題，也順便幫招商試水溫。", effectText: "候選品牌品質 +0.06；觀光熱度每日 +0.03；客流 +1%", cost: 9_500_000, ticks: 504, minLevel: 4, requires: ["t_portal"], fx: { candidateQuality: 0.06, dailyIdx: { touristHeat: 0.03 }, traffic: { all: 1.01 } } },
  { id: "t_cctv", name: "館內影像分析", icon: "📹", branch: "pr", desc: "監視畫面自動辨識異常聚集與喧鬧，保全更快趕到。", effectText: "保全攔下鬧事者的機率 +10%", cost: 6_000_000, ticks: 288, minLevel: 2, requires: [], fx: { rowdyCatch: 0.1 } },
  { id: "t_listen", name: "輿情監測系統", icon: "📡", branch: "pr", desc: "盯著町聲上的風向，有人帶節奏時第一時間澄清。", effectText: "水軍與爆料造成的傷害 −30%", cost: 8_000_000, ticks: 432, minLevel: 3, requires: [], fx: { rumorMult: 0.7 } },
  { id: "t_forensic", name: "數位鑑識", icon: "🔍", branch: "pr", desc: "保存貼文與帳號紀錄，律師追查時有憑有據。", effectText: "追查匿名貼文的成功率 +15%", cost: 9_000_000, ticks: 504, minLevel: 3, requires: ["t_listen"], fx: { discloseBonus: 0.15 } },
];

/** 研發費依經濟倍率放大（ECON.techMult） */
export const TECHS: TechDef[] = TECHS_RAW.map((t) => ({ ...t, cost: Math.round((t.cost * ECON.techMult) / 1000) * 1000 }));

export const TECH_BY_ID = Object.fromEntries(TECHS.map((t) => [t.id, t])) as Record<string, TechDef>;
export const TECH_CANCEL_REFUND = 0.5;
/** 同時能研發幾項：Lv.5 以上多一個研究室 */
export function techSlots(level: number): number {
  return level >= 5 ? 2 : 1;
}

const NEUTRAL: Required<Pick<TechFx, "wageMult" | "overheadMult" | "cleaningRestoreMult" | "equipmentRestoreMult" | "breakdownMult" | "capacityMult" | "satBonus" | "regularGainMult" | "diversityBonus" | "complaintMult" | "tenantSat" | "candidateQuality" | "rowdyCatch" | "rumorMult" | "discloseBonus">> = {
  rowdyCatch: 0,
  rumorMult: 1,
  discloseBonus: 0,
  wageMult: 1,
  overheadMult: 1,
  cleaningRestoreMult: 1,
  equipmentRestoreMult: 1,
  breakdownMult: 1,
  capacityMult: 1,
  satBonus: 0,
  regularGainMult: 1,
  diversityBonus: 0,
  complaintMult: 1,
  tenantSat: 0,
  candidateQuality: 0,
};

export interface TechSummary extends Required<Pick<TechFx, "wageMult" | "overheadMult" | "cleaningRestoreMult" | "equipmentRestoreMult" | "breakdownMult" | "capacityMult" | "satBonus" | "regularGainMult" | "diversityBonus" | "complaintMult" | "tenantSat" | "candidateQuality" | "rowdyCatch" | "rumorMult" | "discloseBonus">> {
  traffic: Record<string, number>;
  dailyIdx: { localRep: number; touristHeat: number };
  forecast: boolean;
  autoRefresh: boolean;
  autoInspection: boolean;
  autoPricing: boolean;
  memberCard: boolean;
  outageShield: boolean;
}

const cache = new Map<string, TechSummary>();

/** 把已完成的科技效果合併起來（倍率相乘、加成相加）。結果會快取，供模擬每個 tick 呼叫。 */
export function techFx(done: readonly string[]): TechSummary {
  const key = done.join(",");
  const hit = cache.get(key);
  if (hit) return hit;
  const out: TechSummary = { ...NEUTRAL, traffic: {}, dailyIdx: { localRep: 0, touristHeat: 0 }, forecast: false, autoRefresh: false, autoInspection: false, autoPricing: false, memberCard: false, outageShield: false };
  for (const id of done) {
    const fx = TECH_BY_ID[id]?.fx;
    if (!fx) continue;
    for (const k of ["wageMult", "overheadMult", "cleaningRestoreMult", "equipmentRestoreMult", "breakdownMult", "capacityMult", "regularGainMult", "complaintMult", "rumorMult"] as const) {
      if (fx[k] !== undefined) out[k] *= fx[k]!;
    }
    for (const k of ["satBonus", "diversityBonus", "tenantSat", "candidateQuality", "rowdyCatch", "discloseBonus"] as const) {
      if (fx[k] !== undefined) out[k] += fx[k]!;
    }
    for (const [p, m] of Object.entries(fx.traffic ?? {})) out.traffic[p] = (out.traffic[p] ?? 1) * m!;
    out.dailyIdx.localRep += fx.dailyIdx?.localRep ?? 0;
    out.dailyIdx.touristHeat += fx.dailyIdx?.touristHeat ?? 0;
    out.forecast ||= !!fx.forecast;
    out.autoRefresh ||= !!fx.autoRefresh;
    out.autoInspection ||= !!fx.autoInspection;
    out.autoPricing ||= !!fx.autoPricing;
    out.memberCard ||= !!fx.memberCard;
    out.outageShield ||= !!fx.outageShield;
  }
  if (cache.size > 200) cache.clear();
  cache.set(key, out);
  return out;
}

export function techTrafficMult(done: readonly string[], persona: PersonaId): number {
  const t = techFx(done).traffic;
  return (t.all ?? 1) * (t[persona] ?? 1);
}

/** 這項科技現在能不能開始研發；不行就回傳原因 */
export function techBlocker(s: Pick<MallState, "level" | "tech">, def: TechDef): string | null {
  if (s.tech.done.includes(def.id)) return "已經研發完成";
  if (s.tech.jobs.some((j) => j.id === def.id)) return "研發中";
  if (s.level < def.minLevel) return `需要商場 Lv.${def.minLevel}`;
  const missing = def.requires.filter((r) => !s.tech.done.includes(r));
  if (missing.length > 0) return `需要先研發：${missing.map((m) => TECH_BY_ID[m]?.name ?? m).join("、")}`;
  if (s.tech.jobs.length >= techSlots(s.level)) return "研究室都在忙";
  return null;
}

export type { TechState };
