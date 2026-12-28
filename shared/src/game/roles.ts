/** 團隊職位（M2 先當標籤；之後對應領域可有小加成與優先設定權） */
export const ROLES = [
  { id: "gm", name: "總經理" },
  { id: "leasing", name: "招商長" },
  { id: "ops", name: "營運長" },
  { id: "dining", name: "餐飲部長" },
  { id: "marketing", name: "行銷長" },
  { id: "finance", name: "財務／採購長" },
  { id: "tech", name: "科技長" },
] as const;

export type RoleId = (typeof ROLES)[number]["id"];
export const ROLE_IDS: string[] = ROLES.map((r) => r.id);

export interface MemberInfo {
  userId: number;
  displayName: string;
  role: RoleId;
  /** 代表：沒有實際控制人與股東會選任者時代管的人（代表離開會自動交給下一位） */
  isOwner: boolean;
  /** 開這座商場的人；是事實，不會轉移 */
  isFounder?: boolean;
  /** 持股過半的實際控制人（創辦人頭銜只有一個，這個才是真正掌控商場的人）；舊資料沒有這個欄位 */
  isController?: boolean;
  /** 股東會選任的管事者（沒人持股過半時，取代創辦人；階段 6.2） */
  isExec?: boolean;
  /** 實際控制人長期未上線（≥ 10 天）：權限暫時讓位，他一上線就恢復 */
  dormant?: boolean;
  /** 控制人休眠期間，暫時管事的人（股東會選任者，沒有就創辦人） */
  acting?: boolean;
  joinedAt: number;
  /** 最後一次在「這座商場」的時間（伺服器毫秒）；在玩別座商場不算。0 或沒有＝還沒有紀錄（舊資料） */
  lastActiveAt?: number;
  /** 此刻正連著這座商場 */
  online?: boolean;
}

/** 現在管事的人：持股過半的實際控制人 → 股東會選任的管事者 → 代表（與伺服器 `authorityOf` 同一套順序） */
export function authorityMember<T extends Pick<MemberInfo, "isOwner" | "isController" | "isExec">>(members: T[]): T | undefined {
  return members.find((m) => m.isController) ?? members.find((m) => m.isExec) ?? members.find((m) => m.isOwner);
}

export interface MallSummary {
  id: number;
  name: string;
  role: RoleId;
  isOwner: boolean;
  /** 這座商場是我開的 */
  isFounder?: boolean;
  /** 這座商場的時鐘現在是不是停著（沒進去看的商場也能一眼看出來）；舊伺服器沒有這個欄位 */
  paused?: boolean;
  /** 有幾件事因為遇事暫停在等人決定（事件、稽查預告） */
  waiting?: number;
}

export interface ActivityEntry {
  id: number;
  ts: number;
  actor: string;
  text: string;
}

export interface MeResponse {
  user: { id: number; username: string; displayName: string; role: "player" | "overseer" };
  malls: MallSummary[];
}

/** WebSocket 伺服器 → 用戶端的訊息 */
export type ServerMessage =
  | { type: "state"; mallId: number; state: unknown }
  | { type: "activity"; mallId: number; entry: ActivityEntry }
  | { type: "members"; mallId: number; members: MemberInfo[] };
