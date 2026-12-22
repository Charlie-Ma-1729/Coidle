// 暗潮湧動：各事業獨有的玩法。這裡是純資料與「畫面要顯示什麼」，結算在 server/src/sim/special.ts。
import { UNDERCURRENT } from "./undercurrent";

export interface SpecialState {
  /** 開著的檔位（0＝沒做） */
  mode?: number;
  /** 囤著的東西：資料包、把柄 */
  stock?: number;
  /** 累積的隱患（天） */
  meter?: number;
  /** 進行中的案子：開始日、結束日、投入的本金、選項 */
  start?: number;
  end?: number;
  stake?: number;
  pick?: number;
  /** 打聽過內線／幫道上洗錢 */
  inside?: boolean;
  /** 最後一次出手的遊戲日（一天一次的招式） */
  day?: number;
}

export type SpecialKind = "finance" | "logistics" | "ads" | "talent" | "estate" | "tech" | "pharma" | "food" | "hotel" | "rail" | "energy" | "staffing";
export const specialKindOf = (vkey: string): SpecialKind | undefined => {
  const k = vkey.split("#")[0]!;
  return k in SPECIAL ? (k as SpecialKind) : undefined;
};

export const SPECIAL: Record<SpecialKind, { name: string; icon: string; desc: string }> = {
  finance: { name: "做帳", icon: "🧾", desc: "粉飾財報撐住股權估值；幅度越大越容易被查。和道上有往來時，還能替他們洗錢。" },
  logistics: { name: "夾帶", icon: "📦", desc: "貨車裡塞多少箱見不得人的貨。塞越多賺越多，被攔檢的機率升得更快。" },
  ads: { name: "地下案子", icon: "📣", desc: "每天有三件不能開發票的案子可接，一天一件。出了自家醜聞也能花錢帶風向蓋過去。" },
  talent: { name: "公關危機處理", icon: "🎭", desc: "花錢把集團的醜聞壓下來（偶爾適得其反），或把對手的料放給週刊。" },
  estate: { name: "地上げ", icon: "🏚️", desc: "投錢收購老街區。好好談要一個月；用手段十天就清空，但隨時可能被告發。" },
  tech: { name: "資料黑市", icon: "💾", desc: "客流資料每天累積一包。一次賣越多越容易被發現。也能駭進對手的帳。" },
  pharma: { name: "修飾數據", icon: "🧪", desc: "把試驗數據修漂亮，馬上拿到大筆授權金；之後兩個月可能東窗事發。" },
  food: { name: "產地偽裝", icon: "🏷️", desc: "便宜原料掛上產地招牌，摻幾成自己決定。" },
  hotel: { name: "密會包廂", icon: "🚪", desc: "提供不留紀錄的包廂收封口費，偶爾會撞見不該看的人——那就是把柄。" },
  rail: { name: "先行買地", icon: "🗺️", desc: "在三條可能的延伸路線裡押一條買地，一個月後公布。也可以先去打聽內線。" },
  energy: { name: "省掉檢查", icon: "⚡", desc: "檢查紀錄照蓋章，省下的就是賺的；隱患會一天天累積。" },
  staffing: { name: "假承攬", icon: "👷", desc: "名為承攬、實為派遣，多賺一手。也能把人安插進對手公司。" },
};

export const RAIL_PICKS = ["北側延伸線", "灣岸支線", "山手新站"] as const;
export const ADS_JOBS = [
  { name: "寫幾篇業配假心得", pay: 0.06, caught: 0.02 },
  { name: "幫人洗版壓負評", pay: 0.15, caught: 0.07 },
  { name: "操控一場網路公審", pay: 0.4, caught: 0.18 },
] as const;
export const SECRET_MAX = 5;
export const DATA_MAX = 30;

export interface SpecialAction {
  id: string;
  arg?: number;
  label: string;
  danger?: boolean;
  disabled?: boolean;
}
export interface SpecialView {
  stats: [string, string][];
  actions: SpecialAction[];
  meter?: { label: string; value: number; max: number };
  /** 要選對手的招式 */
  targets?: { id: "leak" | "secret" | "hack" | "spy"; label: string; disabled?: boolean }[];
}

const yen = (n: number): string => `¥${Math.round(n).toLocaleString("en-US")}`;
const gear = (cur: number, names: string[]): SpecialAction[] => names.map((label, i) => ({ id: "mode", arg: i, label, danger: i > 0 && i !== cur, disabled: i === cur }));

