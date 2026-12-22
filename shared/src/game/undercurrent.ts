// 暗潮湧動（docs/undercurrent.md）。總開關關閉時：不能出手、保全不收薪水、畫面不顯示任何入口。

export const UNDERCURRENT = {
  /** 總開關：整個更新完成並驗收前維持 false */
  enabled: false,
};

/** 派人鬧場與保全的解鎖等級 */
export const ROWDY_MIN_LEVEL = 2;
export const ROWDY_COST_PER_LEVEL = 400_000;
export const rowdyCost = (level: number): number => ROWDY_COST_PER_LEVEL * Math.max(1, level);

export type GuardLevel = 0 | 1 | 2 | 3;
export const GUARDS: readonly { name: string; wage: number; catchP: number }[] = [
  { name: "沒有保全", wage: 0, catchP: 0.1 },
  { name: "巡邏員", wage: 15_000, catchP: 0.4 },
  { name: "監視器＋巡邏", wage: 40_000, catchP: 0.65 },
  { name: "保全室", wage: 90_000, catchP: 0.85 },
];
export const guardOf = (s: { guard?: number }): GuardLevel => (s.guard === 1 || s.guard === 2 || s.guard === 3 ? s.guard : 0);
/** 保全部每日薪水 */
export const guardWage = (s: { guard?: number }): number => (UNDERCURRENT.enabled ? GUARDS[guardOf(s)]!.wage : 0);

/** 鬧場的效果（起始值，之後用模擬調）。抓到人就提早結束。 */
export const ROWDY_HIT = { trafficMult: 0.96, ticks: 144, cleanliness: -12, rep: -1 };
export const ROWDY_CAUGHT = { trafficMult: 0.98, ticks: 24, cleanliness: -3, rep: 0 };

/** 抓到人後報警：警方查出金主的機率與所需的真實時間 */
export const POLICE_SOLVE_P = 0.4;
export const POLICE_MS = 8 * 3_600_000;
/** 查到後：出手者掉的口碑；賠償＝出手費用（付不出來就沒有） */
export const EXPOSED_REP = -3;

export interface RowdyReport {
  tick: number;
  caught: boolean;
}
