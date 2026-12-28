// 現金為負的連鎖反應（數字是起始值）：薪水遲發 → 供應商緊縮 → 直營店缺工。規則在 server/src/sim/shortage.ts。
export const SHORTAGE = {
  /** 連續負現金幾個遊戲日進入各階段 */
  lateDays: 3,
  creditDays: 7,
  staffDays: 14,
  /** 進入缺工後每幾天多一間 */
  every: 3,
  /** 最多缺工幾成的直營店（無條件進位） */
  maxShare: 0.5,
  /** 缺工店的接客上限與薪資倍率 */
  capacity: 0.7,
  wage: 0.7,
  /** 薪水遲發期間的服務吸引力倍率 */
  lateQuality: 0.95,
  /** 招募費＝該店幾天的薪水 */
  rehireDays: 5,
  /** 進入供應商緊縮時口碑、缺工時觀光熱度各扣多少（恢復正現金時加回） */
  rep: 2,
  heat: 2,
  /** 同一階段的町聲多久內不重複（遊戲日） */
  talkCooldown: 30,
} as const;

export interface CashTrouble {
  /** 連續負現金的遊戲日數 */
  days: number;
  rep?: number;
  heat?: number;
  /** 等町聲發文的事件：1 不點名、2 供應商收緊、3 缺工、4 撐過來了 */
  talk?: { stage: 1 | 2 | 3 | 4; id: number };
  /** 各階段上次發文的遊戲日 */
  posted?: Partial<Record<1 | 2 | 3 | 4, number>>;
}