/** 畫面要顯示的現況與可以做的事。base＝這個事業最近一天的營收 */
export function specialView(kind: SpecialKind, x: SpecialState, ctx: { day: number; base: number; gang: boolean; scandal: boolean }): SpecialView {
  const { day, base } = ctx;
  const mode = x.mode ?? 0;
  const used = x.day === day;
  const left = Math.max(0, (x.end ?? 0) - day);
  switch (kind) {
    case "finance":
      return {
        stats: [["股權估值灌水", `+${mode * 8}%`], ["洗錢", x.inside ? "進行中" : "沒有"]],
        actions: [...gear(mode, ["老實記帳", "粉飾財報", "迂迴融資"]), { id: "wash", label: x.inside ? "停止洗錢" : "替道上洗錢", danger: !x.inside, disabled: !x.inside && !ctx.gang }],
      };
    case "logistics":
      return { stats: [["夾帶箱數", `${mode} 檔`], ["每天多賺", yen(base * 0.07 * mode)]], actions: gear(mode, ["不夾帶", "少量", "半車", "滿車"]) };
    case "ads":
      return {
        stats: [["今天接過", used ? "是" : "還沒"]],
        actions: [...ADS_JOBS.map((j, i) => ({ id: "job", arg: i, label: `${j.name}（${yen(base * j.pay)}）`, danger: true, disabled: used })), { id: "spin", label: `帶風向蓋掉醜聞（${yen(base)}）`, disabled: !ctx.scandal }],
      };
    case "talent":
      return {
        stats: [["醜聞", ctx.scandal ? "發酵中" : "風平浪靜"]],
        actions: [{ id: "suppress", label: `壓下醜聞（${yen(base * 2)}）`, disabled: !ctx.scandal || used }],
        targets: [{ id: "leak", label: `放對手的料（${yen(base)}）`, disabled: used }],
      };
    case "estate":
      return {
        stats: x.end ? [["案子", x.pick === 1 ? "用手段清空中" : "協商中"], ["投入", yen(x.stake ?? 0)], ["還要", `${left} 天`]] : [["案子", "沒有"], ["本金", yen(base * 3)]],
        actions: [{ id: "start", arg: 0, label: "好好談（30 天，回收 1.4 倍）", disabled: !!x.end }, { id: "start", arg: 1, label: "用手段（10 天，回收 2.2 倍）", danger: true, disabled: !!x.end }],
        ...(x.end ? { meter: { label: "收購進度", value: day - (x.start ?? day), max: (x.end ?? day) - (x.start ?? day) } } : {}),
      };
    case "tech":
      return {
        stats: [["手上的資料包", `${x.stock ?? 0}`], ["現在賣掉", yen(base * 0.12 * (x.stock ?? 0))], ["被發現機率", `${((x.stock ?? 0) * 0.6).toFixed(0)}%`]],
        meter: { label: "資料庫", value: x.stock ?? 0, max: DATA_MAX },
        actions: [...gear(mode, ["不蒐集", "偷偷蒐集"]), { id: "sell", label: "整批賣掉", danger: true, disabled: !x.stock }],
        targets: [{ id: "hack", label: `駭進對手帳務（${yen(base)}）`, disabled: used }],
      };
    case "pharma":
      return {
        stats: [["授權金", yen(base * 8)], ["風險期", x.end ? `還有 ${left} 天` : "沒有"]],
        actions: [{ id: "polish", label: "修飾數據，拿授權金", danger: true, disabled: !!x.end }, { id: "recall", label: `自主更正（${yen((x.stake ?? 0) * 1.2)}）`, disabled: !x.end }],
        ...(x.end ? { meter: { label: "風險期剩餘", value: left, max: 60 } } : {}),
      };
    case "food":
      return { stats: [["摻假比例", ["0%", "三成", "六成"][mode]!], ["每天多賺", yen(base * [0, 0.1, 0.22][mode]!)]], actions: gear(mode, ["照實標示", "摻三成", "摻六成"]) };
    case "hotel":
      return {
        stats: [["手上的把柄", `${x.stock ?? 0}／${SECRET_MAX}`]],
        meter: { label: "把柄", value: x.stock ?? 0, max: SECRET_MAX },
        actions: [...gear(mode, ["不開包廂", "開密會包廂"]), { id: "sellSecret", label: `讓當事人花錢買回（${yen(base * 1.5)}）`, danger: true, disabled: !x.stock }, { id: "suppress", label: "用把柄讓記者收手", disabled: !x.stock || !ctx.scandal }],
        targets: [{ id: "secret", label: "拿把柄對付對手", disabled: !x.stock || used }],
      };
    case "rail": {
      const on = !!x.end;
      return {
        stats: on ? [["押的路線", RAIL_PICKS[x.pick ?? 0]!], ["公布還要", `${left} 天`]] : [["本金", yen(base * 4)], ["內線", x.inside ? "打聽到了" : "沒有"]],
        actions: on ? [] : [{ id: "tipoff", label: `打聽內線（${yen(base)}）`, danger: true, disabled: !!x.inside }, ...RAIL_PICKS.map((n, i) => ({ id: "buy", arg: i, label: `買${n}沿線` }))],
        ...(on ? { meter: { label: "等公布", value: day - (x.start ?? day), max: 30 } } : {}),
      };
    }
    case "energy":
      return {
        stats: [["每天省下", yen(mode ? base * 0.1 : 0)], ["出事機率", `${((x.meter ?? 0) * 0.02).toFixed(1)}%／天`]],
        meter: { label: "隱患", value: x.meter ?? 0, max: 100 },
        actions: [...gear(mode, ["照規定檢查", "只蓋章"]), { id: "inspect", label: `徹底大修（${yen(base * (x.meter ?? 0) * 0.05)}）`, disabled: !x.meter }],
      };
    case "staffing":
      return {
        stats: [["假承攬", mode ? "進行中" : "沒有"], ["每天多賺", yen(base * 0.15 * mode)]],
        actions: gear(mode, ["照規定派遣", "假承攬"]),
        targets: [{ id: "spy", label: `派臥底進對手（${yen(base)}）`, disabled: used }],
      };
  }
}

/** 做帳灌水的股權估值倍率 */
export function specialValueMult(special: Record<string, SpecialState> | undefined, day: number): number {
  if (!UNDERCURRENT.enabled || !special) return 1;
  let level = 0;
  for (const [k, x] of Object.entries(special)) if (specialKindOf(k) === "finance") level = day > (x.start ?? 0) ? Math.max(level, x.mode ?? 0) : level;
  return 1 + level * 0.08;
}

/** 這些事業裡有沒有見不得人的事（爆料用） */
export const specialDirty = (special: Record<string, SpecialState> | undefined): boolean => Object.values(special ?? {}).some((x) => !!x.mode || !!x.inside || !!x.end);
